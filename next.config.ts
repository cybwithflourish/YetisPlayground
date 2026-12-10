// SPDX-License-Identifier: GPL-3.0-only

import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";

execFileSync(process.execPath, ["scripts/patch-sui-move-builder.mjs"], { stdio: "inherit" });

const nextConfig: NextConfig = {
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
