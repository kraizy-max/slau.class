# St. Lawrence University Portal



The production rebuild of the SLAU student, lecturer and administrator portal.
It runs entirely on Cloudflare: one Worker serves the React app and the Hono API,
data lives in D1, and the portal installs on phones and computers as a progressive web app.

| Part | Technology |
| --- | --- |
| Front end | React 19, Vite, Tailwind CSS (`src/`) |
| API | Hono on Cloudflare Workers (`worker/`) |
| Database | Cloudflare D1, SQL migrations in `migrations/` |
| Code shared by both | `shared/` (programme list, types) |
| Sign-in | Own sessions (HttpOnly cookie, hashed in D1) plus "Continue with Google" via Google OAuth |
| Installable app | `public/manifest.webmanifest`, `public/sw.js` |
| Files | Cloudflare R2 (`FILES` binding), up to 20 MB each |
| Live messages and notifications | Durable Objects (`LiveHub`, one per person) with WebSockets |
| Email | Cloudflare Email Service (`EMAIL` binding), sender in `EMAIL_FROM` |

## Run it locally

Requires Node.js 22 or newer.

```sh
npm install
npm run db:migrate:local                 # creates the local database in .wrangler/
npm run create-admin -- --email you@slau.ac.ug --name "Your Name"
npm run dev                              # http://localhost:5173
```

`create-admin` prints a one-time link. Open it to choose your password, and you are
signed in as an administrator. From **People** you can add students, lecturers and
other admins.

People added by an admin start with the default password `slau@2026` (set in
`wrangler.jsonc` as `DEFAULT_PASSWORD`). The first time they sign in, the portal makes
them choose their own password, and the API refuses everything else until they do.
**Reset password** on a person's row puts them back on the default password and signs
them out everywhere.

Local development uses a local database only. Nothing you do locally touches the live site.

### Google sign-in (optional locally)

1. In Google Cloud Console, open **APIs & Services → Credentials → Create credentials → OAuth client ID**,
   type **Web application**.
2. Add authorised redirect URIs:
   `http://localhost:5173/api/auth/google/callback` and
   `https://<your-domain>/api/auth/google/callback`.
3. Put the client ID in `wrangler.jsonc` under `vars.GOOGLE_CLIENT_ID`.
4. Copy `.dev.vars.example` to `.dev.vars` and fill in `GOOGLE_CLIENT_SECRET`.

Google sign-in only signs in people who already have an account with that email.
To create the very first admin through Google instead of `create-admin`, put their
email in `BOOTSTRAP_ADMIN_EMAILS`, sign in once, then clear the variable.

## Checks

```sh
npm test          # API tests, run inside the Workers runtime with a fresh D1
npm run typecheck
npm run build
```

## Deploying to Cloudflare

First time only:

```sh
npx wrangler login
npx wrangler d1 create slau_portal       # copy the printed database_id into wrangler.jsonc
npx wrangler r2 bucket create slau-portal-files
npm run db:migrate:remote
npx wrangler secret put GOOGLE_CLIENT_SECRET
npm run deploy
npm run create-admin -- --email you@slau.ac.ug --name "Your Name" --remote --origin https://<your-domain>
```

Email: in the Cloudflare dashboard, add your domain to Email Service (Email → Email Sending),
complete its DNS records, then set `EMAIL_FROM` in `wrangler.jsonc` to an address on that
domain (for example `portal@slau.ac.ug`) and deploy. Until then emails are skipped and
everything else works. Locally, emails are simulated and nothing is sent.

After that, each release is `npm run db:migrate:remote` (if there are new migrations) and `npm run deploy`.

## Security notes

- Every permission is checked in the API (`requireRole` in `worker/lib/session.ts`); the screens only hide what a role cannot use.
- Passwords are hashed with PBKDF2-SHA256 (100,000 iterations, the Workers maximum). Sign-in is locked for 15 minutes after 10 failed attempts on one account.
- Accounts on the default password can only read their own session and change their password; every other API call returns 403 until they do. The default password is never shown on the public sign-in page.
- Session cookies are HttpOnly and SameSite=Lax; only a SHA-256 hash of each session token and each password link is stored.
- Requests that change data must be JSON and come from the portal's own origin.
- The service worker never caches `/api/`, so personal data is never served from a cache.

## Stages

