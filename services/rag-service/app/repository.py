import sqlite3
import json
import math
import re
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any
from typing import Dict
from typing import List
from typing import Optional

from neuroflow_contracts import ChunkPayload


def _utcnow() -> str:
    return datetime.utcnow().isoformat(timespec="seconds") + "Z"


@dataclass
class IndexedDocumentRecord:
    document_id: str
    tenant_id: str
    file_name: str
    content_type: str
    source_uri: str
    chunk_count: int
    vector_backend: str
    embedding_provider: str
    created_at: str
    updated_at: str


@dataclass
class KeywordChunkHit:
    document_id: str
    chunk_id: str
    score: float
    text: str
    metadata: Dict[str, Any]


class RagRepository:
    def __init__(self, sqlite_path: Path) -> None:
        self.sqlite_path = sqlite_path

    def initialize(self) -> None:
        self.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS indexed_documents (
                    document_id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    file_name TEXT NOT NULL,
                    content_type TEXT NOT NULL,
                    source_uri TEXT NOT NULL,
                    chunk_count INTEGER NOT NULL,
                    vector_backend TEXT NOT NULL,
                    embedding_provider TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS query_history (
                    query_id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    question TEXT NOT NULL,
                    answer TEXT NOT NULL,
                    citation_count INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS indexed_chunks (
                    chunk_id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    document_id TEXT NOT NULL,
                    text TEXT NOT NULL,
                    metadata_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_indexed_chunks_tenant
                ON indexed_chunks (tenant_id)
                """
            )
            connection.commit()

    def upsert_document(
        self,
        document_id: str,
        tenant_id: str,
        file_name: str,
        content_type: str,
        source_uri: str,
        chunk_count: int,
        vector_backend: str,
        embedding_provider: str,
    ) -> None:
        created_at = _utcnow()
        updated_at = created_at
        with self._connect() as connection:
            connection.execute(
                """
                INSERT INTO indexed_documents (
                    document_id, tenant_id, file_name, content_type, source_uri,
                    chunk_count, vector_backend, embedding_provider, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(document_id) DO UPDATE SET
                    tenant_id = excluded.tenant_id,
                    file_name = excluded.file_name,
                    content_type = excluded.content_type,
                    source_uri = excluded.source_uri,
                    chunk_count = excluded.chunk_count,
                    vector_backend = excluded.vector_backend,
                    embedding_provider = excluded.embedding_provider,
                    updated_at = excluded.updated_at
                """,
                (
                    document_id,
                    tenant_id,
                    file_name,
                    content_type,
                    source_uri,
                    chunk_count,
                    vector_backend,
                    embedding_provider,
                    created_at,
                    updated_at,
                ),
            )
            connection.commit()

    def get_document(
        self,
        tenant_id: str,
        document_id: str,
    ) -> Optional[IndexedDocumentRecord]:
        with self._connect() as connection:
            row = connection.execute(
                """
                SELECT * FROM indexed_documents
                WHERE tenant_id = ? AND document_id = ?
                """,
                (tenant_id, document_id),
            ).fetchone()
        if row is None:
            return None
        return IndexedDocumentRecord(
            document_id=row["document_id"],
            tenant_id=row["tenant_id"],
            file_name=row["file_name"],
            content_type=row["content_type"],
            source_uri=row["source_uri"],
            chunk_count=row["chunk_count"],
            vector_backend=row["vector_backend"],
            embedding_provider=row["embedding_provider"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def upsert_chunks(
        self,
        tenant_id: str,
        document_id: str,
        chunks: List[ChunkPayload],
    ) -> None:
        updated_at = _utcnow()
        with self._connect() as connection:
            for chunk in chunks:
                connection.execute(
                    """
                    INSERT INTO indexed_chunks (
                        chunk_id,
                        tenant_id,
                        document_id,
                        text,
                        metadata_json,
                        created_at,
                        updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(chunk_id) DO UPDATE SET
                        tenant_id = excluded.tenant_id,
                        document_id = excluded.document_id,
                        text = excluded.text,
                        metadata_json = excluded.metadata_json,
                        updated_at = excluded.updated_at
                    """,
                    (
                        chunk.chunk_id,
                        tenant_id,
                        document_id,
                        chunk.text,
                        json.dumps(chunk.metadata or {}),
                        updated_at,
                        updated_at,
                    ),
                )
            connection.commit()

    def keyword_search_chunks(
        self,
        tenant_id: str,
        query: str,
        top_k: int,
        filters: Optional[Dict[str, Any]] = None,
    ) -> List[KeywordChunkHit]:
        filters = filters or {}
        query_terms = self._tokenize(query)
        if not query_terms:
            return []

        with self._connect() as connection:
            rows = connection.execute(
                """
                SELECT chunk_id, document_id, text, metadata_json
                FROM indexed_chunks
                WHERE tenant_id = ?
                """,
                (tenant_id,),
            ).fetchall()

        if not rows:
            return []

        docs = []
        for row in rows:
            metadata = self._safe_json_loads(row["metadata_json"])
            if not self._matches_filters(metadata, filters):
                continue
            tokens = self._tokenize(row["text"])
            if not tokens:
                continue
            docs.append(
                {
                    "chunk_id": row["chunk_id"],
                    "document_id": row["document_id"],
                    "text": row["text"],
                    "metadata": metadata,
                    "tokens": tokens,
                    "term_freq": Counter(tokens),
                }
            )

        if not docs:
            return []

        avg_doc_len = sum(len(doc["tokens"]) for doc in docs) / len(docs)
        doc_freq = {
            term: sum(1 for doc in docs if term in doc["term_freq"])
            for term in query_terms
        }
        hit_candidates = []
        k1 = 1.5
        b = 0.75

        for doc in docs:
            doc_len = len(doc["tokens"])
            bm25 = 0.0
            for term in query_terms:
                tf = doc["term_freq"].get(term, 0)
                if tf == 0:
                    continue
                df = max(doc_freq.get(term, 0), 1)
                idf = math.log(1 + ((len(docs) - df + 0.5) / (df + 0.5)))
                denominator = tf + k1 * (1 - b + b * (doc_len / max(avg_doc_len, 1)))
                bm25 += idf * ((tf * (k1 + 1)) / denominator)
            if bm25 <= 0:
                continue
            hit_candidates.append(
                KeywordChunkHit(
                    document_id=str(doc["document_id"]),
                    chunk_id=str(doc["chunk_id"]),
                    score=float(bm25),
                    text=str(doc["text"]),
                    metadata=dict(doc["metadata"]),
                )
            )

        hit_candidates.sort(key=lambda hit: hit.score, reverse=True)
        return hit_candidates[:top_k]

    def record_query(
        self,
        query_id: str,
        tenant_id: str,
        question: str,
        answer: str,
        citation_count: int,
    ) -> None:
        with self._connect() as connection:
            connection.execute(
                """
                INSERT INTO query_history (
                    query_id, tenant_id, question, answer, citation_count, created_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (query_id, tenant_id, question, answer, citation_count, _utcnow()),
            )
            connection.commit()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.sqlite_path)
        connection.row_factory = sqlite3.Row
        return connection

    @staticmethod
    def _matches_filters(metadata: Dict[str, Any], filters: Dict[str, Any]) -> bool:
        for key, value in filters.items():
            if metadata.get(key) != value:
                return False
        return True

    @staticmethod
    def _tokenize(text: str) -> List[str]:
        return re.findall(r"[A-Za-z0-9_]+", (text or "").lower())

    @staticmethod
    def _safe_json_loads(payload: str) -> Dict[str, Any]:
        try:
            decoded = json.loads(payload or "{}")
            if isinstance(decoded, dict):
                return decoded
        except json.JSONDecodeError:
            pass
        return {}
