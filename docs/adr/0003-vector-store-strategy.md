# ADR 0003: Vector Store Strategy (Pinecone + FAISS)

## Status
Accepted

## Context
NeuroFlow needs local development simplicity and production-grade vector scalability.

## Decision
- Production: Pinecone as managed vector database
- Local/dev: FAISS for rapid offline testing

## Consequences
- Clear environment-specific behavior
- Requires abstraction layer in RAG service to avoid vendor lock-in
