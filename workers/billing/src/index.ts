/**
 * WT billing worker (Cloudflare Workers). Routes:
 *
 *   POST /subscription/checkout   owner → Stripe Checkout for the WT plan
 *   POST /subscription/portal     owner → Stripe customer portal (change/cancel, invoices)
 *   POST /connect/onboard         owner → Stripe Express onboarding (receive client payments)
 *   POST /connect/status          member → re-sync the connected account
 *   POST /connect/dashboard       owner → Stripe Express dashboard login link
 *   POST /pay/receipt-link        invoices:edit → shareable pay link for an unpaid receipt
 *   GET  /p/:token                public → redirects to Stripe Checkout for that receipt
 *   POST /pay/booking             the visitor who booked → Stripe Checkout for the booking
 *   POST /invoicing/key           owner → store (or clear) the Számlázz.hu agent key, encrypted
 *   POST /invoice/issue           invoices:edit → NAV-reported tax invoice from a receipt
 *   POST /invoice/cancel          invoices:edit → storno invoice
 *   POST /invoice/pdf             invoices:view → invoice PDF (?which=storno for the storno)
 *   POST /stripe/webhook          Stripe (platform + Connect events)
 */
import { HttpError, type Env } from "./env.ts";
import { Firestore } from "./firestore.ts";
import * as h from "./handlers.ts";
import { Stripe, StripeError } from "./stripe.ts";

const routes: Record<string, (c: h.Ctx) => Promise<Response>> = {
  "/subscription/checkout": h.subscriptionCheckout,
  "/subscription/portal": h.subscriptionPortal,
  "/connect/onboard": h.connectOnboard,
  "/connect/status": h.connectStatus,
  "/connect/dashboard": h.connectDashboard,
  "/pay/receipt-link": h.receiptPayLink,
  "/pay/booking": h.bookingCheckout,
  "/invoicing/key": h.saveInvoicingKey,
  "/invoice/issue": h.issueTaxInvoice,
  "/invoice/cancel": h.cancelTaxInvoice,
  "/invoice/pdf": h.taxInvoicePdf,
};

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowed = env.APP_ORIGINS.split(",").map((s) => s.trim());
  if (!allowed.includes(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}

function withHeaders(res: Response, headers: Record<string, string>): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const ctx: h.Ctx = { req, env, fs: new Firestore(env), stripe: new Stripe(env.STRIPE_SECRET_KEY) };
    const corsHeaders = cors(req, env);

    try {
      if (req.method === "POST" && url.pathname === "/stripe/webhook") return await h.stripeWebhook(ctx);
      if (req.method === "GET" && url.pathname.startsWith("/p/")) return await h.openPayLink(ctx, url.pathname.slice(3));
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

      const route = routes[url.pathname];
      if (!route || req.method !== "POST") return h.json({ error: "not_found" }, 404);
      // Browser endpoints only answer the app's own origins.
      if (!corsHeaders["access-control-allow-origin"]) return h.json({ error: "origin_not_allowed" }, 403);
      return withHeaders(await route(ctx), corsHeaders);
    } catch (e) {
      if (e instanceof HttpError) return withHeaders(h.json({ error: e.code }, e.status), corsHeaders);
      if (e instanceof StripeError) {
        console.error("stripe", e.status, JSON.stringify(e.body));
        return withHeaders(h.json({ error: "stripe_error" }, 502), corsHeaders);
      }
      console.error(e);
      return withHeaders(h.json({ error: "internal" }, 500), corsHeaders);
    }
  },
};
