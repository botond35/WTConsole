# Email worker (reminders)

Every morning it emails dog owners whose dog's vaccination or treatment is
about to run out, for businesses that turned reminders on
(Console → Vaccination book → Reminders). One email per owner, in the
business's language, with an unsubscribe link.

- `src/run.ts`: the daily run (plan with `planReminders` from `@wt/shared`, claim in `reminderLog`, send, mark sent)
- `src/render.ts`: the email (hu/en)
- `src/index.ts`: cron entry and the unsubscribe page `/u/:biz/:client/:sig`

## Setup (once)

1. **Resend**: create an account, verify the sending domain (e.g. `walktogether.com`; add the DNS records it shows), create an API key with sending access.
2. **Service account**: Google Cloud console → IAM → service accounts → new, role *Cloud Datastore User* → keys → JSON.
3. Put the project id, sender, app URL and worker URL in `wrangler.toml`, then the secrets:
   ```
   cd workers/email
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT    # paste the JSON
   npx wrangler secret put UNSUBSCRIBE_SECRET          # e.g. openssl rand -base64 32
   ```
4. `npm run deploy:email` from the repo root.

`DRY_RUN = "1"` in `wrangler.toml` makes the run log the emails instead of
sending them (see `npx wrangler tail`). Switch it to `"0"` when the log looks right.

## Local test

With `npm run dev` running (Firestore emulator on 8080), in another terminal:

```
cd workers/email
npx wrangler dev --test-scheduled --var DRY_RUN:1 --var UNSUBSCRIBE_SECRET:dev-secret --var FIREBASE_PROJECT_ID:demo-wtconsole --var FIRESTORE_EMULATOR_HOST:127.0.0.1:8080
curl "http://localhost:8787/__scheduled?cron=0+6+*+*+*"
```

Unit tests: `npm run test -w @wt/email-worker`.
