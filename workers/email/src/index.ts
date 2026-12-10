/**
 * WT email worker (Cloudflare Workers).
 *
 *   cron (daily)          reminder emails: vaccinations / treatments about to run out (run.ts)
 *   GET  /u/:biz/:client/:sig   unsubscribe page (asks for a click, so link scanners don't unsubscribe)
 *   POST /u/:biz/:client/:sig   unsubscribe (the button, and one-click List-Unsubscribe-Post)
 */
import { paths } from "@wt/shared";
import type { Env } from "./env.ts";
import { Firestore } from "./firestore.ts";
import { LogMailer, ResendMailer, type Mailer } from "./mail.ts";
import { esc } from "./render.ts";
import { runReminders, verifyUnsubscribe } from "./run.ts";

/** The parts of Cloudflare's scheduled-event types used here (no @cloudflare/workers-types dependency). */
interface ScheduledEvent {
  cron: string;
  scheduledTime: number;
}
interface ExecutionContext {
  waitUntil(p: Promise<unknown>): void;
}

function mailer(env: Env): Mailer {
  if (env.DRY_RUN === "1" || !env.RESEND_API_KEY) return new LogMailer();
  return new ResendMailer(env.RESEND_API_KEY, env.MAIL_FROM);
}

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!DOCTYPE html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#f6f6f4;color:#1a1a1a;margin:0">
<main style="max-width:480px;margin:10vh auto;background:#fff;border-radius:16px;padding:28px 24px;line-height:1.5">${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } },
  );

async function unsubscribe(req: Request, env: Env, bizId: string, clientId: string, sig: string): Promise<Response> {
  if (!(await verifyUnsubscribe(env.UNSUBSCRIBE_SECRET, bizId, clientId, sig)))
    return page("Érvénytelen link", "<h1 style=\"font-size:20px\">Érvénytelen link</h1><p>Ez a leiratkozási link nem érvényes. / This unsubscribe link is not valid.</p>", 400);
  const fs = new Firestore(env);
  const biz = await fs.get<{ name: string }>(paths.business(bizId));
  const name = esc(biz.data.name ?? "");
  if (req.method === "GET") {
    return page(
      "Leiratkozás",
      `<h1 style="font-size:20px;margin:0 0 12px">Leiratkozás az emlékeztetőkről</h1>
<p>Nem kér több oltási és kezelési emlékeztetőt a(z) <b>${name}</b> részéről?<br><span style="color:#666">Stop vaccination and treatment reminders from <b>${name}</b>?</span></p>
<form method="post"><button type="submit" style="font:inherit;font-weight:600;border:0;border-radius:999px;padding:12px 22px;background:#1a1a1a;color:#fff;cursor:pointer">Leiratkozom / Unsubscribe</button></form>`,
    );
  }
  // exists: true – never creates a client from a forged id
  await fs.patch(paths.client(bizId, clientId), { remindersOff: true, updatedAt: new Date() }, { exists: true });
  return page(
    "Leiratkozott",
    `<h1 style="font-size:20px;margin:0 0 12px">Leiratkozott</h1><p>Nem küldünk több emlékeztetőt. Ha meggondolja magát, szóljon a(z) <b>${name}</b> munkatársainak.<br><span style="color:#666">You will not get more reminders. If you change your mind, tell <b>${name}</b>.</span></p>`,
  );
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/u\/([^/]+)\/([^/]+)\/([A-Za-z0-9_-]+)$/);
    try {
      if (m && (req.method === "GET" || req.method === "POST")) return await unsubscribe(req, env, decodeURIComponent(m[1]!), decodeURIComponent(m[2]!), m[3]!);
      return new Response("not found", { status: 404 });
    } catch (e) {
      console.error(e);
      return page("Hiba", "<p>Hiba történt, próbálja újra később. / Something went wrong, please try again later.</p>", 500);
    }
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runReminders(new Firestore(env), mailer(env), { appUrl: env.APP_URL, workerUrl: env.WORKER_URL, unsubscribeSecret: env.UNSUBSCRIBE_SECRET, sendIntervalMs: 600 }).then((r) =>
        console.log("reminders", JSON.stringify(r)),
      ),
    );
  },
};
