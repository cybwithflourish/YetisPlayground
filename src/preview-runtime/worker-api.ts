// SPDX-License-Identifier: GPL-3.0-only

/** Module worker that answers the preview's fetch('/api/...') calls with handlers from api/*.ts. */

interface ApiMessage {
  id: number;
  url: string;
  params: Record<string, string>;
  request: { method: string; path: string; headers: [string, string][]; body: string | null };
}

const scope = self as unknown as { postMessage: (value: unknown) => void; addEventListener: (type: 'message', fn: (event: MessageEvent) => void) => void };

scope.addEventListener('message', (event) => { void handle(event.data as ApiMessage); });

async function handle(message: ApiMessage) {
  const reply = (status: number, headers: [string, string][], body: string) => scope.postMessage({ id: message.id, status, headers, body });
  try {
    const mod = (await import(/* webpackIgnore: true */ message.url)) as Record<string, unknown>;
    const method = message.request.method.toUpperCase();
    const handler = (mod[method] ?? mod.default) as ((req: Request, ctx: { params: Record<string, string> }) => unknown) | undefined;
    if (typeof handler !== 'function') {
      reply(405, [['content-type', 'application/json']], JSON.stringify({ error: 'No ' + method + ' handler. Export ' + method + ' or a default handler.' }));
      return;
    }
    const request = new Request('https://preview.local' + message.request.path, {
      method,
      headers: message.request.headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : message.request.body ?? undefined,
    });
    const raw = await handler(request, { params: message.params });
    const response = raw instanceof Response ? raw : Response.json(raw ?? null);
    reply(response.status, [...response.headers.entries()], await response.text());
  } catch (error) {
    reply(500, [['content-type', 'application/json']], JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
}
