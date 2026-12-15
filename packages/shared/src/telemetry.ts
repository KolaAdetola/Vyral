/**
 * Scrubbing for Sentry events, used by the web app (browser and server) and the worker before
 * anything leaves the process (CLAUDE.md rule 2: never send tokens or platform request/response
 * bodies anywhere). Plain structural types, so this file doesn't depend on a Sentry package.
 *
 * What it does:
 * - drops request cookies, headers (except the user agent), bodies and query strings
 * - strips the query string and fragment from every URL (Google's revoke call, signed storage
 *   links and OAuth callbacks all carry secrets there)
 * - replaces values under secret-looking keys, and token-shaped strings anywhere, with "[redacted]"
 * - keeps only the user's id
 */

const REDACTED = "[redacted]";

/** Keys whose values are never sent, at any depth. */
const SECRET_KEY = /token|secret|password|passwd|authorization|cookie|code_?verifier|signature|credential|api[-_]?key|session/i;

/** Token shapes: Google access and refresh tokens, TikTok tokens, bearer headers, JWTs, signed-URL params. */
const TOKEN_PATTERNS: RegExp[] = [
  /ya29\.[\w.-]+/g,
  /1\/\/[\w.-]{20,}/g,
  /\b(?:act|rft)\.[\w.!*-]{10,}/g,
  /Bearer\s+[\w.~+/=-]+/gi,
  /eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g,
  /X-Amz-(?:Signature|Credential|Security-Token)=[^&\s"]+/gi,
];

const URL_IN_TEXT = /\bhttps?:\/\/[^\s"'<>]+/g;

/** "https://a.b/c?token=x#y" → "https://a.b/c". */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** Token-shaped substrings and URL query strings inside free text. */
export function redactText(text: string): string {
  let out = text.replace(URL_IN_TEXT, (u) => stripQuery(u));
  for (const p of TOKEN_PATTERNS) out = out.replace(p, REDACTED);
  return out;
}

const MAX_DEPTH = 8;

/** Deep copy with secret keys and token strings removed. URLs under a `url` key lose their query. */
export function scrubValue(value: unknown, key = "", depth = 0): unknown {
  if (key && SECRET_KEY.test(key)) return REDACTED;
  if (typeof value === "string") return /url$|^href$|^uri$/i.test(key) ? redactText(stripQuery(value)) : redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[truncated]";
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, "", depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = scrubValue(v, k, depth + 1);
  return out;
}

interface ScrubbableRequest {
  url?: string;
  query_string?: unknown;
  cookies?: unknown;
  headers?: Record<string, string>;
  data?: unknown;
  [k: string]: unknown;
}

export interface ScrubbableEvent {
  request?: ScrubbableRequest;
  user?: { id?: string | number; [k: string]: unknown };
  breadcrumbs?: { message?: string; data?: Record<string, unknown>; [k: string]: unknown }[];
  [k: string]: unknown;
}

function scrubRequest(req: ScrubbableRequest): ScrubbableRequest {
  const ua = req.headers?.["user-agent"] ?? req.headers?.["User-Agent"];
  const rest = { ...req };
  delete rest.cookies;
  delete rest.data;
  delete rest.query_string;
  delete rest.headers;
  const out = scrubValue(rest) as ScrubbableRequest;
  if (req.url) out.url = stripQuery(req.url);
  if (ua) out.headers = { "user-agent": ua };
  return out;
}

/** One breadcrumb (console line, fetch, navigation). Bodies are dropped; URLs lose their query. */
export function scrubBreadcrumb<T extends { message?: string; data?: Record<string, unknown> }>(crumb: T): T {
  const out = { ...crumb };
  if (typeof out.message === "string") out.message = redactText(out.message);
  if (out.data) {
    const data = { ...out.data };
    for (const k of Object.keys(data)) if (/body|payload|response|request/i.test(k)) delete data[k];
    if (typeof data.from === "string") data.from = stripQuery(data.from);
    if (typeof data.to === "string") data.to = stripQuery(data.to);
    out.data = scrubValue(data) as Record<string, unknown>;
  }
  return out;
}

/** The whole event: errors, messages and transactions (spans are plain nested objects, so scrubValue covers them). */
export function scrubEvent<T extends object>(event: T): T {
  const { request, user, breadcrumbs, ...rest } = event as ScrubbableEvent;
  const out = scrubValue(rest) as T;
  const o = out as ScrubbableEvent;
  if (request) o.request = scrubRequest(request);
  if (user?.id !== undefined) o.user = { id: user.id };
  if (breadcrumbs) o.breadcrumbs = breadcrumbs.map(scrubBreadcrumb);
  return out;
}

/**
 * One span (Sentry sends spans one by one by default, through `beforeSendSpan`, not with the
 * transaction). Same rules: secret keys redacted, URLs without queries, token strings removed.
 */
export function scrubSpan<T extends object>(span: T): T {
  return scrubValue(span) as T;
}

/** Shared Sentry options for every runtime. The DSN decides whether Sentry is on at all. */
export const SENTRY_BASE_OPTIONS = {
  // No IP addresses, cookies or request bodies, whatever an integration would add by default.
  sendDefaultPii: false,
  maxBreadcrumbs: 50,
} as const;

/** Sentry's environment name: SENTRY_ENVIRONMENT, else the deploy stage, else development. */
export function sentryEnvironment(env: Record<string, string | undefined>): string {
  return env.SENTRY_ENVIRONMENT || env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || env.VERCEL_ENV || env.NODE_ENV || "development";
}
