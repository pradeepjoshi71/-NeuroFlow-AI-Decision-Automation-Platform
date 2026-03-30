import re
from dataclasses import asdict
from dataclasses import dataclass
from textwrap import shorten
from typing import Dict
from typing import List
from typing import Tuple

from langchain_core.messages import HumanMessage
from langchain_core.messages import SystemMessage
from langchain_openai import ChatOpenAI

from .config import Settings
from .vector_store import SearchHit


@dataclass
class ModelRoute:
    provider: str
    model: str
    reason: str


class ModelRouter:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def route(self, question: str) -> ModelRoute:
        mode = self.settings.llm_routing_mode
        if mode == "openai":
            return self._openai_or_fallback("forced-openai")
        if mode in {"oss", "open-source"}:
            return self._oss_or_fallback("forced-oss")
        if mode == "local":
            return ModelRoute(
                provider="local",
                model="local-grounded-fallback",
                reason="forced-local",
            )
        return self._auto_route(question)

    def _auto_route(self, question: str) -> ModelRoute:
        complexity = self._complexity_score(question)
        if self._has_openai() and complexity >= self.settings.llm_complexity_threshold:
            return ModelRoute(
                provider="openai",
                model=self.settings.openai_chat_model,
                reason="high-complexity-question",
            )
        if self._has_oss():
            return ModelRoute(
                provider="oss",
                model=self.settings.oss_llm_model,
                reason="open-source-default",
            )
        if self._has_openai():
            return ModelRoute(
                provider="openai",
                model=self.settings.openai_chat_model,
                reason="openai-available",
            )
        return ModelRoute(
            provider="local",
            model="local-grounded-fallback",
            reason="no-remote-model-configured",
        )

    def _openai_or_fallback(self, reason: str) -> ModelRoute:
        if self._has_openai():
            return ModelRoute(
                provider="openai",
                model=self.settings.openai_chat_model,
                reason=reason,
            )
        return ModelRoute(
            provider="local",
            model="local-grounded-fallback",
            reason="openai-not-configured",
        )

    def _oss_or_fallback(self, reason: str) -> ModelRoute:
        if self._has_oss():
            return ModelRoute(
                provider="oss",
                model=self.settings.oss_llm_model,
                reason=reason,
            )
        return ModelRoute(
            provider="local",
            model="local-grounded-fallback",
            reason="oss-not-configured",
        )

    def _has_openai(self) -> bool:
        return bool(self.settings.openai_api_key)

    def _has_oss(self) -> bool:
        return bool(self.settings.oss_llm_base_url and self.settings.oss_llm_model)

    @staticmethod
    def _complexity_score(question: str) -> int:
        tokens = re.findall(r"[A-Za-z0-9_]+", question.lower())
        cues = {"compare", "analyze", "root", "cause", "tradeoff", "timeline", "risk"}
        cue_hits = sum(1 for token in tokens if token in cues)
        return len(tokens) + (cue_hits * 4)


class AnswerGenerator:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.router = ModelRouter(settings)
        self._openai_llm = None
        self._oss_llm = None

    def generate_answer(
        self,
        question: str,
        hits: List[SearchHit],
        include_debug: bool,
    ) -> Tuple[str, str, Dict]:
        debug = {}
        if include_debug:
            debug = {"chunk_ids": [hit.chunk_id for hit in hits]}

        if not hits:
            return (
                "I could not find relevant indexed context for that question.",
                "local-grounded-fallback",
                debug,
            )

        route = self.router.route(question)
        if include_debug:
            debug["model_route"] = asdict(route)

        if route.provider in {"openai", "oss"}:
            llm = self._get_llm(route.provider)
            if llm is not None:
                context_blocks = self._context_blocks(hits)
                messages = [
                    SystemMessage(
                        content=(
                            "You are NeuroFlow's retrieval assistant. "
                            "Answer only from the provided context. "
                            "If the context is insufficient, say so clearly. "
                            "Cite supporting chunks inline using their chunk IDs."
                        )
                    ),
                    HumanMessage(
                        content="Question:\n{question}\n\nContext:\n{context}".format(
                            question=question,
                            context="\n\n".join(context_blocks),
                        )
                    ),
                ]
                try:
                    response = llm.invoke(messages)
                    return str(response.content), "{provider}:{model}".format(
                        provider=route.provider,
                        model=route.model,
                    ), debug
                except Exception as exc:
                    if include_debug:
                        debug["model_error"] = str(exc)

        fallback_lines = []
        for hit in hits[:3]:
            fallback_lines.append(
                "[{chunk_id}] {snippet}".format(
                    chunk_id=hit.chunk_id,
                    snippet=shorten(
                        hit.text.replace("\n", " "),
                        width=220,
                        placeholder="...",
                    ),
                )
            )
        answer = (
            "No remote LLM response was available, so this local fallback returns the most relevant "
            "grounded context:\n\n{lines}".format(lines="\n".join(fallback_lines))
        )
        return answer, "local-grounded-fallback", debug

    @staticmethod
    def _context_blocks(hits: List[SearchHit]) -> List[str]:
        blocks = []
        for hit in hits:
            blocks.append(
                "[{chunk_id}] file={file_name} source={source}\n{text}".format(
                    chunk_id=hit.chunk_id,
                    file_name=hit.metadata.get("file_name", "unknown"),
                    source=hit.retrieval_source,
                    text=hit.text,
                )
            )
        return blocks

    def _get_llm(self, provider: str):
        if provider == "openai":
            if not self.settings.openai_api_key:
                return None
            if self._openai_llm is None:
                self._openai_llm = ChatOpenAI(
                    api_key=self.settings.openai_api_key,
                    model=self.settings.openai_chat_model,
                    temperature=0,
                )
            return self._openai_llm

        if provider == "oss":
            if not self.settings.oss_llm_base_url or not self.settings.oss_llm_model:
                return None
            if self._oss_llm is None:
                self._oss_llm = ChatOpenAI(
                    api_key=self.settings.oss_llm_api_key or "not-required",
                    base_url=self.settings.oss_llm_base_url,
                    model=self.settings.oss_llm_model,
                    temperature=0,
                )
            return self._oss_llm
        return None
