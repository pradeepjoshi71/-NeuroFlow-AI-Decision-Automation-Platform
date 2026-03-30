# Ingestion Service

FastAPI service responsible for:

- accepting tenant-scoped uploads
- extracting text from PDF, CSV, logs, and text files
- chunking extracted content
- forwarding chunk payloads to the RAG service for indexing

## Endpoints

- `GET /healthz`
- `POST /v1/tenants/{tenant_id}/documents/upload`
- `GET /v1/tenants/{tenant_id}/documents/{document_id}`

## Local Run

Python `3.11+` is recommended because the LangChain/OpenAI ecosystem moves quickly, though the code itself is kept syntax-compatible with Python `3.8`.

```bash
cd services/ingestion-service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8081
```
