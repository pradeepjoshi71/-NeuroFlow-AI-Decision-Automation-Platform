import re
from dataclasses import replace
from typing import List

from .config import Settings
from .vector_store import SearchHit

try:
    from sentence_transformers import CrossEncoder
except ImportError:  # pragma: no cover
    CrossEncoder = None


class Reranker:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._cross_encoder = None

    def rerank(self, question: str, hits: List[SearchHit], top_k: int) -> List[SearchHit]:
        if not hits:
            return []
        strategy = self.settings.reranker_strategy
        if strategy == "none":
            return hits[:top_k]
        if strategy in {"cross-encoder", "cross_encoder"}:
            reranked = self._cross_encoder_rerank(question, hits)
            if reranked:
                return reranked[:top_k]
        return self._heuristic_rerank(question, hits)[:top_k]

    def _cross_encoder_rerank(
        self,
        question: str,
        hits: List[SearchHit],
    ) -> List[SearchHit]:
        if CrossEncoder is None:
            return []
        try:
            model = self._get_cross_encoder()
            pairs = [[question, hit.text] for hit in hits]
            scores = model.predict(pairs)
        except Exception:
            return []

        reranked = []
        for hit, raw_score in zip(hits, scores):
            normalized = float(raw_score)
            updated = replace(hit)
            updated.score = normalized
            updated.signals["rerank"] = normalized
            reranked.append(updated)
        reranked.sort(key=lambda item: item.score, reverse=True)
        return reranked

    def _heuristic_rerank(self, question: str, hits: List[SearchHit]) -> List[SearchHit]:
        question_terms = set(self._tokenize(question))
        reranked = []
        for hit in hits:
            text_terms = set(self._tokenize(hit.text))
            overlap = len(question_terms.intersection(text_terms))
            overlap_score = overlap / max(len(question_terms), 1)
            compactness = min(len(hit.text), 1800) / 1800.0
            heuristic = (0.55 * hit.score) + (0.35 * overlap_score) + (0.10 * compactness)
            updated = replace(hit)
            updated.score = heuristic
            updated.signals["rerank"] = heuristic
            reranked.append(updated)
        reranked.sort(key=lambda item: item.score, reverse=True)
        return reranked

    def _get_cross_encoder(self):
        if self._cross_encoder is None:
            self._cross_encoder = CrossEncoder(self.settings.reranker_model)
        return self._cross_encoder

    @staticmethod
    def _tokenize(text: str) -> List[str]:
        return re.findall(r"[A-Za-z0-9_]+", (text or "").lower())
