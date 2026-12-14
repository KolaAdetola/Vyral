/**
 * DEV ONLY (publish spike): connect a YouTube channel to a workspace without the real OAuth UI,
 * which arrives in PHASES.md step 3.
 *
 *   pnpm --filter @vywal/worker connect:youtube -- --workspace seed_ws_a
 *
 * Uses the YouTube publishing OAuth client (YOUTUBE_CLIENT_ID / SECRET), never the Google sign-in
 * client (CLAUDE.md rule 3). Add http://127.0.0.1:53682/callback to the client's redirect URIs.
 * Tokens are encrypted before they are stored and are never printed (rule 2).
 */
import { createServer } from "node:http";
import { encryptToken, prisma, workspaceDb } from "@vywal/db";

const PORT = 53682;
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
];

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function waitForCode(state: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", REDIRECT_URI);
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const code = url.searchParams.get("code");
      const ok = code && url.searchParams.get("state") === state;
      res.writeHead(ok ? 200 : 400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(ok ? "Vywal: YouTube connected. You can close this tab." : "Vywal: connection failed.");
      server.close();
      if (ok) resolve(code);
      else reject(new Error(`OAuth failed: ${url.searchParams.get("error") ?? "state mismatch"}`));
    });
    server.listen(PORT, "127.0.0.1");
  });
}

async function main() {
  const workspaceId = argValue("--workspace");
  if (!workspaceId) throw new Error("Pass --workspace <workspaceId>");
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) throw new Error(`Workspace ${workspaceId} not found`);

  const clientId = requireEnv("YOUTUBE_CLIENT_ID");
  const clientSecret = requireEnv("YOUTUBE_CLIENT_SECRET");
  requireEnv("TOKEN_ENCRYPTION_KEY");

  const state = crypto.randomUUID();
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();
  console.log(`Open this URL and approve access for workspace "${workspace.name}":\n\n${authUrl}\n`);

  const code = await waitForCode(state);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT_URI,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) throw new Error(`Token exchange failed (HTTP ${tokenRes.status})`);
  const tokens = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope: string;
  };
  if (!tokens.refresh_token) throw new Error("Google returned no refresh token; revoke the app and retry");

  const channelRes = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    { headers: { Authorization: `Bearer ${tokens.access_token}` } },
  );
  if (!channelRes.ok) throw new Error(`Couldn't read the channel (HTTP ${channelRes.status})`);
  const channel = ((await channelRes.json()) as { items?: { id: string; snippet: { title: string } }[] })
    .items?.[0];
  if (!channel) throw new Error("This Google account has no YouTube channel. Create one first.");

  const data = {
    displayName: channel.snippet.title,
    encryptedAccessToken: encryptToken(tokens.access_token),
    encryptedRefreshToken: encryptToken(tokens.refresh_token),
    tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    scopes: tokens.scope.split(" "),
    status: "ACTIVE" as const,
  };
  const account = await workspaceDb(workspaceId).socialAccount.upsert({
    where: {
      workspaceId_platform_externalAccountId: {
        workspaceId,
        platform: "YOUTUBE",
        externalAccountId: channel.id,
      },
    },
    update: data,
    create: { ...data, workspaceId, platform: "YOUTUBE", externalAccountId: channel.id },
  });
  console.log(`Connected "${channel.snippet.title}". socialAccountId: ${account.id}`);
}

main()
  .catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
