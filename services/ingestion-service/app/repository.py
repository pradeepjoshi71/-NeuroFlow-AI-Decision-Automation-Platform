import sqlite3
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Optional


def _utcnow() -> str:
    return datetime.utcnow().isoformat(timespec="seconds") + "Z"


@dataclass
class StoredDocument:
    document_id: str
    tenant_id: str
    file_name: str
    content_type: str
    source_uri: str
    status: str
    chunk_count: int
    error_message: Optional[str]
    created_at: str
    updated_at: str


class DocumentRepository:
    def __init__(self, sqlite_path: Path) -> None:
        self.sqlite_path = sqlite_path

    def initialize(self) -> None:
        self.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS documents (
                    document_id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    file_name TEXT NOT NULL,
                    content_type TEXT NOT NULL,
                    source_uri TEXT NOT NULL,
                    status TEXT NOT NULL,
                    chunk_count INTEGER NOT NULL DEFAULT 0,
                    error_message TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            connection.commit()

    def create_document(
        self,
        document_id: str,
        tenant_id: str,
        file_name: str,
        content_type: str,
        source_uri: str,
    ) -> StoredDocument:
        timestamp = _utcnow()
        with self._connect() as connection:
            connection.execute(
                """
                INSERT INTO documents (
                    document_id, tenant_id, file_name, content_type,
                    source_uri, status, chunk_count, error_message,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    document_id,
                    tenant_id,
                    file_name,
                    content_type,
                    source_uri,
                    "uploaded",
                    0,
                    None,
                    timestamp,
                    timestamp,
                ),
            )
            connection.commit()
        return self.get_document(document_id)

    def update_status(
        self,
        document_id: str,
        status: str,
        chunk_count: int = 0,
        error_message: Optional[str] = None,
    ) -> None:
        with self._connect() as connection:
            connection.execute(
                """
                UPDATE documents
                SET status = ?, chunk_count = ?, error_message = ?, updated_at = ?
                WHERE document_id = ?
                """,
                (status, chunk_count, error_message, _utcnow(), document_id),
            )
            connection.commit()

    def get_document(self, document_id: str) -> Optional[StoredDocument]:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM documents WHERE document_id = ?",
                (document_id,),
            ).fetchone()
        if row is None:
            return None
        return self._row_to_document(row)

    def get_document_for_tenant(
        self,
        tenant_id: str,
        document_id: str,
    ) -> Optional[StoredDocument]:
        document = self.get_document(document_id)
        if document is None or document.tenant_id != tenant_id:
            return None
        return document

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.sqlite_path)
        connection.row_factory = sqlite3.Row
        return connection

    @staticmethod
    def _row_to_document(row: sqlite3.Row) -> StoredDocument:
        return StoredDocument(
            document_id=row["document_id"],
            tenant_id=row["tenant_id"],
            file_name=row["file_name"],
            content_type=row["content_type"],
            source_uri=row["source_uri"],
            status=row["status"],
            chunk_count=row["chunk_count"],
            error_message=row["error_message"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )
