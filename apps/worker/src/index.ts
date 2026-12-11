import { createServer } from "node:http";
import { decryptToken, encryptToken } from "@vywal/db";
import { QUEUES, type PublishJobData } from "@vywal/shared";
import { PgBossQueue, getStorage } from "@vywal/shared/server";
import { YouTubeAdapter } from "./adapters/youtube";
import { handlePublish, type Logger } from "./jobs/publish";
import { prismaPublishStore } from "./jobs/publish-store";

const server = createServer((request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("ok");
    return;
  }

  response.writeHead(404);
  response.end();
});

const port = Number(process.env.PORT ?? 3001);
server.listen(port, () => {
  console.log(`Worker listening on port ${port}`);
});

/** Structured logs with ids and error types only. Never pass tokens or platform bodies here. */
const log: Logger = {
  info: (msg, fields) => console.log(JSON.stringify({ level: "info", msg, ...fields })),
  warn: (msg, fields) => console.warn(JSON.stringify({ level: "warn", msg, ...fields })),
};

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

let queue: PgBossQueue | undefined;

async function startJobs() {
  queue = new PgBossQueue();
  const adapters = {
    YOUTUBE: new YouTubeAdapter({
      clientId: requireEnv("YOUTUBE_CLIENT_ID"),
      clientSecret: requireEnv("YOUTUBE_CLIENT_SECRET"),
    }),
  };
  await queue.work<PublishJobData>(
    QUEUES.publish,
    handlePublish({
      storeFor: prismaPublishStore,
      adapters,
      signVideoUrl: (key) => getStorage().signGet(key),
      encrypt: (plaintext) => encryptToken(plaintext),
      decrypt: (stored) => decryptToken(stored),
      log,
    }),
  );
  log.info("worker: listening for publish jobs");
}

startJobs().catch((e: Error) => {
  // Keep /health up so the host doesn't crash-loop; the message says what's missing.
  console.error("worker: failed to start jobs:", e.message);
});

async function shutdown() {
  server.close();
  await queue?.stop();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
