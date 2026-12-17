// SPDX-License-Identifier: GPL-3.0-only

import { randomBytes } from 'node:crypto';
import { STATE_COOKIE, STATE_MAX_AGE, cookieHeader, isSecureRequest, oauthConfig, safeReturnTo, seal } from '@/lib/github-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Starts GitHub OAuth with a full-page redirect (no popup, so wallets and COOP stay out of it). */
export async function GET(request: Request) {
  const config = oauthConfig();
  const url = new URL(request.url);
  const returnTo = safeReturnTo(url.searchParams.get('returnTo'));
  if (!config) {
    return Response.json({ error: 'GitHub sign-in is not set up on this server. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, or use a personal access token.' }, { status: 501 });
  }
  const state = randomBytes(24).toString('base64url');
  const redirectUri = config.redirectUri ?? url.origin + '/api/github/callback';
  const authorize = new URL('https://github.com/login/oauth/authorize');
  authorize.searchParams.set('client_id', config.clientId);
  authorize.searchParams.set('redirect_uri', redirectUri);
  authorize.searchParams.set('scope', 'repo read:user');
  authorize.searchParams.set('state', state);
  authorize.searchParams.set('allow_signup', 'true');
  const headers = new Headers({ Location: authorize.toString(), 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', cookieHeader(STATE_COOKIE, seal(JSON.stringify({ state, returnTo }), config.secret), {
    maxAge: STATE_MAX_AGE,
    secure: isSecureRequest(request),
  }));
  return new Response(null, { status: 302, headers });
}
