from dataclasses import replace
from typing import Dict
from typing import List

from .config import Settings
from .repository import KeywordChunkHit
from .vector_store import SearchHit


class HybridRetriever:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def merge(
        self,
        vector_hits: List[SearchHit],
        keyword_hits: List[KeywordChunkHit],
        top_k: int,
    ) -> List[SearchHit]:
        mode = self.settings.retrieval_mode
        if mode == "dense":
            return self._vector_only(vector_hits, top_k)
        if mode == "keyword":
            return self._keyword_only(keyword_hits, top_k)
        return self._hybrid_fusion(vector_hits, keyword_hits, top_k)

    @staticmethod
    def _vector_only(vector_hits: List[SearchHit], top_k: int) -> List[SearchHit]:
        return sorted(vector_hits, key=lambda hit: hit.score, reverse=True)[:top_k]

    @staticmethod
    def _keyword_only(
        keyword_hits: List[KeywordChunkHit],
        top_k: int,
    ) -> List[SearchHit]:
        ordered = sorted(keyword_hits, key=lambda hit: hit.score, reverse=True)[:top_k]
        return [
            SearchHit(
                document_id=hit.document_id,
                chunk_id=hit.chunk_id,
                score=hit.score,
                text=hit.text,
                metadata=hit.metadata,
                signals={"keyword": hit.score},
                retrieval_source="keyword",
            )
            for hit in ordered
        ]

    def _hybrid_fusion(
        self,
        vector_hits: List[SearchHit],
        keyword_hits: List[KeywordChunkHit],
        top_k: int,
    ) -> List[SearchHit]:
        merged: Dict[str, SearchHit] = {}
        rrf_scores: Dict[str, float] = {}
        rank_constant = max(1, self.settings.hybrid_rrf_k)

        sorted_vector_hits = sorted(vector_hits, key=lambda hit: hit.score, reverse=True)
        for rank, hit in enumerate(sorted_vector_hits, start=1):
            key = self._hit_key(hit.document_id, hit.chunk_id)
            rrf_scores[key] = rrf_scores.get(key, 0.0) + (
                self.settings.hybrid_vector_weight / (rank + rank_constant)
            )
            existing = merged.get(key)
            if existing is None:
                merged[key] = replace(hit)
            merged[key].signals["vector"] = max(
                merged[key].signals.get("vector", 0.0), hit.score
            )
            merged[key].retrieval_source = self._add_source(
                merged[key].retrieval_source,
                "vector",
            )

        sorted_keyword_hits = sorted(
            keyword_hits,
            key=lambda hit: hit.score,
            reverse=True,
        )
        for rank, keyword_hit in enumerate(sorted_keyword_hits, start=1):
            key = self._hit_key(keyword_hit.document_id, keyword_hit.chunk_id)
            rrf_scores[key] = rrf_scores.get(key, 0.0) + (
                self.settings.hybrid_keyword_weight / (rank + rank_constant)
            )
            existing = merged.get(key)
            if existing is None:
                merged[key] = SearchHit(
                    document_id=keyword_hit.document_id,
                    chunk_id=keyword_hit.chunk_id,
                    score=keyword_hit.score,
                    text=keyword_hit.text,
                    metadata=keyword_hit.metadata,
                    signals={"keyword": keyword_hit.score},
                    retrieval_source="keyword",
                )
            else:
                existing.signals["keyword"] = max(
                    existing.signals.get("keyword", 0.0),
                    keyword_hit.score,
                )
                existing.retrieval_source = self._add_source(
                    existing.retrieval_source,
                    "keyword",
                )

        for key, hit in merged.items():
            semantic_bonus = 0.15 * hit.signals.get("vector", 0.0)
            lexical_bonus = 0.10 * hit.signals.get("keyword", 0.0)
            fused = rrf_scores.get(key, 0.0) + semantic_bonus + lexical_bonus
            hit.signals["hybrid"] = fused
            hit.score = fused

        return sorted(merged.values(), key=lambda hit: hit.score, reverse=True)[:top_k]

    @staticmethod
    def _hit_key(document_id: str, chunk_id: str) -> str:
        return "{document_id}::{chunk_id}".format(
            document_id=document_id,
            chunk_id=chunk_id,
        )

    @staticmethod
    def _add_source(existing: str, source: str) -> str:
        if not existing:
            return source
        parts = set(existing.split("+"))
        parts.add(source)
        return "+".join(sorted(parts))
