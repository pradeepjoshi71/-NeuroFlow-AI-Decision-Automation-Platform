import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { TextEncoder } from "node:util";

import { SignJWT, jwtVerify } from "jose";

import type { AuthUser } from "@neuroflow/contracts";

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const digest = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${digest}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedDigest] = storedHash.split(":");
  if (!salt || !expectedDigest) {
    return false;
  }
  const actualDigest = scryptSync(password, salt, 64).toString("hex");
  return timingSafeEqual(Buffer.from(actualDigest, "hex"), Buffer.from(expectedDigest, "hex"));
}

export async function signAccessToken(input: {
  jwtSecret: string;
  user: AuthUser;
  ttlSeconds: number;
}): Promise<string> {
  const secret = new TextEncoder().encode(input.jwtSecret);
  return new SignJWT({
    email: input.user.email,
    fullName: input.user.fullName,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(input.user.id)
    .setIssuedAt()
    .setExpirationTime(`${input.ttlSeconds}s`)
    .sign(secret);
}

export async function verifyAccessToken(jwtSecret: string, token: string): Promise<{
  subject: string;
  email: string;
  fullName?: string;
}> {
  const secret = new TextEncoder().encode(jwtSecret);
  const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
  return {
    subject: String(payload.sub),
    email: String(payload.email),
    fullName: payload.fullName ? String(payload.fullName) : undefined,
  };
}
