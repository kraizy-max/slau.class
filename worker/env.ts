import type { SessionUser } from '../shared/types';

export interface Bindings extends Env {
  /** Set with `wrangler secret put GOOGLE_CLIENT_SECRET`, or in .dev.vars locally. */
  GOOGLE_CLIENT_SECRET?: string;
  /** Set in wrangler.jsonc vars. */
  DEFAULT_PASSWORD: string;
  /** The built React app and its public files (the logo is read from here to brand PDFs). */
  ASSETS: Fetcher;
}

export interface AppEnv {
  Bindings: Bindings;
  Variables: {
    /** Set by loadSession when someone is signed in. Read it through `signedInUser(c)`. */
    user: SessionUser | undefined;
    sessionId: string | undefined;
  };
}
