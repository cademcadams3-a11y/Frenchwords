/// <reference types="vite/client" />

/** The build's git commit (vite.config.ts), for crash reports. */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** Sentry DSN for French 1000 Speed's crash reports (public: it only allows sending events). */
  readonly VITE_SENTRY_DSN?: string;
  /** Supabase project for sign-in and sync (public: row-level security protects the data). */
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}
