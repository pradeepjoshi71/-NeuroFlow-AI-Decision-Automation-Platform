export class ServiceError extends Error {
  readonly statusCode: number;
  readonly body: unknown;

  constructor(statusCode: number, body: unknown, message?: string) {
    super(message ?? "service request failed");
    this.statusCode = statusCode;
    this.body = body;
  }
}

export function isServiceError(error: unknown): error is ServiceError {
  return error instanceof ServiceError;
}

export function jsonHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "content-type": "application/json",
    ...extra,
  };
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, init);
  const rawText = await response.text();
  const parsedBody = rawText ? tryParseJson(rawText) : {};
  if (!response.ok) {
    throw new ServiceError(response.status, parsedBody);
  }
  return parsedBody as T;
}

function tryParseJson(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return { message: payload };
  }
}