1. **Done:** project setup, database, sign-in (password and Google), roles, people and roles admin, default password with forced change, university settings, installable app.
2. **Done:** semesters with dates, course units managed by administrators (who assign each unit's lecturer; a lecturer can teach any number of units), lecturers able to set only their units' Google Meet links, module registration and drop, class lists, live module cards.
3. **Done:** tuition payments that count only once an admin verifies them, duplicate-reference blocking, admin-recorded payments, per-student fees and manual clearance, university-wide clearance thresholds.
4. **Done:** attendance registers (manual or from a Google Meet attendance report, with source and saver recorded), held-session log and missing-register list, missed-class summaries, weekly chart and heat map, assessments gated by tuition clearance on the server, answer sheets, marking, weighted results and PDF downloads. A sample Meet report is in `samples/`.
5. **Done:** documents on R2 (20 MB, upload progress, access checked per download), messages with live delivery, notification bell, calendar with events, missed-class emails, programme-change requests.
6. **Done:** admin-only "Load demo data" / "Remove demo data" (Admin → Demo data). Records are tagged, loading twice creates no duplicates, and removal deletes only tagged records.

7. **Done:** the bursar role: a separate sign-in and dashboard that sees fees only (overview, payments and clearance, tuition per programme, bursaries with percentage and sponsor). A bursar is created from People like any other account. A student's fee is their own fee if one is set, else their programme's fee, else the university default; a sponsor's share counts towards clearance as if paid. Finance API lives at `/api/finance` and is open to administrators and the bursar only.

8. **Done:** timed assessments. A lecturer can set a time limit in minutes (migration `0012`). Each student gets their own countdown from when they press **Start**; the questions stay hidden until then. The deadline is stored on the server (`assessment_attempts`) and is never later than the end of the due date. Typed answers and file uploads are refused after it (with a 15 second grace), and the screen submits what is typed when the clock reaches zero.

9. **Done:** Google Meet replaces Zoom everywhere (migration `0013`). Each unit has a Google Meet link (`https://meet.google.com/…`), students get a **Join Meet** button during lecture hours, and attendance registers import the Google Meet attendance report (CSV). Old Zoom links are cleared by the migration, and registers that were imported from a Zoom report are kept but relabelled as manual.

10. **Done:** phone layout. Tables with a header row turn into stacked cards below 640px wide (`src/lib/stackTables.ts` adds the labels, `index.css` draws the cards), so no screen scrolls sideways on a phone; a table that must stay a grid (the attendance heat map) opts out with `data-no-stack`. The app icons (`npm run icons`) are now trimmed to the emblem, centred exactly and sized to sit inside the circle that phones crop icons to.

11. **Done:** the weekly attendance graph. Larger screens show rounded bars, one per teaching week, with the percentage inside each bar, a dotted line with a dot per week underneath, and colours from red (low) to blue (high); the bars follow the light or dark theme. Phones keep the line graph, with the area under the line shaded in a fade from the university crimson. Both charts animate (bars rise, the line draws itself and the shading fades in) every time they scroll into view, not only when the page opens; people who prefer reduced motion see the finished chart (`WeeklyAttendanceChart` picks one by screen width).

12. **Done:** the loading screen has no words: the logo draws itself. The candle emblem is traced into vector outlines (`npm run splash` runs `scripts/trace-logo.mjs`, which rewrites the block between the `splash` markers in `index.html`). It is part of the page itself, so it shows from the first paint on every device, stays at least about 2 seconds so the drawing finishes, then fades away once the app is ready (`src/lib/splash.ts`). People who prefer reduced motion see the finished logo.
13. **Done:** the navigation menu is a frosted-glass sidebar that slides in from the left over a blurred page, in light and dark themes. It closes with the X, by tapping outside it, or with Escape.

14. **Done:** profile pictures are used for each person across the portal. A person changes theirs by tapping their picture (top bar, sidebar or, for students, the welcome banner); it then shows in the top bar, the sidebar, class lists, attendance registers, marks, messages, payments, bursaries, the head-of-department list and the admin People list. Pictures are served at `/api/avatars/<id>` (`worker/routes/avatars.ts`): staff pictures are visible to everyone signed in, a student's only to staff and to themselves.
15. **Done:** the landing page is a full-screen picture of the university in a copper-edged frame, with the nav, the "Light Your Candle. / Go Further." headline and "Sign in" opening a frosted sign-in window, then About, Programmes and Contact sections (`SignInPage.tsx`).
16. **Done:** admin People shows students as a table (number, photo, name, registration number, class, intake, status, view / edit / disable buttons) with "Show N entries", a search box and page numbers; on phones each student is a card. The red button disables the account (it keeps every record) instead of deleting it.

17. **Done:** the logo has no box behind it anywhere. A white-lettered version (`public/slau-logo-light.png`, made by `npm run logo-light`) is used on photos and in dark mode, and the normal one on light pages (`Logo` component). The landing page was reworked for phones: a clear picture on top that fades to dark behind the words, a full-width Sign in button with a round call button beside it, and compact sections below.

18. **Done:** on phones the landing page shows the photo small and sharp in a thin copper frame with nothing laid over it, and the words and buttons on the plain page below; tablets and larger keep the full-screen picture. The loading screen now waits until the logo has finished drawing and has been shown clearly for about a second (it leaves no earlier than 3.2 seconds after the page starts, `src/lib/splash.ts`) before the next page appears.

## Next

Under discussion: automatic attendance for online classes, so a student who joins the Google Meet
call and stays long enough is marked present without the lecturer doing anything. The portal can
only see the tap on Join Meet, not time spent in the call, so it would need Google's Meet API
(participant sessions), which is for meetings hosted on a Google Workspace account and needs
Google Cloud and OAuth setup. Open questions: whose Google accounts host classes, how many minutes
count as present, and whether lecturers keep the ability to correct records.
