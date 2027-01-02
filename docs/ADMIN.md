# Admin (/admin)

The admin area is for the Vywal team: platform numbers, the waitlist, and emails to waitlist members and opted-in users. It is not linked from anywhere public.

## Access

- Only emails listed in `ADMIN_EMAILS` (comma-separated, case doesn't matter) get in. Set it on Vercel and on the Render worker.
- Everyone else, signed in or not, gets the normal "page not found" page with a 404 status. Nobody can tell the area exists.
- It's checked twice. The proxy (`apps/web/src/proxy.ts`) checks the signed session cookie on every `/admin` request. Then every page, data read, server action and CSV download checks again on the server (`requireAdmin()` in `apps/web/src/lib/admin.ts`) before touching the database.
- An empty `ADMIN_EMAILS` locks everyone out, admins included.
- The **Admin** link in the profile menu only shows for admins.
- Pages are marked `noindex`.

## Pages

| Page | What's on it |
| --- | --- |
| Overview `/admin` | Six headline numbers, one chart (new users, posts or waitlist joins), **Needs attention** (only what is wrong right now, each linked to its page, or "All clear"), recent sign-ups and posts, and the **Daily numbers CSV** |
| Users `/admin/users` | User numbers, new users per day, how they signed up, verified or not, and the users table with search, paging and **Download CSV** |
| Waitlist `/admin/waitlist` | Waitlist numbers, joins per day, one-off invite links, and the table with per-row **Invite**, **Invite selected** and **Waitlist CSV** |
| Posts `/admin/posts` | Post numbers, posts per day, success rate per platform, top error codes, and average time from Publish to published |
| Usage `/admin/usage` | Videos, storage, average file size, workspaces, Free-plan posts this month, and connected accounts |
| Health `/admin/health` | Queue counts, the worker's last heartbeat and last finished job, recent failed jobs (queue, time and error code only), and **Refresh** |
| Emails `/admin/emails` | **Compose** a campaign, and see **Sent** campaigns and the send log. Each campaign has a detail page at `/admin/emails/<id>` |

- **Date range:** 7 days, 30 days, 90 days or all time. It's the `?range=` part of the address, so it's kept when you switch pages and can be shared as a link.
- **Caching:** numbers are cached for 60 seconds. **Refresh** on Health clears the cache.
- **Phones:** a bottom tab bar (Overview, Users, Posts, Emails, More). More holds Waitlist, Usage, Health and Back to app.

## Data rules

Admin pages read across every workspace, so they don't use `workspaceDb()`. All cross-workspace reads live in two read-only modules, and nothing else may read across workspaces:

- `packages/db/src/admin-stats.ts`: counts, sums, dates and statuses.
- `packages/db/src/admin-lists.ts`: the users list, campaigns and the audit log.

The rules:

- **Never shown:** video titles, captions, file names, storage keys, account names, tokens, password hashes, job data or error messages. Errors appear as a code only (for example `AUTH_EXPIRED`).
- **Emails are always masked** (`k****@gmail.com`), in tables and in every CSV.
- **Reveal:** an admin can show one user's full email with **Reveal**. Each reveal is written to the audit log with who did it and whose email it was (the user's id, never the address).
- **Tests:** both modules are tested against a fake database that returns rows stuffed with secrets. The tests fail if any secret reaches the output (`packages/db/src/__tests__/admin-stats.test.ts`, `admin-lists.test.ts`).

## Emails

Campaigns go only to people who asked to hear from Vywal:

| Audience | Who |
| --- | --- |
| Waitlist: not invited yet | Waitlist entries that haven't been invited or unsubscribed |
| Waitlist: everyone | Every waitlist entry that hasn't unsubscribed |
| Users who opted in to product updates | Users who ticked **Send me product updates** in Settings (off by default) |
| A single address | Only someone on the waitlist (not unsubscribed), a user who opted in, or an `ADMIN_EMAILS` address. Anyone else is refused |
| Selected waitlist members | Made by **Invite selected** on the Waitlist page |

Unsubscribed people, users who haven't opted in, and any address that bounced or complained are always left out. The exact count is shown before you send.

