import { type FormEvent, useMemo, useState } from "react";

import { NeuroflowApiClient } from "../lib/api";
import type { AuthTokenResponse, AuthUser } from "../types/domain";

type AuthMode = "login" | "register";
type BannerTone = "success" | "error" | "info";

interface AuthCardProps {
  api: NeuroflowApiClient;
  apiBaseUrl: string;
  onApiBaseUrlChange: (next: string) => void;
  accessToken: string;
  currentUser: AuthUser | null;
  onSignedIn: (tokenResponse: AuthTokenResponse) => void;
  onSignOut: () => void;
  onMessage: (tone: BannerTone, message: string) => void;
}

export function AuthCard(props: AuthCardProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [pending, setPending] = useState(false);

  const isAuthenticated = props.accessToken.trim().length > 0;
  const modeLabel = useMemo(
    () => (mode === "login" ? "Sign in to NeuroFlow" : "Create NeuroFlow account"),
    [mode],
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    setPending(true);
    try {
      if (mode === "register") {
        const response = await props.api.register({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
        });
        props.onSignedIn(response);
        props.onMessage("success", "Account created and signed in.");
      } else {
        const response = await props.api.login({
          email: email.trim(),
          password,
        });
        props.onSignedIn(response);
        props.onMessage("success", "Signed in successfully.");
      }
      setPassword("");
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Authentication failed.",
      );
    } finally {
      setPending(false);
    }
  }

  if (isAuthenticated) {
    return (
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Identity</p>
          <h2>Authenticated Session</h2>
        </header>
        <div className="stack-small">
          <p>
            <strong>User:</strong>{" "}
            {props.currentUser ? props.currentUser.fullName : "Loading profile..."}
          </p>
          <p>
            <strong>Email:</strong>{" "}
            {props.currentUser ? props.currentUser.email : "Loading profile..."}
          </p>
          <label className="field">
            <span>API Gateway URL</span>
            <input
              value={props.apiBaseUrl}
              onChange={(event) => props.onApiBaseUrlChange(event.target.value)}
              placeholder="http://localhost:8080"
            />
          </label>
          <button className="button ghost" onClick={props.onSignOut} type="button">
            Sign out
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="card">
      <header className="card-header">
        <p className="eyebrow">Identity</p>
        <h2>{modeLabel}</h2>
      </header>
      <div className="segmented">
        <button
          className={mode === "login" ? "segment active" : "segment"}
          onClick={() => setMode("login")}
          type="button"
        >
          Login
        </button>
        <button
          className={mode === "register" ? "segment active" : "segment"}
          onClick={() => setMode("register")}
          type="button"
        >
          Register
        </button>
      </div>
      <form className="stack-small" onSubmit={submit}>
        <label className="field">
          <span>API Gateway URL</span>
          <input
            value={props.apiBaseUrl}
            onChange={(event) => props.onApiBaseUrlChange(event.target.value)}
            placeholder="http://localhost:8080"
            required
          />
        </label>
        {mode === "register" && (
          <label className="field">
            <span>Full name</span>
            <input
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Jane Doe"
              required
            />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="jane@company.com"
            required
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            placeholder="At least 8 characters"
            required
          />
        </label>
        <button className="button primary" disabled={pending} type="submit">
          {pending ? "Working..." : mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>
    </section>
  );
}
