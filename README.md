# WTConsole

All-in-one platform for businesses that work with dogs. See **[docs/PLAN.md](docs/PLAN.md)** for the audit, data model, architecture decisions and roadmap.

## Layout

```
packages/shared/   @wt/shared – types, zod schemas, permissions, business types, date/money/slot/slug helpers (no Firebase dependency)
packages/data/     @wt/data   – Firestore operations as atomic batches (onboarding, booking + slot locks, invitations, slugs, receipts)
apps/web/          @wt/web    – the website: landing page, sign-up, setup wizard, owner console, public business pages (/<slug>)
workers/email/     Cloudflare Worker: daily vaccination reminder emails + unsubscribe page (see workers/email/README.md)
tests/rules/       emulator tests for firestore.rules
firestore.rules  storage.rules  firestore.indexes.json  firebase.json
public/ css/ src/  legacy static app (kept for reference until the React app replaces it)
```

## Commands

| Command | What it does |
|---|---|
| `npm install` | install all workspaces (Node ≥ 22, Java ≥ 21 for the emulator) |
| `npm run dev` | **start the website locally** at http://localhost:5173 with local Firebase emulators (data kept in `.emulator-data/`, emulator UI at http://localhost:4000) |
| `npm test` | unit tests + security-rules tests (starts the Firestore emulator automatically) |
| `npm run typecheck` | TypeScript across all workspaces |
| `npm run emulators` | local Auth/Firestore/Storage/Hosting emulators (UI on :4000) |
| `npm run deploy:rules` | deploy rules, indexes and storage rules to `wtconsole-6dce4` |

## Firebase project setup (one-time, Spark plan)

1. Authentication → enable **Email/Password**, **Google** and **Anonymous** (anonymous auth lets visitors book without an account).
2. Firestore → database in an EU location (e.g. `europe-central2`).
3. App Check → register the web app with reCAPTCHA Enterprise, then enforce for Firestore and Storage.
4. Google Cloud Console → APIs & Services → Credentials → restrict the browser API key to your domains.
