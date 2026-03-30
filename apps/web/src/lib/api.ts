import type {
  AuthTokenResponse,
  AuthUser,
  CreateApiKeyRequest,
  CreateOrganizationRequest,
  CreateWorkflowRequest,
  DocumentQueryRequest,
  DocumentStatusResponse,
  IssuedApiKey,
  LoginRequest,
  ManualWorkflowTriggerRequest,
  OrganizationSummary,
  QueryResponse,
  RegisterUserRequest,
  UpdateWorkflowRequest,
  UploadAcceptedResponse,
  UsageSummaryResponse,
  WorkflowDefinition,
  WorkflowRunRecord,
} from "../types/domain";

interface ApiClientOptions {
  baseUrl: string;
  accessToken?: string;
  apiKey?: string;
}

type AuthMode = "none" | "required";

function trimTrailingSlash(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

function errorMessageFromPayload(payload: unknown): string | null {
  if (typeof payload === "string" && payload.length > 0) {
    return payload;
  }
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const maybeRecord = payload as Record<string, unknown>;
  const message = maybeRecord.message;
  if (typeof message === "string" && message.length > 0) {
    return message;
  }

  const detail = maybeRecord.detail;
  if (typeof detail === "string" && detail.length > 0) {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0];
    if (typeof first === "string") {
      return first;
    }
    if (first && typeof first === "object") {
      const nested = (first as Record<string, unknown>).msg;
      if (typeof nested === "string" && nested.length > 0) {
        return nested;
      }
    }
  }

  return null;
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const raw = await response.text();
  if (!raw) {
    return null;
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export class NeuroflowApiClient {
  private readonly baseUrl: string;
  private readonly accessToken?: string;
  private readonly apiKey?: string;

  constructor(options: ApiClientOptions) {
    this.baseUrl = trimTrailingSlash(options.baseUrl.trim());
    this.accessToken = options.accessToken;
    this.apiKey = options.apiKey;
  }

  async register(body: RegisterUserRequest): Promise<AuthTokenResponse> {
    return this.request<AuthTokenResponse>("/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }, "none");
  }

  async login(body: LoginRequest): Promise<AuthTokenResponse> {
    return this.request<AuthTokenResponse>("/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }, "none");
  }

  async getCurrentUser(): Promise<AuthUser> {
    return this.request<AuthUser>("/v1/auth/me");
  }

  async listOrganizations(): Promise<OrganizationSummary[]> {
    return this.request<OrganizationSummary[]>("/v1/organizations");
  }

  async createOrganization(body: CreateOrganizationRequest): Promise<OrganizationSummary> {
    return this.request<OrganizationSummary>("/v1/organizations", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async createApiKey(
    organizationId: string,
    body: CreateApiKeyRequest,
  ): Promise<IssuedApiKey> {
    return this.request<IssuedApiKey>(
      `/v1/organizations/${organizationId}/api-keys`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  }

  async uploadDocument(
    organizationId: string,
    file: File,
  ): Promise<UploadAcceptedResponse> {
    const formData = new FormData();
    formData.set("file", file);
    return this.request<UploadAcceptedResponse>(
      `/v1/organizations/${organizationId}/documents/upload`,
      {
        method: "POST",
        body: formData,
      },
    );
  }

  async getDocumentStatus(
    organizationId: string,
    documentId: string,
  ): Promise<DocumentStatusResponse> {
    return this.request<DocumentStatusResponse>(
      `/v1/organizations/${organizationId}/documents/${documentId}`,
    );
  }

  async query(
    organizationId: string,
    body: DocumentQueryRequest,
  ): Promise<QueryResponse> {
    return this.request<QueryResponse>(`/v1/organizations/${organizationId}/query`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async listWorkflows(organizationId: string): Promise<WorkflowDefinition[]> {
    return this.request<WorkflowDefinition[]>(
      `/v1/organizations/${organizationId}/workflows`,
    );
  }

  async createWorkflow(
    organizationId: string,
    body: CreateWorkflowRequest,
  ): Promise<WorkflowDefinition> {
    return this.request<WorkflowDefinition>(
      `/v1/organizations/${organizationId}/workflows`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  }

  async updateWorkflow(
    organizationId: string,
    workflowId: string,
    body: UpdateWorkflowRequest,
  ): Promise<WorkflowDefinition> {
    return this.request<WorkflowDefinition>(
      `/v1/organizations/${organizationId}/workflows/${workflowId}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    );
  }

  async triggerWorkflow(
    organizationId: string,
    workflowId: string,
    body: ManualWorkflowTriggerRequest,
  ): Promise<WorkflowRunRecord> {
    return this.request<WorkflowRunRecord>(
      `/v1/organizations/${organizationId}/workflows/${workflowId}/trigger`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  }

  async listWorkflowRuns(
    organizationId: string,
    workflowId: string,
  ): Promise<WorkflowRunRecord[]> {
    return this.request<WorkflowRunRecord[]>(
      `/v1/organizations/${organizationId}/workflows/${workflowId}/runs`,
    );
  }

  async getUsageSummary(
    organizationId: string,
    from?: string,
    to?: string,
  ): Promise<UsageSummaryResponse> {
    const params = new URLSearchParams();
    if (from) {
      params.set("from", from);
    }
    if (to) {
      params.set("to", to);
    }
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<UsageSummaryResponse>(
      `/v1/organizations/${organizationId}/usage/summary${suffix}`,
    );
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    authMode: AuthMode = "required",
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers = new Headers(init.headers ?? {});
    const method = init.method?.toUpperCase() ?? "GET";

    if (!(init.body instanceof FormData) && method !== "GET" && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }

    if (authMode === "required") {
      if (this.accessToken) {
        headers.set("authorization", `Bearer ${this.accessToken}`);
      } else if (this.apiKey) {
        headers.set("x-api-key", this.apiKey);
      } else {
        throw new Error("Authentication required. Sign in first.");
      }
    }

    const response = await fetch(url, { ...init, headers });
    const parsed = await parseResponseBody(response);
    if (!response.ok) {
      const message =
        errorMessageFromPayload(parsed) ?? `Request failed (${response.status})`;
      throw new Error(message);
    }
    return parsed as T;
  }
}
