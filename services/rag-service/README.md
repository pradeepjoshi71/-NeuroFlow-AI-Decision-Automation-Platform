# RAG Service

FastAPI service responsible for:

- receiving chunk payloads from the ingestion service
- generating embeddings with model routing (OpenAI or open-source)
- writing vectors to FAISS, Pinecone, Weaviate, or Milvus
- performing hybrid retrieval (vector + keyword BM25)
- applying reranking before answer generation
- compressing context windows to keep prompts efficient
- answering tenant-scoped questions with grounded citations

## Endpoints

- `GET /healthz`
- `POST /v1/internal/index`
- `GET /v1/tenants/{tenant_id}/documents/{document_id}`
- `POST /v1/tenants/{tenant_id}/query`

## Local Run

Python `3.11+` is recommended for dependency compatibility.

```bash
cd services/rag-service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8082
```

## Advanced RAG Pipeline

1. Dense retrieval from configured vector backend.
2. Lexical retrieval from local chunk catalog (BM25-style).
3. Reciprocal-rank fusion between dense and lexical candidates.
4. Reranking (`heuristic` or optional `cross-encoder`).
5. Query-aware context compression (extractive mode by default).
6. Multi-model route selection (`openai`, `oss`, or local grounded fallback).

## Key Config

- `NEUROFLOW_VECTOR_BACKEND`: `faiss`, `pinecone`, `weaviate`, `milvus`
- `NEUROFLOW_RETRIEVAL_MODE`: `hybrid`, `dense`, `keyword`
- `NEUROFLOW_LLM_ROUTING_MODE`: `auto`, `openai`, `oss`, `local`
- `NEUROFLOW_EMBEDDING_ROUTING_MODE`: `auto`, `openai`, `oss`, `local`
- `NEUROFLOW_RERANKER_STRATEGY`: `heuristic`, `cross-encoder`, `none`
- `NEUROFLOW_CONTEXT_COMPRESSION_MODE`: `extractive`, `none`
