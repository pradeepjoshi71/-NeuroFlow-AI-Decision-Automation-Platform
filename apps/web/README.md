# NeuroFlow Web App

Tenant-facing product UI for the NeuroFlow platform.

## Features

- authentication and session management
- organization switcher and creation
- document upload + RAG query assistant
- workflow designer, triggering, and run history
- usage analytics dashboard
- AI agent workflow templates (including compensation-capable rollback template)

## Local Run

From repository root:

```bash
npm install
npm run dev:web
```

By default the UI points to `http://localhost:8080` (API gateway).
Override using `VITE_NEUROFLOW_API_URL`.
