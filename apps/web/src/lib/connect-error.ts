import type { StateFailure } from "./oauth-state";

/** Why connecting a platform account failed. The code goes in the /app/accounts?error= redirect. */
export type ConnectFailure = StateFailure | "denied" | "exchange" | "config" | "no_channel" | "scope";

export class ConnectError extends Error {
  constructor(readonly code: ConnectFailure) {
    super(code);
    this.name = "ConnectError";
  }
}
