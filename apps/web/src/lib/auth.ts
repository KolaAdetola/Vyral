/**
 * Auth.js v5: Google sign-in with JWT sessions (PHASES.md: Google only for the MVP).
 *
 * Google SIGN-IN here is identity only (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET). It is a completely
 * separate flow from connecting a YouTube or TikTok account for publishing (CLAUDE.md rule 3).
 *
 * Dev sign-in: with AUTH_DEV_LOGIN=true outside production, a "sign in as a seeded user" provider
 * is added so the app can be built and tested with no Google client (docs/NO_COST_MODE.md).
 * It is never available in production, whatever the env says.
 */
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import type { Provider } from "next-auth/providers";
import { prisma } from "@vywal/db";
import { provisionUser } from "./provision";

export const DEV_LOGIN_PROVIDER = "dev-login";

export function devLoginEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AUTH_DEV_LOGIN === "true" && env.NODE_ENV !== "production";
}

export function googleSignInConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET);
}

function providers(): Provider[] {
  const list: Provider[] = [];
  if (googleSignInConfigured()) list.push(Google);
  if (devLoginEnabled()) {
    list.push(
      Credentials({
        id: DEV_LOGIN_PROVIDER,
        name: "Dev sign-in",
        credentials: { email: { label: "Email", type: "email" } },
        // Dev only: signs in as an existing (seeded) user by email, no password.
        async authorize(credentials) {
          if (!devLoginEnabled()) return null;
          const email = String(credentials?.email ?? "").trim().toLowerCase();
          if (!email) return null;
          const user = await prisma.user.findUnique({ where: { email } });
          return user ? { id: user.id, email: user.email, name: user.name } : null;
        },
      }),
    );
  }
  return list;
}

declare module "next-auth" {
  interface Session {
    user: { id: string; email?: string | null; name?: string | null; image?: string | null };
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login", error: "/login" },
  providers: providers(),
  callbacks: {
    async signIn({ account, profile }) {
      // Only accept Google accounts with a verified email.
      if (account?.provider === "google") return profile?.email_verified === true;
      return account?.provider === DEV_LOGIN_PROVIDER;
    },
    async jwt({ token, user, account, profile }) {
      if (account?.provider === "google" && profile?.email) {
        token.uid = await provisionUser(prisma, {
          provider: "google",
          providerAccountId: account.providerAccountId,
          email: profile.email,
          name: profile.name,
          image: typeof profile.picture === "string" ? profile.picture : null,
        });
      } else if (account?.provider === DEV_LOGIN_PROVIDER && user?.id) {
        token.uid = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (typeof token.uid === "string") session.user.id = token.uid;
      return session;
    },
  },
});
