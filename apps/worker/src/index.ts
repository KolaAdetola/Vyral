// Sentry first, so it sees everything that follows.
import { flushSentry, reportJobError } from "./instrument";
import { createServer } from "node:http";
import { decryptToken, encryptToken } from "@vywal/db";
import {
  EMAIL_CAMPAIGN_JOB_OPTIONS,
  QUEUES,
  emailDailyCap,
  emailSendRate,
  type EmailCampaignJobData,
  type MetricsJobData,
  type PublishJobData,
} from "@vywal/shared";
import {
  PgBossQueue,
  adminEmails,
  appBaseUrl,
  assertDriversAllowed,
  emailHash,
  getEmailDriver,
  getStorage,
  inviteLink,
  mockModeInfo,
  newInviteCode,
  unsubscribeHeaders,
  unsubscribeLink,
  unsubscribeSecret,
} from "@vywal/shared/server";
import { createAdapters } from "./adapters";
import { handleEmailCampaign } from "./jobs/email-campaign";
import { prismaCampaignStore } from "./jobs/email-campaign-store";
import { handleMetrics } from "./jobs/metrics";
import { prismaMetricsStore } from "./jobs/metrics-store";
import { handlePublish, type Logger } from "./jobs/publish";
import { prismaPublishStore } from "./jobs/publish-store";

// A mock driver must never reach real users: refuse to start at all (docs/NO_COST_MODE.md).
try {
  assertDriversAllowed();
} catch (e) {
  console.error(`worker: ${(e as Error).message}`);
  process.exit(1);
}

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

let queue: PgBossQueue | undefined;

async function startJobs() {
  const drivers = mockModeInfo();
  queue = new PgBossQueue();
  if (drivers.active) {
    log.warn("worker: MOCK MODE", {
      storage: drivers.storage,
      platforms: drivers.platforms,
      // Only jobs a mock web app queued: never live jobs, even against the live database.
      queue: queue.nameFor(QUEUES.publish),
    });
  }
  const adapters = createAdapters(
    process.env,
    undefined,
    (msg) => log.warn(`worker: ${msg}`),
    (msg, fields) => log.info(`worker: ${msg}`, fields),
  );
  const storage = getStorage();
  await queue.work<PublishJobData>(
    QUEUES.publish,
    handlePublish({
      storeFor: prismaPublishStore,
      adapters,
      signVideoUrl: (key) => storage.signGet(key),
      encrypt: (plaintext) => encryptToken(plaintext),
      decrypt: (stored) => decryptToken(stored),
      log,
      reportError: reportJobError,
      enqueueMetrics: (data, opts) => queue!.enqueue(QUEUES.metrics, data, opts),
    }),
  );
  await queue.work<MetricsJobData>(
    QUEUES.metrics,
    handleMetrics({
      storeFor: prismaMetricsStore,
      adapters,
      enqueue: (data, opts) => queue!.enqueue(QUEUES.metrics, data, opts),
      encrypt: (plaintext) => encryptToken(plaintext),
      decrypt: (stored) => decryptToken(stored),
      log,
    }),
  );
  const admins = adminEmails();
  const linkKind = (kind: "WAITLIST" | "USER") => (kind === "WAITLIST" ? "waitlist" : "user") as "waitlist" | "user";
  await queue.work<EmailCampaignJobData>(
    QUEUES.emailCampaign,
    handleEmailCampaign({
      store: prismaCampaignStore({ hash: (email) => emailHash(email), adminEmails: admins }),
      email: () => getEmailDriver(),
      baseUrl: () => appBaseUrl(),
      links: {
        unsubscribe: (kind, id) => unsubscribeLink(appBaseUrl(), unsubscribeSecret(process.env, linkKind(kind)), id, linkKind(kind)),
        headers: (kind, id) => unsubscribeHeaders(appBaseUrl(), unsubscribeSecret(process.env, linkKind(kind)), id, linkKind(kind)),
      },
      newInvite: (base) => {
        const { code, codeHash } = newInviteCode();
        return { link: inviteLink(base, code), codeHash };
      },
      isAdminAddress: (email) => admins.has(email.trim().toLowerCase()),
      enqueueResume: (data, startAfter, singletonKey) =>
        queue!.enqueue(QUEUES.emailCampaign, data, { ...EMAIL_CAMPAIGN_JOB_OPTIONS, startAfter, singletonKey }),
      cap: emailDailyCap(),
      rate: emailSendRate(),
      now: () => new Date(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      log,
    }),
  );
  log.info("worker: listening for publish, metrics and email campaign jobs");
}

startJobs().catch((e: Error) => {
  // Keep /health up so the host doesn't crash-loop; the message says what's missing.
  console.error("worker: failed to start jobs:", e.message);
  reportJobError(e, { job: "startup" });
});

async function shutdown() {
  server.close();
  await queue?.stop();
  await flushSentry();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
