// SPDX-License-Identifier: GPL-3.0-only

import {
  STATE_COOKIE,
  TOKEN_COOKIE,
  TOKEN_MAX_AGE,
  clearCookieHeader,
  cookieHeader,
  isSecureRequest,
  oauthConfig,
  readCookie,
  safeReturnTo,
  seal,
  unseal,
} from '@/lib/github-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function back(request: Request, returnTo: string, status: 'connected' | 'error', cookies: string[]): Response {
  const target = new URL(returnTo, new URL(request.url).origin);
  target.searchParams.set('github', status);
  const headers = new Headers({ Location: target.pathname + target.search, 'Cache-Control': 'no-store' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}

export async function GET(request: Request) {
  const config = oauthConfig();
  if (!config) return Response.json({ error: 'GitHub sign-in is not set up on this server.' }, { status: 501 });
  const url = new URL(request.url);
  const secure = isSecureRequest(request);
  const clearState = clearCookieHeader(STATE_COOKIE, secure);
  const sealedState = readCookie(request.headers.get('cookie'), STATE_COOKIE);
  const saved = sealedState ? unseal(sealedState, config.secret) : null;
  let expected: { state: string; returnTo: string } | null = null;
  try {
    expected = saved ? (JSON.parse(saved) as { state: string; returnTo: string }) : null;
  } catch {
    expected = null;
  }
  const returnTo = safeReturnTo(expected?.returnTo);
  const code = url.searchParams.get('code');
  if (!expected || !code || url.searchParams.get('state') !== expected.state) {
    return back(request, returnTo, 'error', [clearState]);
  }

  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: config.redirectUri ?? url.origin + '/api/github/callback',
    }),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: string };
  if (!response.ok || !body.access_token) return back(request, returnTo, 'error', [clearState]);

  return back(request, returnTo, 'connected', [
    clearState,
    cookieHeader(TOKEN_COOKIE, seal(body.access_token, config.secret), { maxAge: TOKEN_MAX_AGE, secure }),
  ]);
}
