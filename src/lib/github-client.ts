// SPDX-License-Identifier: GPL-3.0-only

/**
 * One way to talk to GitHub, three ways to sign in:
 * - anonymous: public repos only, 60 API calls an hour.
 * - token: a personal access token kept in this browser (works without OAuth set up on the server).
 * - session: GitHub OAuth. The token stays in an httpOnly cookie and calls go through /api/github/api.
 */

export type GitHubClientKind = 'anonymous' | 'token' | 'session';

export interface GitHubClient {
  kind: GitHubClientKind;
  json<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T>;
  /** Text of one file. Uses the blob API when signed in (private repos), raw.githubusercontent.com otherwise. */
  text(input: { owner: string; repo: string; ref: string; path: string; sha?: string }): Promise<string>;
}

export class GitHubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

export const GITHUB_API = 'https://api.github.com';
const TOKEN_KEY = 'yp-github-token';

async function errorFor(response: Response, signedIn: boolean): Promise<GitHubError> {
  let detail = '';
  try {
    const body = (await response.json()) as { message?: string; errors?: { message?: string }[] };
    detail = body.errors?.map((item) => item.message).filter(Boolean).join(' ') || body.message || '';
  } catch {
    detail = '';
  }
  const status = response.status;
  if (status === 401) return new GitHubError('GitHub sign-in expired or the token is wrong. Connect GitHub again.', status);
  if (status === 429 || (status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
    return new GitHubError(
      signedIn
        ? 'GitHub rate limit reached. Wait a few minutes, then try again.'
        : 'GitHub rate limit reached. Connect GitHub for a higher limit, or wait a bit.',
      status,
    );
  }
  if (status === 403) return new GitHubError('GitHub refused this request. Check that your account or token can write to this repository.', status);
  if (status === 404) {
    return new GitHubError(
      signedIn
        ? 'GitHub could not find that repository or branch.'
        : 'GitHub could not find that repository. Private repositories need a connected GitHub account.',
      status,
    );
  }
  if (status === 409) return new GitHubError(detail ? 'GitHub: ' + detail : 'GitHub reported a conflict. Pull latest, then try again.', status);
  if (status === 422) return new GitHubError(detail ? 'GitHub: ' + detail : 'GitHub could not process that request.', status);
  return new GitHubError('GitHub request failed (' + status + ')' + (detail ? ': ' + detail : '.'), status);
}

export function decodeBase64Utf8(base64: string): string {
  const binary = atob(base64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new TextDecoder().decode(bytes);
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function rawText(owner: string, repo: string, ref: string, path: string, fetcher: typeof fetch): Promise<string> {
  const url = 'https://raw.githubusercontent.com/' + owner + '/' + repo + '/' + encodePath(ref) + '/' + encodePath(path);
  const response = await fetcher(url);
  if (!response.ok) throw new GitHubError('Could not download ' + path + ' (' + response.status + ').', response.status);
  return response.text();
}

interface ClientOptions {
  fetcher?: typeof fetch;
}

/** Calls api.github.com straight from the browser, with an optional token. */
export function directClient(token?: string, options: ClientOptions = {}): GitHubClient {
  const fetcher = options.fetcher ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const headers = (): Record<string, string> => {
    const out: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) out.Authorization = 'Bearer ' + token;
    return out;
  };
  const client: GitHubClient = {
    kind: token ? 'token' : 'anonymous',
    async json<T>(method: string, path: string, body?: unknown) {
      const response = await fetcher(GITHUB_API + path, {
        method,
        headers: body === undefined ? headers() : { ...headers(), 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) throw await errorFor(response, Boolean(token));
      if (response.status === 204) return undefined as T;
      return (await response.json()) as T;
    },
    async text({ owner, repo, ref, path, sha }) {
      if (token && sha) {
        const blob = await client.json<{ content: string; encoding: string }>('GET', '/repos/' + owner + '/' + repo + '/git/blobs/' + sha);
        return blob.encoding === 'base64' ? decodeBase64Utf8(blob.content) : blob.content;
      }
      return rawText(owner, repo, ref, path, fetcher);
    },
  };
  return client;
}

/** Calls GitHub through this app's /api/github/api proxy, which adds the OAuth token from the httpOnly cookie. */
export function sessionClient(options: ClientOptions = {}): GitHubClient {
  const fetcher = options.fetcher ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const client: GitHubClient = {
    kind: 'session',
    async json<T>(method: string, path: string, body?: unknown) {
      const response = await fetcher('/api/github/api' + path, {
        method,
        credentials: 'same-origin',
        headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) throw await errorFor(response, true);
      if (response.status === 204) return undefined as T;
      return (await response.json()) as T;
    },
    async text({ owner, repo, ref, path, sha }) {
      if (sha) {
        const blob = await client.json<{ content: string; encoding: string }>('GET', '/repos/' + owner + '/' + repo + '/git/blobs/' + sha);
        return blob.encoding === 'base64' ? decodeBase64Utf8(blob.content) : blob.content;
      }
      return rawText(owner, repo, ref, path, fetcher);
    },
  };
  return client;
}

export const anonymousClient = (): GitHubClient => directClient();

// ---------------------------------------------------------------------------
// Browser state: the saved token and the OAuth session.

interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function stores(): { session: KeyValueStore | null; local: KeyValueStore | null } {
  if (typeof window === 'undefined') return { session: null, local: null };
  try {
    return { session: window.sessionStorage, local: window.localStorage };
  } catch {
    return { session: null, local: null };
  }
}

export function savedToken(): string | null {
  const { session, local } = stores();
  return session?.getItem(TOKEN_KEY) || local?.getItem(TOKEN_KEY) || null;
}

/** Keeps a personal access token for this tab, or on this browser when `remember` is set. */
export function saveToken(token: string, remember: boolean) {
  const { session, local } = stores();
  const value = token.trim();
  session?.removeItem(TOKEN_KEY);
  local?.removeItem(TOKEN_KEY);
  if (!value) return;
  (remember ? local : session)?.setItem(TOKEN_KEY, value);
}

export function forgetToken() {
  const { session, local } = stores();
  session?.removeItem(TOKEN_KEY);
  local?.removeItem(TOKEN_KEY);
}

export interface GitHubUser {
  login: string;
  name?: string | null;
  avatarUrl?: string;
}

export interface GitHubSession {
  /** OAuth env vars are set on the server, so "Connect GitHub" can work. */
  configured: boolean;
  connected: boolean;
  user?: GitHubUser;
}

export async function fetchSession(): Promise<GitHubSession> {
  try {
    const response = await fetch('/api/github/session', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) return { configured: false, connected: false };
    return (await response.json()) as GitHubSession;
  } catch {
    return { configured: false, connected: false };
  }
}

export interface ResolvedClient {
  client: GitHubClient;
  user?: GitHubUser;
  session: GitHubSession;
}

/** The best client available: a saved token, then an OAuth session, then anonymous. */
export async function resolveGitHubClient(): Promise<ResolvedClient> {
  const session = await fetchSession();
  const token = savedToken();
  if (token) return { client: directClient(token), session };
  if (session.connected) return { client: sessionClient(), user: session.user, session };
  return { client: anonymousClient(), session };
}

export async function tokenUser(client: GitHubClient): Promise<GitHubUser> {
  const user = await client.json<{ login: string; name?: string | null; avatar_url?: string }>('GET', '/user');
  return { login: user.login, name: user.name, avatarUrl: user.avatar_url };
}
