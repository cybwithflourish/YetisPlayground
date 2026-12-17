// SPDX-License-Identifier: GPL-3.0-only

import { TOKEN_COOKIE, clearCookieHeader, isSecureRequest, sameOrigin } from '@/lib/github-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: 'Cross-site request refused.' }, { status: 403 });
  return Response.json(
    { connected: false },
    { headers: { 'Cache-Control': 'no-store', 'Set-Cookie': clearCookieHeader(TOKEN_COOKIE, isSecureRequest(request)) } },
  );
}
