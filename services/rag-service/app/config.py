import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    service_name: str
    host: str
    port: int
    data_dir: Path
    sqlite_path: Path
    vector_store_dir: Path
    vector_backend: str
    retrieval_mode: str
    retrieval_candidate_multiplier: int
    hybrid_rrf_k: int
    hybrid_vector_weight: float
    hybrid_keyword_weight: float
    llm_routing_mode: str
    llm_complexity_threshold: int
    openai_api_key: str
    openai_embedding_model: str
    openai_chat_model: str
    oss_embedding_model: str
    oss_embedding_device: str
    embedding_routing_mode: str
    oss_llm_base_url: str
    oss_llm_api_key: str
    oss_llm_model: str
    reranker_strategy: str
    reranker_model: str
    context_compression_mode: str
    context_compression_max_chars: int
    context_compression_max_sentences: int
    pinecone_api_key: str
    pinecone_index_name: str
    weaviate_url: str
    weaviate_api_key: str
    weaviate_index_name: str
    milvus_uri: str
    milvus_token: str
    milvus_collection_prefix: str


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    service_root = Path(__file__).resolve().parents[1]
    data_dir = Path(
        os.getenv(
            "NEUROFLOW_RAG_DATA_DIR",
            str(service_root / "data"),
        )
    ).resolve()
    return Settings(
        service_name="neuroflow-rag-service",
        host=os.getenv("NEUROFLOW_RAG_HOST", "0.0.0.0"),
        port=int(os.getenv("NEUROFLOW_RAG_PORT", "8082")),
        data_dir=data_dir,
        sqlite_path=data_dir / "rag.sqlite3",
        vector_store_dir=data_dir / "vectorstores",
        vector_backend=os.getenv("NEUROFLOW_VECTOR_BACKEND", "faiss").lower(),
        retrieval_mode=os.getenv("NEUROFLOW_RETRIEVAL_MODE", "hybrid").lower(),
        retrieval_candidate_multiplier=int(
            os.getenv("NEUROFLOW_RETRIEVAL_CANDIDATE_MULTIPLIER", "4")
        ),
        hybrid_rrf_k=int(os.getenv("NEUROFLOW_HYBRID_RRF_K", "60")),
        hybrid_vector_weight=float(
            os.getenv("NEUROFLOW_HYBRID_VECTOR_WEIGHT", "0.7")
        ),
        hybrid_keyword_weight=float(
            os.getenv("NEUROFLOW_HYBRID_KEYWORD_WEIGHT", "0.3")
        ),
        llm_routing_mode=os.getenv("NEUROFLOW_LLM_ROUTING_MODE", "auto").lower(),
        llm_complexity_threshold=int(
            os.getenv("NEUROFLOW_LLM_COMPLEXITY_THRESHOLD", "22")
        ),
        openai_api_key=os.getenv("OPENAI_API_KEY", ""),
        openai_embedding_model=os.getenv(
            "NEUROFLOW_OPENAI_EMBEDDING_MODEL",
            "text-embedding-3-small",
        ),
        openai_chat_model=os.getenv("NEUROFLOW_OPENAI_CHAT_MODEL", "gpt-4.1-mini"),
        oss_embedding_model=os.getenv(
            "NEUROFLOW_OSS_EMBEDDING_MODEL",
            "sentence-transformers/all-MiniLM-L6-v2",
        ),
        oss_embedding_device=os.getenv("NEUROFLOW_OSS_EMBEDDING_DEVICE", "cpu"),
        embedding_routing_mode=os.getenv(
            "NEUROFLOW_EMBEDDING_ROUTING_MODE",
            "auto",
        ).lower(),
        oss_llm_base_url=os.getenv("NEUROFLOW_OSS_LLM_BASE_URL", ""),
        oss_llm_api_key=os.getenv("NEUROFLOW_OSS_LLM_API_KEY", ""),
        oss_llm_model=os.getenv("NEUROFLOW_OSS_LLM_MODEL", "mistral-7b-instruct"),
        reranker_strategy=os.getenv("NEUROFLOW_RERANKER_STRATEGY", "heuristic").lower(),
        reranker_model=os.getenv(
            "NEUROFLOW_RERANKER_MODEL",
            "BAAI/bge-reranker-base",
        ),
        context_compression_mode=os.getenv(
            "NEUROFLOW_CONTEXT_COMPRESSION_MODE",
            "extractive",
        ).lower(),
        context_compression_max_chars=int(
            os.getenv("NEUROFLOW_CONTEXT_COMPRESSION_MAX_CHARS", "900")
        ),
        context_compression_max_sentences=int(
            os.getenv("NEUROFLOW_CONTEXT_COMPRESSION_MAX_SENTENCES", "3")
        ),
        pinecone_api_key=os.getenv("PINECONE_API_KEY", ""),
        pinecone_index_name=os.getenv("PINECONE_INDEX_NAME", ""),
        weaviate_url=os.getenv("WEAVIATE_URL", ""),
        weaviate_api_key=os.getenv("WEAVIATE_API_KEY", ""),
        weaviate_index_name=os.getenv("WEAVIATE_INDEX_NAME", "NeuroflowChunks"),
        milvus_uri=os.getenv("MILVUS_URI", ""),
        milvus_token=os.getenv("MILVUS_TOKEN", ""),
        milvus_collection_prefix=os.getenv(
            "MILVUS_COLLECTION_PREFIX",
            "neuroflow_chunks",
        ),
    )
