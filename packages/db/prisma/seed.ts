/**
 * Seed data for local dev and the workspace-isolation tests.
 * Two workspaces with different members so cross-workspace leaks are easy to spot.
 *
 * The YouTube and TikTok accounts in seed_ws_a are "mock-connected" (docs/NO_COST_MODE.md): their
 * tokens are FAKE strings, encrypted with TOKEN_ENCRYPTION_KEY like real ones, so the publish job
 * can decrypt them and PLATFORM_DRIVER=mock can publish without connect:youtube.
 */
import { PrismaClient, Role, Platform, PostTargetStatus } from "@prisma/client";
import { encryptToken } from "../src/crypto";

const prisma = new PrismaClient();
const FAKE_HASH = "seed-not-a-real-password-hash"; // replace with Auth.js hashing once auth lands

/** Fresh fake tokens, encrypted. Re-seeding also repairs accounts seeded before encryption. */
function mockTokens(label: string) {
  return {
    encryptedAccessToken: encryptToken(`mock_access_${label}`),
    encryptedRefreshToken: encryptToken(`mock_refresh_${label}`),
    tokenExpiresAt: new Date(Date.now() + 3600_000),
    status: "ACTIVE" as const,
  };
}

async function main() {
  if (!process.env.TOKEN_ENCRYPTION_KEY) {
    throw new Error(
      "TOKEN_ENCRYPTION_KEY is not set. Generate one with `openssl rand -base64 32` and add it to .env.",
    );
  }

  const [kola, femi, manager] = await Promise.all(
    [
      { email: "kola@example.com", name: "Kola" },
      { email: "femi@example.com", name: "Femi" },
      { email: "manager@example.com", name: "Social Manager" },
    ].map((u) =>
      prisma.user.upsert({
        where: { email: u.email },
        update: {},
        create: { ...u, passwordHash: FAKE_HASH, emailVerified: new Date() },
      }),
    ),
  );

  // Workspace A: Kola admin, Femi editor
  const wsA = await prisma.workspace.upsert({
    where: { id: "seed_ws_a" },
    update: {},
    create: { id: "seed_ws_a", name: "Vywal Studio" },
  });
  // Workspace B: manager admin, Kola viewer (tests a user in two workspaces with different roles)
  const wsB = await prisma.workspace.upsert({
    where: { id: "seed_ws_b" },
    update: {},
    create: { id: "seed_ws_b", name: "Client: Lagos Eats" },
  });

  const memberships: [string, string, Role][] = [
    [kola!.id, wsA.id, Role.ADMIN],
    [femi!.id, wsA.id, Role.EDITOR],
    [manager!.id, wsB.id, Role.ADMIN],
    [kola!.id, wsB.id, Role.VIEWER],
  ];
  for (const [userId, workspaceId, role] of memberships) {
    await prisma.membership.upsert({
      where: { userId_workspaceId: { userId, workspaceId } },
      update: { role },
      create: { userId, workspaceId, role },
    });
  }

  const yt = await prisma.socialAccount.upsert({
    where: {
      workspaceId_platform_externalAccountId: {
        workspaceId: wsA.id,
        platform: Platform.YOUTUBE,
        externalAccountId: "UC_seed_channel",
      },
    },
    update: mockTokens("youtube"),
    create: {
      workspaceId: wsA.id,
      platform: Platform.YOUTUBE,
      externalAccountId: "UC_seed_channel",
      displayName: "Vywal Studio (YouTube)",
      ...mockTokens("youtube"),
    },
  });
  const tt = await prisma.socialAccount.upsert({
    where: {
      workspaceId_platform_externalAccountId: {
        workspaceId: wsA.id,
        platform: Platform.TIKTOK,
        externalAccountId: "tt_seed_user",
      },
    },
    update: mockTokens("tiktok"),
    create: {
      workspaceId: wsA.id,
      platform: Platform.TIKTOK,
      externalAccountId: "tt_seed_user",
      displayName: "@vywalstudio",
      ...mockTokens("tiktok"),
    },
  });

  const video = await prisma.video.upsert({
    where: { id: "seed_video_1" },
    update: {},
    create: {
      id: "seed_video_1",
      workspaceId: wsA.id,
      uploadedBy: kola!.id,
      r2Key: `${wsA.id}/seed_video_1.mp4`,
      mimeType: "video/mp4",
      durationSec: 24,
      sizeBytes: BigInt(8_400_000),
      status: "READY",
    },
  });

  const post = await prisma.post.upsert({
    where: { id: "seed_post_1" },
    update: {},
    create: {
      id: "seed_post_1",
      workspaceId: wsA.id,
      videoId: video.id,
      createdBy: kola!.id,
      sharedTitle: "Behind the scenes",
      sharedCaption: "Posted once, published everywhere. #vywal",
    },
  });

  const published = await prisma.postTarget.upsert({
    where: { id: "seed_target_yt" },
    update: {},
    create: {
      id: "seed_target_yt",
      workspaceId: wsA.id,
      postId: post.id,
      socialAccountId: yt.id,
      status: PostTargetStatus.PUBLISHED,
      externalPostId: "yt_seed_abc",
      externalPostUrl: "https://youtube.com/watch?v=yt_seed_abc",
      publishedAt: new Date(),
    },
  });
  await prisma.postTarget.upsert({
    where: { id: "seed_target_tt" },
    update: {},
    create: {
      id: "seed_target_tt",
      workspaceId: wsA.id,
      postId: post.id,
      socialAccountId: tt.id,
      status: PostTargetStatus.FAILED,
      errorType: "AUTH_EXPIRED",
      errorMessage: "TikTok access expired. Reconnect the account.",
      attempts: 1,
      platformOptions: { privacyLevel: "SELF_ONLY", disableComment: false },
    },
  });

  // Metric snapshots over time (append-only): growth can be charted
  const existing = await prisma.metric.count({ where: { postTargetId: published.id } });
  if (existing === 0) {
    await prisma.metric.createMany({
      data: [120, 480, 1310].map((views, i) => ({
        workspaceId: wsA.id,
        postTargetId: published.id,
        fetchedAt: new Date(Date.now() - (2 - i) * 86_400_000),
        views,
        likes: Math.round(views * 0.08),
        comments: Math.round(views * 0.01),
        shares: Math.round(views * 0.005),
      })),
    });
  }

  console.log("Seeded: 3 users, 2 workspaces, 2 social accounts, 1 video, 1 post, 2 targets.");
  console.log(`Mock-connected accounts in ${wsA.id}: YOUTUBE ${yt.id}, TIKTOK ${tt.id}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
