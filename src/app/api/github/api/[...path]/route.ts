// SPDX-License-Identifier: GPL-3.0-only

import { allowedProxyPath, oauthConfig, sameOrigin, tokenFromRequest } from '@/lib/github-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ path: string[] }> };

/** Forwards Git sync calls to api.github.com with the OAuth token from the httpOnly cookie. */
async function forward(request: Request, context: Context): Promise<Response> {
  const config = oauthConfig();
  const token = tokenFromRequest(request, config);
  if (!token) return Response.json({ message: 'Connect GitHub first.' }, { status: 401 });
  if (request.method !== 'GET' && !sameOrigin(request)) return Response.json({ message: 'Cross-site request refused.' }, { status: 403 });

  const { path } = await context.params;
  const apiPath = '/' + path.map(encodeURIComponent).join('/');
  if (!allowedProxyPath(apiPath)) return Response.json({ message: 'That GitHub API path is not allowed.' }, { status: 400 });

  const search = new URL(request.url).search;
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text();
  const upstream = await fetch('https://api.github.com' + apiPath + search, {
    method: request.method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body,
  });
  const headers = new Headers({ 'Content-Type': upstream.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store' });
  const remaining = upstream.headers.get('x-ratelimit-remaining');
  if (remaining) headers.set('x-ratelimit-remaining', remaining);
  return new Response(upstream.status === 204 ? null : await upstream.arrayBuffer(), { status: upstream.status, headers });
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const PUT = forward;
export const DELETE = forward;
