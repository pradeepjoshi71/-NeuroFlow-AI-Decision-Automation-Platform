from typing import List

from langchain_text_splitters import RecursiveCharacterTextSplitter
from neuroflow_contracts import ChunkPayload

from .extractors import ExtractedSection


def build_chunks(
    document_id: str,
    file_name: str,
    sections: List[ExtractedSection],
    chunk_size: int,
    chunk_overlap: int,
) -> List[ChunkPayload]:
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        separators=["\n\n", "\n", " ", ""],
    )
    chunk_payloads = []
    for section_index, section in enumerate(sections):
        documents = splitter.create_documents(
            texts=[section.text],
            metadatas=[section.metadata],
        )
        for chunk_index, document in enumerate(documents):
            metadata = dict(document.metadata)
            metadata.update(
                {
                    "document_id": document_id,
                    "file_name": file_name,
                    "section_index": section_index,
                    "chunk_index": chunk_index,
                }
            )
            chunk_payloads.append(
                ChunkPayload(
                    chunk_id="{document_id}:{section_index}:{chunk_index}".format(
                        document_id=document_id,
                        section_index=section_index,
                        chunk_index=chunk_index,
                    ),
                    text=document.page_content,
                    metadata=metadata,
                )
            )
    return chunk_payloads
