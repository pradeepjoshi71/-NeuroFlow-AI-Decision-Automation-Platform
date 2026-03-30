# NeuroFlow STEP 2: Advanced AI Pipeline (RAG)

STEP 2 now includes a production-grade advanced retrieval stack:

- multi-model routing (OpenAI + open-source + local fallback)
- hybrid retrieval (dense vector + keyword BM25)
- reranking layer
- context compression
- pluggable vector backends (FAISS, Pinecone, Weaviate, Milvus)

## Architecture

### Ingestion Path

1. Ingestion service accepts file uploads (`PDF`, `CSV`, logs, JSON, text).
2. Content is extracted and chunked.
3. Chunks are sent to RAG service internal index endpoint.
4. RAG service:
   - generates embeddings via routing policy
   - writes vectors to configured backend
   - stores chunk text and metadata in SQLite chunk catalog for lexical retrieval

### Query Path

1. Query request enters RAG service (`tenant_id` scoped).
2. Dense retrieval fetches semantic candidates from vector DB.
3. Keyword retrieval fetches lexical candidates from local chunk catalog.
4. Hybrid fusion (RRF + score blending) merges candidate pools.
5. Reranker orders merged candidates (`heuristic` default, optional cross-encoder).
6. Context compressor trims chunk text to query-focused evidence.
7. LLM router chooses response model:
   - OpenAI for complex queries if configured
   - Open-source model endpoint when available
   - local grounded fallback when no remote model is available
8. Answer is generated with citations and optional debug metadata.

## Multi-Model Routing

### Embeddings

- `NEUROFLOW_EMBEDDING_ROUTING_MODE=auto`:
  - OpenAI embeddings when `OPENAI_API_KEY` is present
  - else sentence-transformers OSS embeddings when available
  - else deterministic local embeddings

### LLM

- `NEUROFLOW_LLM_ROUTING_MODE=auto`:
  - OpenAI for high-complexity queries (token/cue based threshold)
  - OSS OpenAI-compatible endpoint otherwise
  - local grounded fallback if remote models are unavailable

## Hybrid Retrieval and Reranking

- Dense retrieval: semantic similarity from vector DB.
- Keyword retrieval: BM25-like lexical scoring on indexed chunks.
- Fusion: reciprocal rank fusion (RRF) with configurable vector/keyword weights.
- Reranking:
  - `heuristic` (default): blended semantic + lexical overlap
  - `cross-encoder` (optional): sentence-transformers cross encoder
  - `none`: bypass reranking

## Context Compression

- Default mode: query-aware extractive compression.
- Picks top-relevance sentences from each chunk.
- Enforces per-chunk character budget before prompt assembly.
- Preserves citation traceability via chunk IDs.

## Vector Database Options

- `faiss`: local development, single-node, zero external dependency.
- `pinecone`: managed vector infra for production.
- `weaviate`: advanced open-source/managed vector backend.
- `milvus`: high-scale open-source vector backend.

All backends preserve tenant-level isolation through namespace/collection design plus metadata filtering.

## Configuration Surface

```bash
NEUROFLOW_VECTOR_BACKEND=faiss
NEUROFLOW_RETRIEVAL_MODE=hybrid
NEUROFLOW_RETRIEVAL_CANDIDATE_MULTIPLIER=4
NEUROFLOW_HYBRID_RRF_K=60
NEUROFLOW_HYBRID_VECTOR_WEIGHT=0.7
NEUROFLOW_HYBRID_KEYWORD_WEIGHT=0.3
NEUROFLOW_LLM_ROUTING_MODE=auto
NEUROFLOW_EMBEDDING_ROUTING_MODE=auto
NEUROFLOW_RERANKER_STRATEGY=heuristic
NEUROFLOW_CONTEXT_COMPRESSION_MODE=extractive
```

Optional provider configs:

```bash
OPENAI_API_KEY=
NEUROFLOW_OSS_LLM_BASE_URL=
NEUROFLOW_OSS_LLM_API_KEY=
NEUROFLOW_OSS_LLM_MODEL=mistral-7b-instruct
WEAVIATE_URL=
WEAVIATE_API_KEY=
MILVUS_URI=
MILVUS_TOKEN=
PINECONE_API_KEY=
PINECONE_INDEX_NAME=
```

## API Behavior

Query response shape remains stable:

- `answer`
- `citations[]`
- `model`
- `vector_backend`
- `took_ms`
- `debug` (when `include_debug=true`)

Debug now includes retrieval counts, selected model route, and fused/reranked pipeline metadata.

## Local Run

```bash
cd services/rag-service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8082
```
