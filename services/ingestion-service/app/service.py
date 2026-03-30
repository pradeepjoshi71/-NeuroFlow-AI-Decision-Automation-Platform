import time
from pathlib import Path
from typing import Optional

from neuroflow_contracts import DocumentStatusResponse
from neuroflow_contracts import IndexDocumentRequest
from neuroflow_contracts import UploadAcceptedResponse

from .chunking import build_chunks
from .config import Settings
from .extractors import extract_sections
from .observability import IngestionTelemetry
from .rag_client import RagServiceClient
from .repository import DocumentRepository
from .repository import StoredDocument
from .storage import LocalFileStorage


class IngestionService:
    def __init__(
        self,
        settings: Settings,
        repository: DocumentRepository,
        storage: LocalFileStorage,
        rag_client: RagServiceClient,
        telemetry: IngestionTelemetry,
    ) -> None:
        self.settings = settings
        self.repository = repository
        self.storage = storage
        self.rag_client = rag_client
        self.telemetry = telemetry

    def register_upload(
        self,
        tenant_id: str,
        file_name: str,
        content_type: str,
        content: bytes,
    ) -> UploadAcceptedResponse:
        started = time.perf_counter()
        with self.telemetry.tracer.start_as_current_span("ingestion.register_upload") as span:
            span.set_attribute("tenant.id", tenant_id)
            span.set_attribute("file.name", file_name)
            span.set_attribute("file.size_bytes", len(content))
            self.telemetry.upload_size_bytes.record(
                len(content),
                {
                    "file.content_type": content_type,
                },
            )

            document_id, stored_file = self.storage.save_upload(
                tenant_id=tenant_id,
                file_name=file_name,
                content_type=content_type,
                content=content,
            )
            record = self.repository.create_document(
                document_id=document_id,
                tenant_id=tenant_id,
                file_name=stored_file.file_name,
                content_type=stored_file.content_type,
                source_uri=stored_file.source_uri,
            )
            elapsed_ms = (time.perf_counter() - started) * 1000
            self.telemetry.upload_latency_ms.record(
                elapsed_ms,
                {
                    "file.content_type": content_type,
                },
            )
            span.set_attribute("ai.upload_registration_latency_ms", elapsed_ms)
            return UploadAcceptedResponse(
                tenant_id=record.tenant_id,
                document_id=record.document_id,
                file_name=record.file_name,
                status=record.status,
                message="Upload accepted and queued for indexing",
            )

    def process_document(self, document_id: str) -> None:
        record = self.repository.get_document(document_id)
        if record is None:
            return

        started = time.perf_counter()
        self.repository.update_status(document_id, status="processing")
        with self.telemetry.tracer.start_as_current_span("ingestion.process_document") as span:
            span.set_attribute("tenant.id", record.tenant_id)
            span.set_attribute("document.id", record.document_id)
            span.set_attribute("file.content_type", record.content_type)
            try:
                stage_started = time.perf_counter()
                sections = extract_sections(
                    file_path=self.storage_path(record),
                    content_type=record.content_type,
                )
                self.telemetry.stage_latency_ms.record(
                    (time.perf_counter() - stage_started) * 1000,
                    {
                        "ai.stage": "extract_sections",
                        "file.content_type": record.content_type,
                    },
                )

                if not sections:
                    raise ValueError("No extractable content was found in the uploaded file")

                stage_started = time.perf_counter()
                chunks = build_chunks(
                    document_id=record.document_id,
                    file_name=record.file_name,
                    sections=sections,
                    chunk_size=self.settings.chunk_size,
                    chunk_overlap=self.settings.chunk_overlap,
                )
                self.telemetry.stage_latency_ms.record(
                    (time.perf_counter() - stage_started) * 1000,
                    {
                        "ai.stage": "chunking",
                        "file.content_type": record.content_type,
                    },
                )

                if not chunks:
                    raise ValueError("Chunking produced no indexable content")

                stage_started = time.perf_counter()
                request = IndexDocumentRequest(
                    tenant_id=record.tenant_id,
                    document_id=record.document_id,
                    file_name=record.file_name,
                    content_type=record.content_type,
                    source_uri=record.source_uri,
                    chunks=chunks,
                )
                self.rag_client.index_document(request)
                self.telemetry.stage_latency_ms.record(
                    (time.perf_counter() - stage_started) * 1000,
                    {
                        "ai.stage": "rag_index_request",
                    },
                )

                self.repository.update_status(
                    document_id=document_id,
                    status="indexed",
                    chunk_count=len(chunks),
                )
            except Exception as exc:
                self.repository.update_status(
                    document_id=document_id,
                    status="failed",
                    error_message=str(exc),
                )
                span.set_attribute("error", True)
                span.set_attribute("error.message", str(exc))
            finally:
                elapsed_ms = (time.perf_counter() - started) * 1000
                self.telemetry.processing_latency_ms.record(
                    elapsed_ms,
                    {
                        "file.content_type": record.content_type,
                    },
                )
                span.set_attribute("ai.document_processing_latency_ms", elapsed_ms)

    def get_document_status(
        self,
        tenant_id: str,
        document_id: str,
    ) -> Optional[DocumentStatusResponse]:
        record = self.repository.get_document_for_tenant(tenant_id, document_id)
        if record is None:
            return None
        return self._to_document_status(record)

    @staticmethod
    def storage_path(record: StoredDocument) -> Path:
        return Path(record.source_uri)

    @staticmethod
    def _to_document_status(record: StoredDocument) -> DocumentStatusResponse:
        return DocumentStatusResponse(
            tenant_id=record.tenant_id,
            document_id=record.document_id,
            file_name=record.file_name,
            status=record.status,
            content_type=record.content_type,
            chunk_count=record.chunk_count,
            error_message=record.error_message,
            created_at=record.created_at,
            updated_at=record.updated_at,
        )
