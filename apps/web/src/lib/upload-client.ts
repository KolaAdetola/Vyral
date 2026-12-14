/**
 * Browser-side upload helpers, shared by <VideoUpload> and the /spike page. The bytes go straight
 * from the browser to storage (R2, or /api/dev-storage in mock mode), never through our server.
 */
import { PutError, UploadCancelled } from "./upload-engine";

/** Reads the duration from the file itself, so it can be checked before uploading. */
export function readDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("video");
    const url = URL.createObjectURL(file);
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(el.duration);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Couldn't read this video. Use an MP4 or MOV file."));
    };
    el.src = url;
  });
}

/** PUT one multipart part and return its ETag. */
export function putPart(url: string, body: Blob, onProgress: (pct: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      // R2's bucket CORS must expose ETag, or this header reads as null.
      const etag = xhr.getResponseHeader("ETag");
      if (xhr.status >= 300) reject(new Error(`Upload failed (HTTP ${xhr.status}). Try again.`));
      else if (!etag) reject(new Error("Upload finished but storage sent no ETag (check the bucket's CORS)."));
      else resolve(etag);
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.send(body);
  });
}

/**
 * PUT one part of a resumable upload. No ETag needed: the server lists stored parts itself.
 * Failures say what to do next: `expired` (re-sign), `network`/`retryable` (back off and retry),
 * `fatal` (stop).
 */
export function putBlob(url: string, body: Blob, onBytes: (loaded: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new UploadCancelled());
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    const settle = (fn: () => void) => {
      signal.removeEventListener("abort", onAbort);
      fn();
    };
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    xhr.onload = () =>
      settle(() => {
        const s = xhr.status;
        if (s >= 200 && s < 300) resolve();
        else if (s === 403) reject(new PutError("expired", "The upload link expired."));
        else if (s === 408 || s === 429 || s >= 500) reject(new PutError("retryable", `Storage is busy (HTTP ${s}).`));
        else reject(new PutError("fatal", `Storage refused the upload (HTTP ${s}).`));
      });
    xhr.onerror = () => settle(() => reject(new PutError("network", "The connection dropped during the upload.")));
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => settle(() => reject(new UploadCancelled()));
    xhr.send(body);
  });
}

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  return requestJson<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export const getJson = <T>(path: string) => requestJson<T>(path, { method: "GET" });

async function requestJson<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error ?? `Request failed (HTTP ${res.status})`), {
      status: res.status,
      errorType: data.errorType,
      missing: data.missing,
    });
  }
  return data as T;
}

/** UUID v4 that also works on plain-http LAN addresses, where crypto.randomUUID is missing. */
export function newRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
