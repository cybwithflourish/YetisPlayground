// SPDX-License-Identifier: GPL-3.0-only

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/** Server-only helpers for GitHub OAuth. The access token lives in an encrypted httpOnly cookie. */

export const TOKEN_COOKIE = 'yp_gh_token';
export const STATE_COOKIE = 'yp_gh_state';
export const TOKEN_MAX_AGE = 60 * 60 * 24 * 30;
export const STATE_MAX_AGE = 60 * 10;

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  /** Key for the cookie. GITHUB_SESSION_SECRET, or the client secret when that is unset. */
  secret: string;
  redirectUri?: string;
}

export function oauthConfig(env: Record<string, string | undefined> = process.env): OAuthConfig | null {
  const clientId = env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    secret: env.GITHUB_SESSION_SECRET?.trim() || clientSecret,
    redirectUri: env.GITHUB_OAUTH_REDIRECT_URI?.trim() || undefined,
  };
}

function keyFrom(secret: string): Buffer {
  return createHash('sha256').update('yp-github-session:' + secret).digest();
}

/** AES-256-GCM, packed as base64url(iv | tag | ciphertext). */
export function seal(value: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function unseal(sealed: string, secret: string): string | null {
  try {
    const raw = Buffer.from(sealed, 'base64url');
    if (raw.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}

export function cookieHeader(name: string, value: string, options: { maxAge: number; secure: boolean; path?: string }): string {
  const parts = [
    name + '=' + encodeURIComponent(value),
    'Path=' + (options.path ?? '/'),
    'Max-Age=' + options.maxAge,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearCookieHeader(name: string, secure: boolean): string {
  return cookieHeader(name, '', { maxAge: 0, secure });
}

/** Only same-site paths, so the callback can never send someone to another site. */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value.slice(0, 500);
}

export function isSecureRequest(request: Request): boolean {
  const forwarded = request.headers.get('x-forwarded-proto');
  if (forwarded) return forwarded.split(',')[0].trim() === 'https';
  return new URL(request.url).protocol === 'https:';
}

export function tokenFromRequest(request: Request, config: OAuthConfig | null = oauthConfig()): string | null {
  if (!config) return null;
  const sealed = readCookie(request.headers.get('cookie'), TOKEN_COOKIE);
  return sealed ? unseal(sealed, config.secret) : null;
}

/** API paths the proxy forwards. Everything Git sync needs, nothing else. */
export function allowedProxyPath(path: string): boolean {
  if (path.includes('..')) return false;
  return path === '/user' || path === '/user/repos' || /^\/repos\/[^/]+\/[^/]+(\/|$)/.test(path);
}

/** Writes need a same-origin Origin header. SameSite=Lax already blocks most cross-site posts; this closes the rest. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
