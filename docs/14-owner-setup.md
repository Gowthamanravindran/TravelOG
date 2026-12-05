# 14 · Owner Setup Guide

Everything you need to set up yourself, in order. Each step says **when** it's needed (phase), **what it costs**, **what to click**, and **where to put the values**.

> **Never paste secrets (keys, passwords, tokens) into chat.** Put them in the secret stores below. Claude only needs to know *that* a secret exists and its name.

**Where secrets go**
| Store | How to open | Used by |
|---|---|---|
| GitHub Actions secrets | GitHub repo → Settings → Secrets and variables → Actions → New repository secret | CI, migrations, deployments |
| EAS environment variables | expo.dev → your project → Environment variables (or `eas env:create`) | App builds |
| Supabase function secrets | Supabase dashboard → Edge Functions → Secrets (or `supabase secrets set NAME=value`) | Server functions |
| Cloudflare secrets | Cloudflare dashboard → Workers & Pages → your project → Settings → Variables | Web, `/go` redirect |

Names in `UPPER_CASE` below are the exact secret names the code will read.

---

## §1 GitHub — Phase 0 · free
1. Repo `gowthamanravindran/triposaur` exists (renamed from the first name in Plan 100: GitHub → the repo → **Settings → General → Repository name**; GitHub forwards the old address).
2. Settings → Branches → Add rule for `main`: require a pull request and passing status checks.
3. Settings → Actions → General: allow GitHub Actions.

## §2 Domain — Phase 0 · ~₹800–1,500/yr
1. **Done:** `triposaur.app` (Plan 100).
2. In Cloudflare (§3) add the site and change the registrar's nameservers to Cloudflare's.
3. Later (Phase 2) Claude adds the universal-link files; you only confirm the domain is on Cloudflare.

