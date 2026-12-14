/**
 * Browser-side upload helpers, shared by <VideoUpload> and the /spike page. The bytes go straight
 * from the browser to storage (R2, or /api/dev-storage in mock mode), never through our server.
 */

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

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `Request failed (HTTP ${res.status})`), { status: res.status, errorType: data.errorType });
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
