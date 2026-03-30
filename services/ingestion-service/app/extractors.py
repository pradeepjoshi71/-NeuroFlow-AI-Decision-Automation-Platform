import csv
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable
from typing import List

from pypdf import PdfReader


@dataclass
class ExtractedSection:
    text: str
    metadata: dict


def extract_sections(file_path: Path, content_type: str) -> List[ExtractedSection]:
    suffix = file_path.suffix.lower()
    if suffix == ".pdf" or content_type == "application/pdf":
        return _extract_pdf(file_path)
    if suffix == ".csv" or content_type in ("text/csv", "application/csv"):
        return _extract_csv(file_path)
    if suffix == ".json" or content_type == "application/json":
        return _extract_json(file_path)
    return _extract_text(file_path)


def _extract_pdf(file_path: Path) -> List[ExtractedSection]:
    reader = PdfReader(str(file_path))
    sections = []
    for index, page in enumerate(reader.pages):
        text = (page.extract_text() or "").strip()
        if text:
            sections.append(
                ExtractedSection(
                    text=text,
                    metadata={"page_number": index + 1, "source_type": "pdf"},
                )
            )
    return sections


def _extract_csv(file_path: Path) -> List[ExtractedSection]:
    sections = []
    with file_path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        for index, row in enumerate(reader):
            payload = ", ".join(
                "{key}={value}".format(key=key, value=value)
                for key, value in row.items()
            )
            if payload.strip():
                sections.append(
                    ExtractedSection(
                        text="Row {index}: {payload}".format(
                            index=index + 1,
                            payload=payload,
                        ),
                        metadata={"row_number": index + 1, "source_type": "csv"},
                    )
                )
    return sections


def _extract_json(file_path: Path) -> List[ExtractedSection]:
    data = json.loads(file_path.read_text(encoding="utf-8"))
    if isinstance(data, list):
        return [
            ExtractedSection(
                text=json.dumps(item, ensure_ascii=True, sort_keys=True),
                metadata={"record_number": index + 1, "source_type": "json"},
            )
            for index, item in enumerate(data)
        ]
    return [
        ExtractedSection(
            text=json.dumps(data, ensure_ascii=True, sort_keys=True, indent=2),
            metadata={"source_type": "json"},
        )
    ]


def _extract_text(file_path: Path) -> List[ExtractedSection]:
    raw_text = file_path.read_text(encoding="utf-8", errors="ignore")
    lines = [line.rstrip() for line in raw_text.splitlines()]
    sections = []
    for index, batch in enumerate(_batched(lines, 200)):
        content = "\n".join(line for line in batch if line.strip()).strip()
        if content:
            sections.append(
                ExtractedSection(
                    text=content,
                    metadata={
                        "line_start": (index * 200) + 1,
                        "line_end": (index * 200) + len(batch),
                        "source_type": "text",
                    },
                )
            )
    if sections:
        return sections
    return [ExtractedSection(text=raw_text, metadata={"source_type": "text"})]


def _batched(items: List[str], batch_size: int) -> Iterable[List[str]]:
    for index in range(0, len(items), batch_size):
        yield items[index : index + batch_size]
