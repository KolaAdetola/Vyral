/** Only same-site paths inside the app, so ?next= can't be used as an open redirect. */
export function safeNext(value: unknown): string {
  return typeof value === "string" && /^\/app(\/[\w\-/]*)?$/.test(value) ? value : "/app";
}
