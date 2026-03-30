import re
from dataclasses import replace
from textwrap import shorten
from typing import List

from .config import Settings
from .vector_store import SearchHit


class ContextCompressor:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def compress(self, question: str, hits: List[SearchHit]) -> List[SearchHit]:
        if self.settings.context_compression_mode == "none":
            return hits
        compressed_hits = []
        for hit in hits:
            compressed_text = self._extractive_compress(
                question=question,
                text=hit.text,
                max_chars=self.settings.context_compression_max_chars,
                max_sentences=self.settings.context_compression_max_sentences,
            )
            updated = replace(hit)
            updated.text = compressed_text
            updated.metadata = dict(hit.metadata)
            updated.metadata["compression"] = {
                "mode": "extractive",
                "original_chars": len(hit.text),
                "compressed_chars": len(compressed_text),
            }
            compressed_hits.append(updated)
        return compressed_hits

    def _extractive_compress(
        self,
        question: str,
        text: str,
        max_chars: int,
        max_sentences: int,
    ) -> str:
        if len(text) <= max_chars:
            return text
        sentences = re.split(r"(?<=[.!?])\s+", text.strip())
        if len(sentences) <= 1:
            return shorten(text, width=max_chars, placeholder="...")

        question_terms = set(self._tokenize(question))
        scored_sentences = []
        for index, sentence in enumerate(sentences):
            terms = set(self._tokenize(sentence))
            overlap = len(question_terms.intersection(terms))
            density = overlap / max(len(terms), 1)
            scored_sentences.append((overlap + density, index, sentence))
        scored_sentences.sort(key=lambda item: item[0], reverse=True)

        selected = sorted(
            scored_sentences[: max(1, max_sentences)],
            key=lambda item: item[1],
        )
        combined = " ".join(sentence for _, _, sentence in selected).strip()
        return shorten(combined, width=max_chars, placeholder="...")

    @staticmethod
    def _tokenize(text: str) -> List[str]:
        return re.findall(r"[A-Za-z0-9_]+", (text or "").lower())
