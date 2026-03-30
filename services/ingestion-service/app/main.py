from fastapi import BackgroundTasks
from fastapi import FastAPI
from fastapi import File
from fastapi import HTTPException
from fastapi import UploadFile
from neuroflow_contracts import DocumentStatusResponse
from neuroflow_contracts import UploadAcceptedResponse

from .config import get_settings
from .observability import build_telemetry
from .observability import configure_observability
from .observability import instrument_fastapi
from .rag_client import RagServiceClient
from .repository import DocumentRepository
from .service import IngestionService
from .storage import LocalFileStorage


def create_app() -> FastAPI:
    settings = get_settings()
    configure_observability(settings.service_name)
    repository = DocumentRepository(settings.sqlite_path)
    storage = LocalFileStorage(
        upload_root=settings.upload_dir,
        max_upload_size_mb=settings.max_upload_size_mb,
    )
    rag_client = RagServiceClient(
        base_url=settings.rag_service_url,
        timeout_seconds=settings.rag_timeout_seconds,
    )
    telemetry = build_telemetry(settings.service_name)
    service = IngestionService(
        settings=settings,
        repository=repository,
        storage=storage,
        rag_client=rag_client,
        telemetry=telemetry,
    )

    app = FastAPI(
        title="NeuroFlow Ingestion Service",
        version="0.1.0",
        description="Document ingestion and chunking service for the NeuroFlow RAG pipeline.",
    )
    instrument_fastapi(app)

    @app.on_event("startup")
    def startup() -> None:
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        storage.ensure_ready()
        repository.initialize()

    @app.get("/healthz")
    def healthz():
        return {
            "status": "ok",
            "service": settings.service_name,
            "rag_service_url": settings.rag_service_url,
        }

    @app.post(
        "/v1/tenants/{tenant_id}/documents/upload",
        response_model=UploadAcceptedResponse,
        status_code=202,
    )
    async def upload_document(
        tenant_id: str,
        background_tasks: BackgroundTasks,
        file: UploadFile = File(...),
    ):
        if not file.filename:
            raise HTTPException(status_code=400, detail="Missing file name")
        content = await file.read()
        try:
            response = service.register_upload(
                tenant_id=tenant_id,
                file_name=file.filename,
                content_type=file.content_type or "application/octet-stream",
                content=content,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        background_tasks.add_task(service.process_document, response.document_id)
        return response

    @app.get(
        "/v1/tenants/{tenant_id}/documents/{document_id}",
        response_model=DocumentStatusResponse,
    )
    def get_document_status(tenant_id: str, document_id: str):
        response = service.get_document_status(tenant_id, document_id)
        if response is None:
            raise HTTPException(status_code=404, detail="Document not found")
        return response

    return app


app = create_app()
