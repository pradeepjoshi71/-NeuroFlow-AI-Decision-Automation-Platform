import { useCallback, useEffect, useMemo, useState } from "react";

import { AgentForge } from "./components/AgentForge";
import { AnalyticsBoard } from "./components/AnalyticsBoard";
import { ApiKeyCard } from "./components/ApiKeyCard";
import { AssistantWorkbench } from "./components/AssistantWorkbench";
import { AuthCard } from "./components/AuthCard";
import { OrgSwitcher } from "./components/OrgSwitcher";
import { WorkflowLab } from "./components/WorkflowLab";
import { usePersistentState } from "./hooks/usePersistentState";
import { NeuroflowApiClient } from "./lib/api";
import type {
  AuthTokenResponse,
  AuthUser,
  IssuedApiKey,
  OrganizationSummary,
} from "./types/domain";

type WorkspaceView = "assistant" | "workflows" | "analytics" | "agents";
type BannerTone = "success" | "error" | "info";

interface BannerState {
  id: number;
  tone: BannerTone;
  message: string;
}

const VIEWS: Array<{ id: WorkspaceView; label: string }> = [
  { id: "assistant", label: "AI Assistant" },
  { id: "workflows", label: "Workflow Engine" },
  { id: "analytics", label: "Analytics" },
  { id: "agents", label: "AI Agents" },
];

const DEFAULT_API_BASE_URL =
  import.meta.env.VITE_NEUROFLOW_API_URL?.trim() || "http://localhost:8080";

