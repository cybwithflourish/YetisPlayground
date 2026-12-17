/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Comma separated origins allowed to hand projects to the runner. */
  readonly VITE_ALLOWED_ORIGINS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
