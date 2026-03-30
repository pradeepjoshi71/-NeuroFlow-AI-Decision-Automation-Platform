import hashlib
import math
import re
from typing import List

from langchain_core.embeddings import Embeddings
from langchain_openai import OpenAIEmbeddings

from .config import Settings

try:
    from sentence_transformers import SentenceTransformer
except ImportError:  # pragma: no cover
    SentenceTransformer = None


class DeterministicEmbeddings(Embeddings):
    def __init__(self, dimension: int = 256) -> None:
        self.dimension = dimension

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        return [self._embed_text(text) for text in texts]

    def embed_query(self, text: str) -> List[float]:
        return self._embed_text(text)

    def _embed_text(self, text: str) -> List[float]:
        vector = [0.0] * self.dimension
        tokens = re.findall(r"[A-Za-z0-9_]+", text.lower())
        for token in tokens:
            digest = hashlib.sha256(token.encode("utf-8")).digest()
            for index in range(0, len(digest), 4):
                segment = digest[index : index + 4]
                bucket = int.from_bytes(segment, byteorder="big") % self.dimension
                sign = 1.0 if segment[0] % 2 == 0 else -1.0
                vector[bucket] += sign
        norm = math.sqrt(sum(value * value for value in vector)) or 1.0
        return [value / norm for value in vector]


class EmbeddingFactory:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._provider = None
        self.provider_name = ""
        self.provider_route = ""

    def get(self) -> Embeddings:
        if self._provider is not None:
            return self._provider
        provider = self._select_provider()
        if provider == "openai":
            self.provider_name = "openai:{model}".format(
                model=self.settings.openai_embedding_model
            )
            self.provider_route = "openai"
            self._provider = OpenAIEmbeddings(
                model=self.settings.openai_embedding_model,
                api_key=self.settings.openai_api_key,
            )
            return self._provider
        if provider == "oss":
            self.provider_name = "oss:{model}".format(
                model=self.settings.oss_embedding_model
            )
            self.provider_route = "oss"
            self._provider = SentenceTransformerEmbeddings(
                model_name=self.settings.oss_embedding_model,
                device=self.settings.oss_embedding_device,
            )
            return self._provider

        self.provider_name = "deterministic-local"
        self.provider_route = "local"
        self._provider = DeterministicEmbeddings()
        return self._provider

    def _select_provider(self) -> str:
        mode = self.settings.embedding_routing_mode
        if mode == "openai":
            return "openai" if self.settings.openai_api_key else "local"
        if mode in {"oss", "open-source"}:
            if SentenceTransformer is not None:
                return "oss"
            return "local"
        if mode in {"local", "deterministic"}:
            return "local"

        if self.settings.openai_api_key:
            return "openai"
        if SentenceTransformer is not None:
            return "oss"
        return "local"


class SentenceTransformerEmbeddings(Embeddings):
    def __init__(self, model_name: str, device: str = "cpu") -> None:
        if SentenceTransformer is None:  # pragma: no cover
            raise RuntimeError(
                "sentence-transformers is not installed. "
                "Install optional dependencies to enable OSS embeddings."
            )
        self.model = SentenceTransformer(model_name, device=device)

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        vectors = self.model.encode(texts, normalize_embeddings=True)
        return [vector.tolist() for vector in vectors]

    def embed_query(self, text: str) -> List[float]:
        vector = self.model.encode([text], normalize_embeddings=True)[0]
        return vector.tolist()
