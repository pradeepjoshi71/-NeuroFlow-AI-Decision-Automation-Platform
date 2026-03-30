import re
from dataclasses import dataclass
from pathlib import Path
from typing import Tuple
from uuid import uuid4


def _sanitize_filename(file_name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", file_name.strip())
    return cleaned or "upload.bin"


@dataclass
class StoredFile:
    file_name: str
    source_uri: str
    content_type: str
    size_bytes: int


class LocalFileStorage:
    def __init__(self, upload_root: Path, max_upload_size_mb: int) -> None:
        self.upload_root = upload_root
        self.max_upload_size_bytes = max_upload_size_mb * 1024 * 1024

    def ensure_ready(self) -> None:
        self.upload_root.mkdir(parents=True, exist_ok=True)

    def save_upload(
        self,
        tenant_id: str,
        file_name: str,
        content_type: str,
        content: bytes,
    ) -> Tuple[str, StoredFile]:
        if len(content) > self.max_upload_size_bytes:
            raise ValueError(
                "File exceeds upload limit of {size} MB".format(
                    size=self.max_upload_size_bytes // (1024 * 1024)
                )
            )

        safe_name = _sanitize_filename(file_name)
        document_id = str(uuid4())
        tenant_dir = self.upload_root / tenant_id
        tenant_dir.mkdir(parents=True, exist_ok=True)
        file_path = tenant_dir / "{document_id}_{file_name}".format(
            document_id=document_id,
            file_name=safe_name,
        )
        file_path.write_bytes(content)
        stored_file = StoredFile(
            file_name=safe_name,
            source_uri=str(file_path),
            content_type=content_type or "application/octet-stream",
            size_bytes=len(content),
        )
        return document_id, stored_file