- **Templates:** Beta invite, Announcement and Plain message. All use the dark Vywal email layout.
  - **Beta invite** gives each person their own single-use invite link, the same as the per-row Invite. It's only allowed for waitlist audiences.
  - **Announcement** can have one button. The link must start with `https://`.
  - **Plain message** is text only.
- **Fields:** subject, preheader (the grey line inboxes show after the subject), body (leave a blank line between paragraphs), the optional button, and reply-to (your own address by default).
- **Preview:** the preview on the right is the real email, at desktop (600px) or phone (375px) width.
- **Send test to me** sends the email to you only, marked `[Test]`. A beta-invite test never creates a real invite.
- **Send** opens a confirmation with the audience, the count and the subject. Over 20 recipients you type the count to confirm. If the audience changed since you opened it, nothing is sent and you're shown the new count.
- **Footer:** every email ends with "Kolawole Adetola (Vywal), Nigeria", a line saying why the person got it, and a one-click unsubscribe link. Each also carries the `List-Unsubscribe` and `List-Unsubscribe-Post` headers, so Gmail and Yahoo show their own Unsubscribe button.

### How sending works

1. **Send** records an `EmailCampaign` and one `EmailSend` row per recipient, then queues an `email-campaign` job. No email leaves the web request.
2. The worker (`apps/worker/src/jobs/email-campaign.ts`) sends one email at a time, `EMAIL_SEND_RATE` a second (default 2, Resend's API limit).
3. Just before each email it checks the person again. Someone who unsubscribed in the meantime is **skipped**, not sent.
4. **Nobody gets a campaign twice:**
   - Each `EmailSend` is unique per campaign and address (stored as a keyed hash, never the plain address).
   - A row is claimed before its email goes out.
   - If the worker dies mid-send, that row is marked failed `INTERRUPTED` and not resent, because we can't know whether it went out.
   - Resend's idempotency key backs this up for 24 hours.
5. **Daily cap:** `EMAIL_DAILY_CAP` (default 90) campaign emails per Lagos day, because Resend's free plan allows 100 a day in all. Sign-in and per-row invite emails use the other 10.
   - At the cap, the campaign shows **Paused, cap reached** and carries on by itself at 00:05 the next Lagos day.
   - **Resume now** on its detail page restarts it early, still within the cap.
   - Test sends don't count towards it.
6. **Stopped:** if email isn't set up on the worker (`RESEND_API_KEY`, `EMAIL_FROM`), the campaign stops as **Stopped** and nobody is marked as sent. Fix the settings, then press **Resume now**.
7. **Failed sends** show on the detail page with the masked address and an error code (for example `HTTP_422`).

**Unsubscribing:** waitlist links stop all waitlist emails. Product-update links turn off **Send me product updates** (users can also untick it in Settings). Each link is signed with its own key, so one can't be forged or swapped for the other.

**Not built yet: bounces and complaints.** There is no Resend webhook yet, so nothing marks a send `BOUNCED` or `COMPLAINED`. The exclusion already honours those statuses, so once a webhook sets them, those addresses drop out of every later campaign. Search the code for `TODO(resend-webhook)`.

## Audit log

The `admin_audit_events` table keeps admin actions permanently. Server logs on Vercel Hobby only last about a day. Each event records who, when, the action, and a target id or count. It never stores a recipient's address or an email body.

| Action | When |
| --- | --- |
| `email.reveal` | An admin revealed a user's email |
| `email.send`, `email.test`, `email.resume` | A campaign was sent, tested or resumed (with its audience and count) |
| `waitlist.invite`, `waitlist.invite_code` | Someone was invited from the waitlist, or a one-off invite link was made |
| `export.daily`, `export.users`, `export.waitlist` | A CSV was downloaded |

The Sent tab shows the recent email events.

## Settings

| Variable | Where | |
| --- | --- | --- |
| `ADMIN_EMAILS` | Vercel and Render | Who can open `/admin` |
| `EMAIL_DAILY_CAP` | Vercel and Render | Campaign emails per Lagos day. Default 90 |
| `EMAIL_SEND_RATE` | Render | Emails a second. Default 2, at most 10 |
| `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL` | Vercel and Render | Sending, and the links inside emails |
| `AUTH_SECRET` | Vercel and Render | Must be the same on both (address hashes and unsubscribe links) |
