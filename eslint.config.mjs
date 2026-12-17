// SPDX-License-Identifier: GPL-3.0-only

import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // The playground reads browser storage after mount and stamps saves with the clock.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/purity': 'off',
      '@next/next/no-img-element': 'off',
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'public/yp-runtime/**',
    // The WebContainer runner is a separate Vite app with its own tsconfig and build.
    'runner/**',
  ]),
]);

export default eslintConfig;