export default function App() {
  const [apiBaseUrl, setApiBaseUrl] = usePersistentState<string>(
    "neuroflow.ui.apiBaseUrl",
    DEFAULT_API_BASE_URL,
  );
  const [accessToken, setAccessToken] = usePersistentState<string>(
    "neuroflow.ui.accessToken",
    "",
  );
  const [activeOrganizationId, setActiveOrganizationId] = usePersistentState<string>(
    "neuroflow.ui.activeOrganizationId",
    "",
  );
  const [activeView, setActiveView] = usePersistentState<WorkspaceView>(
    "neuroflow.ui.activeView",
    "assistant",
  );

  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [bootstrapping, setBootstrapping] = useState(false);

  const api = useMemo(
    () =>
      new NeuroflowApiClient({
        baseUrl: apiBaseUrl,
        accessToken: accessToken || undefined,
      }),
    [apiBaseUrl, accessToken],
  );

  const pushMessage = useCallback((tone: BannerTone, message: string) => {
    setBanner({ id: Date.now(), tone, message });
  }, []);

  useEffect(() => {
    if (!banner) {
      return;
    }
    const timer = window.setTimeout(() => setBanner(null), 5000);
    return () => window.clearTimeout(timer);
  }, [banner]);

  const refreshOrganizations = useCallback(async (): Promise<OrganizationSummary[]> => {
    if (!accessToken) {
      setOrganizations([]);
      setActiveOrganizationId("");
      return [];
    }
    const response = await api.listOrganizations();
    setOrganizations(response);
    if (response.length === 0) {
      setActiveOrganizationId("");
    } else if (!response.some((org) => org.id === activeOrganizationId)) {
      setActiveOrganizationId(response[0].id);
    }
    return response;
  }, [accessToken, activeOrganizationId, api, setActiveOrganizationId]);

  useEffect(() => {
    if (!accessToken) {
      setCurrentUser(null);
      setOrganizations([]);
      setActiveOrganizationId("");
      return;
    }

    let cancelled = false;
    void (async () => {
      setBootstrapping(true);
      try {
        const [user, orgList] = await Promise.all([
          api.getCurrentUser(),
          api.listOrganizations(),
        ]);
        if (cancelled) {
          return;
        }
        setCurrentUser(user);
        setOrganizations(orgList);
        if (orgList.length === 0) {
          setActiveOrganizationId("");
        } else if (!orgList.some((org) => org.id === activeOrganizationId)) {
          setActiveOrganizationId(orgList[0].id);
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        setAccessToken("");
        setCurrentUser(null);
        setOrganizations([]);
        setActiveOrganizationId("");
        pushMessage(
          "error",
          error instanceof Error
            ? `Session expired: ${error.message}`
            : "Session expired. Please sign in again.",
        );
      } finally {
        if (!cancelled) {
          setBootstrapping(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    accessToken,
    activeOrganizationId,
    api,
    pushMessage,
    setAccessToken,
    setActiveOrganizationId,
  ]);

  const isAuthenticated = accessToken.trim().length > 0;
  const activeOrganization =
    organizations.find((organization) => organization.id === activeOrganizationId) ?? null;
  const canManageOrganization =
    activeOrganization?.role === "owner" || activeOrganization?.role === "admin";

  async function createOrganization(payload: {
    name: string;
    slug?: string;
  }): Promise<void> {
    const created = await api.createOrganization(payload);
    await refreshOrganizations();
    setActiveOrganizationId(created.id);
  }

  async function createApiKey(name: string, scopes: string[]): Promise<IssuedApiKey> {
    if (!activeOrganizationId) {
      throw new Error("Select an organization first.");
    }
    return api.createApiKey(activeOrganizationId, {
      name,
      scopes,
    });
  }

  function handleSignedIn(tokenResponse: AuthTokenResponse): void {
    setAccessToken(tokenResponse.accessToken);
    setCurrentUser(tokenResponse.user);
  }

  function signOut(): void {
    setAccessToken("");
    setCurrentUser(null);
    setOrganizations([]);
    setActiveOrganizationId("");
    pushMessage("info", "Signed out.");
  }

  return (
    <div className="app-shell">
      <div className="ambient ambient-a" />
      <div className="ambient ambient-b" />
      <header className="topbar">
        <div>
          <p className="brand-kicker">NeuroFlow Platform</p>
          <h1>NeuroFlow Control Center</h1>
          <p className="muted">
            Upload data, query with AI context, orchestrate workflows, and operate agentic
            automations.
          </p>
        </div>
        <div className="topbar-metrics">
          <p>
            <strong>User:</strong> {currentUser ? currentUser.fullName : "Anonymous"}
          </p>
          <p>
            <strong>Organization:</strong>{" "}
            {activeOrganization ? activeOrganization.name : "Not selected"}
          </p>
        </div>
      </header>

      {banner && <div className={`banner ${banner.tone}`}>{banner.message}</div>}

      <main className="layout">
        <aside className="sidebar">
          <AuthCard
            api={new NeuroflowApiClient({ baseUrl: apiBaseUrl })}
            apiBaseUrl={apiBaseUrl}
            onApiBaseUrlChange={setApiBaseUrl}
            accessToken={accessToken}
            currentUser={currentUser}
            onSignedIn={handleSignedIn}
            onSignOut={signOut}
            onMessage={pushMessage}
          />
          <OrgSwitcher
            organizations={organizations}
            activeOrganizationId={activeOrganizationId}
            isAuthenticated={isAuthenticated}
            onActiveOrganizationChange={setActiveOrganizationId}
            onCreateOrganization={createOrganization}
            onRefreshOrganizations={async () => {
              await refreshOrganizations();
            }}
            onMessage={pushMessage}
          />
          <ApiKeyCard
            organizationId={activeOrganizationId}
            canManage={Boolean(canManageOrganization)}
            onCreateApiKey={createApiKey}
            onMessage={pushMessage}
          />
        </aside>

        <section className="workspace">
          <nav className="view-nav">
            {VIEWS.map((view) => (
              <button
                key={view.id}
                className={activeView === view.id ? "view-pill active" : "view-pill"}
                onClick={() => setActiveView(view.id)}
                type="button"
              >
                {view.label}
              </button>
            ))}
          </nav>

          {bootstrapping && (
            <section className="card">
              <p>Restoring session...</p>
            </section>
          )}

          {!bootstrapping && activeView === "assistant" && (
            <AssistantWorkbench
              api={api}
              organizationId={activeOrganizationId}
              onMessage={pushMessage}
            />
          )}

          {!bootstrapping && activeView === "workflows" && (
            <WorkflowLab api={api} organizationId={activeOrganizationId} onMessage={pushMessage} />
          )}

          {!bootstrapping && activeView === "analytics" && (
            <AnalyticsBoard
              api={api}
              organizationId={activeOrganizationId}
              onMessage={pushMessage}
            />
          )}

          {!bootstrapping && activeView === "agents" && (
            <AgentForge
              api={api}
              organizationId={activeOrganizationId}
              onMessage={pushMessage}
              onTemplateInstalled={() => setActiveView("workflows")}
            />
          )}
        </section>
      </main>
    </div>
  );
}
