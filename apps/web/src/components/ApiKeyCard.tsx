import { type FormEvent, useState } from "react";

import type { IssuedApiKey } from "../types/domain";

type BannerTone = "success" | "error" | "info";

interface ApiKeyCardProps {
  organizationId: string;
  canManage: boolean;
  onCreateApiKey: (name: string, scopes: string[]) => Promise<IssuedApiKey>;
  onMessage: (tone: BannerTone, message: string) => void;
}

export function ApiKeyCard(props: ApiKeyCardProps) {
  const [name, setName] = useState("automation-key");
  const [scopesInput, setScopesInput] = useState("rag:query,documents:upload");
  const [issuedKey, setIssuedKey] = useState<IssuedApiKey | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !props.organizationId) {
      return;
    }
    setPending(true);
    try {
      const scopes = scopesInput
        .split(",")
        .map((scope) => scope.trim())
        .filter((scope) => scope.length > 0);
      const response = await props.onCreateApiKey(name.trim(), scopes);
      setIssuedKey(response);
      props.onMessage("success", "API key issued. Copy it now; it is shown only once.");
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to issue API key.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card">
      <header className="card-header">
        <p className="eyebrow">Access</p>
        <h2>API Keys</h2>
      </header>

      <form className="stack-small" onSubmit={submit}>
        <label className="field">
          <span>Key name</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            placeholder="analytics-worker"
          />
        </label>
        <label className="field">
          <span>Scopes (comma-separated)</span>
          <input
            value={scopesInput}
            onChange={(event) => setScopesInput(event.target.value)}
            placeholder="rag:query,documents:upload"
          />
        </label>
        <button
          className="button ghost"
          type="submit"
          disabled={!props.organizationId || !props.canManage || pending}
        >
          {pending ? "Issuing..." : "Issue API key"}
        </button>
      </form>

      {issuedKey && (
        <div className="stack-small top-divider">
          <p>
            <strong>Key ID:</strong> {issuedKey.id}
          </p>
          <label className="field">
            <span>Secret key</span>
            <textarea readOnly value={issuedKey.apiKey} rows={3} />
          </label>
          <p className="muted small">
            Prefix: {issuedKey.keyPrefix} | Scopes: {issuedKey.scopes.join(", ")}
          </p>
        </div>
      )}
    </section>
  );
}
