export const MEMBERSHIP_ROLES = [
  "owner",
  "admin",
  "member",
  "viewer",
  "service_account",
] as const;

export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export type PrincipalType = "user" | "api_key";

export interface ServiceHealth {
  status: "ok";
  service: string;
  timestamp: string;
  details?: Record<string, unknown>;
}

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

export interface AccessTokenIntrospectionRequest {
  token: string;
}

export interface AccessTokenIntrospectionResponse {
  active: boolean;
  principal?: GatewayPrincipal;
}

export interface SsoLoginResponse {
  authorizationUrl: string;
  provider: "keycloak" | "local";
}

export type OAuth2GrantType =
  | "authorization_code"
  | "refresh_token"
  | "password"
  | "client_credentials";

export interface OAuth2TokenRequest {
  grantType: OAuth2GrantType;
  code?: string;
  redirectUri?: string;
  codeVerifier?: string;
  refreshToken?: string;
  username?: string;
  password?: string;
  scope?: string;
}

export interface OAuth2TokenResponse {
  accessToken: string;
  tokenType: string;
  expiresInSeconds: number;
  refreshToken?: string;
  refreshExpiresInSeconds?: number;
  idToken?: string;
  scope?: string;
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

export interface Team {
  id: string;
  organizationId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTeamRequest {
  name: string;
}

export interface Membership {
  id: string;
  organizationId: string;
  userId: string;
  role: MembershipRole;
  createdAt: string;
}

export interface AddMembershipRequest {
  userId: string;
  role: MembershipRole;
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

export interface CreateApiKeyRequest {
  name: string;
  scopes?: string[];
}

export interface IssuedApiKey extends ApiKeySummary {
  apiKey: string;
}

export interface RevokeApiKeyResponse {
  id: string;
  organizationId: string;
  revokedAt: string;
}

export interface GatewayPrincipal {
  principalType: PrincipalType;
  subject: string;
  organizationId?: string;
  userId?: string;
  email?: string;
  apiKeyId?: string;
  roles: MembershipRole[];
  scopes: string[];
}

export interface AuthorizeUserRequest {
  organizationId: string;
  userId: string;
  requiredRoles?: MembershipRole[];
}

export interface AuthorizeUserResponse {
  authorized: boolean;
  organizationId: string;
  membership?: Membership;
}

export interface ApiKeyIntrospectionRequest {
  apiKey: string;
}

export interface ApiKeyIntrospectionResponse {
  active: boolean;
  principal?: GatewayPrincipal;
}

export interface UsageEventRequest {
  organizationId: string;
  actorType: "user" | "api_key" | "system";
  actorId: string;
  service: string;
  operation: string;
  units: number;
  metadata?: Record<string, unknown>;
}

export interface UsageEventRecord extends UsageEventRequest {
  id: string;
  createdAt: string;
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

export const WORKFLOW_STATUSES = ["active", "paused"] as const;
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

export const WORKFLOW_TRIGGER_TYPES = ["event", "manual"] as const;
export type WorkflowTriggerType = (typeof WORKFLOW_TRIGGER_TYPES)[number];

export const WORKFLOW_CONDITION_OPERATORS = [
  "equals",
  "contains",
  "exists",
  "gt",
  "lt",
] as const;
export type WorkflowConditionOperator = (typeof WORKFLOW_CONDITION_OPERATORS)[number];

export const WORKFLOW_ACTION_TYPES = ["webhook", "rag_query", "usage_event"] as const;
export type WorkflowActionType = (typeof WORKFLOW_ACTION_TYPES)[number];

export const WORKFLOW_RUN_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "skipped",
] as const;
export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUSES)[number];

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

export interface WorkflowEventRequest {
  organizationId: string;
  eventName: string;
  source?: string;
  payload?: Record<string, unknown>;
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

export interface WorkflowEventDispatchResponse {
  matchedWorkflowCount: number;
  queuedRunIds: string[];
}
