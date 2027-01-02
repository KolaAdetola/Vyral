import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { cx } from "@/components/ui";
import { LEGAL_CONTACT_EMAIL, LEGAL_OPERATOR } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy policy · Vywal" };

const GOOGLE_PRIVACY = "https://policies.google.com/privacy";
const GOOGLE_PERMISSIONS = "https://security.google.com/settings/security/permissions";
const YOUTUBE_TERMS = "https://www.youtube.com/t/terms";
const GOOGLE_USER_DATA_POLICY = "https://developers.google.com/terms/api-services-user-data-policy";
const TIKTOK_PRIVACY = "https://www.tiktok.com/legal/privacy-policy";

function Ext({ href, children, className }: { href: string; children: string; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cx("text-accent-700 hover:text-accent", className)}>
      {children}
    </a>
  );
}

/**
 * Written to match what the code stores (CLAUDE.md, docs/YOUTUBE.md, docs/TIKTOK.md) and the
 * disclosures Google's and YouTube's API policies ask for.
 */
export default function PrivacyPage() {
  const contact = (
    <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="text-accent-700 hover:text-accent">
      {LEGAL_CONTACT_EMAIL}
    </a>
  );

  return (
    <LegalPage
      current="/privacy"
      title="Privacy policy"
      updated="1 January 2027"
      intro="Vywal lets creators upload a video once, publish it to YouTube and TikTok, and see how each post performs. This page explains what we collect, why, who else handles it, and how to delete it."
      sections={[
        {
          id: "who",
          title: "Who we are",
          body: (
            <p>
              Vywal is operated by {LEGAL_OPERATOR}, an individual based in Nigeria (&quot;we&quot;, &quot;us&quot;). We
              are the data controller for the personal information described in this policy. You can reach us at{" "}
              {contact}.
            </p>
          ),
        },
        {
          id: "collect",
          title: "What we collect",
          body: (
            <ul>
              <li>
                Account details. If you sign in with Google, your name, email address and profile picture. If you sign
                up with email, your email address and a password. We never store your password itself, only a one-way
                hash that cannot be turned back into the password. We also store a record of whether your email is
                verified.
              </li>
              <li>Your workspace: its name and who it&apos;s for.</li>
              <li>Your theme choice (System, Light or Dark), if you pick one, so it follows you to each device.</li>
              <li>
                Whether you want product update emails. It&apos;s off unless you turn it on in Settings, and every such email has a link
                that turns it off again.
              </li>
              <li>
                Your content: the videos you upload, their size and length, and the title, caption and settings you choose for each post.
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
              <p>
                We use your email address to verify your account, reset your password and send you messages about your
                account and posts, such as a failed publish. We do not send marketing email without asking you first.
              </p>
            </>
          ),
        },
        {
          id: "waitlist",
          title: "Waitlist",
          body: (
            <>
              <p>
                If you join the waitlist on our home page, we collect your email address and, if you choose to answer,
                what describes you best and where you post. We also record when you agreed to be emailed.
              </p>
              <p>
                We use them only to email you about your early access (that you&apos;re on the list, and your invite when
                it&apos;s ready) and to understand who Vywal is for. We don&apos;t share them with anyone except the
                services that run the waitlist: Supabase stores them, Resend sends the emails, and Cloudflare Turnstile
                checks that the form is sent by a person, not a bot.
              </p>
              <p>
                We keep your waitlist entry until you&apos;re invited and create your account, or until you unsubscribe
                and ask us to delete it, and never longer than 12 months. After that it is deleted.
              </p>
              <p>
                Every waitlist and invite email has an unsubscribe link. On that page you can also delete your entry
                straight away, or email {contact} and we&apos;ll do it for you.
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
                Vywal uses YouTube API Services. When you connect a YouTube channel, we can upload videos you choose and
                read your channel name, picture and video statistics. We cannot edit or delete videos that are already
                on your channel.
              </p>
              <p>
                Vywal&apos;s use and transfer to any other app of information received from Google APIs will adhere to
                the <Ext href={GOOGLE_USER_DATA_POLICY}>Google API Services User Data Policy</Ext>, including the Limited
                Use requirements.
              </p>
              <p>
                By connecting YouTube you also agree to the <Ext href={YOUTUBE_TERMS}>YouTube Terms of Service</Ext> and
                acknowledge the <Ext href={GOOGLE_PRIVACY}>Google Privacy Policy</Ext>.
              </p>
              <p>
                You can revoke Vywal&apos;s access to your Google account at any time at{" "}
                <Ext href={GOOGLE_PERMISSIONS} className="break-all">
                  {GOOGLE_PERMISSIONS}
                </Ext>, or by disconnecting YouTube inside Vywal.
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
                <li>Resend, which sends our verification, password reset, waitlist, invite and product update emails.</li>
                <li>Cloudflare Turnstile, which checks that the waitlist form is sent by a person, not a bot.</li>
                <li>YouTube and TikTok, which receive the videos and details you choose to publish.</li>
              </ul>
              <p>We may also disclose data if the law requires it.</p>
            </>
          ),
        },
        {
          id: "storage",
          title: "Where your data is stored",
          body: (
            <p>
              We use service providers whose servers are outside Nigeria, including in the European Union and the United
              States. By using Vywal you understand that your information may be transferred and stored there. We only
              use providers that protect data to a reasonable standard, and we only share what each one needs to do its
              job.
            </p>
          ),
        },
        {
          id: "cookies",
          title: "Cookies",
          body: (
            <p>
              Vywal uses only the cookies it needs to keep you signed in, to protect sign-in and account connections, and
              to keep an invite link working while you sign up with Google. One more remembers your theme (System, Light
              or Dark) so pages open in it. We don&apos;t use advertising or tracking cookies.
            </p>
          ),
        },
        {
          id: "retention",
          title: "How long we keep it",
          body: (
            <>
              <ul>
                <li>Your account, videos, posts and statistics: until you delete them or your account.</li>
                <li>Access keys for a platform: until you disconnect that account, when they are deleted.</li>
                <li>
                  Your waitlist entry: until you&apos;re invited and create your account, or you unsubscribe and delete it,
                  and never longer than 12 months.
                </li>
                <li>
                  When you delete your account, we delete it with your workspace, videos, posts and statistics straight
                  away, and remove Vywal&apos;s access at YouTube and TikTok. Posts already published stay on those
                  platforms; delete them there.
                </li>
              </ul>
              <p>
                When you delete your account we remove your workspace data and revoke platform access straight away.
                Copies in our backups are removed within 30 days. Videos already published on YouTube or TikTok stay
                there until you remove them on that platform.
              </p>
            </>
          ),
        },
        {
          id: "rights",
          title: "Your rights and choices",
          body: (
            <p>
              Under the Nigeria Data Protection Act 2023, and in line with good practice elsewhere, you can: ask for a copy
              of your information; ask us to correct it; ask us to delete it; object to how we use it; and withdraw your
              consent at any time. You can disconnect YouTube or TikTok from Connected accounts, and delete your account
              in Settings. To make any other request, email {contact}. We will reply within 30 days. If you are unhappy
              with our reply, you can complain to the Nigeria Data Protection Commission.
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
          body: (
            <p>
              Questions or requests about your privacy: {LEGAL_OPERATOR}, {contact}.
            </p>
          ),
        },
      ]}
    />
  );
}
