// SPDX-License-Identifier: GPL-3.0-only

import { TOKEN_COOKIE, clearCookieHeader, isSecureRequest, oauthConfig, tokenFromRequest } from '@/lib/github-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Who is connected. Never returns the token itself. */
export async function GET(request: Request) {
  const config = oauthConfig();
  const token = tokenFromRequest(request, config);
  if (!config || !token) {
    return Response.json({ configured: Boolean(config), connected: false }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const response = await fetch('https://api.github.com/user', {
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (response.status === 401) {
    return Response.json(
      { configured: true, connected: false },
      { headers: { 'Cache-Control': 'no-store', 'Set-Cookie': clearCookieHeader(TOKEN_COOKIE, isSecureRequest(request)) } },
    );
  }
  if (!response.ok) return Response.json({ configured: true, connected: true }, { headers: { 'Cache-Control': 'no-store' } });
  const user = (await response.json()) as { login: string; name?: string | null; avatar_url?: string };
  return Response.json(
    { configured: true, connected: true, user: { login: user.login, name: user.name ?? null, avatarUrl: user.avatar_url } },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
