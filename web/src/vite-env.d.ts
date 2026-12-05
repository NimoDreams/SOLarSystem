/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the published files live. Defaults to '/data/v1/' (web/vite.config.ts). */
  readonly VITE_DATA_BASE: string;
  /** '1' in `vite dev`; unset in any build, so also in what `vite preview` serves. */
  readonly VITE_SAMPLE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
