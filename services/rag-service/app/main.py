from fastapi import FastAPI
from fastapi import HTTPException
from neuroflow_contracts import DocumentQueryRequest
from neuroflow_contracts import DocumentStatusResponse
from neuroflow_contracts import IndexDocumentRequest
from neuroflow_contracts import IndexDocumentResponse
from neuroflow_contracts import QueryResponse

from .compression import ContextCompressor
from .config import get_settings
from .embeddings import EmbeddingFactory
from .llm import AnswerGenerator
from .observability import build_telemetry
from .observability import configure_observability
from .observability import instrument_fastapi
from .repository import RagRepository
from .reranker import Reranker
from .retrieval import HybridRetriever
from .service import RagService
from .vector_store import VectorStoreManager


def create_app() -> FastAPI:
    settings = get_settings()
    configure_observability(settings.service_name)
    repository = RagRepository(settings.sqlite_path)
    embedding_factory = EmbeddingFactory(settings)
    vector_store = VectorStoreManager(settings, embedding_factory)
    hybrid_retriever = HybridRetriever(settings)
    reranker = Reranker(settings)
    compressor = ContextCompressor(settings)
    answer_generator = AnswerGenerator(settings)
    telemetry = build_telemetry(settings.service_name)
    service = RagService(
        settings=settings,
        repository=repository,
        embedding_factory=embedding_factory,
        vector_store=vector_store,
        hybrid_retriever=hybrid_retriever,
        reranker=reranker,
        compressor=compressor,
        answer_generator=answer_generator,
        telemetry=telemetry,
    )

    app = FastAPI(
        title="NeuroFlow RAG Service",
        version="0.1.0",
        description="Embeddings, vector indexing, and grounded query service for NeuroFlow.",
    )
    instrument_fastapi(app)

    @app.on_event("startup")
    def startup() -> None:
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        settings.vector_store_dir.mkdir(parents=True, exist_ok=True)
        repository.initialize()

    @app.get("/healthz")
    def healthz():
        return {
            "status": "ok",
            "service": settings.service_name,
            "vector_backend": settings.vector_backend,
            "retrieval_mode": settings.retrieval_mode,
            "llm_routing_mode": settings.llm_routing_mode,
            "embedding_provider": embedding_factory.provider_name or "lazy-init",
        }

    @app.post("/v1/internal/index", response_model=IndexDocumentResponse)
    def index_document(request: IndexDocumentRequest):
        try:
            return service.index_document(request)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @app.get(
        "/v1/tenants/{tenant_id}/documents/{document_id}",
        response_model=DocumentStatusResponse,
    )
    def get_document_status(tenant_id: str, document_id: str):
        response = service.get_document_status(tenant_id, document_id)
        if response is None:
            raise HTTPException(status_code=404, detail="Indexed document not found")
        return response

    @app.post("/v1/tenants/{tenant_id}/query", response_model=QueryResponse)
    def query_documents(tenant_id: str, request: DocumentQueryRequest):
        return service.query(tenant_id, request)

    return app


app = create_app()
