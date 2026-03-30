export function extractBearerToken(headerValue: string | string[] | undefined): string | null {
  const normalizedHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!normalizedHeader || !normalizedHeader.startsWith("Bearer ")) {
    return null;
  }
  return normalizedHeader.slice("Bearer ".length).trim();
}

export function extractApiKey(headers: {
  authorization?: string | string[];
  "x-api-key"?: string | string[];
}): string | null {
  const rawApiKey = headers["x-api-key"];
  const normalizedApiKey = Array.isArray(rawApiKey) ? rawApiKey[0] : rawApiKey;
  if (typeof normalizedApiKey === "string" && normalizedApiKey.trim()) {
    return normalizedApiKey.trim();
  }
  const bearer = extractBearerToken(headers.authorization);
  if (bearer?.startsWith("nf_")) {
    return bearer;
  }
  return null;
}
