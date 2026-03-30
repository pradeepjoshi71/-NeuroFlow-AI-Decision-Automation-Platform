import { type FormEvent, useEffect, useRef, useState } from "react";

import { formatDurationMs, formatTimestamp } from "../lib/formatters";
import { NeuroflowApiClient } from "../lib/api";
import type {
  DocumentStatusResponse,
  QueryResponse,
  UploadAcceptedResponse,
} from "../types/domain";

type BannerTone = "success" | "error" | "info";

interface AssistantWorkbenchProps {
  api: NeuroflowApiClient;
  organizationId: string;
  onMessage: (tone: BannerTone, message: string) => void;
}

export function AssistantWorkbench(props: AssistantWorkbenchProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploads, setUploads] = useState<UploadAcceptedResponse[]>([]);
  const [documentStatuses, setDocumentStatuses] = useState<Record<string, DocumentStatusResponse>>(
    {},
  );
  const [question, setQuestion] = useState("");
  const [filtersJson, setFiltersJson] = useState("{}");
  const [topK, setTopK] = useState(4);
  const [includeDebug, setIncludeDebug] = useState(false);
  const [queryResult, setQueryResult] = useState<QueryResponse | null>(null);
  const [uploading, setUploading] = useState(false);
  const [querying, setQuerying] = useState(false);
  const pollers = useRef(new Map<string, number>());

  useEffect(
    () => () => {
      for (const timer of pollers.current.values()) {
        window.clearInterval(timer);
      }
      pollers.current.clear();
    },
    [],
  );

  useEffect(() => {
    setUploads([]);
    setDocumentStatuses({});
    setQueryResult(null);
    for (const timer of pollers.current.values()) {
      window.clearInterval(timer);
    }
    pollers.current.clear();
  }, [props.organizationId]);

  async function refreshDocument(documentId: string): Promise<void> {
    if (!props.organizationId) {
      return;
    }
    try {
      const status = await props.api.getDocumentStatus(props.organizationId, documentId);
      setDocumentStatuses((previous) => ({ ...previous, [documentId]: status }));
      if (status.status === "indexed" || status.status === "failed") {
        const timer = pollers.current.get(documentId);
        if (timer) {
          window.clearInterval(timer);
          pollers.current.delete(documentId);
        }
      }
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to fetch document status.",
      );
    }
  }

  function startPolling(documentId: string): void {
    if (pollers.current.has(documentId)) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshDocument(documentId);
    }, 3000);
    pollers.current.set(documentId, timer);
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile || !props.organizationId || uploading) {
      return;
    }
    setUploading(true);
    try {
      const response = await props.api.uploadDocument(props.organizationId, selectedFile);
      setUploads((previous) => [response, ...previous]);
      props.onMessage("success", `Upload accepted for ${response.file_name}.`);
      await refreshDocument(response.document_id);
      startPolling(response.document_id);
      setSelectedFile(null);
      const fileInput = event.currentTarget.querySelector(
        "input[type=file]",
      ) as HTMLInputElement | null;
      if (fileInput) {
        fileInput.value = "";
      }
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to upload document.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function runQuery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!props.organizationId || querying) {
      return;
    }
    setQuerying(true);
    try {
      const filters = JSON.parse(filtersJson) as Record<string, unknown>;
      const response = await props.api.query(props.organizationId, {
        question: question.trim(),
        top_k: topK,
        filters,
        include_debug: includeDebug,
      });
      setQueryResult(response);
      props.onMessage("success", "Grounded query completed.");
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to execute query.",
      );
    } finally {
      setQuerying(false);
    }
  }

  const statusList = Object.values(documentStatuses).sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at),
  );

  if (!props.organizationId) {
    return (
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Assistant</p>
          <h2>Select an organization to continue</h2>
        </header>
      </section>
    );
  }

  return (
    <div className="grid-two">
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Ingestion</p>
          <h2>Upload documents</h2>
        </header>
        <form className="stack-small" onSubmit={upload}>
          <label className="field">
            <span>File (PDF, CSV, TXT, logs)</span>
            <input
              type="file"
              onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
              required
            />
          </label>
          <button className="button primary" disabled={!selectedFile || uploading} type="submit">
            {uploading ? "Uploading..." : "Upload & index"}
          </button>
        </form>
        <div className="top-divider stack-small">
          <p className="muted">Recent document status</p>
          {statusList.length === 0 && <p className="muted small">No documents uploaded yet.</p>}
          {statusList.map((status) => (
            <article className="status-row" key={status.document_id}>
              <div>
                <p className="strong">{status.file_name}</p>
                <p className="muted small">
                  {status.status} | chunks: {status.chunk_count}
                </p>
              </div>
              <div className="status-row-meta">
                <button
                  className="link-button"
                  onClick={() => void refreshDocument(status.document_id)}
                  type="button"
                >
                  refresh
                </button>
                <p className="muted small">{formatTimestamp(status.updated_at)}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="card">
        <header className="card-header">
          <p className="eyebrow">RAG</p>
          <h2>Ask your data</h2>
        </header>
        <form className="stack-small" onSubmit={runQuery}>
          <label className="field">
            <span>Question</span>
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="What are the top anomalies in today's ingestion logs?"
              rows={3}
              required
            />
          </label>
          <div className="inline-fields">
            <label className="field">
              <span>Top K</span>
              <input
                type="number"
                min={1}
                max={20}
                value={topK}
                onChange={(event) => setTopK(Number(event.target.value) || 4)}
              />
            </label>
            <label className="field checkbox">
              <input
                type="checkbox"
                checked={includeDebug}
                onChange={(event) => setIncludeDebug(event.target.checked)}
              />
              <span>Include debug payload</span>
            </label>
          </div>
          <label className="field">
            <span>Filters JSON</span>
            <textarea
              value={filtersJson}
              onChange={(event) => setFiltersJson(event.target.value)}
              rows={3}
            />
          </label>
          <button className="button primary" disabled={querying} type="submit">
            {querying ? "Querying..." : "Run grounded query"}
          </button>
        </form>

        {queryResult && (
          <div className="top-divider stack-small">
            <p className="muted">
              Model: {queryResult.model} | Took: {formatDurationMs(queryResult.took_ms)}
            </p>
            <article className="answer-box">{queryResult.answer}</article>
            <p className="muted">Citations</p>
            {queryResult.citations.map((citation) => (
              <article className="citation-card" key={citation.chunk_id}>
                <p className="strong">
                  doc {citation.document_id} | score {citation.score.toFixed(3)}
                </p>
                <p className="small">{citation.snippet}</p>
              </article>
            ))}
            {includeDebug && (
              <label className="field">
                <span>Debug payload</span>
                <textarea
                  readOnly
                  rows={5}
                  value={JSON.stringify(queryResult.debug, null, 2)}
                />
              </label>
            )}
          </div>
        )}
      </section>

      {uploads.length > 0 && (
        <section className="card card-span-full">
          <header className="card-header">
            <p className="eyebrow">Queue</p>
            <h2>Recent accepted uploads</h2>
          </header>
          <div className="chip-row">
            {uploads.map((item) => (
              <span className="chip" key={item.document_id}>
                {item.file_name} • {item.status}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
