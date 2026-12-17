# yp. runner

A separate Vite app that runs yp. projects with Node inside a WebContainer. It is cross-origin isolated (COOP same-origin, COEP credentialless), so it is deployed on its own domain and never changes headers on the main yp. app.

## Develop

```sh
cd runner
npm install
npm run dev   # http://localhost:5173, which yp. uses by default in development
```

## Deploy on Vercel

1. New Vercel project from the same repo, Root Directory `runner` (framework: Vite).
2. Set `VITE_ALLOWED_ORIGINS` to the yp. URL, for example `https://yp.cybwithflourish.tech`.
3. Add the domain, for example `run.yp.cybwithflourish.tech`.
4. On the yp. project, set `NEXT_PUBLIC_RUNNER_URL` to that domain and redeploy.

## Protocol

`src/protocol.ts` is a copy of `src/lib/runner-protocol.ts` in yp. Edit the yp. copy, then copy it here (a yp. test checks they match).

WebContainers are free for open source and non-commercial use; a commercial product needs a StackBlitz license.
