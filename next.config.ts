// SPDX-License-Identifier: GPL-3.0-only

import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";

execFileSync(process.execPath, ["scripts/patch-sui-move-builder.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/build-preview-runtime.mjs"], { stdio: "inherit" });

const nextConfig: NextConfig = {
  // pg and ioredis use Node builtins. Leaving them external avoids a broken server bundle.
  serverExternalPackages: ["pg", "ioredis"],
  // The full-stack preview runs in a sandboxed iframe with an opaque origin, so its runtime modules need CORS.
  async headers() {
    return [
      {
        source: "/yp-runtime/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=3600" },
        ],
      },
    ];
  },
  // /docs reads the root docs/ folder at build time. Keep those files in the deploy trace.
  outputFileTracingIncludes: {
    '/docs': ['./docs/**/*'],
    '/docs/[slug]': ['./docs/**/*'],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
