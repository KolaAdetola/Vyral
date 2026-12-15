import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { contactEmail } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy policy · Vywal" };

const GOOGLE_PRIVACY = "https://policies.google.com/privacy";
const GOOGLE_PERMISSIONS = "https://myaccount.google.com/permissions";
const GOOGLE_USER_DATA_POLICY = "https://developers.google.com/terms/api-services-user-data-policy";
const TIKTOK_PRIVACY = "https://www.tiktok.com/legal/privacy-policy";

function Ext({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent-700 hover:text-accent">
      {children}
    </a>
  );
}

/**
 * Written to match what the code stores (CLAUDE.md, docs/YOUTUBE.md, docs/TIKTOK.md) and the
 * disclosures Google's and YouTube's API policies ask for. A draft: have it checked before launch.
 */
export default function PrivacyPage() {
  const email = contactEmail();
  const contact = email ? (
    <a href={`mailto:${email}`} className="text-accent-700 hover:text-accent">
      {email}
    </a>
  ) : (
    "the contact address on this page"
  );

  return (
    <LegalPage
      current="/privacy"
      title="Privacy policy"
      updated="(not yet published)"
      intro="Vywal lets creators upload a video once, publish it to YouTube and TikTok, and see how each post performs. This page explains what we collect, why, who else handles it, and how to delete it."
      sections={[
        {
          id: "collect",
          title: "What we collect",
          body: (
            <ul>
              <li>Your account: your name, email address and profile picture from Google sign-in.</li>
              <li>Your workspace: its name and who it&apos;s for.</li>
              <li>
                Your content: the videos you upload, their size and length, and the title, caption and settings you
                choose for each post.
              </li>
              <li>
                For each YouTube or TikTok account you connect: its id, name and profile picture, the access keys that
                let Vywal post for you, and the views, likes, comments and shares of posts made with Vywal.
              </li>
            </ul>
          ),
        },
        {
          id: "use",
          title: "How we use it",
          body: (
            <>
              <p>
                Only to run Vywal for you: to sign you in, publish the posts you ask us to publish, and show you how they
                perform. Vywal posts only when you press Publish. We don&apos;t sell your data, show ads, or use your
                videos or platform data for anything else, including training AI models.
              </p>
              <p>
                Access keys for YouTube and TikTok are stored encrypted and are used only at the moment Vywal talks to
                that platform for you.
              </p>
            </>
          ),
        },
        {
          id: "youtube",
          title: "YouTube and Google",
          body: (
            <>
              <p>
                Vywal uses YouTube API Services. When you connect a YouTube channel, Vywal can upload videos to it and
                read your channel&apos;s name and picture and the statistics of videos posted with Vywal. It can&apos;t
                edit or delete your existing videos. Google&apos;s handling of your data is covered by the{" "}
                <Ext href={GOOGLE_PRIVACY}>Google Privacy Policy</Ext>.
              </p>
              <p>
                Vywal&apos;s use and transfer of information received from Google APIs follows the{" "}
                <Ext href={GOOGLE_USER_DATA_POLICY}>Google API Services User Data Policy</Ext>, including its Limited
                Use requirements.
              </p>
              <p>
                You can remove Vywal&apos;s access at any time by disconnecting the channel in Vywal, or from your{" "}
                <Ext href={GOOGLE_PERMISSIONS}>Google account permissions page</Ext>. Signing in with Google is separate
                from connecting a YouTube channel: signing in only shares your name, email and picture.
              </p>
            </>
          ),
        },
        {
          id: "tiktok",
          title: "TikTok",
          body: (
            <p>
              When you connect a TikTok account, Vywal can post videos to it and read your username, profile picture
              and the statistics of videos posted with Vywal. TikTok&apos;s handling of your data is covered by the{" "}
              <Ext href={TIKTOK_PRIVACY}>TikTok Privacy Policy</Ext>. You can remove access by disconnecting the account
              in Vywal or from your TikTok app settings.
            </p>
          ),
        },
        {
          id: "sharing",
          title: "Who else handles your data",
          body: (
            <>
              <p>We share your data only with the services that run Vywal, and only so they can do that:</p>
              <ul>
                <li>Supabase, for our database.</li>
                <li>Cloudflare R2, for storing your videos. Videos are private and only reachable with short-lived links.</li>
                <li>Vercel and Render, which host the website and the service that publishes your posts.</li>
                <li>YouTube and TikTok, which receive the videos and details you choose to publish.</li>
              </ul>
              <p>We may also disclose data if the law requires it.</p>
            </>
          ),
        },
        {
          id: "cookies",
          title: "Cookies",
          body: (
            <p>
              Vywal uses only the cookies it needs to keep you signed in and to protect sign-in and account connections.
              We don&apos;t use advertising or tracking cookies.
            </p>
          ),
        },
        {
          id: "retention",
          title: "How long we keep it",
          body: (
            <ul>
              <li>Your account, videos, posts and statistics: until you delete them or your account.</li>
              <li>Access keys for a platform: until you disconnect that account, when they are deleted.</li>
              <li>
                When you delete your account, we delete it with your workspace, videos, posts and statistics straight
                away, and remove Vywal&apos;s access at YouTube and TikTok. Posts already published stay on those
                platforms; delete them there.
              </li>
            </ul>
          ),
        },
        {
          id: "choices",
          title: "Your choices",
          body: (
            <p>
              You can disconnect any platform from the Connected accounts page, and delete your account and all its
              data yourself from Settings in the app. If you can&apos;t sign in, email {contact} from the address on your
              account and we&apos;ll delete it for you. You can also ask us for a copy of your data or to correct it.
            </p>
          ),
        },
        {
          id: "children",
          title: "Children",
          body: (
            <p>
              Vywal is not for children under 13, and you must be old enough to use YouTube and TikTok where you live.
            </p>
          ),
        },
        {
          id: "contact",
          title: "Contact",
          body: email ? <p>Questions or requests: {contact}.</p> : <p>Contact details will be added here.</p>,
        },
      ]}
    />
  );
}
