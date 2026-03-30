import threading
from collections import defaultdict
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
import re
from typing import Any
from typing import Dict
from typing import List
from typing import Optional

from langchain_community.vectorstores import FAISS
from neuroflow_contracts import IndexDocumentRequest

from .config import Settings
from .embeddings import EmbeddingFactory

try:
    from langchain_pinecone import PineconeVectorStore
    from pinecone import Pinecone
except ImportError:  # pragma: no cover
    PineconeVectorStore = None
    Pinecone = None

try:
    from langchain_community.vectorstores import Milvus as MilvusVectorStore
except ImportError:  # pragma: no cover
    MilvusVectorStore = None

try:
    from langchain_community.vectorstores import Weaviate as WeaviateVectorStore
    import weaviate
except ImportError:  # pragma: no cover
    WeaviateVectorStore = None
    weaviate = None


@dataclass
class SearchHit:
    document_id: str
    chunk_id: str
    score: float
    text: str
    metadata: Dict
    signals: Dict[str, float] = field(default_factory=dict)
    retrieval_source: str = "vector"


class VectorStoreManager:
    def __init__(self, settings: Settings, embedding_factory: EmbeddingFactory) -> None:
        self.settings = settings
        self.embedding_factory = embedding_factory
        self._locks = defaultdict(threading.Lock)

    def upsert(self, request: IndexDocumentRequest) -> str:
        backend = self._resolve_backend()
        if backend == "pinecone":
            self._upsert_pinecone(request)
            return "pinecone"
        if backend == "weaviate":
            self._upsert_weaviate(request)
            return "weaviate"
        if backend == "milvus":
            self._upsert_milvus(request)
            return "milvus"
        self._upsert_faiss(request)
        return "faiss"

    def search(
        self,
        tenant_id: str,
        question: str,
        top_k: int,
        filters: Optional[Dict] = None,
    ) -> List[SearchHit]:
        filters = filters or {}
        backend = self._resolve_backend()
        if backend == "pinecone":
            return self._search_pinecone(tenant_id, question, top_k, filters)
        if backend == "weaviate":
            return self._search_weaviate(tenant_id, question, top_k, filters)
        if backend == "milvus":
            return self._search_milvus(tenant_id, question, top_k, filters)
        return self._search_faiss(tenant_id, question, top_k, filters)

    def _upsert_faiss(self, request: IndexDocumentRequest) -> None:
        self.settings.vector_store_dir.mkdir(parents=True, exist_ok=True)
        with self._locks[request.tenant_id]:
            store = self._load_faiss_store(request.tenant_id)
            texts = [chunk.text for chunk in request.chunks]
            metadatas = [self._build_chunk_metadata(request, chunk.chunk_id, chunk.metadata) for chunk in request.chunks]
            ids = [chunk.chunk_id for chunk in request.chunks]
            embeddings = self.embedding_factory.get()
            if store is None:
                store = FAISS.from_texts(
                    texts=texts,
                    embedding=embeddings,
                    metadatas=metadatas,
                    ids=ids,
                )
            else:
                store.add_texts(texts=texts, metadatas=metadatas, ids=ids)
            tenant_path = self._tenant_store_path(request.tenant_id)
            tenant_path.mkdir(parents=True, exist_ok=True)
            store.save_local(str(tenant_path))

    def _search_faiss(
        self,
        tenant_id: str,
        question: str,
        top_k: int,
        filters: Dict,
    ) -> List[SearchHit]:
        with self._locks[tenant_id]:
            store = self._load_faiss_store(tenant_id)
        if store is None:
            return []

        results = store.similarity_search_with_score(question, k=max(top_k * 4, top_k))
        hits = []
        for document, raw_score in results:
            metadata = dict(document.metadata or {})
            if not self._matches_filters(metadata, filters):
                continue
            hits.append(
                SearchHit(
                    document_id=str(metadata.get("document_id", "")),
                    chunk_id=str(metadata.get("chunk_id", "")),
                    score=1.0 / (1.0 + float(raw_score)),
                    text=document.page_content,
                    metadata=metadata,
                    signals={"vector": 1.0 / (1.0 + float(raw_score))},
                    retrieval_source="vector",
                )
            )
            if len(hits) == top_k:
                break
        return hits

    def _upsert_pinecone(self, request: IndexDocumentRequest) -> None:
        if not self.settings.pinecone_api_key or not self.settings.pinecone_index_name:
            raise RuntimeError("Pinecone backend selected without API key or index name")
        if Pinecone is None or PineconeVectorStore is None:
            raise RuntimeError("Pinecone dependencies are not installed")

        embeddings = self.embedding_factory.get()
        pinecone = Pinecone(api_key=self.settings.pinecone_api_key)
        index = pinecone.Index(self.settings.pinecone_index_name)
        store = PineconeVectorStore(
            index=index,
            embedding=embeddings,
            text_key="text",
            namespace=tenant_id_namespace(request.tenant_id),
        )
        texts = [chunk.text for chunk in request.chunks]
        metadatas = [
            self._build_chunk_metadata(request, chunk.chunk_id, chunk.metadata)
            for chunk in request.chunks
        ]
        ids = [chunk.chunk_id for chunk in request.chunks]
        store.add_texts(texts=texts, metadatas=metadatas, ids=ids)

    def _search_pinecone(
        self,
        tenant_id: str,
        question: str,
        top_k: int,
        filters: Dict,
    ) -> List[SearchHit]:
        if not self.settings.pinecone_api_key or not self.settings.pinecone_index_name:
            return []
        if Pinecone is None or PineconeVectorStore is None:
            return []
        embeddings = self.embedding_factory.get()
        pinecone = Pinecone(api_key=self.settings.pinecone_api_key)
        index = pinecone.Index(self.settings.pinecone_index_name)
        store = PineconeVectorStore(
            index=index,
            embedding=embeddings,
            text_key="text",
            namespace=tenant_id_namespace(tenant_id),
        )
        results = store.similarity_search_with_relevance_scores(
            question,
            k=top_k,
            filter=filters or None,
        )
        hits = []
        for document, score in results:
            metadata = dict(document.metadata or {})
            hits.append(
                SearchHit(
                    document_id=str(metadata.get("document_id", "")),
                    chunk_id=str(metadata.get("chunk_id", "")),
                    score=float(score),
                    text=document.page_content,
                    metadata=metadata,
                    signals={"vector": float(score)},
                    retrieval_source="vector",
                )
            )
        return hits

    def _upsert_weaviate(self, request: IndexDocumentRequest) -> None:
        if not self.settings.weaviate_url:
            raise RuntimeError("Weaviate backend selected without WEAVIATE_URL")
        if WeaviateVectorStore is None or weaviate is None:
            raise RuntimeError("Weaviate dependencies are not installed")

        client = self._create_weaviate_client()
        index_name = self.settings.weaviate_index_name
        store = WeaviateVectorStore(
            client=client,
            index_name=index_name,
            text_key="text",
            embedding=self.embedding_factory.get(),
            by_text=False,
        )
        texts = [chunk.text for chunk in request.chunks]
        metadatas = [
            self._build_chunk_metadata(request, chunk.chunk_id, chunk.metadata)
            for chunk in request.chunks
        ]
        ids = [chunk.chunk_id for chunk in request.chunks]
        store.add_texts(texts=texts, metadatas=metadatas, ids=ids)

    def _search_weaviate(
        self,
        tenant_id: str,
        question: str,
        top_k: int,
        filters: Dict,
    ) -> List[SearchHit]:
        if not self.settings.weaviate_url:
            return []
        if WeaviateVectorStore is None or weaviate is None:
            return []

        client = self._create_weaviate_client()
        store = WeaviateVectorStore(
            client=client,
            index_name=self.settings.weaviate_index_name,
            text_key="text",
            embedding=self.embedding_factory.get(),
            by_text=False,
        )
        where_filter = {
            "path": ["tenant_id"],
            "operator": "Equal",
            "valueText": tenant_id,
        }
        results = store.similarity_search_with_score(
            question,
            k=max(top_k * 4, top_k),
            where_filter=where_filter,
        )
        hits = []
        for document, score in results:
            metadata = dict(document.metadata or {})
            if metadata.get("tenant_id") != tenant_id:
                continue
            if not self._matches_filters(metadata, filters):
                continue
            normalized = float(score)
            hits.append(
                SearchHit(
                    document_id=str(metadata.get("document_id", "")),
                    chunk_id=str(metadata.get("chunk_id", "")),
                    score=normalized,
                    text=document.page_content,
                    metadata=metadata,
                    signals={"vector": normalized},
                    retrieval_source="vector",
                )
            )
            if len(hits) == top_k:
                break
        return hits

    def _upsert_milvus(self, request: IndexDocumentRequest) -> None:
        if not self.settings.milvus_uri:
            raise RuntimeError("Milvus backend selected without MILVUS_URI")
        if MilvusVectorStore is None:
            raise RuntimeError("Milvus dependencies are not installed")

        store = MilvusVectorStore(
            embedding_function=self.embedding_factory.get(),
            collection_name=self._milvus_collection_name(request.tenant_id),
            connection_args=self._milvus_connection_args(),
            auto_id=False,
        )
        texts = [chunk.text for chunk in request.chunks]
        metadatas = [
            self._build_chunk_metadata(request, chunk.chunk_id, chunk.metadata)
            for chunk in request.chunks
        ]
        ids = [chunk.chunk_id for chunk in request.chunks]
        store.add_texts(texts=texts, metadatas=metadatas, ids=ids)

    def _search_milvus(
        self,
        tenant_id: str,
        question: str,
        top_k: int,
        filters: Dict,
    ) -> List[SearchHit]:
        if not self.settings.milvus_uri:
            return []
        if MilvusVectorStore is None:
            return []

        store = MilvusVectorStore(
            embedding_function=self.embedding_factory.get(),
            collection_name=self._milvus_collection_name(tenant_id),
            connection_args=self._milvus_connection_args(),
            auto_id=False,
        )
        results = store.similarity_search_with_score(question, k=max(top_k * 4, top_k))
        hits = []
        for document, raw_score in results:
            metadata = dict(document.metadata or {})
            if metadata.get("tenant_id") != tenant_id:
                continue
            if not self._matches_filters(metadata, filters):
                continue
            normalized = 1.0 / (1.0 + float(raw_score))
            hits.append(
                SearchHit(
                    document_id=str(metadata.get("document_id", "")),
                    chunk_id=str(metadata.get("chunk_id", "")),
                    score=normalized,
                    text=document.page_content,
                    metadata=metadata,
                    signals={"vector": normalized},
                    retrieval_source="vector",
                )
            )
            if len(hits) == top_k:
                break
        return hits

    def _tenant_store_path(self, tenant_id: str) -> Path:
        return self.settings.vector_store_dir / tenant_id_namespace(tenant_id)

    def _load_faiss_store(self, tenant_id: str):
        tenant_path = self._tenant_store_path(tenant_id)
        index_file = tenant_path / "index.faiss"
        store_file = tenant_path / "index.pkl"
        if not index_file.exists() or not store_file.exists():
            return None
        return FAISS.load_local(
            str(tenant_path),
            embeddings=self.embedding_factory.get(),
            allow_dangerous_deserialization=True,
        )

    @staticmethod
    def _matches_filters(metadata: Dict, filters: Dict) -> bool:
        for key, value in filters.items():
            if metadata.get(key) != value:
                return False
        return True

    @staticmethod
    def _resolve_backend_name(value: str) -> str:
        normalized = (value or "faiss").strip().lower()
        if normalized in {"faiss", "pinecone", "weaviate", "milvus"}:
            return normalized
        return "faiss"

    def _resolve_backend(self) -> str:
        return self._resolve_backend_name(self.settings.vector_backend)

    def _build_chunk_metadata(
        self,
        request: IndexDocumentRequest,
        chunk_id: str,
        metadata: Dict[str, Any],
    ) -> Dict[str, Any]:
        return dict(
            metadata or {},
            chunk_id=chunk_id,
            tenant_id=request.tenant_id,
            document_id=request.document_id,
            file_name=request.file_name,
            content_type=request.content_type,
            source_uri=request.source_uri,
        )

    def _create_weaviate_client(self):
        if weaviate is None:  # pragma: no cover
            raise RuntimeError("weaviate client is not installed")
        kwargs: Dict[str, Any] = {"url": self.settings.weaviate_url}
        if self.settings.weaviate_api_key:
            auth = None
            if hasattr(weaviate, "AuthApiKey"):
                auth = weaviate.AuthApiKey(self.settings.weaviate_api_key)
            elif hasattr(weaviate, "auth") and hasattr(weaviate.auth, "AuthApiKey"):
                auth = weaviate.auth.AuthApiKey(self.settings.weaviate_api_key)
            if auth is not None:
                kwargs["auth_client_secret"] = auth
        return weaviate.Client(**kwargs)

    def _milvus_collection_name(self, tenant_id: str) -> str:
        safe_tenant = re.sub(r"[^A-Za-z0-9_]", "_", tenant_id)
        return "{prefix}_{tenant}".format(
            prefix=self.settings.milvus_collection_prefix,
            tenant=safe_tenant,
        )

    def _milvus_connection_args(self) -> Dict[str, Any]:
        args: Dict[str, Any] = {"uri": self.settings.milvus_uri}
        if self.settings.milvus_token:
            args["token"] = self.settings.milvus_token
        return args


def tenant_id_namespace(tenant_id: str) -> str:
    return "tenant-{tenant_id}".format(tenant_id=tenant_id)
