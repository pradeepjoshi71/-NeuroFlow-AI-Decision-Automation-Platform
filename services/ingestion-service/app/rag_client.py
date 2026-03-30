from typing import Dict

import httpx
from neuroflow_contracts import IndexDocumentRequest


def _dump_model(model: object) -> Dict:
    if hasattr(model, "model_dump"):
        return model.model_dump()
    return model.dict()


class RagServiceClient:
    def __init__(self, base_url: str, timeout_seconds: float) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds

    def index_document(self, request: IndexDocumentRequest) -> Dict:
        response = httpx.post(
            "{base_url}/v1/internal/index".format(base_url=self.base_url),
            json=_dump_model(request),
            timeout=self.timeout_seconds,
        )
        response.raise_for_status()
        return response.json()
