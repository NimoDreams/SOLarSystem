/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the published files live. Defaults to '/data/v1/' (web/vite.config.ts). */
  readonly VITE_DATA_BASE: string;
  /** '1' when `vite dev` serves the sample snapshot; unset in a production build. */
  readonly VITE_SAMPLE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
