# NeuroFlow STEP 5: Frontend UI

STEP 5 delivers the tenant-facing web application for NeuroFlow.

## Implemented App

- `apps/web/`: React + TypeScript SPA powered by Vite
- responsive layout for desktop and mobile
- typed API client aligned to gateway contracts
- local session persistence for token, active organization, and active workspace tab

## Implemented Product Surfaces

### Identity and SaaS Context

- user registration and login
- session restore and sign-out
- organization listing and creation
- API key issuance panel for owner/admin roles

### AI Assistant (RAG)

- document upload with multipart request to the gateway
- document indexing status polling
- grounded query execution with `top_k`, filters, and debug toggle
- answer rendering with citations and query metadata

### Workflow Engine UI

- workflow creation with trigger, conditions, actions, and retry policy
- workflow status toggle (`active` / `paused`)
- manual trigger execution
- workflow run history viewer

### Analytics UI

- usage summary retrieval by date range
- totals cards (requests and units)
- operation-level service breakdown bars

### AI Agent Templates

- one-click installation of workflow-based autonomous agent templates:
  - support concierge
  - fraud sentinel
  - compensation guardian (rollback-capable template)
  - upload briefing agent
- templates are persisted as standard workflows so operations stay auditable

## Frontend Architecture

- `src/lib/api.ts`: typed gateway SDK wrapper
- `src/components/*`: domain-specific product modules
- `src/hooks/usePersistentState.ts`: localStorage-backed state hook
- `src/types/domain.ts`: API domain contracts for frontend consumption
- `src/styles.css`: visual system (typography, spacing, cards, motion, responsive rules)

## Monorepo Integration

Updated root workspace and scripts:

- added workspace: `apps/web`
- added scripts:
  - `npm run dev:web`
  - `npm run build:web`

## Local Run

Install dependencies once from repo root:

```bash
npm install
```

Run backend services from previous steps, then launch web UI:

```bash
npm run dev:web
```

Default API base URL: `http://localhost:8080` (configurable in UI or via `VITE_NEUROFLOW_API_URL`).

## Verification

- `npm install`
- `npm run build:web`

## Current Tradeoffs

- UI state management uses React local state + localStorage; no centralized client cache yet
- no dedicated frontend auth refresh token flow (JWT session is re-established by login)
- charts are lightweight CSS visuals; a dedicated charting library can be added later for richer analytics
