/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * URL base da API, sem barra final (ex.: https://api.exemplo.com).
   * Em desenvolvimento, deixe vazio para usar o proxy do Vite em /api.
   */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
