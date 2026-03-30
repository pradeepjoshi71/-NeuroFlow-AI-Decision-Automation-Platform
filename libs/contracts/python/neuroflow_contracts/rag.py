from typing import Any
from typing import Dict
from typing import List
from typing import Optional

from pydantic import BaseModel
from pydantic import Field


class ChunkPayload(BaseModel):
    chunk_id: str
    text: str
    metadata: Dict[str, Any] = Field(default_factory=dict)


class IndexDocumentRequest(BaseModel):
    tenant_id: str
    document_id: str
    file_name: str
    content_type: str
    source_uri: str
    chunks: List[ChunkPayload]


class IndexDocumentResponse(BaseModel):
    tenant_id: str
    document_id: str
    indexed_chunk_count: int
    vector_backend: str
    embedding_provider: str
    status: str = "indexed"


class DocumentQueryRequest(BaseModel):
    question: str
    top_k: int = 4
    filters: Dict[str, Any] = Field(default_factory=dict)
    include_debug: bool = False


class Citation(BaseModel):
    document_id: str
    chunk_id: str
    score: float
    snippet: str
    metadata: Dict[str, Any] = Field(default_factory=dict)


class QueryResponse(BaseModel):
    answer: str
    citations: List[Citation]
    model: str
    vector_backend: str
    took_ms: int
    debug: Dict[str, Any] = Field(default_factory=dict)


class UploadAcceptedResponse(BaseModel):
    tenant_id: str
    document_id: str
    file_name: str
    status: str
    message: str


class DocumentStatusResponse(BaseModel):
    tenant_id: str
    document_id: str
    file_name: str
    status: str
    content_type: str
    chunk_count: int = 0
    error_message: Optional[str] = None
    created_at: str
    updated_at: str