## §3 Cloudflare — Phase 0 · free to start
1. Create an account at cloudflare.com.
2. **R2:** R2 → Create bucket `triposaur-media-staging` and `triposaur-media-prod` (location: Asia-Pacific). These hold people's own photos and tickets and **stay private**: never turn on public access for them. R2 → Manage API tokens → Create token with *Object Read & Write* on these two buckets only.
   - Also create **`triposaur-public`** (same location) for images meant for everyone, such as destination photos (step 6). It's the only bucket that is ever public (Plan 55).
   - Supabase function secrets: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
   - **Tickets and documents (Plan 108):** only `triposaur-media-staging` is needed for now (photos aren't stored). Make its token *Object Read & Write* on that bucket alone, then in Supabase → Edge Functions → Secrets add `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET=triposaur-media-staging`, and run **Deploy database and functions**. The `files` function then hands out 5-minute links.
3. **Pages:** Workers & Pages → Create → Pages → Connect to Git → choose the repo; build settings come later from Claude.
4. **API token for CI:** My Profile → API Tokens → Create token → template "Edit Cloudflare Workers".
   - GitHub secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
5. **Turnstile** (Phase 1): Turnstile → Add site → domain → get site key + secret.
   - EAS variable `EXPO_PUBLIC_TURNSTILE_SITE_KEY`; Supabase dashboard → Auth → Attack protection → enable CAPTCHA (Turnstile) with the secret.
6. **Destination photos for trip covers (Plans 53, 55, 56, 99) · before beta:**
   1. Needs the domain on Cloudflare (§2). R2 → **`triposaur-public`** → Settings → **Custom Domains** → Connect domain → `media.<your domain>`; Cloudflare adds the DNS record. Public here means:
      - anyone with a file's exact link can **view** it, like an image on any website;
      - nobody can **list** what's in the bucket;
      - nobody can **upload, change or delete** files through that address. That needs your Cloudflare login or an R2 API token, which never goes in the app, the repo or chat.

      To try photos before the domain is ready, you can turn on the bucket's **Public Development URL** (`r2.dev`) instead. Cloudflare limits how much it serves and means it for testing only, so turn it off once the custom domain works.
   2. Nothing to turn on in Images: our script uploads each photo with its five sizes already made, so Cloudflare never resizes anything (Plan 99).
   3. **An upload token for this bucket only:** R2 → Manage API tokens → Create token → *Object Read & Write*, applied to **`triposaur-public`** only. Copy the Access Key ID and Secret Access Key, and your Account ID (R2 overview page). Keep them in a password manager. Never put them in the repo, a `.env` file in the repo, or chat.
   4. Collect the photos: only ones you have the rights to, and only what you're happy for anyone to see (never personal photos or documents). For each: the file, the places it shows, the country, who took it and the licence.
   5. Adding them, the interim way until Plan 56 is built (`data/destinations/README.md`):
      - put the originals in `data/destinations/photos/` (not committed) and add a row per photo to `data/destinations/destinations.csv`;
      - the first time, save the token's three values in your Mac's Keychain. Each command asks you to paste one value, so it never shows on screen or stays in the terminal's history:
        ```bash
        security add-generic-password -U -a "$USER" -s triposaur-r2-account -w
        security add-generic-password -U -a "$USER" -s triposaur-r2-key-id -w
        security add-generic-password -U -a "$USER" -s triposaur-r2-secret -w
        ```
      - then, each time you add photos:
        ```bash
        pnpm media:upload
        ```
        It reads the three values from the Keychain for that run only (Plan 102). On another computer, set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` in the terminal and run `pnpm media:destinations` instead.
        It uploads each original and its five sizes, skips anything already there, and updates `apps/mobile/assets/destinations.json`. Commit the CSV and that file.
      - A file is never replaced, because phones keep a photo's link for a year. To change a place's photo, add it under a new name (`goa-2.jpg`) and change its row.

      Once Plan 56 is built, `pnpm media:add` does the same without an app release.
   6. Put the public base URL in `apps/mobile/.env` and in the EAS environment variables as `EXPO_PUBLIC_MEDIA_URL=https://media.<your domain>` (or the `r2.dev` address while testing). It's public, not a secret. Until it's set, trips keep showing their 3D art.

## §4 Supabase — Phase 0 · free for staging, Pro $25/mo for production
1. Sign up at supabase.com, create an organisation.
2. Create project **triposaur-staging** — region **Mumbai (ap-south-1)**; save the database password in a password manager.
3. Create project **triposaur-prod** — same region. Upgrade it to **Pro** before beta (backups, no pausing).
4. For each project: Project Settings → API → copy the Project URL and anon key; Project Settings → General → copy the project ref.
   - EAS variables (per environment): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
   - GitHub secrets: `STAGING_PROJECT_REF`, `PROD_PROJECT_REF`, `STAGING_DB_PASSWORD`, `PROD_DB_PASSWORD`.
5. Account → Access Tokens → Generate token → GitHub secret `SUPABASE_ACCESS_TOKEN`.
6. Authentication → URL configuration: add `triposaur://**`, `exp://**` (sign-in in Expo Go) and `https://<domain>/*` to redirect URLs (Plan 105).
7. The service-role key stays in Supabase only — never in the app or GitHub.
8. **Places autocomplete (Plans 29–30).** Do these in order. Nothing secret ever goes in chat or in the repo.
   1. **Supabase API values.** Project Settings → API (or **Connect** → App frameworks):
      - copy the **Project URL** and the **anon** (or **publishable**) key; both are public;
      - create `apps/mobile/.env` with `EXPO_PUBLIC_SUPABASE_URL=<Project URL>` and `EXPO_PUBLIC_SUPABASE_ANON_KEY=<key>`. The file is ignored by git;
      - add the same two values as EAS environment variables (expo.dev → project → Environment variables), so builds have them too.
   2. **Deploy secrets in GitHub** (repo → Settings → Secrets and variables → Actions → New repository secret):
      - `SUPABASE_ACCESS_TOKEN`: supabase.com → Account → Access Tokens → Generate new token;
      - `STAGING_PROJECT_REF`: the ID in your project's URL (`supabase.com/dashboard/project/<ref>`);
      - `STAGING_DB_PASSWORD`: the database password you set when creating the project (Project Settings → Database → Reset database password if it's lost);
      - `STAGING_DB_URL`: click **Connect** at the top of the dashboard → **Session pooler** → copy the URI and replace `[YOUR-PASSWORD]` with the database password.
   3. **Geoapify** (OpenStreetMap lookups for places we don't have yet):
      - sign up free at myprojects.geoapify.com → create a project → copy its API key;
      - check their terms page says results may be stored with OpenStreetMap credit;
      - in Supabase, go to Edge Functions → Secrets (or Project Settings → Edge Functions) → add `PLACES_API_KEY` with that key. It never goes in GitHub or the app.
   4. **Create the table and the function:** GitHub → Actions → **Deploy database and functions (staging)** → Run workflow → branch `claude/kind-allen-2woote`. It should go green. Supabase then shows a `places` table (Table Editor) and a `place-search` function (Edge Functions).
   5. **Load the places:** Actions → **Places data** → Run workflow → branch `claude/kind-allen-2woote` → tick **Also load the full list into Supabase**. This takes a few minutes and loads about 200,000 places. The `places` table should then have rows.
   6. **Try it:** `git pull && pnpm dev:go`, then in the app New trip → Where, type "Man", "Hampi", "Japan", "Europe". Cities appear after a moment; countries and continents appear at once. To test a lookup, type a small place you know (it's saved for everyone after).

## §5 Expo / EAS — Phase 0 · free tier to start
**Done:** organisation **triposaur** with project **triposaur** (`5767ff98-c5ec-48b7-a178-e1045ce9a3a7`, expo.dev/accounts/triposaur/projects/triposaur), linked in `apps/mobile/app.config.ts` (Plan 101). You don't need `eas init` or `create-expo-app` — the app already lives in `apps/mobile`.

**Still to do after the move to the triposaur project (Plan 101):**
1. Open the old project (expo.dev → triposaur → Projects → the first one) → **Environment variables**. Add each one again in the **triposaur** project with the same name, value and environments. Skip this if the list is empty.
2. Build a new development build (steps 5–7). The store id is now `app.triposaur.mobile`, so it installs as a separate "Triposaur" app next to the old one. Delete the old app once the new one works, then delete the old project (project **Settings → Delete project**). The robot token (`EXPO_TOKEN`) belongs to the organisation and keeps working.

**Create the `EXPO_TOKEN` for GitHub Actions (use a robot user, not your personal token):**
1. expo.dev → switch to the Triposaur organisation (top-left account switcher). Check the address bar shows `expo.dev/accounts/<its account name>/…`, the same name as `EAS_OWNER` in `apps/mobile/app.config.ts`; if it differs, tell Claude.
2. Organisation **Settings → Access tokens** (some layouts: **Members → Robot users**) → **Add robot** → name `github-actions`, role **Developer**.
3. On that robot → **Create token** → name `github-actions` → **copy it now** (shown only once).
   *Fallback if robots aren't available: your **Account settings → Access tokens → Create token**.*
4. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret** → Name `EXPO_TOKEN`, Secret = the token → **Add secret**. Tell Claude it's added; never paste the token in chat.

**Get the app on your Android phone:**
5. GitHub → **Actions → "EAS build (Android development)" → Run workflow** → branch `claude/kind-allen-2woote` (or `main` once merged) → profile **`preview`** to try the app (changed in Plan 14; see step 7 for `development`). The GitHub job finishes in about a minute because it only *starts* the build; the build itself runs on Expo's servers (~10–20 min). **Where's the link?** Open the finished run in GitHub: the build link is at the top of the run page (summary) and in the annotations. You can also go to expo.dev → the organisation → the project → **Builds**.
6. Open the link on your Android phone → wait for **Finished** → tap **Install** / **Download build** → allow your browser to "install unknown apps" → install **Triposaur**. It's its own app; don't open it through Expo Go.
7. That's it for a **preview** build: the app code is inside the APK, so it works on its own, offline, with no computer. Each new change from Claude needs a new preview build (run step 5 again; ~15 min in the queue plus the build) until EAS Update is set up.
   **Everyday testing without building (Plan 19):** install **Expo Go** from the Play Store / App Store, then on your computer run `git pull && pnpm dev:go` in the repo and scan the QR code **from inside Expo Go** (Expo Go → Scan QR code; same Wi-Fi). The phone's camera opens a web page instead, which only says to use Expo Go (Plan 63). Every change I push shows after a pull, no build needed. Expo Go keeps its own unencrypted test data, and Instagram/Facebook posting falls back to the share sheet there. Profile → This app build says "Running in Expo Go".
   *Development build (for encryption, Instagram/Facebook posting, and when a plan says a new build is needed):* a **development** build has no app code inside; it loads it from a dev server on your computer. On a computer with Node 22 and pnpm 10, on the same Wi-Fi as the phone, run inside a copy of the repo:
   ```bash
   git clone https://github.com/Gowthamanravindran/Triposaur.git
   cd Triposaur
   git checkout claude/kind-allen-2woote
   pnpm dev
   ```
   then open the development build of Triposaur on the phone. After every `git pull`, start with `pnpm dev` again: it installs any packages a plan added (otherwise you'd see `Unable to resolve "<package>"`). When a plan adds phone features, also install a new development build; Profile → **This app build** says whether yours is up to date.
8. iPhone: needs the Apple Developer account (§6) first, then `eas device:create` to register your iPhone.
9. **End-to-end checks (Plan 49, optional):** GitHub runs them nightly. To start one yourself, go to **Actions → "E2E (Android emulator)" → Run workflow**. It builds a release app, runs it on an Android emulator and taps through a first run: welcome, plan a trip, add a stop, a booking and an expense. The run's **e2e-results** download has a screenshot of each step. To run the same flows on your own phone or emulator, install Maestro (`curl -Ls "https://get.maestro.mobile.dev" | bash`), install a preview build, and run `pnpm e2e`. The flows clear the app's data on that device first, so use a test phone or emulator.

## §6 Apple Developer Program — Phase 1 · $99/yr (individual)
1. Enrol at developer.apple.com/programs with your Apple ID (individual; needs 2-factor auth). Approval usually takes 1–2 days.
2. Certificates, Identifiers & Profiles → Identifiers → register App ID `app.triposaur.mobile` (Claude confirms the exact id) with capabilities: **Sign in with Apple**, **Push Notifications**, **Associated Domains**.
3. Keys → create an **APNs key** (download the .p8 once) — upload it to EAS with `eas credentials` when Claude asks.
4. App Store Connect → My Apps → New App (name, bundle id, SKU).
5. Supabase → Authentication → Providers → Apple: enable; for native sign-in add the bundle id as a client ID.
6. Users and Access → Integrations → App Store Connect API → create a key (for `eas submit`); store via `eas credentials`.
- Later (company): you can transfer the app to an organisation account; needs a D-U-N-S number.

## §7 Google Play Console — Phase 1 · $25 one-time (personal)
1. Sign up at play.google.com/console as a personal account; complete identity verification (can take a few days).
2. Create app → name, default language, app/free.
3. Testing → Internal testing → create a list with your email.
4. **Plan the closed test now:** personal accounts created after Nov 2023 must run a closed test with **at least 12 testers opted in for 14 consecutive days** before production. Start collecting tester emails (Google accounts) early.
5. Setup → API access → create a service account for `eas submit`; upload its JSON key with `eas credentials`.
6. App signing: let Google manage the app signing key; EAS manages the upload key.

### Sync (Plan 106)
After the sync change is on the branch, run **Deploy database and functions (staging)** once: it
creates the trip tables and the `sync_push` / `sync_pull` functions. Check in Supabase's Table
Editor that `trips` appears and fills after using the app.

## §8 Google Cloud (sign-in and Places) — Phase 1 · free (Places pay-as-you-go later)
1. console.cloud.google.com → create project `triposaur`.
2. APIs & Services → OAuth consent screen → External → app name, support email, domain, privacy policy URL (Claude provides) → publish.
3. Credentials → Create OAuth client ID:
   - **Web application** (used by Supabase to verify tokens) → copy Client ID + secret into Supabase → Authentication → Providers → Google.
   - **Android** → package name + SHA-1 from `eas credentials` (Claude shows the command) — one for the upload key and one for Play's app signing key.
   - **iOS** → bundle id.
   - EAS variables: `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (also in `apps/mobile/.env` on the Mac), and `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` once there is an iOS client. Until then iPhone signs in through the browser (Plan 105).
   - Supabase → Authentication → Providers → Google: Web client ID and secret; turn on **Skip nonce check** (the Android sheet needs it).
   - In Supabase's Google provider, add all client IDs in "Authorized Client IDs".
4. Phase 4: APIs & Services → enable **Places API (New)** → Credentials → API key restricted to Places API → Supabase function secret `GOOGLE_PLACES_KEY`. Set a budget alert in Billing.

## §9 Resend (email codes) — Phase 1 · free tier
1. Sign up at resend.com → Domains → add your domain → add the DNS records it shows in Cloudflare → verify.
2. API Keys → create.
3. Supabase → Project Settings → Authentication → SMTP: host `smtp.resend.com`, port 465, user `resend`, password = API key, sender `Triposaur <login@yourdomain>`.
4. Supabase → Authentication → Email templates: Claude provides the 6-digit code template.

## §10 Maps and routing — Phase 4
1. **Tiles:** sign up for a vector-tile provider free tier (e.g. MapTiler or Stadia Maps) → create a key restricted to your app ids → EAS variable `EXPO_PUBLIC_MAP_STYLE_URL` (Claude gives the format).
2. **Routing server:** create a small VPS (2–4 GB RAM, Mumbai region) at any provider; Claude provides a setup script for OSRM/Valhalla with the India map extract → Supabase function secret `ROUTING_URL`.
3. **Weather:** Open-Meteo commercial plan → `OPEN_METEO_KEY` (or skip and use precomputed climate data only).

## §11 Anthropic (AI) — Phase 7
1. console.anthropic.com → create an organisation → Billing → add credit and set a **monthly spend limit**.
2. API Keys → create a key for production and one for staging → Supabase function secret `ANTHROPIC_API_KEY` in each project.
3. Turn on usage alerts at 50 % and 80 % of the limit.

## §12 Money-making and sharing — Phases 5–6
1. **Meta for Developers** (Phase 5, optional): create an app → copy the App ID → EAS variable `EXPO_PUBLIC_FACEBOOK_APP_ID` (Plan 15: switches on the "Instagram Story" button in the Studio export screen; posting carousels to Instagram/Facebook works without it). The App ID is public, not a secret; add it in expo.dev → the organisation → the project → Environment variables, for development, preview and production, then rebuild.
2. **RevenueCat** (Phase 6): sign up → create project → add iOS and Android apps (needs App Store Connect API key and Play service account from §6–§7) → EAS variables `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`; webhook secret → Supabase `REVENUECAT_WEBHOOK_SECRET`.
3. **Store products:** App Store Connect → Subscriptions → "Plus Yearly"; In-App Purchases → "Trip Pass". Play Console → Monetize → same products. Fill tax and banking forms in both consoles (needs PAN and a bank account).
4. **Affiliate networks:** sign up (e.g. vCommission, EarnKaro, Involve Asia, Travelpayouts) with PAN; tracking IDs go into the `/go` Worker config (Claude adds).

## §13 Monitoring — Phase 1 · free tiers
1. **Sentry:** sentry.io → create project (React Native) → DSN → EAS variable `EXPO_PUBLIC_SENTRY_DSN`; auth token for source maps → EAS secret `SENTRY_AUTH_TOKEN`.
2. **PostHog:** posthog.com (choose EU or US cloud) → project API key → EAS variable `EXPO_PUBLIC_POSTHOG_KEY`.

## §14 Later — when you register a company
1. Register a Pvt Ltd or LLP; get PAN, GST (when needed), a current account.
2. **DLT registration** (for phone OTP): register the entity on a DLT portal (e.g. Jio, Airtel, Vodafone Idea), register a sender ID (header) and the OTP message template.
3. Choose an SMS provider supported by Supabase (Textlocal or Twilio Verify), link the DLT entity, add keys in Supabase → Authentication → Providers → Phone.
4. Move store accounts to the organisation (Apple: D-U-N-S number; Google: organisation account — exempt from the 12-tester rule for new apps).

---

## Checklist
| § | Item | Phase | Cost | Done |
|---|---|---|---|---|
| 1 | GitHub branch protection | 0 | Free | ☐ |
| 2 | Domain on Cloudflare | 0 | ~₹1k/yr | ☐ |
| 3 | Cloudflare R2, Pages, API token, Turnstile | 0–1 | Free | ☐ |
| 4 | Supabase staging + prod (Mumbai) | 0 | $0 → $25/mo | ☐ |
| 5 | Expo / EAS | 0 | Free | ☐ |
| 6 | Apple Developer (individual) | 1 | $99/yr | ☐ |
| 7 | Google Play Console (personal) | 1 | $25 once | ☐ |
| 8 | Google Cloud OAuth (+ Places later) | 1, 4 | Free / usage | ☐ |
| 9 | Resend email | 1 | Free | ☐ |
| 10 | Map tiles, routing VPS, weather | 4 | ~$0–25/mo | ☐ |
| 11 | Anthropic API + spend limit | 7 | Usage | ☐ |
| 12 | Meta app, RevenueCat, store products, affiliates | 5–6 | Free / % of revenue | ☐ |
| 13 | Sentry, PostHog | 1 | Free | ☐ |
| 14 | Company, DLT, SMS, org accounts | Later | Varies | ☐ |

Sources for time-sensitive rules: [Supabase Textlocal guide](https://supabase.com/docs/guides/auth/phone-login/textlocal) · [Supabase phone login](https://supabase.com/features/phone-logins) · [DLT sender requirement (Zoho help)](https://help.zoho.com/portal/en/kb/desk/support-channels/help-center/articles/help-center-auth-sms-otp) · [Play 12-tester rule overview](https://extendsclass.com/blog/google-plays-closed-testing-requirement-what-developers-need-to-know-in-2026) (confirm in Play Console Help when you create the account).
