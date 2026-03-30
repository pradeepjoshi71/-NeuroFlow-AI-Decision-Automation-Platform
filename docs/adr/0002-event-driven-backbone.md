# ADR 0002: Event-Driven Backbone with Kafka

## Status
Accepted

## Context
Ingestion, workflows, agents, and metering are asynchronous, bursty, and cross-service.

## Decision
Use Kafka as the central event bus with versioned contracts and idempotent consumers.

## Consequences
- Better decoupling and scalability for async tasks
- Extra operational overhead versus queue-only setup
- Enables replay and robust auditability for domain events
