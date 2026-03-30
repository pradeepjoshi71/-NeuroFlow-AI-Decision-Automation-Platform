export type MembershipRole =
  | "owner"
  | "admin"
  | "member"
  | "viewer"
  | "service_account";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterUserRequest {
  email: string;
  password: string;
  fullName: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthTokenResponse {
  accessToken: string;
  expiresInSeconds: number;
  user: AuthUser;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationSummary extends Organization {
  role: MembershipRole;
}

export interface CreateOrganizationRequest {
  name: string;
  slug?: string;
}

export interface CreateApiKeyRequest {
  name: string;
  scopes?: string[];
}

export interface ApiKeySummary {
  id: string;
  organizationId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface IssuedApiKey extends ApiKeySummary {
  apiKey: string;
}

export interface UploadAcceptedResponse {
  tenant_id: string;
  document_id: string;
  file_name: string;
  status: string;
  message: string;
}

export interface DocumentStatusResponse {
  tenant_id: string;
  document_id: string;
  file_name: string;
  status: string;
  content_type: string;
  chunk_count: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentQueryRequest {
  question: string;
  top_k?: number;
  filters?: Record<string, unknown>;
  include_debug?: boolean;
}

export interface QueryCitation {
  document_id: string;
  chunk_id: string;
  score: number;
  snippet: string;
  metadata: Record<string, unknown>;
}

export interface QueryResponse {
  answer: string;
  citations: QueryCitation[];
  model: string;
  vector_backend: string;
  took_ms: number;
  debug: Record<string, unknown>;
}

export type WorkflowStatus = "active" | "paused";
export type WorkflowTriggerType = "event" | "manual";
export type WorkflowConditionOperator = "equals" | "contains" | "exists" | "gt" | "lt";
export type WorkflowActionType = "webhook" | "rag_query" | "usage_event";
export type WorkflowRunStatus = "queued" | "running" | "succeeded" | "failed" | "skipped";

export interface WorkflowTriggerDefinition {
  type: WorkflowTriggerType;
  eventName?: string;
}

export interface WorkflowCondition {
  field: string;
  operator: WorkflowConditionOperator;
  value?: string | number | boolean;
}

export interface WorkflowActionDefinition {
  id?: string;
  name: string;
  type: WorkflowActionType;
  config: Record<string, unknown>;
  continueOnError?: boolean;
}

export interface WorkflowRetryPolicy {
  maxAttempts: number;
  initialDelaySeconds: number;
  backoffMultiplier: number;
}

export interface WorkflowDefinition {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  status: WorkflowStatus;
  trigger: WorkflowTriggerDefinition;
  conditions: WorkflowCondition[];
  actions: WorkflowActionDefinition[];
  retryPolicy: WorkflowRetryPolicy;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWorkflowRequest {
  name: string;
  description?: string;
  status?: WorkflowStatus;
  trigger: WorkflowTriggerDefinition;
  conditions?: WorkflowCondition[];
  actions: WorkflowActionDefinition[];
  retryPolicy?: Partial<WorkflowRetryPolicy>;
}

export interface UpdateWorkflowRequest {
  name?: string;
  description?: string;
  status?: WorkflowStatus;
  trigger?: WorkflowTriggerDefinition;
  conditions?: WorkflowCondition[];
  actions?: WorkflowActionDefinition[];
  retryPolicy?: Partial<WorkflowRetryPolicy>;
}

export interface ManualWorkflowTriggerRequest {
  payload?: Record<string, unknown>;
}

export interface WorkflowRunRecord {
  id: string;
  workflowId: string;
  organizationId: string;
  triggerType: WorkflowTriggerType;
  eventName: string | null;
  status: WorkflowRunStatus;
  attempt: number;
  maxAttempts: number;
  payload: Record<string, unknown>;
  actionResults: Array<Record<string, unknown>>;
  errorMessage: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface UsageSummaryItem {
  service: string;
  operation: string;
  requestCount: number;
  totalUnits: number;
}

export interface UsageSummaryResponse {
  organizationId: string;
  periodStart: string;
  periodEnd: string;
  totals: UsageSummaryItem[];
}

export const WORKFLOW_TRIGGER_TYPES: WorkflowTriggerType[] = ["event", "manual"];
export const WORKFLOW_STATUS_OPTIONS: WorkflowStatus[] = ["active", "paused"];
export const WORKFLOW_CONDITION_OPERATORS: WorkflowConditionOperator[] = [
  "equals",
  "contains",
  "exists",
  "gt",
  "lt",
];
export const WORKFLOW_ACTION_TYPES: WorkflowActionType[] = [
  "webhook",
  "rag_query",
  "usage_event",
];
