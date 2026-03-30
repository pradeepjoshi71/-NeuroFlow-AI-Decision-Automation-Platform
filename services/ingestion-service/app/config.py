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
    upload_dir: Path
    rag_service_url: str
    rag_timeout_seconds: float
    chunk_size: int
    chunk_overlap: int
    max_upload_size_mb: int


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    service_root = Path(__file__).resolve().parents[1]
    data_dir = Path(
        os.getenv(
            "NEUROFLOW_INGESTION_DATA_DIR",
            str(service_root / "data"),
        )
    ).resolve()
    return Settings(
        service_name="neuroflow-ingestion-service",
        host=os.getenv("NEUROFLOW_INGESTION_HOST", "0.0.0.0"),
        port=int(os.getenv("NEUROFLOW_INGESTION_PORT", "8081")),
        data_dir=data_dir,
        sqlite_path=data_dir / "ingestion.sqlite3",
        upload_dir=data_dir / "uploads",
        rag_service_url=os.getenv("NEUROFLOW_RAG_SERVICE_URL", "http://localhost:8082"),
        rag_timeout_seconds=float(os.getenv("NEUROFLOW_RAG_TIMEOUT_SECONDS", "60")),
        chunk_size=int(os.getenv("NEUROFLOW_CHUNK_SIZE", "1200")),
        chunk_overlap=int(os.getenv("NEUROFLOW_CHUNK_OVERLAP", "200")),
        max_upload_size_mb=int(os.getenv("NEUROFLOW_MAX_UPLOAD_SIZE_MB", "25")),
    )
