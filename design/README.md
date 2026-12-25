# Vywal design

Source of truth for how Vywal looks and behaves. Build the UI to match these files. The brand was renamed from **Vyral** to **Vywal**; the design files still say "Vyral", so use **Vywal** in everything you build.

## Files

| File | What it is |
| --- | --- |
| `source/app.dc.html` | The whole logged-in app: sign-up, verify, create workspace, Library, Upload, New post (composer), Posts, post detail, Stats, Connected accounts, dialogs. The main reference. |
| `source/landing.dc.html` | Marketing landing page (vywal.xyz home). |
| `source/legal.dc.html` | Privacy and Terms page layout. Content comes from the legal draft, not from here. |
| `source/composer.dc.html`, `composer-desktop.dc.html`, `composer-mobile.dc.html` | Composer explorations at desktop and mobile widths. |
| `source/landing-board.dc.html`, `source/vyral.dc.html` | Boards that lay the screens out side by side. |
| `source/styles.css` | Design tokens (colour, type, spacing, radius, shadow) and component classes. |
| `source/vy-icon.js` | Icon element, backed by Lucide. In the app use `lucide-react`. |

Open any `.dc.html` in a browser from this folder to see it. They are design prototypes, not production code. Do not copy their markup or scripts into the app. Rebuild each screen as React components in `apps/web` using the tokens below.

## Tokens (dark theme is the product theme)

Product background `#131517`, surface `#1c1f22`, text `#e7e9eb`, accent `#82a8cd`, input fields `#0c141c`, error text `#f39a91` on `#3a1b18`. The accent scale runs from `#1d2d3d` (100) to `#eef6ff` (900) in the dark theme; neutral-100 is `#2b2b2d` and neutral-800 is `#e7e7ea`.

Headings use Barlow Condensed 600, body uses Barlow (Google Fonts, load with `next/font/google`). Radius is small: 2, 4 and 7 px. Spacing steps are 3.4, 6.8, 10.2, 13.6, 20.4 and 27.2 px.

`source/styles.css` also holds a light palette (`#f2f2f3`, accent `#5980a6`). The app screens override it with the dark values above. Put all of these in `apps/web` as CSS variables in Tailwind 4 `@theme`, once, and never hardcode hex values in components.

## Screens to build, in order

1. Sign-in (Google, or email and password with the design's sign-up and verify screens; log in and forgot password follow the same tokens) and first workspace creation.
2. Library and Upload (multipart resumable upload, 200 MB, 60 s).
3. Connected accounts (connect, disconnect confirm, reconnect on AUTH_EXPIRED).
4. New post (composer) with per-platform customize panels.
5. Posts list and post detail with per-platform status.
6. Stats.
7. Landing page, then Privacy and Terms.

Each list screen has an empty state ("No videos yet", "No posts yet", "No stats yet", "No accounts connected"). Build them too.

## Where the design must change to pass TikTok review

The composer prototype shows TikTok privacy defaulting to "Everyone" and comments switched on. TikTok's rules forbid that, and `docs/TIKTOK.md` wins over the design for these points:

- Privacy dropdown has **no default**, and Publish stays disabled until one is chosen.
- Comment, Duet and Stitch are **unchecked** by default.
- The commercial-content toggle is **off** by default. Branded content cannot be private.
- Show the creator's TikTok **nickname and avatar**.
- Music usage confirmation text sits directly above Publish, and consent is required.
- Nothing is sent to TikTok before the user clicks Publish.

Keep the design's look and layout for all of this; only the defaults and required elements change.

## Rules

- Mobile first. Most users are on phones. Touch targets 44 px or larger.
- Every screen needs loading, empty and error states, even where the design only shows the happy path.
- Copy comes from the design unless it says "Vyral".
- If a screen is missing here, follow the same tokens and components rather than inventing a new style, and add it to this folder when it is designed.
