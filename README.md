# ScoutConnect: Football Talent Identification & Roster Management

| | |
|---|---|
| **Walkthrough video** | https://youtu.be/mNekTbwStvY |
| **Technical Report** | https://docs.google.com/document/d/1D2itct5O1fGHOlLBtnscEwvhf_7-UgiZCHk6hgp5CJA/edit?usp=sharing |
| **Live API** | https://scoutconnect.onrender.com/api/health (free tier: the first request after idle can take about 30 seconds) |

## 1. Overview

ScoutConnect is an offline-first mobile app that connects grassroots football clubs with talent scouts. The players are
young people, so privacy and safeguarding shape the whole design.

* **Coaches** record evaluations, match statistics and achievements on the pitch with no signal. Records are stored on
  the phone and synchronised when a connection returns.
* **Scouts** browse a minimised, consent-gated view of athletes, filter and sort them, keep a private shortlist with
  notes, download a PDF report, and ask a club for contact. Scouts must be **accredited by an administrator** first.
* **Clubs** can be verified by an administrator. The club owner decides whether a scout may learn an athlete's full
  name and the club's contact details.
* **Administrators** review club verification requests, scout accreditation applications and reports about profiles.

### Feature summary

| Area | What it does |
|---|---|
| Sign-in | Supabase Auth (email and password, Google). The server verifies the token and creates the profile on first sign-in. |
| Coach: evaluations | Five-stage evaluation form with drafts, ratings (1-5) for technical, physical and coaching, and measurements (30m and 10m sprint, bleep level, height, weight, dominant foot). |
| Coach: offline sync | SQLite on the device; automatic sync when the network returns; idempotent, per-item results. Edits to the same athlete from two phones are resolved by a fixed rule (newer device timestamp wins) and the losing change is reported to its coach, never dropped silently. Every sync request is logged server-side. |
| Coach: roster | Search, filter by position, edit and remove athletes, record **consent** (the athlete's own if 18 or over; a guardian's plus the player's own assent if under 18), view and edit match stats and achievements. |
| Coach: club | Club details, membership approvals, **verification request** with documents, scout contact requests to answer. |
| Scout: accreditation | Application with documents; browsing is locked until an administrator approves. |
| Scout: discover | Compact athlete list, a filter and sort sheet (position, age band, verified clubs, overall rating, ball control, 30m sprint, evaluation type, recency, match stats) and removable filter chips. |
| Scout: athlete profile | Coach ratings, test results, match record, trophies, physical profile, development curve, PDF report, report-a-concern. |
| Scout: shortlist | Search, sort, private notes, remove. |
| Scout: contact requests | Ask the club; the answer, and the club's contact details, appear in the Requests tab only if accepted. |
| Administrator | Queues for club verification, scout accreditation and reports; can hide an athlete from scouts. |

## 2. Technology and versions

| Layer | Technology |
|---|---|
| Mobile app | React Native 0.86, React 19.2, **Expo SDK 57**, Expo Router 57 (file-based navigation), TypeScript 6 |
| On-device storage | `expo-sqlite` (offline queue and drafts), `expo-secure-store` |
| Charts and PDF | `react-native-chart-kit`, `react-native-svg`, `expo-print`, `expo-sharing` |
| Backend | Node.js, **Express 5**, Sequelize 6 (ORM), `jsonwebtoken` |
| Database | PostgreSQL on **Supabase** (session pooler) |
| Auth and storage | Supabase Auth (ES256 tokens verified against the project's JWKS), Supabase Storage (private photo bucket) |
| Email | Resend (optional) |
| Hosting | Render (API), Supabase (database, auth, storage) |
| Testing | Node's built-in test runner (`node --test`) for both packages |

Developed and tested with Node.js 24.22 and npm 11.19. Node 20 or newer should work. Exact package versions are in
the two `package.json` files.

## 3. Architecture

```
 Phone (Expo / React Native)                       Cloud
 ┌──────────────────────────────┐        ┌──────────────────────────────────┐
 │ Screens (src/app)            │  HTTPS │ Render: Express API              │
 │  coach / scout / admin       │ ─────► │  middleware: token + role guards │
 │ Components, pure lib modules │  JWT   │  routes ► services ► lib rules   │
 │ SQLite offline queue ────────┼─ sync ►│  Sequelize models                │
 └───────────────┬──────────────┘        └───────────────┬──────────────────┘
                 │ sign-in                                │ SQL / signed URLs
                 ▼                                        ▼
         Supabase Auth ◄──── JWKS keys ─────── Supabase Postgres + Storage
```

**Request path on the server:** `routes/*` (HTTP only) call `middleware/auth` (who is calling, what they may do),
`services/*` (behaviour shared between routes) and `lib/*` (pure rules that are unit-tested without a database).

### Repository structure

```
ScoutConnect-mobile_app/
├── README.md
├── Assets/                       Figma mock-ups, style guide, database diagram
├── supabase/setup.sql            Private storage buckets and upload policies (run once)
├── scoutconnect-backend/
│   ├── server.js                 Composition root: builds the app, mounts routers, starts the server
│   ├── config/                   database.js (Sequelize), supabase.js
│   ├── middleware/auth.js        Token verification, role / club-owner / approved-scout guards, search rate limit
│   ├── routes/                   HTTP endpoints, one file per area
│   │   ├── public.js             health check, public club list
│   │   ├── sync.js               idempotent offline sync
│   │   ├── account.js            /me and profile edits
│   │   ├── club.js               club details, membership approvals
│   │   ├── roster.js             roster, athlete / evaluation / match stat / achievement edits
│   │   ├── verification.js       club verification (owner request + admin review)
│   │   ├── accreditation.js      scout accreditation (application + admin review)
│   │   ├── players.js            scout search and athlete detail, coach athlete detail
│   │   ├── shortlist.js          scout shortlist and notes
│   │   ├── contactRequests.js    contact requests (scout side + club owner side)
│   │   └── reports.js            reports about profiles + admin review, hide / unhide athlete
│   ├── services/                 notifications.js, provisioning.js, scoutData.js
│   ├── lib/                      Pure, unit-tested rules: auth, scouts (privacy rules), athletes (consent and
│   │                             offline-conflict rules), verification, profile, reports, photos, emails, notify,
│   │                             membership, query
│   ├── scripts/seed-demo-users.js  Creates the demo coach, scout and administrator accounts
│   ├── models/index.js           Sequelize models and associations
│   └── test/                     Unit and route-level tests
└── scoutconnect-frontend/
    ├── database.ts               SQLite schema and the offline queue
    ├── src/app/                  Screens (Expo Router): index (sign-in), coach/, scout/, admin/
    ├── src/components/           Reusable UI: FormSheet, ScoutPlayerRow, VerificationCard, DocumentAttachments ...
    ├── src/lib/                  api client, ratings, discoverFilters, report (PDF HTML), age, consent ...
    │                             (pure modules have *.test.mjs files beside them)
    └── src/constants/            design system, positions
```

## 4. Getting started

### Prerequisites

* Node.js 20+ and npm
* A PostgreSQL database (a free Supabase project works) and a Supabase project for authentication
* For the phone: the Expo Go app, or an Android emulator / iOS simulator

### Backend

```bash
cd scoutconnect-backend
npm install
cp .env.example .env        # then fill in the values (Windows PowerShell: Copy-Item .env.example .env)
npm start                   # node server.js, listens on PORT (default 5000). `npm run dev` restarts on file changes (nodemon).
```

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (**required**). Tables are created on start. |
| `SUPABASE_URL` | Project URL, used to fetch the signing keys that verify sign-in tokens |
| `SUPABASE_JWT_SECRET` | Verifying tokens signed with the older HS256 method (optional if the project uses ES256) |
| `JWT_SECRET` | Signing synced evaluations (**required**: the server refuses to start without it). Use a long random value, e.g. `openssl rand -hex 32`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Athlete photos: lets the server make short-lived signed links. Without it no photos show. |
| `RESEND_API_KEY`, `MAIL_FROM` | Email notifications. Without them everything works but nobody is emailed. |
| `ADMIN_NOTIFY_EMAIL` | Where administrator notifications are sent (comma separated) |
| `PORT` | Listening port |

Never commit `.env`; it is ignored by git.

### Supabase setup (once, on a new project)

1. **Authentication:** enable Email (and Google if you want Google sign-in). For a quick review, turn off "Confirm email" or use the demo accounts below, which are created already confirmed.
2. **Storage:** open the SQL editor and run [`supabase/setup.sql`](supabase/setup.sql). It creates the two **private** buckets the app uses (`athlete-photos` and `verification-docs`) and lets each signed-in user upload only into a folder named after their own user id. Without this, photo and document uploads fail.
3. **Keys:** copy the project URL, the JWT secret, the service role key and the database connection string into `scoutconnect-backend/.env`, and the project URL and *anon* key into `scoutconnect-frontend/.env`.

The database tables are created automatically the first time the backend starts.

### Mobile app

```bash
cd scoutconnect-frontend
npm install
cp .env.example .env        # EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY
npx expo start -c
```

Scan the QR code with Expo Go, or press `a` for an Android emulator. By default the app talks to the deployed API
(`https://scoutconnect.onrender.com/api`); set `EXPO_PUBLIC_API_URL` to point it at your own backend. If a native
module is missing in Expo Go, create a development build with `npx expo run:android`.

### Accounts

| Role | How to get one |
|---|---|
| Coach | Register in the app and choose a club (a new club makes you its owner; joining an existing one waits for the owner's approval) |
| Scout | Register in the app, then apply for accreditation on the Discover tab |
| Administrator | In the Supabase dashboard, open the user and set `app_metadata` to `{"role": "admin"}` |

**Demo accounts for reviewers.** With the backend `.env` filled in (it needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`), run this once against a test project:

```bash
cd scoutconnect-backend
npm run seed:demo
```

| Account | Email | Password |
|---|---|---|
| Coach (owns "Demo Academy") | `demo.coach@scoutconnect.test` | `ScoutDemo#2026` |
| Scout | `demo.scout@scoutconnect.test` | `ScoutDemo#2026` |
| Administrator | `demo.admin@scoutconnect.test` | `ScoutDemo#2026` |

Suggested walkthrough: (1) sign in as the coach, add an evaluation for a new player, and sync; (2) in the roster, open **Edit** on that player and record consent (an adult consents for themselves; for an under-18 enter a guardian and confirm the player's assent) so the player becomes visible to scouts; (3) sign in as the scout and apply for accreditation; (4) sign in as the administrator and approve the scout; (5) sign back in as the scout to browse, shortlist and request contact.

## 5. Testing

```bash
cd scoutconnect-backend  && npm test    # unit + route-level tests (the runner prints the totals)
cd scoutconnect-frontend && npm test    # 56 unit tests
cd scoutconnect-frontend && npx tsc --noEmit    # type check
```

* **Unit tests** cover the pure rules: token verification, the scout privacy view, consent and age rules, club
  verification checklist, report validation, photo signing, email content, rating maths, filter logic, PDF report
  content.
* **Route-level (integration) tests** call the real Express app over HTTP with in-memory stand-ins for the database
  models. They check authentication, role and membership gating, idempotent sync, accreditation, consent-gated search,
  contact-request cooldowns and the release of identity and contact details only after acceptance. They also cover
  the rules added after the final defence: adult versus under-18 consent and assent, refusing an edit made from stale
  data (409), the same result for two offline edits in either sync order, and the per-request sync log.

## 6. Design decisions and technical highlights

**Separation of concerns.** Screens only render and call the API; pure modules hold the rules and are testable
without React Native; the server keeps HTTP handling (`routes`), access control (`middleware`), shared behaviour
(`services`) and domain rules (`lib`) apart. `server.js` only wires them together.

**Encapsulation and abstraction.** The shape a scout may receive is produced in one place
(`lib/scouts.js: toScoutAthlete`), field by field, so a new database column can never leak by accident. Email and photo
providers are created by factories (`createNotifier`, `createPhotoSigner`) and swapped for fakes in tests.

**Reuse.** Shared UI such as `FormSheet`, `ScoutPlayerRow` and `DocumentAttachments`; shared server helpers such as
`lib/query.js` and `services/scoutData.js`.

**Algorithms and problem solving**

| Problem | Solution | Where |
|---|---|---|
| Records created offline must not be duplicated or lost when the connection drops mid-sync | Each record carries a device-generated `clientId`; the server confirms duplicates, commits each item in its own transaction and reports skipped items instead of dropping them | `routes/sync.js`, `database.ts` |
| Matching an offline record to the right athlete | Server id first (survives renames), then normalised name plus date of birth | `routes/sync.js: resolveAthlete` |
| Showing children's data safely | Consent gate with no grace period (an adult's own consent, or for under-18s a guardian's consent plus the player's assent), masked name, age instead of date of birth, height and weight and club contact only after the club accepts | `lib/scouts.js`, `lib/athletes.js` |
| Two phones edit the same athlete offline | Every athlete carries a `version`; an edit sent with an old version is refused with 409 and the latest data. For synced offline edits the newer device timestamp wins (ties go to the larger `clientId`), so the result is the same whichever phone syncs first, and the losing change is reported back | `lib/athletes.js: resolveProfileChange`, `routes/roster.js`, `routes/sync.js` |
| Proving offline reliability from real use | One `SyncLog` row per sync request: device, number of records, how long the oldest waited on the phone, created / duplicate / skipped / conflict counts | `routes/sync.js`, `models/index.js` |
| "Under N" and age bands | Date-of-birth cutoff calculation, including the 29 February case | `lib/scouts.js: dobCutoffForUnder` |
| Ratings from old and new evaluations | Pillar scores normalised to one scale; unrated pillars stay empty instead of being guessed | `src/lib/ratings.ts` |
| Filters that run on the phone but results come in pages | Keep loading pages until enough athletes match | `src/app/scout/index.tsx` and `src/lib/discoverFilters.ts` |
| Pages must never repeat or skip athletes | Fixed sort order that always ends with the id | `routes/players.js` |
| Scraping protection | Search limit counted from a database access log, so it survives restarts | `middleware/auth.js`, `services/scoutData.js` |
| Repeated pestering | 30-day cooldown after a decline plus a daily request limit | `routes/contactRequests.js`, `lib/scouts.js` |

**Security and privacy.** Sign-in tokens are verified locally against the project's published keys with the issuer
pinned; administrator status can only come from `app_metadata`, which users cannot edit; athletes are hidden from scouts until consent is
recorded (their own if 18 or over; a guardian's plus the player's own assent if under 18); photos are private and served as one-hour signed links; scouts need administrator approval; every
scout search is logged and the log is pruned after 90 days; secrets are read from environment variables only.

## 7. Deployment

* **Database, auth, storage:** Supabase.
* **API:** a Render web service from the `scoutconnect-backend` folder (build command `npm install`, start command
  `node server.js`), with the environment variables above. `/api/health` needs no database and is suitable for uptime pings.
* **Android build:** `npx eas-cli@latest build -p android --profile preview` from `scoutconnect-frontend` (needs an
  `eas.json` whose preview profile sets `"android": { "buildType": "apk" }`).

## 8. Changes made after the final defence

| Panel feedback | Change in the code |
|---|---|
| Concurrent offline edits from two devices can silently overwrite a player's position | `Player.version` with a compare-and-set update (409 on a stale edit); a deterministic newer-timestamp rule for synced edits; losing changes returned in a `conflicts` list and shown to the coach; unique index on club + name + date of birth |
| Consent asks a guardian for adults, records no assent from minors, and leaves profiles visible while consent is pending | Age decides the route: adults consent for themselves, under-18s need a guardian and their own assent (`consentType`, `assentStatus`); the 3-day grace period is removed; older profiles are hidden until consent is recorded again; changing a date of birth across 18 clears consent |
| "Zero offline data loss" rested on 70 controlled records | Every sync request is logged (`SyncLog`: device, queue time, created / duplicate / skipped / conflict counts) so match-day behaviour can be shown from real data |
| Hard-coded fallback signing key | `JWT_SECRET` is required; the server will not start without it |

## 9. Scope notes and known limitations

* Email notifications switch on only when the key is configured; everything else works without
  it.
* Conflict handling compares device clocks. A phone with a wrong clock can win or lose a conflict it should not;
  the server reports the lost change so the coach can re-apply it.
* Consent is checked when it is recorded and again on every scout request, but the app does not yet prompt for fresh
  consent when a player turns 18. Changing a date of birth across the 18 line does clear the consent on file.
* Existing athletes created before the consent rules changed are hidden from scouts until a coach records consent again
  (done automatically on server start).
* The usability pilot covered coach-side capture only; scouts have not yet been tested with the app.
* The signature stored with each synced evaluation is created on the server but there is not yet an endpoint that
  verifies it.
* The app targets phones (Android and iOS through Expo); the web build is not a supported target.
* Design mock-ups and the database diagram are in `Assets/`.
