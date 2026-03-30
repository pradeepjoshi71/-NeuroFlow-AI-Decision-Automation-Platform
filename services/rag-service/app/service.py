import time
from textwrap import shorten
from typing import Optional
from uuid import uuid4

from neuroflow_contracts import Citation
from neuroflow_contracts import DocumentQueryRequest
from neuroflow_contracts import DocumentStatusResponse
from neuroflow_contracts import IndexDocumentRequest
from neuroflow_contracts import IndexDocumentResponse
from neuroflow_contracts import QueryResponse

from .compression import ContextCompressor
from .config import Settings
from .embeddings import EmbeddingFactory
from .llm import AnswerGenerator
from .observability import RagTelemetry
from .repository import RagRepository
from .reranker import Reranker
from .retrieval import HybridRetriever
from .vector_store import VectorStoreManager


class RagService:
    def __init__(
        self,
        settings: Settings,
        repository: RagRepository,
        embedding_factory: EmbeddingFactory,
        vector_store: VectorStoreManager,
        hybrid_retriever: HybridRetriever,
        reranker: Reranker,
        compressor: ContextCompressor,
        answer_generator: AnswerGenerator,
        telemetry: RagTelemetry,
    ) -> None:
        self.settings = settings
        self.repository = repository
        self.embedding_factory = embedding_factory
        self.vector_store = vector_store
        self.hybrid_retriever = hybrid_retriever
        self.reranker = reranker
        self.compressor = compressor
        self.answer_generator = answer_generator
        self.telemetry = telemetry

    def index_document(self, request: IndexDocumentRequest) -> IndexDocumentResponse:
        if not request.chunks:
            raise ValueError("Index request must contain at least one chunk")
        started = time.perf_counter()

        with self.telemetry.tracer.start_as_current_span("rag.index_document") as span:
            span.set_attribute("tenant.id", request.tenant_id)
            span.set_attribute("document.id", request.document_id)
            span.set_attribute("ai.chunk_count", len(request.chunks))
            span.set_attribute("ai.vector_backend", self.settings.vector_backend)

            vector_backend = self.vector_store.upsert(request)
            self.repository.upsert_chunks(
                tenant_id=request.tenant_id,
                document_id=request.document_id,
                chunks=request.chunks,
            )
            embedding_provider = self.embedding_factory.provider_name or "uninitialized"
            self.repository.upsert_document(
                document_id=request.document_id,
                tenant_id=request.tenant_id,
                file_name=request.file_name,
                content_type=request.content_type,
                source_uri=request.source_uri,
                chunk_count=len(request.chunks),
                vector_backend=vector_backend,
                embedding_provider=embedding_provider,
            )

            elapsed_ms = (time.perf_counter() - started) * 1000
            self.telemetry.record_indexing_latency(
                elapsed_ms,
                {
                    "ai.vector_backend": vector_backend,
                    "ai.embedding_provider": embedding_provider,
                    "ai.chunk_count": len(request.chunks),
                },
            )
            span.set_attribute("ai.indexing_latency_ms", elapsed_ms)

            return IndexDocumentResponse(
                tenant_id=request.tenant_id,
                document_id=request.document_id,
                indexed_chunk_count=len(request.chunks),
                vector_backend=vector_backend,
                embedding_provider=embedding_provider,
            )

    def query(self, tenant_id: str, request: DocumentQueryRequest) -> QueryResponse:
        started = time.perf_counter()
        requested_top_k = max(1, request.top_k)
        candidate_k = max(
            requested_top_k,
            requested_top_k * self.settings.retrieval_candidate_multiplier,
        )
        base_attributes = {
            "ai.vector_backend": self.settings.vector_backend,
            "ai.retrieval_mode": self.settings.retrieval_mode,
            "ai.requested_top_k": requested_top_k,
            "ai.candidate_top_k": candidate_k,
        }

        with self.telemetry.tracer.start_as_current_span("rag.query") as span:
            span.set_attribute("tenant.id", tenant_id)
            span.set_attribute("ai.requested_top_k", requested_top_k)
            span.set_attribute("ai.candidate_top_k", candidate_k)
            span.set_attribute("ai.vector_backend", self.settings.vector_backend)

            stage_started = time.perf_counter()
            hits = self.vector_store.search(
                tenant_id=tenant_id,
                question=request.question,
                top_k=candidate_k,
                filters=request.filters,
            )
            self.telemetry.record_stage_latency(
                "vector_search",
                (time.perf_counter() - stage_started) * 1000,
                base_attributes,
            )

            stage_started = time.perf_counter()
            keyword_hits = self.repository.keyword_search_chunks(
                tenant_id=tenant_id,
                query=request.question,
                top_k=candidate_k,
                filters=request.filters,
            )
            self.telemetry.record_stage_latency(
                "keyword_search",
                (time.perf_counter() - stage_started) * 1000,
                base_attributes,
            )

            stage_started = time.perf_counter()
            merged_hits = self.hybrid_retriever.merge(
                vector_hits=hits,
                keyword_hits=keyword_hits,
                top_k=candidate_k,
            )
            self.telemetry.record_stage_latency(
                "hybrid_merge",
                (time.perf_counter() - stage_started) * 1000,
                base_attributes,
            )

            stage_started = time.perf_counter()
            reranked_hits = self.reranker.rerank(
                question=request.question,
                hits=merged_hits,
                top_k=candidate_k,
            )
            self.telemetry.record_stage_latency(
                "rerank",
                (time.perf_counter() - stage_started) * 1000,
                base_attributes,
            )

            selected_hits = reranked_hits[:requested_top_k]
            stage_started = time.perf_counter()
            compressed_hits = self.compressor.compress(
                question=request.question,
                hits=selected_hits,
            )
            self.telemetry.record_stage_latency(
                "context_compression",
                (time.perf_counter() - stage_started) * 1000,
                base_attributes,
            )

            stage_started = time.perf_counter()
            answer, model_name, debug = self.answer_generator.generate_answer(
                question=request.question,
                hits=compressed_hits,
                include_debug=request.include_debug,
            )
            self.telemetry.record_stage_latency(
                "answer_generation",
                (time.perf_counter() - stage_started) * 1000,
                {
                    **base_attributes,
                    "ai.model": model_name,
                },
            )

            took_ms = int((time.perf_counter() - started) * 1000)
            self.telemetry.record_query_latency(
                took_ms,
                {
                    **base_attributes,
                    "ai.model": model_name,
                    "ai.vector_hit_count": len(hits),
                    "ai.keyword_hit_count": len(keyword_hits),
                },
            )
            span.set_attribute("ai.model", model_name)
            span.set_attribute("ai.query_latency_ms", took_ms)
            span.set_attribute("ai.vector_hit_count", len(hits))
            span.set_attribute("ai.keyword_hit_count", len(keyword_hits))

            citations = [
                Citation(
                    document_id=hit.document_id,
                    chunk_id=hit.chunk_id,
                    score=hit.score,
                    snippet=shorten(
                        hit.text.replace("\n", " "),
                        width=240,
                        placeholder="...",
                    ),
                    metadata=hit.metadata,
                )
                for hit in selected_hits
            ]
            if request.include_debug:
                debug.update(
                    {
                        "retrieval_mode": self.settings.retrieval_mode,
                        "requested_top_k": requested_top_k,
                        "retrieval_candidate_k": candidate_k,
                        "vector_hit_count": len(hits),
                        "keyword_hit_count": len(keyword_hits),
                        "merged_hit_count": len(merged_hits),
                        "reranked_hit_count": len(reranked_hits),
                        "citation_chunk_ids": [hit.chunk_id for hit in selected_hits],
                    }
                )
            self.repository.record_query(
                query_id=str(uuid4()),
                tenant_id=tenant_id,
                question=request.question,
                answer=answer,
                citation_count=len(citations),
            )
            return QueryResponse(
                answer=answer,
                citations=citations,
                model=model_name,
                vector_backend=self.settings.vector_backend,
                took_ms=took_ms,
                debug=debug,
            )

    def get_document_status(
        self,
        tenant_id: str,
        document_id: str,
    ) -> Optional[DocumentStatusResponse]:
        record = self.repository.get_document(tenant_id, document_id)
        if record is None:
            return None
        return DocumentStatusResponse(
            tenant_id=record.tenant_id,
            document_id=record.document_id,
            file_name=record.file_name,
            status="indexed",
            content_type=record.content_type,
            chunk_count=record.chunk_count,
            error_message=None,
            created_at=record.created_at,
            updated_at=record.updated_at,
        )
