/* =====================================================================
   Home Weavers — Cloudflare Worker (free plan is enough)
   ---------------------------------------------------------------------
   Keeps every secret key OFF your public website. Routes:

     POST /ai        Claude text for the Marketing studio   (admins only)
     POST /image     AI images via OpenAI (optional)         (admins only)
     POST /welcome   Newsletter welcome email via Brevo (optional)
     POST /snipcart  Snipcart "order.completed" webhook → saves the order (optional)
     POST /checkout/session     Stripe Checkout page for a placed order (shoppers)
     POST /stripe               Stripe webhook → marks the order paid, sends it to ShipStation
     POST /shipstation/push     Send one order to ShipStation again           (admins only)
     POST /shipstation/setup    Register the "order shipped" webhook          (admins only)
     POST /shipstation/webhook  ShipStation SHIP_NOTIFY / FULFILLMENT_SHIPPED → saves carrier + tracking number
     POST /shipstation/sync     Look an order up in ShipStation and save its tracking  (admins only)
     POST /order/cancel         Customer cancels inside the free window: refund + cancel  (order number + email)
     POST /order/placed         Cash-on-delivery order just placed → "we've got your order" email (order number + pay token)
     POST /orders/accept        Accept one order now and send it to ShipStation           (admins only)
     POST /orders/notify        Email the customer that an order was cancelled/refunded/shipped (admins only)
     POST /orders/release       Accept orders whose cancellation window has passed        (scheduled job)
     POST /email/test           Send a sample order email to the signed-in admin           (admins only)
     POST /account/code         Customer sign-in / sign-up: email a 6-digit code
     POST /account/verify       Customer sign-in: check the code → signed 30-day session (no passwords)
     POST /account/google       Customer sign-in with Google: checks Google's signed ID token → the same session
     POST /account/orders       Signed-in customer's orders, profile, saved addresses (Authorization: Bearer <session>)
     POST /account/profile      Signed-in customer: name, phone, saved addresses, email updates on/off
     POST /account/return       Signed-in customer: ask to return a shipped order
     POST /account/signout-all  Signed-in customer: end every session
     POST /account/delete       Signed-in customer: delete profile, addresses and email sign-up (orders are kept)
     POST /order/status         The placing browser checks its order's payment (order number + pay token)
     POST /public/track | /public/cancel-request | /public/contact | /public/subscribe | /public/stock-alert
                                Visitor forms, rate-limited per visitor (IP kept only as a keyed hash)
     POST /account/signout      Ends this customer session on the server too
     POST /admin/health         Which features are set up — never the keys                 (admins only)
     GET  /          Health check: just "ok"

   "Admins only" = the request must carry the signed-in admin's Supabase
   session, and that email must be in the admins table. Anyone else gets 401.

   ----- SECRETS (Worker → Settings → Variables and Secrets) -----
   Required for /ai:
     ANTHROPIC_API_KEY          your Anthropic key (console.anthropic.com)
     SUPABASE_URL               https://xxxx.supabase.co
     SUPABASE_PUBLISHABLE_KEY   sb_publishable_… (the public key from js/config.js)
   Optional:
     ALLOWED_ORIGINS            comma list, e.g. https://rahul26hw.github.io,http://localhost:8080
     OPENAI_API_KEY             enables /image
     SUPABASE_SERVICE_ROLE_KEY  needed by /welcome and /snipcart (secret key — never put it in the website)
     BREVO_API_KEY, FROM_EMAIL, FROM_NAME   enables /welcome
     SNIPCART_SECRET_KEY        enables /snipcart (validates each webhook with Snipcart)
     CLAUDE_EFFORT              low | medium | high (default medium)
   Card payments (Stripe) — also need SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY:
     STRIPE_SECRET_KEY          sk_test_… / sk_live_… (Stripe → Developers → API keys)
     STRIPE_WEBHOOK_SECRET      whsec_… (Stripe → Developers → Webhooks → your endpoint)
   ShipStation (API v1) — also need SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY:
     SHIPSTATION_API_KEY, SHIPSTATION_API_SECRET   (ShipStation → Settings → Account → API Settings)
     SHIPSTATION_WEBHOOK_TOKEN  any long random text; it proves shipment calls come from your ShipStation webhook
   Customer emails (Resend):
     RESEND_API_KEY             re_… (resend.com → API Keys); the sending domain must be verified in Resend
     EMAIL_FROM                 optional, default "Home Weavers <orders@homeweavers.net>"
     EMAIL_REPLY_TO             optional, default the contact email from Admin › Storefront
   Full click-by-click setup: README.md → "AI worker".
   ===================================================================== */

const CLAUDE_MODEL = "claude-opus-5";
const DEFAULT_ORIGINS = ["https://rahul26hw.github.io"]; // add more (e.g. a custom domain) with the ALLOWED_ORIGINS secret

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method === "GET" && url.pathname === "/") return json({ ok: true, service: "home-weavers-worker" }, 200, cors);
    /* An unsubscribe link is clicked from an email, so it arrives as a GET. It is the
       one route here that does, and the law requires it to work without a login. */
    if (request.method === "GET" && url.pathname.replace(/\/+$/, "") === "/newsletter/unsubscribe") {
      return await handleUnsubscribe(request, env);
    }
    if (request.method !== "POST") return json({ error: "Use POST" }, 405, cors);

    try {
      switch (url.pathname.replace(/\/+$/, "")) {
        case "/ai": return await handleAI(request, env, cors);
        case "/ask": return await handleAsk(request, env, cors);
        case "/image": return await handleImage(request, env, cors);
        case "/welcome": return await handleWelcome(request, env, cors);
        case "/snipcart": return await handleSnipcart(request, env);
        case "/checkout/session": return await handleCheckoutSession(request, env, cors);
        case "/stripe": return await handleStripeWebhook(request, env);
        case "/resend/inbound": return await handleInboundEmail(request, env);
        case "/shipstation/push": return await handleShipstationPush(request, env, cors);
        case "/shipstation/setup": return await handleShipstationSetup(request, env, cors);
        case "/shipstation/webhook": return await handleShipstationWebhook(request, env);
        case "/shipstation/track": return await handleTrackEvent(request, env);
        case "/shipstation/track-setup": return await handleTrackSetup(request, env, cors);
        case "/shipstation/sync": return await handleShipstationSync(request, env, cors);
        case "/order/cancel": return await handleOrderCancel(request, env, cors);
        case "/order/placed": return await handleOrderPlaced(request, env, cors);
        case "/order/status": return await handleOrderStatus(request, env, cors);
        case "/public/track": case "/public/cancel-request": case "/public/contact": case "/public/subscribe": case "/public/stock-alert":
          return await handlePublic(url.pathname.replace(/\/+$/, ""), request, env, cors);
        case "/account/signout": return await handleAccountSignout(request, env, cors);
        case "/admin/health": {
          const denied = await requireAdmin(request, env);
          if (denied) return json({ error: denied }, 401, cors);
          return json({ ok: true, service: "home-weavers-worker", features: features(env) }, 200, cors);
        }
        /* Does the Stripe key actually work? Answers before the webhook secret is in, so the two
           can be set up one at a time. Reads the account only — never returns the key itself. */
        /* Which carriers ShipStation can quote for us — decides what the checkout can offer. */
        /* The invoice for one order, as the customer received it. Read with the admin's own
           rights, so this route can never hand out an order the signed-in user cannot see. */
        case "/admin/invoice": {
          const denied = await requireAdmin(request, env);
          if (denied) return json({ error: denied }, 401, cors);
          const q = await readJson(request);
          const id = String(q.id || "");
          if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Which order?" }, 400, cors);
          const rows = await dbAsCaller(request, env, "orders?id=eq." + id + "&select=*,order_items(*)&limit=1");
          const row = Array.isArray(rows) && rows[0];
          if (!row) return json({ error: "No such order." }, 404, cors);
          const pdf = invoicePdf(row, await storeData(env));
          return new Response(pdf, { status: 200, headers: { ...cors,
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="Invoice-' + row.order_number + '.pdf"' } });
        }
        case "/snipcart/shipping": return await handleSnipcartShipping(request, env, cors);
        case "/shipping/estimate": return await handleShippingEstimate(request, env, cors);
        /* Every rate for a test destination — so an odd shipping price can be explained. */
        case "/shipstation/quote": {
          const denied = await requireAdmin(request, env);
          if (denied) return json({ error: denied }, 401, cors);
          if (!features(env).shipstation) return json({ error: "ShipStation isn't set up on the server." }, 501, cors);
          const q = await readJson(request);
          const store = await storeData(env);
          const parcel = packCart(q.items || [], shipIndex(store));
          const list = (await shipstation(env, "carriers")) || [];
          const all = [];
          await Promise.all(list.map(async (cr) => {
            try {
              const res = await shipstation(env, "shipments/getrates", { method: "POST", body: JSON.stringify({
                carrierCode: cr.code, fromPostalCode: String(env.SHIP_FROM_ZIP || "08854"),
                toState: q.toState || "", toCountry: q.toCountry || "US", toPostalCode: String(q.toPostalCode || ""),
                residential: true, weight: { value: parcel.pounds, units: "pounds" },
                ...(parcel.dims ? { dimensions: parcel.dims } : {}) }) });
              (res || []).forEach((r) => all.push({ carrier: cr.code, service: r.serviceName,
                cost: Math.round(((+r.shipmentCost || 0) + (+r.otherCost || 0)) * 100) / 100,
                days: r.deliveryDays == null ? null : +r.deliveryDays,
                allowed: !SERVICE_NOT_ALLOWED.test(r.serviceName || "") }));
            } catch (e) { all.push({ carrier: cr.code, error: String(e.message || e).slice(0, 120) }); }
          }));
          return json({ ok: true, parcel, carriers: list.map((c) => c.code), rates: all.sort((a, b) => (a.cost || 0) - (b.cost || 0)) }, 200, cors);
        }
        case "/shipstation/carriers": {
          const denied = await requireAdmin(request, env);
          if (denied) return json({ error: denied }, 401, cors);
          if (!features(env).shipstation) return json({ error: "ShipStation isn't set up on the server." }, 501, cors);
          const list = await shipstation(env, "carriers");
          return json({ ok: true, carriers: (list || []).map((c) => ({ code: c.code, name: c.name, primary: !!c.primary, balance: c.balance })) }, 200, cors);
        }
        case "/stripe/check": {
          const denied = await requireAdmin(request, env);
          if (denied) return json({ error: denied }, 401, cors);
          if (!env.STRIPE_SECRET_KEY) return json({ ok: false, key: "missing", hint: "Add STRIPE_SECRET_KEY to the server secrets." }, 200, cors);
          const mode = features(env).stripeMode;
          try {
            const acct = await stripeGet(env, "account");
            return json({
              ok: true, key: "working", mode: mode,
              account: acct && acct.id, business: (acct && (acct.business_profile || {}).name) || null,
              charges_enabled: !!(acct && acct.charges_enabled),
              webhookSecret: env.STRIPE_WEBHOOK_SECRET ? "set" : "missing",
              ready: features(env).stripe,
            }, 200, cors);
          } catch (e) {
            return json({ ok: false, key: "rejected", mode: mode, error: String(e.message || e).slice(0, 300) }, 200, cors);
          }
        }
        case "/orders/accept": return await handleOrderAccept(request, env, cors);
        case "/orders/notify": return await handleOrderNotify(request, env, cors);
        case "/orders/release": return await handleOrderRelease(request, env, cors);
        case "/messages/reply": return await handleMessageReply(request, env, cors);
        case "/search-console": return await handleSearchConsole(request, env, cors);
        case "/email/test": return await handleEmailTest(request, env, cors);
        case "/account/code": return await handleAccountCode(request, env, cors);
        case "/account/verify": return await handleAccountVerify(request, env, cors);
        case "/account/google": return await handleAccountGoogle(request, env, cors);
        case "/account/orders": return await handleAccountOrders(request, env, cors);
        case "/account/review": return await handleAccountReview(request, env, cors);
        case "/account/review/upload": return await handleReviewUpload(request, env, cors);
        /* The scheduled job that asks how an order went. Like /orders/release it needs no
           key: it can only email customers whose order was delivered days ago. */
        case "/reviews/invite": return await handleReviewInvite(request, env, cors);
        case "/newsletter/send": return await handleNewsletterSend(request, env, cors);
        case "/account/profile": return await handleAccountProfile(request, env, cors);
        case "/account/return": return await handleAccountReturn(request, env, cors);
        case "/account/signout-all": return await handleAccountSignoutAll(request, env, cors);
        case "/account/delete": return await handleAccountDelete(request, env, cors);
        default: return json({ error: "Not found" }, 404, cors);
      }
    } catch (e) {
      // Details go to the Cloudflare log. Only signed-in admins get them back; shoppers and webhooks get a plain message.
      console.error(url.pathname, e && e.stack ? e.stack : e);
      const adminRoute = ["/ai", "/image", "/shipstation/push", "/shipstation/setup", "/shipstation/sync", "/orders/accept", "/orders/notify", "/email/test", "/admin/health", "/stripe/check", "/shipstation/carriers", "/shipstation/quote", "/messages/reply"].includes(url.pathname.replace(/\/+$/, ""));
      return json({ error: adminRoute ? "Worker error: " + (e && e.message ? e.message : "unknown") : "Something went wrong. Please try again in a moment." }, 500, cors);
    }
  },
};

/* ---------------------------------------------------------------- *
 * Helpers
 * ---------------------------------------------------------------- */
function corsHeaders(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",") : DEFAULT_ORIGINS).map((s) => s.trim()).filter(Boolean);
  const h = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (allowed.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...extra } });
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > 200000) throw new Error("Request too large");
  try { return JSON.parse(text || "{}"); } catch { throw new Error("Invalid JSON"); }
}

/* The project’s publishable key, whichever way this project hands it over.
   A project created before the new API keys has it as a single secret we set ourselves;
   a newer one reserves the SUPABASE_ prefix and injects a dictionary instead, so there
   the key can only be read, never typed in. */
function publishableKey(env) {
  if (env.SUPABASE_PUBLISHABLE_KEY) return env.SUPABASE_PUBLISHABLE_KEY;
  try {
    const dict = JSON.parse(env.SUPABASE_PUBLISHABLE_KEYS || "{}");
    const first = Object.values(dict).filter(Boolean)[0];
    if (first) return String(first);
  } catch { /* not a dictionary on this project */ }
  return env.SUPABASE_ANON_KEY || "";
}

/* Confirms the caller is a signed-in Home Weavers admin. */
async function requireAdmin(request, env) {
  if (!env.SUPABASE_URL || !publishableKey(env)) return "Worker is missing SUPABASE_URL or a publishable key";
  const auth = request.headers.get("Authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return "Sign in to the admin first";
  const headers = { apikey: publishableKey(env), Authorization: auth, "Content-Type": "application/json" };
  const user = await fetch(env.SUPABASE_URL + "/auth/v1/user", { headers });
  if (!user.ok) return "Your admin session expired — sign in again";
  const check = await fetch(env.SUPABASE_URL + "/rest/v1/rpc/is_admin", { method: "POST", headers, body: "{}" });
  if (!check.ok || (await check.json()) !== true) return "This account isn’t an admin";
  return null;
}

/* The same database call, but made as whoever is signed in rather than with the service key.
   The table’s own rules then decide what they may see, which is what we want for anything
   holding a customer’s words: only an admin can read a contact message, and the server never
   has to hold a key that could read them all. */
async function dbAsCaller(request, env, path, init = {}) {
  const headers = {
    apikey: publishableKey(env),
    Authorization: request.headers.get("Authorization") || "",
    "Content-Type": "application/json",
    ...(init.headers || {}),
  };
  const res = await fetch(env.SUPABASE_URL + "/rest/v1/" + path, { ...init, headers });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error("Database error " + res.status + ": " + String((data && data.message) || text).slice(0, 200));
  return data;
}
function serviceHeaders(env) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const h = { apikey: key, "Content-Type": "application/json" };
  // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys go in apikey only.
  if (/^eyJ/.test(String(key || ""))) h.Authorization = "Bearer " + key;
  return h;
}

/* ---------------------------------------------------------------- *
 * POST /ai  { system, prompt }  →  { text }
 * ---------------------------------------------------------------- */
/* ---------------------------------------------------------------------
   /ask — the shop assistant's reply, written rather than looked up.

   The storefront has already decided WHICH answers and products are
   relevant; it sends their ids, never their text. This route resolves
   those ids against the real store, so the only words the model ever
   sees are the shop's own. A page that invented its own "facts" and
   posted them here would get nothing back — which matters, because a
   screenshot of this assistant promising free lifetime returns would be
   a real problem whether or not the shop ever said it.

   It is public on purpose: a shopper asking a question is not signed in.
   It cannot read orders, write anything, or reach any other table.
   --------------------------------------------------------------------- */
/* An allowlist, not a free parameter: the caller picks by short name and anything else
   falls back to the default, so this route can never be pointed at an arbitrary model.
   It exists so two models can be compared on the same shop without a deploy between each. */
const ASK_MODELS = {
  "8b": "@cf/meta/llama-3.1-8b-instruct",
  "70b": "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "scout": "@cf/meta/llama-4-scout-17b-16e-instruct",
};
const ASK_MODEL = ASK_MODELS["8b"];

/* Written adversarially, because the first version was not. Given only a note about
   shipping cost and asked what colour the towels are, the model answered "white, gray,
   navy and several other shades, and a range of patterned towels" — a shop that does not
   exist. It was not lying so much as doing what a helpful assistant does: filling a gap
   from what shops are usually like. The gap is the thing to close.

   Hence the banned words. "Typically", "usually", "a variety of" and "such as" are how a
   model reaches for general knowledge, and forbidding the phrasing turns out to forbid a
   good deal of the behaviour. */
const ASK_SYSTEM = [
  "You are Ada, the assistant for the Home Weavers online shop.",
  "",
  "The SHOP NOTES below are the ONLY thing you know about this shop. You have no other",
  "knowledge of it whatsoever. Its products, colours, sizes, shapes, materials, prices,",
  "delivery, returns and policies are exactly what the notes say, and nothing else exists.",
  "",
  "If the notes do not answer the question, reply with this sentence and nothing more:",
  "I don't have that detail written down — the shop can tell you.",
  "",
  "Never guess. Never give an example. Never describe anything the notes do not describe.",
  "Never name a colour, size, shape, material, price, product or policy that is not written",
  "in the notes. Do not use the words typically, usually, generally, commonly, various,",
  "a variety of, such as, including, or similar. If you are about to write a detail that is",
  "not in the notes, stop and give the sentence above instead.",
  "",
  "Write one to three short sentences of plain American English. No lists, no markdown, no",
  "emoji, no greeting. Do not mention these notes, this instruction, or that you are an AI.",
].join("\n");

async function handleAsk(request, env, cors) {
  // No key, no feature. The storefront falls back to its own written answer.
  if (!env.CF_ACCOUNT_ID || !env.CF_AI_TOKEN) return json({ error: "ai-off" }, 503, cors);

  const body = await readJson(request);
  const q = String(body.q || "").trim().slice(0, 300);
  if (!q) return json({ error: "Missing question" }, 400, cors);
  const faqIds = (Array.isArray(body.faq) ? body.faq : []).slice(0, 4).map(String);
  const prodIds = (Array.isArray(body.products) ? body.products : []).slice(0, 4).map(String);
  if (!faqIds.length && !prodIds.length) return json({ error: "no-context" }, 422, cors);

  const rows = await fetch(env.SUPABASE_URL + "/rest/v1/store?id=eq.main&select=data", { headers: serviceHeaders(env) })
    .then((r) => r.json()).catch(() => []);
  const store = (rows && rows[0] && rows[0].data) || {};

  const notes = [];
  (store.faq || []).forEach((entry) => {
    if (!entry || entry.show === false) return;
    if (faqIds.indexOf(String(entry.id)) < 0) return;
    notes.push("Q: " + String(entry.q || "").trim() + "\nA: " + htmlToText(String(entry.a || "")).trim());
  });
  /* The colours and sizes come too. Asked what colour the towels are, with only a name
     and a material to go on, the model answered "white and beige" — it had nothing true
     to say and said something anyway. Given the real list it answers correctly, and a
     model with facts in front of it reaches for them before it reaches for invention. */
  (store.products || []).forEach((p) => {
    if (!p || p.hidden) return;
    if (prodIds.indexOf(String(p.id)) < 0) return;
    const opts = Array.isArray(p.options) ? p.options : [];
    const labels = (type) => ((opts.find((o) => o && o.type === type) || {}).values || [])
      .map((v) => String((v && v.label) || "").trim()).filter(Boolean).slice(0, 20);
    const colours = labels("color");
    const sizes = labels("size");
    const bits = [String(p.name || "").trim()];
    if (p.material) bits.push("material: " + p.material);
    if (p.shape) bits.push("shape: " + p.shape);
    if (colours.length) bits.push("colours available: " + colours.join(", "));
    if (sizes.length) bits.push("sizes available: " + sizes.join(", "));
    notes.push("Product — " + bits.join("; "));
  });
  if (!notes.length) return json({ error: "no-context" }, 422, cors);

  const model = ASK_MODELS[String(body.model || "")] || env.ASK_MODEL_DEFAULT && ASK_MODELS[env.ASK_MODEL_DEFAULT] || ASK_MODEL;
  const endpoint = "https://api.cloudflare.com/client/v4/accounts/" + env.CF_ACCOUNT_ID + "/ai/run/" + model;
  let upstream, data;
  try {
    upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + env.CF_AI_TOKEN },
      body: JSON.stringify({
        max_tokens: 180,
        temperature: 0,
        messages: [
          { role: "system", content: ASK_SYSTEM },
          { role: "user", content: "SHOP NOTES:\n" + notes.join("\n\n") + "\n\nCUSTOMER QUESTION: " + q },
        ],
      }),
    });
    data = await upstream.json();
  } catch {
    return json({ error: "ai-unreachable" }, 502, cors);
  }
  if (!upstream.ok || !data || data.success === false) {
    const msg = (data && data.errors && data.errors[0] && data.errors[0].message) || ("Workers AI error " + upstream.status);
    return json({ error: msg }, 502, cors);
  }
  const text = String((data.result && (data.result.response || data.result.text)) || "").trim();
  if (!text) return json({ error: "empty" }, 502, cors);
  // Belt and braces: the prompt forbids markdown, but a model is not a parser.
  const clean = text.replace(/[*_#`]+/g, "").replace(/\s*\n\s*/g, " ").trim().slice(0, 700);
  return json({ text: clean, model: model }, 200, cors);
}

async function handleAI(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!env.ANTHROPIC_API_KEY) return json({ error: "Worker is missing ANTHROPIC_API_KEY" }, 500, cors);

  const body = await readJson(request);
  const prompt = String(body.prompt || "").slice(0, 20000);
  const system = String(body.system || "").slice(0, 4000);
  if (!prompt) return json({ error: "Missing prompt" }, 400, cors);

  const effort = ["low", "medium", "high"].includes(env.CLAUDE_EFFORT) ? env.CLAUDE_EFFORT : "medium";
  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      // If Claude declines a request, retry it on Anthropic's recommended fallback model.
      "anthropic-beta": "server-side-fallback-2026-07-01",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 16000,
      fallbacks: "default",
      output_config: { effort },
      system: system || undefined,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  let data;
  try { data = await upstream.json(); } catch { data = {}; }
  if (!upstream.ok) {
    const msg = (data && data.error && data.error.message) || ("Anthropic API error " + upstream.status);
    return json({ error: msg }, upstream.status === 401 ? 500 : upstream.status, cors);
  }
  if (data.stop_reason === "refusal") return json({ error: "The AI declined this request. Try rewording it." }, 422, cors);

  const text = (data.content || []).filter((b) => b && b.type === "text").map((b) => b.text).join("\n").trim();
  if (!text) return json({ error: data.stop_reason === "max_tokens" ? "The reply was too long — try a smaller request." : "Empty reply from the AI" }, 502, cors);
  return json({ text, stop_reason: data.stop_reason }, 200, cors);
}

/* ---------------------------------------------------------------- *
 * POST /image  { prompt, size }  →  { image: dataURL }
 * ---------------------------------------------------------------- */
async function handleImage(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!env.OPENAI_API_KEY) return json({ error: "Image generation isn’t set up (worker is missing OPENAI_API_KEY)" }, 501, cors);

  const body = await readJson(request);
  const prompt = String(body.prompt || "").slice(0, 4000);
  const size = ["1024x1024", "1536x1024", "1024x1536"].includes(body.size) ? body.size : "1024x1024";
  if (!prompt) return json({ error: "Missing prompt" }, 400, cors);

  const upstream = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.OPENAI_API_KEY },
    body: JSON.stringify({ model: "gpt-image-1", prompt, size, n: 1 }),
  });
  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok) return json({ error: (data.error && data.error.message) || "Image API error" }, upstream.status, cors);
  const first = data.data && data.data[0];
  if (first && first.b64_json) return json({ image: "data:image/png;base64," + first.b64_json }, 200, cors);
  if (first && first.url) return json({ url: first.url }, 200, cors);
  return json({ error: "No image returned" }, 502, cors);
}

/* ---------------------------------------------------------------- *
 * POST /welcome  { email }  → sends the welcome code once, right after sign-up.
 * Only emails that subscribed in the last 10 minutes get a message, and the
 * code/offer come from your store data (never from the request).
 * ---------------------------------------------------------------- */
async function handleWelcome(request, env, cors) {
  if (!env.BREVO_API_KEY || !env.FROM_EMAIL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) return json({ ok: false, error: "Welcome email isn’t set up" }, 501, cors);
  const body = await readJson(request);
  const email = String(body.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return json({ ok: false }, 400, cors);

  // Only a fresh sign-up, and only once per address (claimed before sending, so repeats can't slip through).
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const claim = await fetch(env.SUPABASE_URL + "/rest/v1/subscribers?email=eq." + encodeURIComponent(email) + "&created_at=gte." + encodeURIComponent(since) + "&welcome_sent_at=is.null",
    { method: "PATCH", headers: Object.assign({ Prefer: "return=representation" }, serviceHeaders(env)), body: JSON.stringify({ welcome_sent_at: new Date().toISOString() }) }).then((r) => r.json()).catch(() => []);
  if (!Array.isArray(claim) || !claim.length) return json({ ok: true }, 200, cors); // quiet: nothing to send

  const store = await fetch(env.SUPABASE_URL + "/rest/v1/store?id=eq.main&select=data", { headers: serviceHeaders(env) }).then((r) => r.json()).catch(() => []);
  const data = (store[0] && store[0].data) || {};
  const brand = (data.brand && data.brand.name) || "Home Weavers";
  const code = String((data.newsletter && data.newsletter.couponCode) || "");
  const promo = (data.promos || []).find((p) => p.active && String(p.code).toUpperCase() === code.toUpperCase());
  const offer = promo ? (promo.type === "percent" ? promo.value + "% off" : "$" + promo.value + " off") : "";
  const site = (data.settings && data.settings.siteUrl) || "";

  const html = `<div style="font-family:Arial,sans-serif;color:#2A2622;max-width:520px;margin:auto;padding:24px">
    <h1 style="font-family:Georgia,serif;font-weight:400">Welcome to ${esc(brand)}</h1>
    <p>Thanks for joining our list. You’ll be first to see new arrivals.</p>
    ${promo ? `<p>Here’s <b>${esc(offer)}</b> your first order:</p><p style="font-size:22px;letter-spacing:2px;background:#EFEAE1;padding:12px 16px;display:inline-block"><b>${esc(promo.code)}</b></p>` : ""}
    ${site ? `<p><a href="${esc(site)}" style="color:#3A5A52">Shop now</a></p>` : ""}
    <p style="color:#6C6359;font-size:12px">You received this because you signed up at ${esc(brand)}.</p></div>`;

  const sent = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { email: env.FROM_EMAIL, name: env.FROM_NAME || brand },
      to: [{ email }],
      subject: promo ? `Your ${offer} code from ${brand}` : `Welcome to ${brand}`,
      htmlContent: html,
    }),
  });
  return json({ ok: sent.ok }, sent.ok ? 200 : 502, cors);
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---------------------------------------------------------------- *
 * POST /snipcart — Snipcart webhook (Snipcart dashboard → Account → Webhooks).
 * Every call is checked with Snipcart before anything is saved.
 * ---------------------------------------------------------------- */
async function handleSnipcart(request, env) {
  if (!env.SNIPCART_SECRET_KEY || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) return json({ error: "Snipcart webhook isn’t set up" }, 501);
  const token = request.headers.get("X-Snipcart-RequestToken");
  if (!token) return json({ error: "Missing request token" }, 401);
  const check = await fetch("https://app.snipcart.com/api/requestvalidation/" + encodeURIComponent(token), {
    headers: { Accept: "application/json", Authorization: "Basic " + btoa(env.SNIPCART_SECRET_KEY + ":") },
  });
  if (!check.ok) return json({ error: "Request could not be validated with Snipcart" }, 401);

  const body = await readJson(request);
  if (body.eventName !== "order.completed") return json({ ok: true, ignored: body.eventName || "unknown" });
  const o = body.content || {};
  const ship = o.shippingAddress || o.billingAddress || {};
  const number = "SC-" + String(o.invoiceNumber || o.token || Date.now()).replace(/[^A-Za-z0-9-]/g, "").slice(0, 30);

  const order = {
    order_number: number,
    email: String(o.email || "").toLowerCase(),
    name: ship.fullName || ship.name || (o.user && o.user.billingAddressName) || "Snipcart customer",
    phone: ship.phone || null,
    shipping_address: {
      line1: ship.address1 || "", line2: ship.address2 || "", city: ship.city || "",
      state: ship.province || "", zip: ship.postalCode || "", country: ship.country || "",
    },
    subtotal: Number(o.subtotal || o.itemsTotal || 0),
    discount: Number(o.discountsTotal || o.rebateAmount || 0),
    shipping: Number(o.shippingFees || 0),
    tax: Number(o.taxesTotal || o.totalTaxes || 0),
    total: Number(o.grandTotal || o.finalGrandTotal || o.total || 0),
    currency: String(o.currency || "usd").toLowerCase(),
    promo_code: (o.discounts && o.discounts[0] && o.discounts[0].code) || null,
    status: "new",
    payment_status: "paid",
    source: "snipcart",
    external_id: String(o.token || number),
  };

  const ins = await fetch(env.SUPABASE_URL + "/rest/v1/orders?on_conflict=external_id", {
    method: "POST",
    headers: { ...serviceHeaders(env), Prefer: "return=representation,resolution=ignore-duplicates" },
    body: JSON.stringify(order),
  });
  const rows = await ins.json().catch(() => []);
  if (!ins.ok) return json({ error: "Could not save order", detail: rows }, 500);
  if (!Array.isArray(rows) || !rows.length) return json({ ok: true, duplicate: true });

  const items = (o.items || []).map((i) => ({
    order_id: rows[0].id,
    product_id: null,
    sku: String(i.id || ""),
    name: String(i.name || "Item"),
    variant: (i.customFields || []).map((f) => f.value).filter(Boolean).join(" / ") || null,
    unit_price: Number(i.price || 0),
    qty: Math.max(1, Number(i.quantity || 1)),
    line_total: Number(i.totalPrice || (Number(i.price || 0) * Number(i.quantity || 1))),
    image: i.image || null,
  }));
  if (items.length) {
    await fetch(env.SUPABASE_URL + "/rest/v1/order_items", { method: "POST", headers: { ...serviceHeaders(env), Prefer: "return=minimal" }, body: JSON.stringify(items) });
  }
  return json({ ok: true, order: number });
}

/* ================================================================ *
 * Payments (Stripe Checkout) and shipping (ShipStation API v1)
 * ================================================================ */
function features(env) {
  const db = !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
  const ss = !!(db && env.SHIPSTATION_API_KEY && env.SHIPSTATION_API_SECRET);
  return {
    database: db,
    email: !!env.RESEND_API_KEY,
    ai: !!(env.ANTHROPIC_API_KEY && env.SUPABASE_URL && publishableKey(env)),
    stripe: !!(db && env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
    stripeMode: env.STRIPE_SECRET_KEY ? (/^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY) ? "live" : "test") : null,
    shipstation: ss,
    shipstationWebhook: !!(ss && env.SHIPSTATION_WEBHOOK_TOKEN),
  };
}

const cents = (n) => Math.round(Number(n || 0) * 100);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Compares secrets without leaking timing. */
function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function db(env, path, init = {}) {
  const res = await fetch(env.SUPABASE_URL + "/rest/v1/" + path, { ...init, headers: { ...serviceHeaders(env), ...(init.headers || {}) } });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error("Database error " + res.status + ": " + String((data && data.message) || text).slice(0, 200));
  return data;
}

async function loadOrder(env, filter) {
  const rows = await db(env, "orders?" + filter + "&select=*,order_items(*)&limit=1");
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function patchOrder(env, filter, patch) {
  return db(env, "orders?" + filter, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch) });
}

/* Minutes a customer can cancel a paid order themselves (Admin › Storefront, default 30). */
async function cancelMinutes(env) {
  const rows = await db(env, "store?id=eq.main&select=data");
  const n = Number(((rows && rows[0] && rows[0].data && rows[0].data.settings) || {}).cancelMinutes);
  return n >= 0 && n <= 1440 ? n : 30;
}

/* ---------------------------------------------------------------- *
 * POST /order/cancel  { order_number, email }  → refunds and cancels inside the free window
 * ---------------------------------------------------------------- */
async function handleOrderCancel(request, env, cors) {
  if (!features(env).database) return json({ error: "Orders aren’t set up yet." }, 501, cors);
  const body = await readJson(request);
  const number = String(body.order_number || "").trim().toUpperCase();
  const email = String(body.email || "").trim().toLowerCase();
  if (!/^[A-Z]{2,4}-\d{1,12}$/.test(number) || !EMAIL_RE.test(email)) return json({ error: "Order not found" }, 404, cors);
  if (await rateLimited(env, request, "cancel", 20, 3600)) return json({ error: "Too many tries. Please wait a while and try again." }, 429, cors);

  const order = await loadOrder(env, "order_number=eq." + encodeURIComponent(number) + "&email=eq." + encodeURIComponent(email));
  if (!order) return json({ error: "Order not found" }, 404, cors);
  // Knowing the email isn't enough: the browser that placed it (pay token), the signed link in the order email,
  // or the customer's signed-in account must ask.
  if (!(await cancelAllowed(request, env, order, body))) return json({ error: "To cancel, use the link in your order email or sign in to your account.", needProof: true }, 403, cors);
  if (order.status === "cancelled") return json({ ok: true, already: true }, 200, cors);

  const minutes = await cancelMinutes(env);
  const started = new Date(order.paid_at || order.created_at).getTime();
  const left = started + minutes * 60000 - Date.now();
  if (order.status !== "new" || left <= 0) {
    return json({ error: "This order can no longer be cancelled here.", tooLate: true, status: order.status }, 409, cors);
  }

  // An unpaid order may still have its payment page open: close it so it can't be paid after cancelling.
  if (order.payment_status === "unpaid" && /^cs_/.test(order.payment_ref || "") && env.STRIPE_SECRET_KEY) {
    await stripe(env, "checkout/sessions/" + encodeURIComponent(order.payment_ref) + "/expire", {}).catch(() => {});
  }
  // Money first: if Stripe fails, the order stays as it was.
  let refunded = false, voided = false;
  if (/^pi_/.test(order.payment_ref || "") && (order.payment_status === "authorized" || order.payment_status === "paid")) {
    if (!env.STRIPE_SECRET_KEY) return json({ error: "Card payments aren’t set up. Please contact us." }, 501, cors);
    if (order.payment_status === "authorized") {
      // Nothing was charged yet: releasing the hold costs no Stripe fee.
      await stripe(env, "payment_intents/" + encodeURIComponent(order.payment_ref) + "/cancel", { cancellation_reason: "requested_by_customer" }, "void-" + order.id);
      voided = true;
    } else {
      await stripe(env, "refunds", { payment_intent: order.payment_ref, reason: "requested_by_customer" }, "refund-" + order.id);
      refunded = true;
    }
  }
  const rows = await patchOrder(env, "id=eq." + order.id + "&status=eq.new", {
    status: "cancelled",
    cancelled_at: new Date().toISOString(),
    payment_status: voided ? "voided" : refunded ? "refunded" : order.payment_status,
    cancel_reason: String(body.reason || "").slice(0, 500) || null,
  });
  if (!Array.isArray(rows) || !rows.length) return json({ error: "This order can no longer be cancelled here.", tooLate: true }, 409, cors);
  await db(env, "promo_redemptions?order_id=eq." + order.id, { method: "DELETE" }).catch(() => {});
  if (order.shipstation_order_id && features(env).shipstation) await pushToShipstation(env, { ...order, status: "cancelled" }).catch(() => {});
  await sendOrderEmail(env, "cancelled", Object.assign({}, order, rows[0]), { refunded, voided, cod: order.payment_method === "cod" });
  return json({ ok: true, refunded, voided }, 200, cors);
}

/* Charges a held card (if any), moves the order to "accepted" and sends it to ShipStation. */
async function acceptOrder(env, order) {
  const patch = { status: "accepted", accepted_at: new Date().toISOString() };
  if (order.payment_status === "authorized") {
    try {
      const pi = await stripe(env, "payment_intents/" + encodeURIComponent(order.payment_ref) + "/capture", {}, "capture-" + order.id);
      if (pi.status !== "succeeded") throw new Error("payment is " + pi.status);
      patch.payment_status = "paid";
    } catch (e) {
      if (!finalCaptureError(e)) {
        // Stripe was busy or unreachable: leave it approved so the next run (or the admin) tries again.
        return { ok: false, retry: true, order_number: order.order_number, error: "Stripe didn’t answer (" + e.message + "). It will be tried again." };
      }
      // The hold can't be charged (declined, expired, card closed…): keep the order out of ShipStation.
      await patchOrder(env, "id=eq." + order.id + "&status=eq.new", {
        payment_status: "failed",
        admin_note: (order.admin_note ? order.admin_note + "\n" : "") + "⚠ Charging the card failed: " + String(e.message).slice(0, 200),
      }).catch(() => {});
      return { ok: false, order_number: order.order_number, error: "Charging the card failed: " + e.message };
    }
  }
  const rows = await patchOrder(env, "id=eq." + order.id + "&status=eq.new", patch);
  if (!Array.isArray(rows) || !rows.length) return { ok: false, skipped: order.order_number };
  const fresh = Object.assign({}, order, rows[0]);
  let shipstation = null;
  if (features(env).shipstation && !fresh.shipstation_order_id) {
    try { shipstation = (await pushToShipstation(env, fresh)).shipstation_order_id; } catch (e) { shipstation = "error: " + e.message; }
  }
  await sendOrderEmail(env, "accepted", fresh);
  return { ok: true, order_number: fresh.order_number, shipstation };
}

/* POST /orders/accept { order_id } — admins only. Accepts now, even if the window hasn't passed. */
async function handleOrderAccept(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  const body = await readJson(request);
  if (!UUID.test(body.order_id || "")) return json({ error: "Missing order" }, 400, cors);
  const order = await loadOrder(env, "id=eq." + body.order_id);
  if (!order) return json({ error: "Order not found" }, 404, cors);
  if (order.status !== "new") return json({ error: "This order was already accepted." }, 409, cors);
  if (!/^(authorized|paid|cod)$/.test(order.payment_status)) return json({ error: "This order isn’t paid, so it can’t be accepted." }, 409, cors);
  const r = await acceptOrder(env, order);
  return json(r, r.retry ? 503 : r.error ? 402 : 200, cors);
}

/* POST /orders/notify { order_id, kind } — admins only. Tells the customer what just happened to their order
   (cancelled, refunded, shipped), because a status changed in the admin never passes through this server. */
const NOTIFY_KINDS = ["cancelled", "refunded", "shipped", "accepted", "delivered", "review"];
async function handleOrderNotify(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  const body = await readJson(request);
  if (!UUID.test(body.order_id || "")) return json({ error: "Missing order" }, 400, cors);
  const kind = String(body.kind || "");
  if (!NOTIFY_KINDS.includes(kind)) return json({ error: "Unknown message" }, 400, cors);
  const order = await loadOrder(env, "id=eq." + body.order_id);
  if (!order) return json({ error: "Order not found" }, 404, cors);
  const sent = await sendOrderEmail(env, kind, order, {
    cod: order.payment_method === "cod",
    refunded: kind === "refunded",
    voided: kind === "cancelled" && order.payment_status === "voided",
  });
  return json({ ok: !!sent, sent: !!sent, to: order.email }, 200, cors);
}

/* POST /orders/release — the scheduled job (and admins). Accepts every paid order whose window has passed. */
async function handleOrderRelease(request, env, cors) {
  if (!features(env).database) return json({ error: "Not set up" }, 501);
  // The scheduled job calls this without a key: it can only accept orders whose cancellation window has
  // already passed (what would happen anyway) and gets back a bare count. Admins get the details.
  const auth = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  let trusted = !!auth && safeEqual(auth, env.SUPABASE_SERVICE_ROLE_KEY || "");
  if (!trusted && auth) trusted = !(await requireAdmin(request, env));
  const minutes = await cancelMinutes(env);
  const cutoff = new Date(Date.now() - minutes * 60000).toISOString();
  const due = await db(env, "orders?status=eq.new&payment_status=in.(authorized,paid,cod)&cancel_requested_at=is.null&review_reason=is.null&paid_at=lt." + encodeURIComponent(cutoff) + "&select=*,order_items(*)&order=paid_at.asc&limit=50");
  const results = [];
  for (const order of Array.isArray(due) ? due : []) results.push(await acceptOrder(env, order));
  const accepted = results.filter((r) => r.ok).length;
  return json(trusted ? { ok: true, accepted, results } : { ok: true, accepted }, 200, cors);
}

async function siteUrl(env) {
  const rows = await db(env, "store?id=eq.main&select=data");
  const s = String((rows && rows[0] && rows[0].data && rows[0].data.settings && rows[0].data.settings.siteUrl) || "").trim();
  if (!/^https:\/\//.test(s)) throw new Error("Set “Live site address” in Admin › Storefront first");
  return s.replace(/\/?$/, "/");
}

/* Stripe takes form encoding: a[b][0][c]=1 */
function formEncode(obj, prefix, out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") formEncode(v, key, out);
    else out.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(v)));
  }
  return out.join("&");
}

async function stripeGet(env, path) {
  const res = await fetch("https://api.stripe.com/v1/" + path, { headers: { Authorization: "Bearer " + env.STRIPE_SECRET_KEY } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw stripeError(res, data);
  return data;
}

function stripeError(res, data) {
  const e = new Error((data.error && data.error.message) || "Stripe error " + res.status);
  e.status = res.status; e.type = data.error && data.error.type; e.code = data.error && data.error.code;
  return e;
}
/* A capture that can never succeed (declined, or the hold is gone) — anything else is worth retrying. */
function finalCaptureError(e) {
  return e.status === 402 || e.type === "card_error" || e.code === "payment_intent_unexpected_state" || e.code === "charge_expired_for_capture";
}

async function stripe(env, path, params, idempotencyKey) {
  const headers = { Authorization: "Bearer " + env.STRIPE_SECRET_KEY, "Content-Type": "application/x-www-form-urlencoded" };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const res = await fetch("https://api.stripe.com/v1/" + path, { method: "POST", headers, body: formEncode(params) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw stripeError(res, data);
  return data;
}

/* ---------------------------------------------------------------- *
 * POST /checkout/session  { order_number, pay_token }  →  { url }
 * Amounts come from the saved order (already priced by place_order), never from the request.
 * ---------------------------------------------------------------- */
async function handleCheckoutSession(request, env, cors) {
  if (!features(env).stripe) return json({ error: "Card payments aren’t set up yet." }, 501, cors);
  const body = await readJson(request);
  const number = String(body.order_number || "").trim().toUpperCase();
  const token = String(body.pay_token || "").trim();
  if (!/^[A-Z]{2,4}-\d{1,12}$/.test(number) || !UUID.test(token)) return json({ error: "Order not found" }, 404, cors);

  const order = await loadOrder(env, "order_number=eq." + encodeURIComponent(number));
  if (!order || !safeEqual(order.pay_token, token)) return json({ error: "Order not found" }, 404, cors);
  if (order.payment_status === "paid" || order.payment_status === "authorized") return json({ error: "This order is already paid.", paid: true }, 409, cors);
  if (order.payment_method === "cod") return json({ error: "This order is cash on delivery — nothing to pay online." }, 409, cors);
  if (order.status !== "new" || order.payment_status !== "unpaid") return json({ error: "This order can’t be paid online. Please contact us." }, 409, cors);
  if (Date.now() - new Date(order.created_at).getTime() > 7 * 24 * 3600 * 1000) return json({ error: "This order is too old to pay online. Please place it again." }, 409, cors);

  const items = order.order_items || [];
  if (!items.length || items.reduce((s, i) => s + cents(i.unit_price) * i.qty, 0) !== cents(order.subtotal)) {
    return json({ error: "This order’s total doesn’t add up. Please contact us." }, 409, cors);
  }
  // A second tab must not be able to put a second hold on the card: close the previous payment page first.
  if (/^cs_/.test(order.payment_ref || "")) await stripe(env, "checkout/sessions/" + encodeURIComponent(order.payment_ref) + "/expire", {}).catch(() => {});
  const site = await siteUrl(env);
  const orderPage = site + "order/" + encodeURIComponent(order.order_number);
  const currency = order.currency || "usd";

  const params = {
    mode: "payment",
    // Cards only; Apple Pay and Google Pay appear on supported devices as card wallets.
    payment_method_types: ["card"],
    customer_email: order.email,
    client_reference_id: order.order_number,
    success_url: orderPage + "?payment=success",
    cancel_url: orderPage + "?payment=cancelled",
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    metadata: { order_id: order.id, order_number: order.order_number },
    // Authorize now, charge when the order is accepted: a cancellation inside the free window
    // just releases the hold, so neither the customer nor the store pays anything.
    payment_intent_data: { capture_method: "manual", description: "Order " + order.order_number, metadata: { order_id: order.id, order_number: order.order_number } },
    line_items: items.map((i) => ({
      quantity: i.qty,
      price_data: {
        currency,
        unit_amount: cents(i.unit_price),
        product_data: {
          name: (String(i.name) + (i.variant ? " — " + i.variant : "")).slice(0, 250),
          images: /^https:\/\//.test(i.image || "") ? [i.image] : undefined,
          metadata: { sku: i.sku || "" },
        },
      },
    })),
    shipping_options: [{
      shipping_rate_data: {
        type: "fixed_amount",
        display_name: cents(order.shipping) ? "Standard shipping" : "Free shipping",
        fixed_amount: { amount: cents(order.shipping), currency },
      },
    }],
  };
  // Sales tax worked out by place_order, shown as its own line so the Stripe total matches the order.
  if (cents(order.tax) > 0) {
    params.line_items.push({ quantity: 1, price_data: { currency, unit_amount: cents(order.tax), product_data: { name: "Sales tax" } } });
  }
  if (cents(order.discount) > 0) {
    // A one-use coupon for exactly the discount place_order worked out.
    const coupon = await stripe(env, "coupons", {
      amount_off: cents(order.discount), currency, duration: "once", max_redemptions: 1,
      name: ("Discount " + (order.promo_code || "")).trim().slice(0, 40),
    }, "coupon-" + order.id);
    params.discounts = [{ coupon: coupon.id }];
  }

  const session = await stripe(env, "checkout/sessions", params);
  await patchOrder(env, "id=eq." + order.id + "&payment_status=eq.unpaid", { payment_ref: session.id });
  return json({ url: session.url }, 200, cors);
}

/* Stripe-Signature: t=…,v1=… — HMAC-SHA256 of "t.body" with the webhook secret, at most 5 minutes old. */
async function verifyStripe(env, header, payload) {
  const parts = {};
  String(header || "").split(",").forEach((p) => { const i = p.indexOf("="); if (i > 0) (parts[p.slice(0, i)] = parts[p.slice(0, i)] || []).push(p.slice(i + 1)); });
  const t = parts.t && parts.t[0];
  if (!t || !parts.v1 || !(Math.abs(Date.now() / 1000 - Number(t)) <= 300)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return parts.v1.some((v) => safeEqual(v, hex));
}

/* ---------------------------------------------------------------- *
 * POST /stripe — Stripe webhook. Events: checkout.session.completed,
 * checkout.session.async_payment_succeeded, checkout.session.expired, charge.refunded
 * ---------------------------------------------------------------- */
async function handleStripeWebhook(request, env) {
  if (!features(env).stripe) return json({ error: "Stripe isn’t set up" }, 501);
  const payload = await request.text();
  if (!(await verifyStripe(env, request.headers.get("Stripe-Signature"), payload))) return json({ error: "Bad signature" }, 400);
  const event = JSON.parse(payload);
  const obj = (event.data && event.data.object) || {};
  const orderId = obj.metadata && obj.metadata.order_id;

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    if (!UUID.test(orderId || "")) return json({ ok: true, ignored: "no order" });
    // With authorize-only payments the session says "unpaid" while the card is held, so ask Stripe.
    const pi = obj.payment_intent ? await stripeGet(env, "payment_intents/" + encodeURIComponent(obj.payment_intent)) : null;
    const held = !!pi && pi.status === "requires_capture";
    const captured = pi ? pi.status === "succeeded" : obj.payment_status === "paid";
    if (!held && !captured) return json({ ok: true, waiting: (pi && pi.status) || obj.payment_status });
    const order = await loadOrder(env, "id=eq." + orderId);
    if (!order) return json({ ok: true, ignored: "order missing" });
    const piId = obj.payment_intent || "";
    if (piId && order.payment_ref === piId) return json({ ok: true, duplicate: true });
    // This payment can't belong to the order any more: it was cancelled, or another payment already went through
    // (for example a second tab). Give the money back instead of reviving or double-charging the order.
    if (order.status !== "new" || order.payment_status !== "unpaid") {
      if (piId) {
        try {
          if (held) await stripe(env, "payment_intents/" + encodeURIComponent(piId) + "/cancel", { cancellation_reason: "duplicate" }, "void-extra-" + piId);
          else if (captured) await stripe(env, "refunds", { payment_intent: piId, reason: "duplicate" }, "refund-extra-" + piId);
        } catch (e) { console.error("couldn't release extra payment", piId, e.message); }
        await patchOrder(env, "id=eq." + orderId, { admin_note: (order.admin_note ? order.admin_note + "\n" : "") + "⚠ An extra Stripe payment (" + piId + ") arrived after this order was " + (order.status === "cancelled" ? "cancelled" : "paid") + "; it was " + (held ? "released" : "refunded") + " automatically." }).catch(() => {});
      }
      return json({ ok: true, released: piId || null });
    }
    const amount = held ? pi.amount_capturable : obj.amount_total;
    const mismatch = amount !== cents(order.total);
    const rows = await patchOrder(env, "id=eq." + orderId + "&payment_status=eq.unpaid&status=eq.new", {
      payment_status: held ? "authorized" : "paid",
      paid_at: new Date().toISOString(),
      payment_ref: piId || obj.id,
      payment_livemode: !!obj.livemode,
      // A mismatch keeps the order away from automatic acceptance until a person looks at it.
      review_reason: mismatch ? "Stripe " + (held ? "approved" : "charged") + " $" + (amount / 100).toFixed(2) + " but the order total is $" + Number(order.total).toFixed(2) : null,
      admin_note: mismatch
        ? (order.admin_note ? order.admin_note + "\n" : "") + "⚠ Stripe " + (held ? "authorized" : "charged") + " $" + (amount / 100).toFixed(2) + " but the order total is $" + Number(order.total).toFixed(2) + ". Check before shipping."
        : order.admin_note,
    });
    if (Array.isArray(rows) && rows[0]) {
      Object.assign(order, rows[0]);
      await sendOrderEmail(env, "received", order);
    }
    // The order now waits as "new" until it is accepted (see /orders/accept and /orders/release),
    // so the customer still has their cancellation window before anything reaches the warehouse.
    return json({ ok: true });
  }

  if (event.type === "checkout.session.expired") {
    if (!UUID.test(orderId || "")) return json({ ok: true });
    // Only the latest payment attempt cancels the order; its promo code becomes usable again.
    const rows = await patchOrder(env, "id=eq." + orderId + "&payment_status=eq.unpaid&status=eq.new&payment_ref=eq." + encodeURIComponent(obj.id), { status: "cancelled" });
    const cancelled = Array.isArray(rows) && rows.length > 0;
    if (cancelled) await db(env, "promo_redemptions?order_id=eq." + orderId, { method: "DELETE" });
    return json({ ok: true, cancelled });
  }

  if (event.type === "payment_intent.canceled" && obj.id) {
    // The card hold was released outside our cancel flow (for example it expired after 7 days).
    const rows = await patchOrder(env, "payment_ref=eq." + encodeURIComponent(obj.id) + "&payment_status=eq.authorized", { payment_status: "voided" });
    return json({ ok: true, voided: Array.isArray(rows) ? rows.length : 0 });
  }

  if (event.type === "charge.refunded" && obj.payment_intent && obj.refunded) {
    // Fully refunded in Stripe: stop it from shipping if it hasn't left yet.
    const order = await loadOrder(env, "payment_ref=eq." + encodeURIComponent(obj.payment_intent));
    if (!order || order.payment_status === "refunded") return json({ ok: true });
    const shipped = /^(shipped|delivered)$/.test(order.status);
    const rows = await patchOrder(env, "id=eq." + order.id + "&payment_status=neq.refunded", Object.assign({ payment_status: "refunded" },
      shipped ? { admin_note: (order.admin_note ? order.admin_note + "\n" : "") + "Refunded in Stripe after it shipped." } : { status: "refunded" }));
    if (Array.isArray(rows) && rows[0]) {
      const fresh = Object.assign({}, order, rows[0]);
      if (!shipped && fresh.shipstation_order_id && features(env).shipstation) await pushToShipstation(env, Object.assign({}, fresh, { status: "cancelled" })).catch(() => {});
      await sendOrderEmail(env, "refunded", fresh, { amount: (obj.amount_refunded || 0) / 100 });
    }
    return json({ ok: true });
  }
  return json({ ok: true, ignored: event.type });
}

/* ---------------------------------------------------------------- *
 * POST /snipcart/shipping — Snipcart's shippingrates.fetch webhook.
 * Snipcart sends the destination and the cart; we ask ShipStation what the
 * carriers actually charge to that ZIP and answer with two choices:
 *   Standard — the cheapest rate, free when the order clears the free-shipping threshold
 *   Express  — the fastest rate, always paid, and only when it really is faster
 * Dimensions are not in Snipcart's payload, so they are looked up per SKU from our own catalog.
 * ---------------------------------------------------------------- */
const LB_PER_G = 1 / 453.59237, IN_PER_CM = 1 / 2.54;
/* Media and Library Mail are only lawful for books and printed matter — never for rugs or towels.
   USPS returns or surcharges parcels sent this way, so they must never be offered. */
/* Media and Library Mail are only lawful for books and printed matter. Envelope and flat-rate
   services are quoted by ShipStation whether or not the goods fit — a bath rug does not go in a
   Priority envelope, and buying that label gets the parcel surcharged or refused. */
const SERVICE_NOT_ALLOWED = /media\s*mail|library\s*mail|envelope|letter|flat\s*rate/i;
/* Services that are genuinely quicker, for when a carrier gives no delivery estimate. */
const SERVICE_FAST = /priority|express|overnight|next\s*day|2nd\s*day|second\s*day|air|expedited/i;

/* Every sellable SKU's weight and box, straight from the catalog. */
function shipIndex(store) {
  const out = {};
  (store.products || []).forEach((p) => {
    const opts = p.options || [];
    const col = opts.find((o) => o.type === "color"), siz = opts.find((o) => o.type === "size");
    if (col && siz) {
      col.values.forEach((c) => siz.values.forEach((s) => {
        const v = (p.variants || {})[c.id + "__" + s.id];
        if (v && !v.off && v.sku) out[String(v.sku).toUpperCase()] = { g: v.weight || 0, d: v.dims || null };
      }));
    } else if (p.sku) {
      out[String(p.sku).toUpperCase()] = { g: p.weight || 0, d: p.dims || null };
    }
  });
  return out;
}

/* One parcel for the whole cart: weights added, the widest footprint, heights stacked. */
function packCart(items, index) {
  let grams = 0, len = 0, wid = 0, hei = 0;
  (items || []).forEach((it) => {
    const qty = Math.max(1, parseInt(it.quantity, 10) || 1);
    const e = index[String(it.id || "").toUpperCase()] || {};
    grams += (e.g || Number(it.weight) || 0) * qty;
    if (e.d) { len = Math.max(len, e.d.l || 0); wid = Math.max(wid, e.d.w || 0); hei += (e.d.h || 0) * qty; }
  });
  return {
    pounds: Math.max(0.1, Math.round(grams * LB_PER_G * 100) / 100),
    dims: len && wid && hei
      ? { units: "inches", length: Math.max(1, Math.round(len * IN_PER_CM)), width: Math.max(1, Math.round(wid * IN_PER_CM)), height: Math.max(1, Math.round(hei * IN_PER_CM)) }
      : null,
  };
}

/* Transit time from Piscataway NJ, by the first digit of the destination ZIP. Carriers give us no
   delivery estimate on these services, so this is distance-based and shown to shoppers as a range.
   Replace it with measured times once real orders have shipped. */
const TRANSIT_BY_ZIP1 = { 0: [1, 2], 1: [1, 2], 2: [2, 3], 3: [3, 4], 4: [3, 4], 5: [3, 5], 6: [4, 5], 7: [4, 5], 8: [5, 6], 9: [5, 7] };
function transitDays(zip) { return TRANSIT_BY_ZIP1[String(zip || "").trim()[0]] || [4, 6]; }
/* Express has no carrier estimate either, so roughly halve the standard window, never under 1-2 days. */
function expressDays(zip) {
  const [a, b] = transitDays(zip);
  return [Math.max(1, Math.round(a / 2)), Math.max(2, Math.round(b / 2))];
}

/* Working days only, so a Friday order does not promise a Sunday delivery. */
function addBusinessDays(from, n) {
  const d = new Date(from.getTime());
  let left = n;
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) left--; }
  return d;
}

/* Every usable rate for one parcel to one destination. */
async function quoteParcel(env, parcel, toPostalCode, toState, toCountry) {
  let carriers = [];
  try { carriers = (await shipstation(env, "carriers")) || []; } catch (e) { carriers = []; }
  const quotes = [];
  await Promise.all(carriers.map(async (cr) => {
    if (!cr.code) return;
    try {
      const res = await shipstation(env, "shipments/getrates", { method: "POST", body: JSON.stringify({
        carrierCode: cr.code, fromPostalCode: String(env.SHIP_FROM_ZIP || "08854"),
        toState: toState || "", toCountry: toCountry || "US", toPostalCode: toPostalCode, residential: true,
        weight: { value: parcel.pounds, units: "pounds" }, ...(parcel.dims ? { dimensions: parcel.dims } : {}) }) });
      (res || []).forEach((r) => {
        const nm = r.serviceName || cr.code;
        if (SERVICE_NOT_ALLOWED.test(nm)) return;
        const cost = Math.round(((+r.shipmentCost || 0) + (+r.otherCost || 0)) * 100) / 100;
        if (cost > 0) quotes.push({ cost, name: nm, days: r.deliveryDays == null ? null : +r.deliveryDays, fast: SERVICE_FAST.test(nm) });
      });
    } catch (e) { /* one carrier failing must not lose the others */ }
  }));
  return quotes;
}

/* One hour of answers per ZIP and parcel, so a product page cannot hammer ShipStation. */
const estCache = new Map();

/* POST /shipping/estimate { items:[{id,quantity}], zip, state } — for the product page. */
async function handleShippingEstimate(request, env, cors) {
  if (!features(env).shipstation) return json({ error: "Shipping isn't set up yet." }, 501, cors);
  const body = await readJson(request);
  const zip = String(body.zip || "").trim().replace(/[^0-9-]/g, "").slice(0, 10);
  if (!/^\d{5}(-\d{4})?$/.test(zip)) return json({ error: "Enter a 5-digit ZIP code." }, 400, cors);
  if (await rateLimited(env, request, "ship-est", 60, 3600)) return json({ error: "Too many checks. Please wait a moment." }, 429, cors);

  const store = await storeData(env);
  const parcel = packCart(body.items, shipIndex(store));
  const key = zip + "|" + parcel.pounds + "|" + JSON.stringify(parcel.dims || 0);
  const hit = estCache.get(key);
  if (hit && Date.now() - hit.at < 3600000) return json(hit.body, 200, cors);

  const quotes = await quoteParcel(env, parcel, zip, String(body.state || "").trim(), "US");
  const cheapest = quotes.length ? quotes.slice().sort((a, b) => a.cost - b.cost)[0] : null;
  const faster = cheapest ? quotes.filter((q) => q.fast && q.cost > cheapest.cost).sort((a, b) => a.cost - b.cost)[0] || null : null;
  const sh = store.shipping || {};
  const threshold = Number(sh.freeThreshold) || 0;
  const flat = Number(sh.flatRate);
  const standardCost = isFinite(flat) && flat >= 0 ? flat : 9.99;
  const t = transitDays(zip), x = expressDays(zip);
  // Dispatch first, then transit — a Friday order must not promise a Sunday arrival.
  const dispatch = Math.max(0, parseInt(String((store.settings || {}).shippingDays || "2").match(/\d+/) || [2], 10));
  const now = new Date();
  const out = {
    ok: true, zip: zip,
    standard: { cost: standardCost, service: "Standard shipping" },
    express: faster && faster.cost > standardCost ? { cost: faster.cost, service: faster.name } : null,
    freeOver: threshold || null,
    arrives: { from: addBusinessDays(now, dispatch + t[0]).toISOString().slice(0, 10),
               to: addBusinessDays(now, dispatch + t[1]).toISOString().slice(0, 10) },
    arrivesExpress: { from: addBusinessDays(now, dispatch + x[0]).toISOString().slice(0, 10),
                      to: addBusinessDays(now, dispatch + x[1]).toISOString().slice(0, 10) },
  };
  estCache.set(key, { at: Date.now(), body: out });
  return json(out, 200, cors);
}

async function handleSnipcartShipping(request, env, cors) {
  if (!features(env).shipstation) return json({ errors: [{ key: "shipping", message: "Shipping isn't set up yet." }] }, 200, cors);
  const body = await readJson(request);
  if (body.eventName && body.eventName !== "shippingrates.fetch") return json({ rates: [] }, 200, cors);
  const c = body.content || {};
  const toPostalCode = String(c.shippingAddressPostalCode || "").trim();
  const toCountry = String(c.shippingAddressCountry || "US").trim().toUpperCase().slice(0, 2);
  const toState = String(c.shippingAddressProvince || "").trim();
  if (!toPostalCode) return json({ errors: [{ key: "shipping", message: "Please enter a postal code." }] }, 200, cors);

  const store = await storeData(env);
  const parcel = packCart(c.items, shipIndex(store));
  const sh = store.shipping || {};
  const threshold = Number(sh.freeThreshold);
  const subtotal = Number(c.subtotal || 0);
  const freeEarned = sh.enabled !== false && threshold > 0 && subtotal >= threshold;

  // Standard is a flat price we set, so it never varies by state and never depends on ShipStation
  // being reachable. Only Express is quoted live, and it is always paid for in full.
  const flat = Number(sh.flatRate);
  const standardCost = freeEarned ? 0 : (isFinite(flat) && flat >= 0 ? flat : 9.99);
  const [sMin, sMax] = transitDays(toPostalCode);
  const rates = [{
    cost: standardCost,
    description: freeEarned ? "Free standard shipping (about " + sMin + "-" + sMax + " days)"
                            : "Standard shipping (about " + sMin + "-" + sMax + " days)",
    guaranteedDaysToDelivery: sMax,
    userDefinedId: "standard",
  }];

  const quotes = await quoteParcel(env, parcel, toPostalCode, toState, toCountry);
  const cheapest = quotes.length ? quotes.slice().sort((a, b) => a.cost - b.cost)[0] : null;
  const timed = quotes.filter((q) => q.days != null);
  const fastest = timed.length
    ? timed.slice().sort((a, b) => a.days - b.days || a.cost - b.cost)[0]
    : (cheapest ? quotes.filter((q) => q.fast && q.cost > cheapest.cost).sort((a, b) => a.cost - b.cost)[0] : null) || null;
  if (fastest && fastest.cost > standardCost) {
    const [xMin, xMax] = fastest.days != null ? [fastest.days, fastest.days] : expressDays(toPostalCode);
    rates.push({
      cost: fastest.cost,
      description: "Express shipping (about " + (xMin === xMax ? xMin : xMin + "-" + xMax) + " days)",
      guaranteedDaysToDelivery: xMax,
      userDefinedId: "express",
    });
  }
  return json({ rates }, 200, cors);
}

/* ---------------------------------------------------------------- *
 * ShipStation (API v1)
 * ---------------------------------------------------------------- */
async function shipstation(env, path, init = {}) {
  const res = await fetch(/^https:\/\//.test(path) ? path : "https://ssapi.shipstation.com/" + path, {
    ...init,
    headers: { Authorization: "Basic " + btoa(env.SHIPSTATION_API_KEY + ":" + env.SHIPSTATION_API_SECRET), "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error("ShipStation " + res.status + ": " + String((data && (data.ExceptionMessage || data.Message || data.message)) || text || res.statusText).slice(0, 200));
  return data;
}

function shipstationOrder(order) {
  const a = order.shipping_address || {};
  const cod = order.payment_method === "cod" && order.payment_status !== "paid";
  const paid = order.payment_status === "paid" || cod;
  const items = (order.order_items || []).map((i) => ({
    lineItemKey: i.id,
    sku: i.sku || undefined,
    name: String(i.name || "Item").slice(0, 200),
    imageUrl: /^https:\/\//.test(i.image || "") ? i.image : undefined,
    quantity: i.qty,
    unitPrice: Number(i.unit_price),
    options: i.variant ? [{ name: "Option", value: i.variant }] : [],
  }));
  if (Number(order.discount) > 0) {
    items.push({ lineItemKey: "discount", name: "Discount" + (order.promo_code ? " (" + order.promo_code + ")" : ""), quantity: 1, unitPrice: -Number(order.discount), adjustment: true });
  }
  if (Number(order.cod_fee) > 0) items.push({ lineItemKey: "cod-fee", name: "Cash on delivery fee", quantity: 1, unitPrice: Number(order.cod_fee), adjustment: true });
  const codNote = cod ? "CASH ON DELIVERY — collect " + money(order.total) + " from the customer." : "";
  return {
    orderNumber: order.order_number,
    orderKey: order.id, // ShipStation updates the same order when this is sent again
    orderDate: order.created_at,
    paymentDate: order.paid_at || undefined,
    orderStatus: order.status === "cancelled" ? "cancelled" : paid ? "awaiting_shipment" : "awaiting_payment",
    customerUsername: order.email,
    customerEmail: order.email,
    billTo: { name: order.name },
    shipTo: {
      name: order.name, street1: a.line1 || "", street2: a.line2 || "", city: a.city || "", state: a.state || "",
      postalCode: a.zip || "", country: String(a.country || "US").slice(0, 2).toUpperCase(), phone: order.phone || "", residential: true,
    },
    items,
    amountPaid: paid && !cod ? Number(order.total) : 0,
    paymentMethod: order.payment_method === "cod" ? "Cash on delivery" : "Credit card",
    taxAmount: Number(order.tax || 0),
    shippingAmount: Number(order.shipping || 0),
    customerNotes: order.customer_note || undefined,
    internalNotes: [codNote, order.admin_note].filter(Boolean).join("\n") || undefined,
    /* A marker in a column the pick list can show, so a website order is obvious at a glance
       next to the marketplace ones. */
    advancedOptions: { source: "Home Weavers website", customField3: WEBSITE_ORDER_TAG },
  };
}

const WEBSITE_ORDER_TAG = "HW123";

async function pushToShipstation(env, order) {
  try {
    const res = await shipstation(env, "orders/createorder", { method: "POST", body: JSON.stringify(shipstationOrder(order)) });
    const patch = { shipstation_order_id: String(res.orderId), shipstation_synced_at: new Date().toISOString(), shipstation_error: null };
    await patchOrder(env, "id=eq." + order.id, patch);
    /* What ShipStation actually stored, so a dropped field shows up here and not weeks later. */
    return { ok: true, ...patch, tagged: (res.advancedOptions && res.advancedOptions.customField3) || null };
  } catch (e) {
    await patchOrder(env, "id=eq." + order.id, { shipstation_error: String(e.message).slice(0, 500) }).catch(() => {});
    throw e;
  }
}

/* POST /shipstation/push { order_id } — admins only */
async function handleShipstationPush(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!features(env).shipstation) return json({ error: "ShipStation isn’t set up in the worker." }, 501, cors);
  const body = await readJson(request);
  if (!UUID.test(body.order_id || "")) return json({ error: "Missing order" }, 400, cors);
  const order = await loadOrder(env, "id=eq." + body.order_id);
  if (!order) return json({ error: "Order not found" }, 404, cors);
  // A cancelled order is only sent to cancel its copy in ShipStation.
  if (order.status === "cancelled" && !order.shipstation_order_id) return json({ error: "This order is cancelled and isn’t in ShipStation." }, 409, cors);
  try { return json(await pushToShipstation(env, order), 200, cors); }
  catch (e) { return json({ error: e.message }, 502, cors); }
}

/* POST /shipstation/setup — admins only. Points ShipStation's webhooks at this server (once):
   SHIP_NOTIFY (a label was created) and FULFILLMENT_SHIPPED (an order was marked shipped with a tracking number). */
const SS_EVENTS = ["SHIP_NOTIFY", "FULFILLMENT_SHIPPED", "ORDER_NOTIFY"];
async function handleShipstationSetup(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!features(env).shipstationWebhook) return json({ error: "Add SHIPSTATION_API_KEY, SHIPSTATION_API_SECRET and SHIPSTATION_WEBHOOK_TOKEN to the server secrets first." }, 501, cors);
  // SELF_URL is set when this code runs as a Supabase Edge Function (its public address includes /functions/v1/hw).
  const base = String(env.SELF_URL || new URL(request.url).origin).replace(/\/+$/, "") + "/shipstation/webhook";
  const target = base + "?token=" + encodeURIComponent(env.SHIPSTATION_WEBHOOK_TOKEN);
  const list = await shipstation(env, "webhooks");
  const mine = ((list && list.webhooks) || []).filter((h) => String(h.Url || h.url || "").split("?")[0] === base);
  const added = [];
  for (const h of mine) {
    const ok = (h.Url || h.url) === target && SS_EVENTS.includes(h.HookType || h.hookType);
    if (!ok) await shipstation(env, "webhooks/" + (h.WebHookID || h.webHookId), { method: "DELETE" }).catch(() => {}); // e.g. an old token
  }
  for (const event of SS_EVENTS) {
    if (mine.some((h) => (h.Url || h.url) === target && (h.HookType || h.hookType) === event)) continue;
    const res = await shipstation(env, "webhooks/subscribe", { method: "POST", body: JSON.stringify({ target_url: target, event, store_id: null, friendly_name: "Home Weavers tracking (" + event + ")" }) });
    added.push({ event, id: res && res.id });
  }
  return json({ ok: true, already: added.length === 0, added }, 200, cors);
}

const CARRIERS = { stamps_com: "USPS", usps: "USPS", endicia: "USPS", ups: "UPS", ups_walleted: "UPS", fedex: "FedEx", fedex_walleted: "FedEx", dhl_express: "DHL", dhl_express_worldwide: "DHL", ontrac: "OnTrac" };

/* Saves one ShipStation shipment or fulfillment on our order. `filter` picks the order (by our id or ShipStation's id). */
async function applyShipment(env, filter, s) {
  if (!s || s.voided || !s.trackingNumber) return 0;
  const before = await db(env, "orders?" + filter + "&select=id,status,tracking_number&limit=1");
  const was = Array.isArray(before) && before[0];
  const rows = await patchOrder(env, filter + "&status=in.(new,accepted,packed,shipped)", {
    status: "shipped",
    carrier: CARRIERS[s.carrierCode] || String(s.carrierCode || "").toUpperCase() || null,
    tracking_number: String(s.trackingNumber).slice(0, 100),
    shipped_at: s.shipDate ? new Date(s.shipDate).toISOString() : new Date().toISOString(),
  });
  const updated = Array.isArray(rows) ? rows.length : 0;
  // One "shipped" email per order, and a new one only if the tracking number changes.
  if (updated && was && (was.status !== "shipped" || was.tracking_number !== rows[0].tracking_number)) await sendOrderEmail(env, "shipped", rows[0]);
  return updated;
}

/* A label that was voided (or an order marked unshipped) in ShipStation: put the order back to "accepted"
   here, clear the tracking number, and leave a note. Only ever touches an order we had marked shipped. */
async function unshipOrder(env, filter, s) {
  const before = await db(env, "orders?" + filter + "&select=id,order_number,status,tracking_number,admin_note&limit=1");
  const was = Array.isArray(before) && before[0];
  if (!was || was.status !== "shipped") return 0;
  if (s && s.trackingNumber && was.tracking_number && String(s.trackingNumber) !== String(was.tracking_number)) return 0;
  const note = "⚠ The label" + (was.tracking_number ? " (" + was.tracking_number + ")" : "") + " was voided in ShipStation on " +
    new Date().toISOString().slice(0, 10) + ", so this order went back to Accepted.";
  const rows = await patchOrder(env, filter + "&status=eq.shipped", {
    status: "accepted",
    carrier: null,
    tracking_number: null,
    shipped_at: null,
    admin_note: (was.admin_note ? was.admin_note + "\n" : "") + note,
  });
  return Array.isArray(rows) ? rows.length : 0;
}

/* An order cancelled in ShipStation: cancel it here too, so the shopper's account and the admin agree.
   Only ever moves an order that hasn't shipped and isn't already closed; the database trigger puts the
   stock back, and the shopper gets the cancellation email. */
async function cancelFromShipstation(env, filter, ss) {
  const before = await db(env, "orders?" + filter + "&select=id,order_number,status,admin_note&limit=1");
  const was = Array.isArray(before) && before[0];
  if (!was || !["new", "accepted", "packed"].includes(was.status)) return 0;
  const note = "⚠ Cancelled in ShipStation on " + new Date().toISOString().slice(0, 10) +
    (ss && ss.orderId ? " (ShipStation order " + ss.orderId + ")" : "") + ", so it was cancelled here too.";
  const rows = await patchOrder(env, filter + "&status=in.(new,accepted,packed)", {
    status: "cancelled",
    cancelled_at: new Date().toISOString(),   // the shopper's order timeline reads this
    cancel_reason: "Cancelled in ShipStation",
    admin_note: (was.admin_note ? was.admin_note + "\n" : "") + note,
  });
  const updated = Array.isArray(rows) ? rows.length : 0;
  if (updated) await sendOrderEmail(env, "cancelled", rows[0]);
  return updated;
}

/* Our order for a ShipStation record: labels carry our orderKey; fulfillments only carry ShipStation's orderId. */
function shipmentFilter(s) {
  if (UUID.test(s.orderKey || "")) return "id=eq." + s.orderKey;
  if (/^\d+$/.test(String(s.orderId || ""))) return "shipstation_order_id=eq." + s.orderId;
  return null;
}

/* POST /shipstation/webhook?token=… — ShipStation SHIP_NOTIFY / FULFILLMENT_SHIPPED: { resource_url, resource_type } */
/* ---------------------------------------------------------------- *
 * Carrier tracking (ShipStation API v2).
 *
 * v1 tells us a parcel went out and then goes quiet, so an order sat on
 * “Shipped” until somebody remembered to look. v2 sends every carrier scan,
 * which is what actually closes the loop: the customer sees the parcel move,
 * and “Delivered” arrives on its own.
 * ---------------------------------------------------------------- */
const V2_BASE = "https://api.shipstation.com/v2/";

async function shipstationV2(env, path, init = {}) {
  const res = await fetch(/^https:\/\//.test(path) ? path : V2_BASE + path, {
    ...init,
    headers: { "API-Key": env.SHIPSTATION_V2_API_KEY, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error("ShipStation v2 " + res.status + ": " + String((data && (data.message || (data.errors && data.errors[0] && data.errors[0].message))) || text || res.statusText).slice(0, 200));
  return data;
}

/* The carrier’s own words, in ours. */
const TRACK_WORDS = {
  AC: "Accepted by the carrier",
  IT: "On its way",
  DE: "Delivered",
  EX: "There is a problem with this delivery",
  AT: "Delivery attempted",
  NY: "Label made, not collected yet",
  UN: "Status unknown",
};

/* POST /shipstation/track?token=… — one carrier scan. */
async function handleTrackEvent(request, env) {
  if (!features(env).database) return json({ error: "Not set up" }, 501);
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!safeEqual(token, env.SHIPSTATION_WEBHOOK_TOKEN || "")) return json({ error: "Forbidden" }, 403);

  const body = await readJson(request);
  if (body.resource_type !== "TRACK_EVENT_V2") return json({ ok: true, ignored: body.resource_type || "unknown" });
  const d = body.data || {};
  const number = str(d.tracking_number, 60);
  if (!number) return json({ ok: true, ignored: "no tracking number" });

  const rows = await db(env, "orders?tracking_number=eq." + encodeURIComponent(number) + "&select=*&limit=1");
  const order = Array.isArray(rows) && rows[0];
  /* A number we never shipped is not ours to record. */
  if (!order) return json({ ok: true, ignored: "no order" });

  const code = String(d.status_code || "").toUpperCase();
  const delivered = code === "DE";
  const patch = {
    tracking_status: TRACK_WORDS[code] || str(d.status_description, 120) || null,
    tracking_events: Array.isArray(d.events) ? d.events.slice(-40) : order.tracking_events || null,
  };
  const eta = d.estimated_delivery_date || null;
  if (eta) patch.tracking_eta = eta;

  /* Delivered is the one scan that changes the order itself. A refunded or cancelled
     order is left alone: whatever the carrier did, that order is closed. */
  const open = /^(new|accepted|packed|shipped)$/.test(order.status || "");
  if (delivered && open && !order.delivered_at) {
    patch.delivered_at = d.actual_delivery_date || new Date().toISOString();
    patch.status = "delivered";
  }
  await patchOrder(env, "id=eq." + order.id, patch);

  if (patch.status === "delivered") {
    await sendOrderEmail(env, "delivered", { ...order, ...patch }).catch((e) => console.error("delivered email", e && e.message));
  }
  return json({ ok: true, order: order.order_number, status: patch.tracking_status, delivered: !!patch.delivered_at });
}

/* POST /shipstation/track-setup — admins only. v2 webhooks can only be made through the API. */
async function handleTrackSetup(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!env.SHIPSTATION_V2_API_KEY) return json({ error: "Add the secret SHIPSTATION_V2_API_KEY first." }, 501, cors);
  if (!env.SHIPSTATION_WEBHOOK_TOKEN) return json({ error: "Add the secret SHIPSTATION_WEBHOOK_TOKEN first." }, 501, cors);

  /* Built from SUPABASE_URL, not the incoming request: behind the edge proxy request.url is http,
     and the token must never travel in the clear. */
  const base = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const target = base + "/functions/v1/hw/shipstation/track?token=" + encodeURIComponent(env.SHIPSTATION_WEBHOOK_TOKEN);
  if (!/^https:\/\//.test(target)) return json({ error: "SUPABASE_URL must be https." }, 500, cors);
  const existing = (await shipstationV2(env, "environment/webhooks").catch(() => [])) || [];
  const list = Array.isArray(existing) ? existing : existing.webhooks || [];
  /* Every webhook pointing at this route is examined before anything is decided. Returning as
     soon as the right one turned up left a wrong one behind whenever it happened to be listed
     second — an http address holding the token in the clear, delivering every scan twice. */
  let found = false;
  const removed = [];
  for (const w of list) {
    const mine = String(w.url || "").indexOf("/functions/v1/hw/shipstation/track") >= 0;
    if (!mine) continue;
    if (w.url === target && !found) { found = true; continue; }
    const id = w.webhook_id || w.id;
    await shipstationV2(env, "environment/webhooks/" + encodeURIComponent(id), { method: "DELETE" }).catch(() => {});
    removed.push(String(id));
  }
  if (found) return json({ ok: true, already: true, removed, url: target }, 200, cors);
  const made = await shipstationV2(env, "environment/webhooks", {
    method: "POST",
    body: JSON.stringify({ url: target, event: "track" }),
  });
  return json({ ok: true, created: (made && (made.webhook_id || made.id)) || null, removed, url: target }, 200, cors);
}
async function handleShipstationWebhook(request, env) {
  if (!features(env).shipstationWebhook) return json({ error: "Not set up" }, 501);
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!safeEqual(token, env.SHIPSTATION_WEBHOOK_TOKEN)) return json({ error: "Forbidden" }, 403);
  const body = await readJson(request);
  if (!SS_EVENTS.includes(body.resource_type)) return json({ ok: true, ignored: body.resource_type || "unknown" });
  let resource;
  try { resource = new URL(String(body.resource_url || "")); } catch { return json({ error: "Bad resource_url" }, 400); }
  // The ShipStation key goes with this request, so only ever call ShipStation itself.
  if (resource.protocol !== "https:" || resource.hostname !== "ssapi.shipstation.com") return json({ error: "Bad resource_url" }, 400);

  let updated = 0, page = 1, pages = 1;
  do {
    resource.searchParams.set("page", String(page));
    const data = await shipstation(env, resource.toString());
    pages = Math.min(Number(data && data.pages) || 1, 20);
    for (const s of [].concat((data && data.shipments) || [], (data && data.fulfillments) || [])) {
      const filter = shipmentFilter(s);
      if (!filter) continue;
      updated += s && s.voided ? await unshipOrder(env, filter, s) : await applyShipment(env, filter, s);
    }
    // ORDER_NOTIFY carries the orders themselves. The only change we act on is a cancellation —
    // everything else about an order is ours, not ShipStation's.
    for (const o of (data && data.orders) || []) {
      if (String(o.orderStatus || "").toLowerCase() !== "cancelled") continue;
      const filter = shipmentFilter(o);
      if (!filter) continue;
      updated += await cancelFromShipstation(env, filter, o);
    }
    page++;
  } while (page <= pages);
  return json({ ok: true, updated });
}

/* POST /shipstation/sync { order_id } — admins only. Looks the order up in ShipStation and saves its tracking
   (a safety net if a webhook was missed). */
async function handleShipstationSync(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!features(env).shipstation) return json({ error: "ShipStation isn’t set up on the server." }, 501, cors);
  const body = await readJson(request);
  if (!UUID.test(body.order_id || "")) return json({ error: "Missing order" }, 400, cors);
  const order = await loadOrder(env, "id=eq." + body.order_id);
  if (!order) return json({ error: "Order not found" }, 404, cors);
  if (!order.shipstation_order_id) return json({ error: "This order isn’t in ShipStation yet." }, 409, cors);
  // Cancelling in ShipStation sends no shipment, so check the order's own status first.
  const ssOrder = await shipstation(env, "orders/" + encodeURIComponent(order.shipstation_order_id)).catch(() => null);
  if (ssOrder && String(ssOrder.orderStatus || "").toLowerCase() === "cancelled") {
    const done = await cancelFromShipstation(env, "id=eq." + order.id, ssOrder);
    return json({ ok: true, shipped: false, cancelled: done > 0, status: done > 0 ? "cancelled" : order.status }, 200, cors);
  }
  const num = encodeURIComponent(order.order_number);
  const mine = (s) => !s.voided && s.trackingNumber && (s.orderKey === order.id || String(s.orderId) === String(order.shipstation_order_id));
  const shipments = ((await shipstation(env, "shipments?orderNumber=" + num + "&includeShipmentItems=false")) || {}).shipments || [];
  let found = shipments.filter(mine);
  if (!found.length) found = (((await shipstation(env, "fulfillments?orderNumber=" + num)) || {}).fulfillments || []).filter(mine);
  if (!found.length) {
    // Nothing live in ShipStation any more: if we had it down as shipped, the label was voided or the order unshipped.
    const back = order.status === "shipped" ? await unshipOrder(env, "id=eq." + order.id, null) : 0;
    return json({ ok: true, shipped: false, unshipped: back > 0 }, 200, cors);
  }
  const latest = found.sort((a, b) => String(b.shipDate || "").localeCompare(String(a.shipDate || "")))[0];
  const updated = await applyShipment(env, "id=eq." + order.id, latest);
  const fresh = await loadOrder(env, "id=eq." + order.id);
  return json({ ok: true, shipped: true, updated, carrier: fresh && fresh.carrier, tracking_number: fresh && fresh.tracking_number, status: fresh && fresh.status }, 200, cors);
}

/* ================================================================ *
 * Customer emails (Resend). Secrets: RESEND_API_KEY; optional EMAIL_FROM, EMAIL_REPLY_TO.
 * Every email is best-effort: a failed email is logged and never blocks an order change.
 * ================================================================ */
const EMAIL_FROM_DEFAULT = "Home Weavers <orders@homeweavers.net>";

async function storeData(env) {
  const rows = await db(env, "store?id=eq.main&select=data");
  return (rows && rows[0] && rows[0].data) || {};
}

function trackingLink(carrier, number) {
  if (!number) return "";
  const n = encodeURIComponent(number), c = String(carrier || "").toLowerCase();
  if (/usps|stamps/.test(c)) return "https://tools.usps.com/go/TrackConfirmAction?tLabels=" + n;
  if (/ups/.test(c)) return "https://www.ups.com/track?tracknum=" + n;
  if (/fedex/.test(c)) return "https://www.fedex.com/fedextrack/?trknbr=" + n;
  if (/dhl/.test(c)) return "https://www.dhl.com/us-en/home/tracking.html?tracking-id=" + n;
  return "";
}

const money = (n) => "$" + Number(n || 0).toFixed(2);

function emailLayout(brand, site, title, bodyHtml, why, footHtml, navHtml, socialHtml) {
  const b = esc(brand);
  /* Most phone mail apps honour a media query; the ones that do not keep the two-column
     table, which still fits because every picture is set to the width of its cell. */
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>@media only screen and (max-width:480px){.nlcol{display:block !important;width:100% !important;padding:0 0 16px !important}}</style>
</head><body style="margin:0;background:#F7F4EF;font-family:Arial,Helvetica,sans-serif;color:#2A2622">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F4EF;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid #E6E0D6;border-radius:6px">
${/* Centred: a mark alone in the corner left most of the bar empty, which read as
     something missing rather than as restraint. The lockup carries the wordmark and the
     shop's own line itself, so the text under it is only for the no-image fallback. */ ""}
<tr><td align="center" style="background:#2C463F;padding:26px 24px 22px;border-radius:6px 6px 0 0">${site ? `<img src="${esc(site)}assets/email/hw-logo-light.png" width="360" height="71" alt="${b}" style="display:block;margin:0 auto;border:0;width:360px;max-width:100%;height:auto">` : `<span style="font-family:Georgia,serif;font-size:22px;color:#ffffff">${b}</span>
<div style="font-size:9.5px;letter-spacing:.26em;text-transform:uppercase;color:#A9B8B2;margin:11px 0 0">Woven for the way you live</div>`}</td></tr>
${navHtml ? `<tr><td align="center" style="background:#243A34;padding:11px 18px">${navHtml}</td></tr>` : ""}
<tr><td style="padding:30px 28px 26px">
${/* The 38px gold rule that used to sit here was a fixed width, so it underlined
     whatever the headline opened with rather than reading as a rule beneath it --
     under "30% off everything" it looked like an underline on the number.
     26px = the old 6px + the rule's own 2px + its 18px margin, so spacing is unchanged. */ ""}
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:27px;line-height:1.25;margin:0 0 26px">${esc(title)}</h1>
${bodyHtml}
</td></tr>
${/* A dark close, the way the site ends, rather than the message fading out into the
     page. The legal lines sit here where somebody looking for them expects to find them. */ ""}
<tr><td align="center" style="background:#2A2622;padding:22px 24px;font-size:12px;line-height:1.7;color:#9A9288;border-radius:0 0 6px 6px">
${socialHtml ? `<div style="margin:0 0 12px">${socialHtml}</div>` : ""}
${site ? `<a href="${esc(site)}" style="color:#C9C2B4;text-decoration:none">${esc(site.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a><br>` : ""}${why ? esc(why) : `You’re getting this email because you placed an order with ${b}.`}${footHtml || ""}
</td></tr></table></td></tr></table></body></html>`;
}

/* ---------------------------------------------------------------- *
 * The invoice PDF.
 *
 * Written by hand, byte by byte. The Edge runtime has no PDF library, and
 * pulling one in for a single page of text would be a lot of moving parts
 * sitting in the middle of a live checkout. Helvetica is one of the fourteen
 * fonts every PDF reader is required to have, so nothing is embedded here and
 * the file stays a couple of kilobytes — small enough to attach to every
 * order email without anyone noticing.
 * ---------------------------------------------------------------- */

/* Readers expect WinAnsi (Windows-1252) bytes. Everything the shop writes has a
   place in it — curly quotes, en dashes, accented names — and anything that
   doesn't becomes a question mark rather than a broken glyph. */
const CP1252 = {
  0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91,
  0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98,
  0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F,
};
function winAnsi(s) {
  let out = "";
  for (const ch of String(s == null ? "" : s)) {
    const c = ch.codePointAt(0);
    out += String.fromCharCode(c < 0x80 || (c >= 0xA0 && c <= 0xFF) ? c : (CP1252[c] || 0x3F));
  }
  return out;
}
function pdfStr(s) { return "(" + winAnsi(s).replace(/([\\()])/g, "\\$1") + ")"; }

/* Character widths, in thousandths of the point size, for the two fonts used.
   Without them the money column would wander: PDF has no idea how wide its own
   text is, so right-aligning a total means measuring it first. ASCII only —
   an accented letter in a name falls back to an average, which moves a
   left-aligned line by a hair and nothing else. */
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
function textWidth(s, size, bold) {
  const w = bold ? W_BOLD : W_REG, str = winAnsi(s);
  let t = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    t += (c >= 32 && c <= 126) ? w[c - 32] : 556;
  }
  return t * size / 1000;
}

/* Break a long product name across lines rather than letting it run into the
   quantity column. */
function wrapText(s, width, size, bold) {
  const words = String(s || "").split(/\s+/).filter(Boolean), lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (line && textWidth(next, size, bold) > width) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

const INV_TZ = "America/New_York";
function invDate(iso) {
  try {
    return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: INV_TZ }).format(new Date(iso));
  } catch (e) { return ""; }
}
function invMoney(n) {
  const v = Number(n || 0);
  return "$" + v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/* The rate we charged this order, for the tax line. Taken from the same table the
   order was priced with, so the invoice can never quote a rate the customer
   wasn't actually charged. */
function invTaxLabel(order, store) {
  const state = String((order.shipping_address || {}).state || "").toUpperCase();
  const rates = ((store || {}).tax || {}).rates || [];
  const hit = rates.find((r) => String(r.state || "").toUpperCase() === state);
  return hit && Number(hit.rate) > 0 ? `Sales tax (${state} ${hit.rate}%)` : "Sales tax";
}

function invoicePdf(order, store) {
  const PW = 612, PH = 792, L = 56, R = PW - 56;
  const brandName = ((store || {}).brand || {}).name || "Home Weavers";
  const contact = (store || {}).contact || {};
  const addr = order.shipping_address || {};
  const items = order.order_items || [];
  const ops = [];

  function text(x, y, s, o) {
    o = o || {};
    const size = o.size || 10, bold = !!o.bold;
    const tx = o.align === "right" ? x - textWidth(s, size, bold) : x;
    ops.push("BT /" + (bold ? "FB" : "FR") + " " + size + " Tf " + (o.grey == null ? 0 : o.grey) +
      " g " + tx.toFixed(2) + " " + y.toFixed(2) + " Td " + pdfStr(s) + " Tj ET");
  }
  function rule(y, grey, from, to) {
    ops.push((grey == null ? 0.75 : grey) + " G 0.7 w " + (from == null ? L : from) + " " + y.toFixed(2) +
      " m " + (to == null ? R : to) + " " + y.toFixed(2) + " l S");
  }

  /* --- the shop, top left; the invoice's own details, top right --- */
  let y = PH - 64;
  text(L, y, brandName.toUpperCase(), { size: 17, bold: true });
  text(R, y, "INVOICE", { size: 17, bold: true, align: "right" });
  y -= 20;
  const sellerLines = String(contact.address || "").split("\n").map((s) => s.trim()).filter(Boolean);
  /* The first line of the address block is the legal name; the heading above is the
     trading name, and on paper the two need to agree. */
  const seller = sellerLines.length ? sellerLines : [brandName];
  const meta = [
    ["Invoice", "INV-" + order.order_number],
    ["Order", order.order_number],
    ["Date", invDate(order.created_at || Date.now())],
  ];
  let ys = y, ym = y;
  seller.forEach((line) => { text(L, ys, line, { size: 9.5, grey: 0.25 }); ys -= 13; });
  if (contact.email) { text(L, ys, contact.email, { size: 9.5, grey: 0.25 }); ys -= 13; }
  if (contact.phone) { text(L, ys, contact.phone, { size: 9.5, grey: 0.25 }); ys -= 13; }
  meta.forEach((m) => {
    text(R - 140, ym, m[0], { size: 9.5, grey: 0.4 });
    text(R, ym, m[1], { size: 9.5, bold: true, align: "right" });
    ym -= 14;
  });

  /* --- who it's for --- */
  y = Math.min(ys, ym) - 18;
  text(L, y, "BILL TO", { size: 8.5, bold: true, grey: 0.45 });
  y -= 15;
  const cityState = [addr.city, addr.state].filter(Boolean).join(", ");
  const to = [order.name, addr.line1, addr.line2, [cityState, addr.zip].filter(Boolean).join(" "), addr.country, order.email]
    .map((s) => String(s || "").trim()).filter(Boolean);
  to.forEach((line, i) => { text(L, y, line, { size: 10, bold: i === 0 }); y -= 14; });

  /* --- the items --- */
  y -= 10;
  const X_QTY = R - 200, X_UNIT = R - 110, X_AMT = R;
  rule(y + 12, 0.75);
  text(L, y, "DESCRIPTION", { size: 8.5, bold: true, grey: 0.45 });
  text(X_QTY, y, "QTY", { size: 8.5, bold: true, grey: 0.45, align: "right" });
  text(X_UNIT, y, "UNIT", { size: 8.5, bold: true, grey: 0.45, align: "right" });
  text(X_AMT, y, "AMOUNT", { size: 8.5, bold: true, grey: 0.45, align: "right" });
  y -= 7;
  rule(y, 0.75);
  y -= 17;

  items.forEach((i) => {
    const name = String(i.name || "");
    const variant = String(i.variant || "").trim();
    const lines = wrapText(name, X_QTY - L - 26, 10, false);
    lines.forEach((line, n) => {
      text(L, y, line, { size: 10 });
      if (n === 0) {
        text(X_QTY, y, String(Number(i.qty) || 0), { size: 10, align: "right" });
        text(X_UNIT, y, invMoney(i.unit_price), { size: 10, align: "right" });
        text(X_AMT, y, invMoney(i.line_total), { size: 10, align: "right" });
      }
      y -= 14;
    });
    const sub = [variant, i.sku ? "SKU " + i.sku : ""].filter(Boolean).join("  ·  ");
    if (sub) { text(L, y, sub, { size: 8.5, grey: 0.45 }); y -= 13; }
    y -= 3;
  });

  /* --- what it came to --- */
  y -= 2;
  rule(y + 10, 0.75);
  y -= 6;
  const totals = [["Subtotal", invMoney(order.subtotal)]];
  if (Number(order.discount) > 0) {
    totals.push([order.promo_code ? "Discount (" + order.promo_code + ")" : "Discount", "-" + invMoney(order.discount)]);
  }
  totals.push(["Shipping", Number(order.shipping) > 0 ? invMoney(order.shipping) : "Free"]);
  if (Number(order.cod_fee) > 0) totals.push(["Cash on delivery fee", invMoney(order.cod_fee)]);
  /* Always shown, even at zero: an invoice that simply omits the line leaves the
     customer unable to tell whether tax was charged or never calculated. */
  totals.push([invTaxLabel(order, store), invMoney(order.tax)]);
  totals.forEach((t) => {
    text(X_UNIT, y, t[0], { size: 10, grey: 0.25, align: "right" });
    text(X_AMT, y, t[1], { size: 10, align: "right" });
    y -= 15;
  });
  rule(y + 10, 0.75, X_UNIT - 120, R);
  y -= 6;
  text(X_UNIT, y, "Total", { size: 12, bold: true, align: "right" });
  text(X_AMT, y, invMoney(order.total), { size: 12, bold: true, align: "right" });
  y -= 26;

  /* --- how it was paid, and the closing line ---
     What happened to the order comes first. An order that was cancelled or refunded is not
     waiting for anything, and saying "Awaiting payment" on it reads as a demand for money
     nobody owes. */
  const cancelled = order.status === "cancelled";
  const refunded = order.status === "refunded" || order.payment_status === "refunded";
  const paid = cancelled
    ? "This order was cancelled" + (order.cancelled_at ? " on " + invDate(order.cancelled_at) : "") + ". Nothing is owed."
    : refunded
    ? "Refunded in full" + (order.paid_at ? ", originally paid on " + invDate(order.paid_at) : "") + "."
    : order.payment_status === "paid"
    ? "Paid in full" + (order.paid_at ? " on " + invDate(order.paid_at) : "") + "."
    : order.payment_status === "authorized"
    ? "Card authorised. You are charged when we begin preparing your order."
    : order.payment_method === "cod"
    ? "Payable in cash on delivery."
    : "Awaiting payment.";
  text(L, y, paid, { size: 9.5, grey: 0.25 });
  y -= 30;
  text(L, y, cancelled ? "Kept for your records." : refunded ? "Sorry it was not right for you." : "Thank you for your order.",
    { size: 10, grey: 0.25 });

  /* --- assemble --- */
  const stream = ops.join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PW + " " + PH + "] " +
      "/Resources << /Font << /FR 5 0 R /FB 6 0 R >> >> /Contents 4 0 R >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += (i + 1) + " 0 obj\n" + o + "\nendobj\n";
  });
  const xref = pdf.length;
  pdf += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n";
  offsets.forEach((o) => { pdf += String(o).padStart(10, "0") + " 00000 n \n"; });
  pdf += "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xFF;
  return bytes;
}

function bytesToBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function itemsTable(order, store) {
  const taxLabel = invTaxLabel(order, store);
  const rows = (order.order_items || []).map((i) =>
    `<tr><td style="padding:6px 0;font-size:14px">${esc(i.name)}${i.variant ? ` <span style="color:#6C6359">(${esc(i.variant)})</span>` : ""} × ${Number(i.qty)}</td>` +
    `<td align="right" style="padding:6px 0;font-size:14px">${money(i.line_total)}</td></tr>`).join("");
  const line = (label, value) => `<tr><td style="padding:4px 0;font-size:14px;color:#6C6359">${label}</td><td align="right" style="padding:4px 0;font-size:14px">${value}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E6E0D6;border-bottom:1px solid #E6E0D6;margin:14px 0">${rows}</table>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">` +
    line("Subtotal", money(order.subtotal)) +
    (Number(order.discount) > 0 ? line("Discount" + (order.promo_code ? " (" + esc(order.promo_code) + ")" : ""), "−" + money(order.discount)) : "") +
    line("Shipping", Number(order.shipping) > 0 ? money(order.shipping) : "Free") +
    (Number(order.cod_fee) > 0 ? line("Cash on delivery fee", money(order.cod_fee)) : "") +
    (Number(order.tax) > 0 ? line(taxLabel, money(order.tax)) : "") +
    `<tr><td style="padding:6px 0;font-size:15px"><b>Total</b></td><td align="right" style="padding:6px 0;font-size:15px"><b>${money(order.total)}</b></td></tr></table>`;
}

/* The order email doubles as the invoice: the totals table above is the body of it,
   and this is the part that makes it a document — who issued it, against which order,
   on what date. The same thing is attached as a PDF for anyone who needs to file it. */
function invoiceBlock(order, store) {
  const contact = (store || {}).contact || {};
  const seller = String(contact.address || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const row = (label, value) =>
    `<tr><td style="padding:2px 0;font-size:12px;color:#6C6359">${label}</td>` +
    `<td align="right" style="padding:2px 0;font-size:12px;color:#3A3530">${value}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ` +
    `style="border-top:1px solid #E6E0D6;margin:18px 0 0;padding-top:10px">` +
    row("Invoice", "<b>INV-" + esc(order.order_number) + "</b>") +
    row("Invoice date", esc(invDate(order.created_at || Date.now()))) +
    `</table>` +
    `<p style="font-size:12px;line-height:1.55;color:#6C6359;margin:8px 0 0">` +
    seller.map(esc).join("<br>") + (contact.email ? "<br>" + esc(contact.email) : "") + `</p>` +
    `<p style="font-size:12px;line-height:1.55;color:#6C6359;margin:8px 0 0">` +
    `A PDF copy of this invoice is attached to this email.</p>`;
}

function button(href, label) {
  return `<p style="margin:18px 0"><a href="${esc(href)}" style="display:inline-block;background:#2C463F;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:4px;font-size:14px;letter-spacing:.04em">${esc(label)}</a></p>`;
}

/* kind: received | accepted | shipped | cancelled | refunded | return */
function buildOrderEmail(kind, order, data, extra = {}) {
  const brand = (data.brand && data.brand.name) || "Home Weavers";
  const site = String((data.settings && data.settings.siteUrl) || "").replace(/\/?$/, "/");
  const minutes = Number((data.settings || {}).cancelMinutes);
  const windowMin = minutes >= 0 && minutes <= 1440 ? minutes : 30;
  const trackUrl = site + "page/track-your-order?order=" + encodeURIComponent(order.order_number) + (extra.cancelToken ? "&c=" + extra.cancelToken : "");
  const first = String(order.name || "").split(" ")[0];
  const hi = `<p style="font-size:15px;line-height:1.6;margin:0 0 10px">Hi ${esc(first || "there")},</p>`;
  const p = (t) => `<p style="font-size:15px;line-height:1.6;margin:0 0 10px">${t}</p>`;
  const num = esc(order.order_number);
  let subject, title, body, text;

  if (kind === "received") {
    subject = `We’ve got your order ${order.order_number}`;
    title = "Thank you for your order";
    body = hi + (order.payment_method === "cod" && order.payment_status !== "paid"
        ? p(`We’ve received order <b>${num}</b>. You’ll pay <b>${money(order.total)}</b> in cash when it’s delivered${Number(order.cod_fee) > 0 ? ` (this includes a ${money(order.cod_fee)} cash-on-delivery fee)` : ""}. Please have the amount ready — the courier may not carry change — and make sure someone over 18 is at the address to take the parcel.`)
        : order.payment_status === "authorized"
        ? p(`We’ve received order <b>${num}</b>. Your card is approved for <b>${money(order.total)}</b>; you’ll only be charged when we start preparing your order.`)
        : p(`Your payment went through and we’ve received order <b>${num}</b>.`)) +
      (windowMin > 0 ? p(`Changed your mind? You can cancel it yourself for the next <b>${windowMin} minutes</b>` + (order.payment_method === "cod" ? "." : order.payment_status === "authorized" ? " and you won’t be charged." : " and get a full refund.") + " After that we start preparing it.") : "") +
      itemsTable(order, data) + invoiceBlock(order, data) + button(trackUrl, windowMin > 0 ? "View or cancel your order" : "View your order");
    text = `Thank you for your order ${order.order_number} (${money(order.total)}).` + (order.payment_method === "cod" ? " Pay in cash when it's delivered." : order.payment_status === "authorized" ? " Your card is approved; you'll be charged when we start preparing it." : "") + (windowMin > 0 ? ` You can cancel within ${windowMin} minutes: ${trackUrl}` : ` Track it: ${trackUrl}`);
  } else if (kind === "accepted") {
    subject = `Your order ${order.order_number} is being prepared`;
    title = "We’re preparing your order";
    body = hi + p(`Good news — order <b>${num}</b> is confirmed and we’re getting it ready to ship. We’ll email you the tracking number as soon as it’s on its way.`) +
      button(trackUrl, "Track your order");
    text = `Order ${order.order_number} is confirmed and being prepared. Track it: ${trackUrl}`;
  } else if (kind === "delivered") {
    subject = `Your order ${order.order_number} has been delivered`;
    title = "Your order has arrived";
    body = hi + p(`The carrier says order <b>${num}</b> was delivered. If it isn’t where you expected, check with anyone else at the address and around the door first — and if it still hasn’t turned up, reply to this email and we’ll chase it.`) +
      p(`We’d love to know how it looks. Anything not right, tell us and we’ll put it right.`) +
      button(trackUrl, "View your order");
    text = `Order ${order.order_number} has been delivered. If it isn't where you expected, reply to this email and we'll chase it. ${trackUrl}`;
  } else if (kind === "shipped") {
    const link = trackingLink(order.carrier, order.tracking_number);
    subject = `Your order ${order.order_number} has shipped`;
    title = "Your order is on its way";
    body = hi + p(`Order <b>${num}</b> has shipped${order.carrier ? " with <b>" + esc(order.carrier) + "</b>" : ""}.`) +
      p(`Tracking number: <b>${esc(order.tracking_number || "")}</b>`) +
      (order.payment_method === "cod" && order.payment_status !== "paid" ? p(`Please have <b>${money(order.total)}</b> ready in cash for the delivery.`) : "") +
      (link ? button(link, "Track your package") : button(trackUrl, "Track your order"));
    text = `Order ${order.order_number} has shipped${order.carrier ? " with " + order.carrier : ""}. Tracking: ${order.tracking_number || ""} ${link || trackUrl}`;
  } else if (kind === "cancelled") {
    subject = `Order ${order.order_number} is cancelled`;
    title = "Your order is cancelled";
    body = hi + p(`We’ve cancelled order <b>${num}</b> as you asked.`) +
      (extra.cod ? p(`It was cash on delivery, so there’s nothing to pay.`) : "") +
      (extra.voided ? p(`You haven’t been charged. The temporary hold of <b>${money(order.total)}</b> on your card has been released; depending on your bank it disappears within minutes to a few days.`) : "") +
      (extra.refunded ? p(`Your payment of <b>${money(order.total)}</b> has been refunded to your original payment method. It usually shows up in 5–10 business days.`) : "") +
      p(`We hope to see you again soon.`);
    text = `Order ${order.order_number} is cancelled.` + (extra.voided ? " You haven't been charged; the card hold has been released." : "") + (extra.refunded ? ` ${money(order.total)} has been refunded; allow 5–10 business days.` : "");
  } else if (kind === "refunded") {
    subject = `Refund for order ${order.order_number}`;
    title = "Your refund is on its way";
    body = hi + p(`We’ve refunded ${extra.amount != null ? "<b>" + money(extra.amount) + "</b>" : "your payment"} for order <b>${num}</b> to your original payment method. It usually shows up in 5–10 business days.`);
    text = `We've refunded ${extra.amount != null ? money(extra.amount) : "your payment"} for order ${order.order_number}. Allow 5–10 business days.`;
  } else if (kind === "review") {
    const list = (order.order_items || []).slice(0, 4).map((i) =>
      `<li style="font-size:14px;line-height:1.7">${esc(i.name)}</li>`).join("");
    subject = `How are your ${brand} pieces?`;
    title = "How did we do?";
    body = hi + p(`Your order <b>${num}</b> arrived a few days ago, and we would love to know how it is working out.`) +
      (list ? `<ul style="margin:0 0 12px;padding-left:20px">${list}</ul>` : "") +
      p(`A line or two helps the next person choose, and you can add a photograph if you have one.`) +
      button(site + "account/orders#o-" + encodeURIComponent(order.order_number), "Write a review");
    text = `How are your ${brand} pieces? Your order ${order.order_number} arrived a few days ago — we would love to know how it is working out. ${site}account/orders`;
  } else if (kind === "return") {
    const items = (extra.items || []).map((i) => `<li style="font-size:14px;line-height:1.6">${esc(i)}</li>`).join("");
    subject = `We’ve got your return request for ${order.order_number}`;
    title = "Your return request";
    body = hi + p(`Thanks — we’ve received your request to return items from order <b>${num}</b>:`) +
      (items ? `<ul style="margin:0 0 12px;padding-left:20px">${items}</ul>` : "") +
      p(`We’ll reply within one business day with how to send them back. Please keep them unused and unwashed, with their tags.`) +
      button(site + "account/returns", "See your returns");
    text = `We've received your return request for order ${order.order_number}. We'll reply within one business day with how to send it back.`;
  } else {
    return null;
  }
  return { subject, html: emailLayout(brand, site, title, body), text };
}

async function sendOrderEmail(env, kind, order, extra) {
  if (!env.RESEND_API_KEY || !order || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(order.email || "")) return false;
  try {
    const data = await storeData(env);
    const ex = Object.assign({}, extra || {});
    if (kind === "received" && order.id && !String(order.id).startsWith("test-")) ex.cancelToken = await cancelToken(env, order.id);
    const msg = buildOrderEmail(kind, order, data, ex);
    if (!msg) return false;
    const replyTo = env.EMAIL_REPLY_TO || (data.contact && data.contact.email) || undefined;
    let attachment = null;
    if (kind === "received") {
      try {
        attachment = { filename: "Invoice-" + order.order_number + ".pdf", content: bytesToBase64(invoicePdf(order, data)) };
      } catch (e) { console.error("invoice pdf failed", order.order_number, e && e.message); }
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": kind + "-" + order.id },
      body: JSON.stringify({
        from: env.EMAIL_FROM || EMAIL_FROM_DEFAULT, to: [order.email], reply_to: replyTo,
        subject: msg.subject, html: msg.html, text: msg.text,
        /* Only the confirmation carries it. A customer wants one invoice for an order,
           not the same document again every time its status changes. A PDF that fails to
           build must never cost them the email itself. */
        ...(attachment ? { attachments: [attachment] } : {}),
      }),
    });
    if (!res.ok) console.error("email " + kind + " " + order.order_number + " failed", res.status, (await res.text()).slice(0, 200));
    return res.ok;
  } catch (e) {
    console.error("email " + kind + " failed", e && e.message);
    return false;
  }
}

/* ---------------------------------------------------------------- *
 * Inbound replies.
 *
 * Every reply we send carries a return address of its own, so when the
 * customer answers we know which conversation it belongs to without having
 * to guess from the subject line. The address is signed, so nobody can post
 * into a thread by writing to an address they made up.
 * ---------------------------------------------------------------- */
async function replyAddress(env, messageId) {
  if (!env.INBOUND_DOMAIN) return null;
  const tag = hexOf(await hmacBytes(await accountKey(env), "reply:" + messageId)).slice(0, 10);
  return "msg-" + messageId + "-" + tag + "@" + env.INBOUND_DOMAIN;
}

/* Pulls the message id back out of an address we issued, and only if the signature matches. */
async function messageIdFromAddress(env, address) {
  const local = String(address || "").split("@")[0].toLowerCase();
  const m = /^msg-([0-9a-f-]{36})-([0-9a-f]{10})$/.exec(local);
  if (!m) return null;
  const want = hexOf(await hmacBytes(await accountKey(env), "reply:" + m[1])).slice(0, 10);
  return safeEqual(m[2], want) ? m[1] : null;
}

/* Svix signature, as Resend sends it: v1,<base64> over "<id>.<timestamp>.<body>". */
async function svixVerified(request, env, raw) {
  const secret = env.RESEND_WEBHOOK_SECRET || "";
  const id = request.headers.get("svix-id") || "";
  const ts = request.headers.get("svix-timestamp") || "";
  const sigs = (request.headers.get("svix-signature") || "").split(" ");
  if (!secret || !id || !ts || !sigs.length) return false;
  /* An old signature is a replayed one. */
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const keyBytes = Uint8Array.from(atob(secret.replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(id + "." + ts + "." + raw));
  const mine = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return sigs.some((s) => safeEqual(s.split(",")[1] || "", mine));
}

/* Email bodies arrive as HTML more often than not; the admin shows plain text. */
function htmlToText(html) {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n").trim();
}

/* Drops the quoted copy of our own message that most mail clients append. */
function withoutQuotedTail(text) {
  const cut = String(text || "").search(/\n\s*(-{2,}\s*\n|On .{5,80} wrote:|_{10,}|From: )/);
  const body = cut > 0 ? text.slice(0, cut) : text;
  return body.split("\n").filter((l) => !/^\s*>/.test(l)).join("\n").trim();
}

/* POST /resend/inbound — Resend calls this when mail arrives for the inbound domain. */
async function handleInboundEmail(request, env) {
  const raw = await request.text();
  if (!(await svixVerified(request, env, raw))) return json({ error: "Bad signature" }, 401, {});
  let event = null;
  try { event = JSON.parse(raw); } catch { return json({ error: "Bad payload" }, 400, {}); }
  if (event.type !== "email.received") return json({ ok: true, ignored: event.type }, 200, {});

  const d = event.data || {};
  const candidates = [].concat(d.to || [], d.received_for || []);
  let messageId = null;
  for (const addr of candidates) {
    messageId = await messageIdFromAddress(env, addr);
    if (messageId) break;
  }
  /* Mail to an address we never issued is not ours to file. */
  if (!messageId) return json({ ok: true, ignored: "no thread" }, 200, {});

  let text = "";
  let from = String(d.from || "").slice(0, 254);
  if (env.RESEND_API_KEY && d.email_id) {
    const res = await fetch("https://api.resend.com/emails/receiving/" + encodeURIComponent(d.email_id), {
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY },
    });
    if (res.ok) {
      const full = await res.json();
      text = full.text || htmlToText(full.html);
      from = String(full.from || from).slice(0, 254);
    } else {
      console.error("inbound fetch failed", res.status, (await res.text()).slice(0, 200));
    }
  }
  text = withoutQuotedTail(text).slice(0, 20000) || "(an empty message)";

  /* Filed through a function that runs with the table owner’s rights. The server can add a
     reply and put the message back in the unread list without holding a key that could read
     everyone else’s. It also marks the message unread, in the same statement. */
  await db(env, "rpc/file_inbound_reply", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ p_message_id: messageId, p_body: text, p_from: from, p_provider_id: d.email_id || null }),
  });

  return json({ ok: true, filed: messageId }, 200, {});
}
/* ---------------------------------------------------------------- *
 * POST /messages/reply { id, body } — admins only. Answers a contact-form
 * message from inside the admin. The reply goes out from the store’s own
 * address and is kept on the message, instead of living in one person’s
 * sent folder where nobody else can see what was said.
 * ---------------------------------------------------------------- */
async function handleMessageReply(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!env.RESEND_API_KEY) return json({ error: "Email isn’t set up on the server yet (RESEND_API_KEY)." }, 501, cors);

  const body = await readJson(request);
  const id = str(body.id, 64);
  /* Keep the line breaks the person typed — str() would flatten them into spaces. */
  const reply = String(body.body == null ? "" : body.body).replace(/\r/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, 5000);
  if (!id || !reply) return json({ error: "Write a reply first." }, 400, cors);

  const rows = await dbAsCaller(request, env, "contact_messages?id=eq." + encodeURIComponent(id) + "&select=*&limit=1");
  const msg = Array.isArray(rows) && rows[0];
  if (!msg) return json({ error: "That message no longer exists." }, 404, cors);
  if (!EMAIL_RE.test(msg.email || "")) return json({ error: "That message has no address to reply to." }, 409, cors);

  const data = await storeData(env);
  const brand = (data.brand && data.brand.name) || "Home Weavers";
  const site = (data.settings && data.settings.siteUrl) || "https://www.homeweavers.com";
  const subject = "Re: " + (msg.subject || "your message to " + brand);
  const asked = new Date(msg.created_at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

  const para = (t) => t.split(/\n{2,}/).map((b) => `<p style="font-size:15px;line-height:1.55;margin:0 0 12px">${esc(b).replace(/\n/g, "<br>")}</p>`).join("");
  const html = emailLayout(brand, site, "Re: " + (msg.subject || "your message"), para(reply) +
    `<div style="border-top:1px solid #E6E0D6;margin:18px 0 0;padding-top:12px;font-size:13px;color:#6C6359">` +
    `<p style="margin:0 0 8px">On ${esc(asked)} you wrote:</p>` +
    `<p style="margin:0;white-space:pre-wrap">${esc(String(msg.message || "").slice(0, 2000))}</p></div>`,
    "You’re getting this email because you sent us a message through our website.");
  const text = reply + "\n\n---\nOn " + asked + " you wrote:\n" + String(msg.message || "").slice(0, 2000);

  /* Answers come back to this conversation’s own address when inbound mail is set up,
     and to the shop mailbox when it is not. */
  const replyTo = (await replyAddress(env, id)) || env.EMAIL_REPLY_TO || (data.contact && data.contact.email) || undefined;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM || EMAIL_FROM_DEFAULT, to: [msg.email], reply_to: replyTo, subject, html, text }),
  });
  if (!res.ok) {
    const why = (await res.text()).slice(0, 200);
    console.error("message reply failed", res.status, why);
    return json({ error: "The email didn’t go out: " + why }, 502, cors);
  }

  /* Only stamp the message once the email is actually away. */
  try {
    await dbAsCaller(request, env, "contact_messages?id=eq." + encodeURIComponent(id), {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ replied_at: new Date().toISOString(), reply_body: reply, is_read: true }),
    });
    await dbAsCaller(request, env, "message_replies", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ message_id: id, direction: "out", body: reply, from_email: env.EMAIL_FROM || EMAIL_FROM_DEFAULT }),
    });
  } catch (e) {
    console.error("reply sent but not recorded", e && e.message);
    return json({ ok: true, sent: true, recorded: false, to: msg.email }, 200, cors);
  }
  return json({ ok: true, sent: true, recorded: true, to: msg.email }, 200, cors);
}
/* ---------------------------------------------------------------- *
 * Google Search Console — the words people typed to find the shop.
 *
 * Google has no plain API key for this, so the server signs a short-lived
 * token with a service account key and trades it for an access token. The key
 * never leaves the server and the scope is read-only.
 * ---------------------------------------------------------------- */
const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
let gscToken = null; /* { value, expires } — reused while it lasts, about an hour. */

function pemBody(pem) {
  const b64 = String(pem || "").replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function googleAccessToken(env) {
  if (gscToken && gscToken.expires > Date.now() + 60000) return gscToken.value;
  let sa;
  try { sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT || "{}"); }
  catch { throw new Error("GOOGLE_SERVICE_ACCOUNT is not valid JSON."); }
  if (!sa.client_email || !sa.private_key) throw new Error("GOOGLE_SERVICE_ACCOUNT is missing client_email or private_key.");

  const now = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const head = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const body = b64url(enc.encode(JSON.stringify({
    iss: sa.client_email, scope: GSC_SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  })));
  const key = await crypto.subtle.importKey("pkcs8", pemBody(sa.private_key.replace(/\\n/g, "\n")), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + body));
  const jwt = head + "." + body + "." + b64url(sig);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" + encodeURIComponent(jwt),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error("Google refused the key: " + String(data.error_description || data.error || res.status).slice(0, 200));
  gscToken = { value: data.access_token, expires: Date.now() + (Number(data.expires_in || 3600) * 1000) };
  return gscToken.value;
}

/* POST /search-console { days, dimension } — admins only. */
async function handleSearchConsole(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!env.GOOGLE_SERVICE_ACCOUNT) return json({ error: "Add the secret GOOGLE_SERVICE_ACCOUNT first.", setup: true }, 501, cors);

  const body = await readJson(request);
  const days = Math.min(Math.max(Number(body.days) || 28, 1), 180);
  const dimension = /^(query|page|country|device|date)$/.test(String(body.dimension || "")) ? body.dimension : "query";
  const data = await storeData(env);

  /* Search Console data runs two days behind; asking for today returns an empty table. */
  const day = (back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
  const token = await googleAccessToken(env);

  /* A property is either a domain one ("sc-domain:homeweavers.com") or an address one
     ("https://www.homeweavers.com/"), and guessing wrong is a 403 that reads like a
     permissions problem. Ask Google which ones this account can see and take the match. */
  let site = String(env.SEARCH_CONSOLE_SITE || "").trim();
  if (!site) {
    const host = String((data.settings && data.settings.siteUrl) || "https://www.homeweavers.com/")
      .replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
    const owned = await fetch("https://www.googleapis.com/webmasters/v3/sites", { headers: { Authorization: "Bearer " + token } })
      .then((r) => r.json()).catch(() => ({}));
    const entries = (owned && owned.siteEntry) || [];
    const mine = entries.filter((e) => String(e.siteUrl || "").indexOf(host) >= 0);
    /* A domain property covers every subdomain, so prefer it when both exist. */
    const pick = mine.find((e) => /^sc-domain:/.test(e.siteUrl)) || mine[0];
    if (!pick) {
      const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT || "{}");
      return json({
        error: "This service account cannot see a property for " + host + " yet.",
        hint: "Add " + (sa.client_email || "the service account") + " as a user on the property in Search Console.",
        saw: entries.map((e) => e.siteUrl),
      }, 403, cors);
    }
    site = pick.siteUrl;
  }
  const res = await fetch("https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(site) + "/searchAnalytics/query", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ startDate: day(days + 2), endDate: day(2), dimensions: [dimension], rowLimit: 100 }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = String((out.error && out.error.message) || res.status);
    /* The commonest cause by far: the service account was never added to the property. */
    const hint = res.status === 403
      ? "Add this service account as a user on the property in Search Console: " + (JSON.parse(env.GOOGLE_SERVICE_ACCOUNT).client_email || "")
      : null;
    return json({ error: "Search Console: " + why.slice(0, 200), hint, site }, 502, cors);
  }
  const rows = (out.rows || []).map((r) => ({
    key: (r.keys && r.keys[0]) || "",
    clicks: r.clicks || 0,
    impressions: r.impressions || 0,
    ctr: r.ctr || 0,
    position: r.position || 0,
  }));
  return json({ ok: true, site, days, dimension, rows }, 200, cors);
}
/* POST /email/test { kind } — admins only. Sends a sample order email to the signed-in admin's own address. */
async function handleEmailTest(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!env.RESEND_API_KEY) return json({ error: "Add the secret RESEND_API_KEY first." }, 501, cors);
  const who = await fetch(env.SUPABASE_URL + "/auth/v1/user", { headers: { apikey: publishableKey(env), Authorization: request.headers.get("Authorization") } }).then((r) => r.json()).catch(() => ({}));
  if (!who || !who.email) return json({ error: "Couldn’t read your admin email." }, 400, cors);
  const body = await readJson(request);
  const kind = ["received", "accepted", "shipped", "cancelled", "refunded"].includes(body.kind) ? body.kind : "received";
  const sample = {
    id: "test-" + Date.now(), order_number: "HW-TEST", email: who.email, name: "Test Customer",
    subtotal: 64, discount: 0, shipping: 9.95, total: 73.95, carrier: "USPS", tracking_number: "9400100000000000000000",
    order_items: [{ name: "Sample item (this is a test email)", variant: "Blue", qty: 1, line_total: 64 }],
  };
  const sent = await sendOrderEmail(env, kind, sample, { refunded: true, amount: 73.95 });
  return sent ? json({ ok: true, to: who.email, kind }, 200, cors) : json({ error: "Resend didn’t accept the email. Check that homeweavers.net is verified and the key has sending access." }, 502, cors);
}

/* ---------------------------------------------------------------- *
 * Customer accounts — sign in (or sign up) with a code sent by email. No passwords are stored anywhere.
 *   POST /account/code   { email }        → emails a 6-digit code. The same step creates the account for a new email,
 *                                           and the answer is the same either way, so nobody can test who shops here.
 *                                           New emails share a daily cap (LOGIN_NEW_PER_DAY, default 50) so sign-ups can
 *                                           never use up the email quota that order emails need; customers with orders
 *                                           are never capped.
 *   POST /account/verify { email, code }  → { token } — a signed 30-day session
 *   POST /account/orders  Authorization: Bearer <token> → that customer's orders + last address (for checkout)
 * Codes are kept only as keyed hashes in customer_login_codes (service role only) and deleted after a day.
 * ---------------------------------------------------------------- */
// Plain ASCII addresses only (letters, digits and . _ % + ' -), a real domain and a 2–24 letter ending.
const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$/;
const CODE_MINUTES = 10, CODE_TRIES = 5, SESSION_DAYS = 30;
const CODES_PER_EMAIL_HOUR = 5, CODES_PER_IP_HOUR = 20, NEW_PER_DAY = 50;
const PAID_STATES = "(authorized,paid,refunded,voided,failed,cod)";

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hexOf = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hmacBytes(key, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(msg));
}
/* Session/code key: CUSTOMER_SESSION_SECRET if set, otherwise derived from the service key (never leaves the server). */
async function accountKey(env) {
  return env.CUSTOMER_SESSION_SECRET || hexOf(await hmacBytes(String(env.SUPABASE_SERVICE_ROLE_KEY || ""), "hw-customer-session-v1"));
}
function clientIp(request) {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  // The last address is the one our own proxy added; earlier ones can be typed in by the visitor.
  const xff = String(request.headers.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  return xff.length ? xff[xff.length - 1] : "";
}
async function countRows(env, path) {
  const rows = await db(env, path + "&select=id&limit=100");
  return Array.isArray(rows) ? rows.length : 0;
}

async function handleAccountCode(request, env, cors) {
  if (!features(env).database || !env.RESEND_API_KEY) return json({ error: "Sign-in isn’t available right now. You can still track an order with its number and email." }, 501, cors);
  const body = await readJson(request);
  const email = String(body.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: "Enter a valid email address." }, 400, cors);
  const key = await accountKey(env);
  const ipHash = hexOf(await hmacBytes(key, "ip:" + clientIp(request))).slice(0, 32);
  const hourAgo = encodeURIComponent(new Date(Date.now() - 3600000).toISOString());
  const dayAgo = encodeURIComponent(new Date(Date.now() - 86400000).toISOString());
  const cap = Number(env.LOGIN_NEW_PER_DAY) > 0 ? Number(env.LOGIN_NEW_PER_DAY) : NEW_PER_DAY;

  // Independent look-ups run together (each is a round trip to the database).
  const [, byIp, byEmail, known, recentNew, data] = await Promise.all([
    db(env, "customer_login_codes?created_at=lt." + dayAgo, { method: "DELETE" }).catch(() => {}),
    countRows(env, "customer_login_codes?ip_hash=eq." + ipHash + "&created_at=gt." + hourAgo),
    countRows(env, "customer_login_codes?email=eq." + encodeURIComponent(email) + "&created_at=gt." + hourAgo),
    db(env, "orders?email=eq." + encodeURIComponent(email) + "&payment_status=in." + PAID_STATES + "&select=id&limit=1"),
    db(env, "customer_login_codes?new_customer=eq.true&created_at=gt." + dayAgo + "&select=id&limit=" + cap),
    storeData(env),
  ]);
  if (byIp >= CODES_PER_IP_HOUR || byEmail >= CODES_PER_EMAIL_HOUR) {
    return json({ error: "Too many codes asked for. Please try again in an hour." }, 429, cors);
  }
  const isCustomer = Array.isArray(known) && known.length > 0;
  // Past the daily sign-up cap, answer exactly as usual but send nothing: the reply never reveals who is a customer.
  if (!isCustomer && Array.isArray(recentNew) && recentNew.length >= cap) return json({ ok: true }, 200, cors);

  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
  const id = crypto.randomUUID();
  const brand = (data.brand && data.brand.name) || "Home Weavers";
  const site = String((data.settings && data.settings.siteUrl) || "").replace(/\/?$/, "/");
  const html = emailLayout(brand, site, "Your sign-in code",
    `<p style="font-size:15px;line-height:1.6;margin:0 0 10px">Use this code to sign in to your ${esc(brand)} account${isCustomer ? " and see your orders" : ""}:</p>` +
    `<p style="font-size:32px;letter-spacing:.3em;font-weight:bold;margin:16px 0;font-family:Georgia,serif">${code}</p>` +
    `<p style="font-size:14px;line-height:1.6;color:#6C6359;margin:0">It works for ${CODE_MINUTES} minutes. If you didn’t ask for it, you can ignore this email — nobody can sign in without the code.</p>`,
    "You’re getting this email because someone asked to sign in to " + brand + " with this address.");
  // Save the code and send the email together.
  const [, res] = await Promise.all([
    db(env, "customer_login_codes", {
      method: "POST",
      body: JSON.stringify({
        id, email, ip_hash: ipHash, new_customer: !isCustomer,
        code_hash: hexOf(await hmacBytes(key, "code:" + email + ":" + code)),
        expires_at: new Date(Date.now() + CODE_MINUTES * 60000).toISOString(),
      }),
    }),
    fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": "login-" + id },
      body: JSON.stringify({ from: env.EMAIL_FROM || EMAIL_FROM_DEFAULT, to: [email], subject: `${code} is your ${brand} sign-in code`, html, text: `Your ${brand} sign-in code is ${code}. It works for ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this email.` }),
    }),
  ]);
  if (!res.ok) console.error("login email failed", res.status, (await res.text()).slice(0, 200));
  return json({ ok: true }, 200, cors);
}

async function handleAccountVerify(request, env, cors) {
  if (!features(env).database) return json({ error: "Sign-in isn’t available right now." }, 501, cors);
  const body = await readJson(request);
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").replace(/\s+/g, "");
  const wrong = (extra) => json(Object.assign({ error: "That code isn’t right or has expired. Check it, or ask for a new one." }, extra || {}), 400, cors);
  if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) return wrong();
  const now = new Date().toISOString();
  // At most 20 wrong codes per email per day, across all codes.
  const today = await db(env, "customer_login_codes?email=eq." + encodeURIComponent(email) + "&created_at=gt." + encodeURIComponent(new Date(Date.now() - 86400000).toISOString()) + "&select=attempts&limit=100");
  if (Array.isArray(today) && today.reduce((n, x) => n + (Number(x.attempts) || 0), 0) >= 20) return json({ error: "Too many tries today. Please try again tomorrow." }, 429, cors);
  const rows = await db(env, "customer_login_codes?email=eq." + encodeURIComponent(email) + "&used_at=is.null&expires_at=gt." + encodeURIComponent(now) + "&select=id,code_hash,attempts&order=created_at.desc&limit=1");
  const row = Array.isArray(rows) && rows[0];
  if (!row) return wrong();
  if (row.attempts >= CODE_TRIES) return json({ error: "Too many tries. Ask for a new code." }, 429, cors);
  // Count the try first (only if nobody else counted it meanwhile), then compare.
  const bumped = await db(env, "customer_login_codes?id=eq." + row.id + "&attempts=eq." + row.attempts, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ attempts: row.attempts + 1 }) });
  if (!Array.isArray(bumped) || !bumped.length) return wrong();
  const key = await accountKey(env);
  if (!safeEqual(row.code_hash, hexOf(await hmacBytes(key, "code:" + email + ":" + code)))) return wrong({ triesLeft: Math.max(0, CODE_TRIES - row.attempts - 1) });
  const used = await db(env, "customer_login_codes?id=eq." + row.id + "&used_at=is.null", { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ used_at: now }) });
  if (!Array.isArray(used) || !used.length) return wrong();
  return json(Object.assign({ ok: true }, await issueSession(env, email)), 200, cors);
}

/* A signed 30-day customer session for an email that has just proved it's theirs. */
async function issueSession(env, email) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const payload = b64url(enc.encode(JSON.stringify({ e: email, x: exp, i: Date.now(), n: b64url(crypto.getRandomValues(new Uint8Array(9))) })));
  const token = payload + "." + b64url(await hmacBytes(await accountKey(env), "session:" + payload));
  return { token, email, expires: new Date(exp * 1000).toISOString() };
}

/* ---------------------------------------------------------------- *
 * POST /account/google { id_token, nonce } — "Continue with Google".
 * The site sends the shopper to Google's own page (OpenID Connect, no Google script on our pages) and gets back an
 * ID token signed by Google. Here we check Google's signature, that the token was made for OUR client ID, that it's
 * fresh, that Google verified the email, and that it carries the one-time nonce this browser started with.
 * The client ID is public: Admin › Storefront › Customer accounts (or the secret GOOGLE_CLIENT_ID).
 * ---------------------------------------------------------------- */
const GOOGLE_ISSUERS = ["accounts.google.com", "https://accounts.google.com"];
const GOOGLE_CERTS = "https://www.googleapis.com/oauth2/v3/certs";
let googleKeyCache = { at: 0, keys: [] };
const b64urlBytes = (str) => {
  const s64 = String(str).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s64 + "===".slice((s64.length + 3) % 4)), (c) => c.charCodeAt(0));
};
const b64urlJson = (str) => JSON.parse(new TextDecoder().decode(b64urlBytes(str)));

async function googleKeys(force) {
  if (!force && googleKeyCache.keys.length && Date.now() - googleKeyCache.at < 3600000) return googleKeyCache.keys;
  const res = await fetch(GOOGLE_CERTS);
  if (!res.ok) throw new Error("Couldn’t reach Google. Please try again.");
  const data = await res.json();
  googleKeyCache = { at: Date.now(), keys: Array.isArray(data.keys) ? data.keys : [] };
  return googleKeyCache.keys;
}

/* Returns the token's claims, or throws with a shopper-friendly message. */
async function verifyGoogleToken(jwt, clientId) {
  const bad = new Error("Google sign-in didn’t work. Please try again.");
  const parts = String(jwt || "").split(".");
  if (parts.length !== 3 || parts.some((x) => !/^[A-Za-z0-9_-]+$/.test(x))) throw bad;
  let header, claims;
  try { header = b64urlJson(parts[0]); claims = b64urlJson(parts[1]); } catch { throw bad; }
  if (!header || header.alg !== "RS256" || !header.kid) throw bad;
  let jwk = (await googleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await googleKeys(true)).find((k) => k.kid === header.kid); // Google rotates keys
  if (!jwk || jwk.kty !== "RSA") throw bad;
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  if (!valid) throw bad;
  const now = Math.floor(Date.now() / 1000);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!GOOGLE_ISSUERS.includes(claims.iss) || !aud.includes(clientId) || (claims.azp && claims.azp !== clientId)) throw bad;
  if (!(Number(claims.exp) > now - 60) || Number(claims.iat) > now + 300) throw new Error("That Google sign-in has expired. Please try again.");
  return claims;
}

async function handleAccountGoogle(request, env, cors) {
  if (!features(env).database) return json({ error: "Sign-in isn’t available right now." }, 501, cors);
  const data = await storeData(env);
  const clientId = String(env.GOOGLE_CLIENT_ID || (data.settings && data.settings.googleClientId) || "").trim();
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) return json({ error: "Google sign-in isn’t set up yet. Use your email instead." }, 501, cors);
  const body = await readJson(request);
  let claims;
  try { claims = await verifyGoogleToken(body.id_token, clientId); } catch (e) { return json({ error: e.message }, 401, cors); }
  const nonce = String(body.nonce || "");
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(nonce) || !safeEqual(String(claims.nonce || ""), nonce)) return json({ error: "Google sign-in didn’t work. Please try again." }, 401, cors);
  const email = String(claims.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: "Google didn’t share an email address." }, 400, cors);
  if (claims.email_verified !== true && claims.email_verified !== "true") return json({ error: "Your Google email isn’t verified yet. Use your email instead." }, 400, cors);
  // First Google sign-in: fill in an empty name from the Google profile (never overwrite what the customer typed).
  const rows = await db(env, "customer_profiles?email=eq." + encodeURIComponent(email) + "&select=first_name,last_name&limit=1");
  const cur = Array.isArray(rows) && rows[0];
  if (!cur || (!cur.first_name && !cur.last_name)) {
    const first = str(claims.given_name, 60), last = str(claims.family_name, 60);
    if (first || last) {
      await db(env, "customer_profiles?on_conflict=email", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ email, first_name: first || null, last_name: last || null }) }).catch(() => {});
    }
  }
  return json(Object.assign({ ok: true, via: "google" }, await issueSession(env, email)), 200, cors);
}

/* A valid customer session → { email, profile } (profile may be null), or null.
   Sessions issued before the profile's signed_out_at ("Sign out on all devices", "Delete account") are refused. */
async function customerSession(request, env) {
  const m = /^Bearer\s+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(request.headers.get("Authorization") || "");
  if (!m) return null;
  const expect = b64url(await hmacBytes(await accountKey(env), "session:" + m[1]));
  if (!safeEqual(expect, m[2])) return null;
  let p;
  try { p = JSON.parse(atob(m[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { return null; }
  if (!p || !EMAIL_RE.test(p.e || "") || !(Number(p.x) * 1000 > Date.now())) return null;
  const [rows, revoked] = await Promise.all([
    db(env, "customer_profiles?email=eq." + encodeURIComponent(p.e) + "&select=first_name,last_name,phone,addresses,signed_out_at&limit=1"),
    p.n ? db(env, "customer_revoked?n=eq." + encodeURIComponent(String(p.n)) + "&select=n&limit=1") : [],
  ]);
  if (Array.isArray(revoked) && revoked.length) return null; // signed out
  const profile = Array.isArray(rows) && rows[0] ? rows[0] : null;
  if (profile && profile.signed_out_at && !(Number(p.i || 0) > Date.parse(profile.signed_out_at))) return null;
  return { email: p.e, profile, nonce: String(p.n || ""), exp: Number(p.x) };
}
const signedOut = (cors) => json({ error: "Please sign in again.", signedOut: true }, 401, cors);

function publicProfile(profile) {
  const pr = profile || {};
  return { first_name: pr.first_name || "", last_name: pr.last_name || "", phone: pr.phone || "", addresses: Array.isArray(pr.addresses) ? pr.addresses : [] };
}

/* POST /account/orders — everything the account panel shows: orders, profile, saved addresses, email updates. */
async function handleAccountOrders(request, env, cors) {
  if (!features(env).database) return json({ error: "Sign-in isn’t available right now." }, 501, cors);
  const s = await customerSession(request, env);
  if (!s) return signedOut(cors);
  // Only what the customer needs to see: no internal ids, notes, payment references or tokens.
  const cols = "order_number,created_at,paid_at,accepted_at,shipped_at,cancelled_at,status,payment_status,payment_method,cod_fee,subtotal,discount,shipping,tax,total,promo_code," +
    "carrier,tracking_number,cancel_requested_at,return_requested_at,return_reason,name,phone,shipping_address,order_items(product_id,name,variant,qty,unit_price,image,line_total)";
  const [rows, subs, mine] = await Promise.all([
    db(env, "orders?email=eq." + encodeURIComponent(s.email) + "&payment_status=in." + PAID_STATES + "&select=" + cols + "&order=created_at.desc&limit=50"),
    db(env, "subscribers?email=eq." + encodeURIComponent(s.email) + "&select=id&limit=1"),
    /* So each item can offer "Write a review" or show what was already written,
       including one still waiting to be looked at. */
    db(env, "reviews?email=eq." + encodeURIComponent(s.email) + "&select=order_number,product_id,rating,title,body,photos,status&limit=200"),
  ]);
  const list = Array.isArray(rows) ? rows : [];
  const last = list[0];
  const lastAddress = last ? { name: last.name || "", phone: last.phone || "", address: last.shipping_address || {} } : null;
  const orders = list.map((o) => {
    const c = Object.assign({}, o, { items: o.order_items || [] });
    delete c.order_items;
    return c;
  });
  return json({ ok: true, email: s.email, orders, profile: publicProfile(s.profile), lastAddress,
    subscribed: Array.isArray(subs) && subs.length > 0, reviews: Array.isArray(mine) ? mine : [] }, 200, cors);
}

/* ---------------------------------------------------------------- *
 * Reviews.
 *
 * The page may say anything it likes; none of it is believed. The signed-in
 * customer's own email address is the only identity used, and file_review
 * re-checks against the order that the item was really bought and really
 * arrived before a word of it is stored.
 * ---------------------------------------------------------------- */
async function handleAccountReview(request, env, cors) {
  if (!features(env).database) return json({ error: "Reviews aren't available right now." }, 501, cors);
  const s = await customerSession(request, env);
  if (!s) return signedOut(cors);
  const b = await readJson(request);

  const rating = Math.round(Number(b.rating) || 0);
  if (rating < 1 || rating > 5) return json({ error: "Please choose between one and five stars." }, 400, cors);
  const name = str(b.name, 80);
  if (!name) return json({ error: "Please say how you'd like to be shown." }, 400, cors);

  const data = await storeData(env);
  const auto = !!((data.reviews || {}).autoPublish);
  try {
    const r = await db(env, "rpc/file_review", {
      method: "POST",
      body: JSON.stringify({
        p_email: s.email,
        p_order_number: str(b.orderNumber, 40),
        p_product_id: str(b.productId, 80),
        p_rating: rating,
        p_name: name,
        p_title: str(b.title, 120),
        p_body: str(b.body, 4000),
        p_photos: Array.isArray(b.photos) ? b.photos.slice(0, 4).map((x) => str(x, 200)) : [],
        p_auto: auto,
      }),
    });
    return json({ ok: true, status: (r && r.status) || (auto ? "published" : "pending") }, 200, cors);
  } catch (e) {
    const m = String((e && e.message) || "");
    /* The database speaks in codes so that this layer can choose the wording. */
    if (/NO_ORDER/.test(m)) return json({ error: "We couldn't find that order on your account." }, 400, cors);
    if (/NOT_DELIVERED/.test(m)) return json({ error: "You can review this once it has arrived." }, 400, cors);
    if (/NOT_IN_ORDER/.test(m)) return json({ error: "That item wasn't in this order." }, 400, cors);
    if (/INVALID_RATING/.test(m)) return json({ error: "Please choose between one and five stars." }, 400, cors);
    if (/INVALID_NAME/.test(m)) return json({ error: "Please say how you'd like to be shown." }, 400, cors);
    throw e;
  }
}

/* Somewhere to put the photographs. The browser never holds a key: it is given a
   one-off link per file, into a folder named after the order it belongs to. */
async function handleReviewUpload(request, env, cors) {
  if (!features(env).database) return json({ error: "Reviews aren't available right now." }, 501, cors);
  const s = await customerSession(request, env);
  if (!s) return signedOut(cors);
  const b = await readJson(request);

  const number = str(b.orderNumber, 40);
  const rows = await db(env, "orders?order_number=eq." + encodeURIComponent(number) +
    "&email=eq." + encodeURIComponent(s.email) + "&select=id&limit=1");
  const order = Array.isArray(rows) && rows[0];
  if (!order) return json({ error: "We couldn't find that order on your account." }, 400, cors);

  const want = Math.min(Math.max(Math.round(Number(b.count) || 0), 1), 4);
  const kinds = Array.isArray(b.types) ? b.types : [];
  const out = [];
  for (let i = 0; i < want; i++) {
    const ext = /png/.test(String(kinds[i] || "")) ? "png" : /jpe?g/.test(String(kinds[i] || "")) ? "jpg" : "webp";
    const path = order.id + "/" + crypto.randomUUID() + "." + ext;
    const res = await fetch(env.SUPABASE_URL + "/storage/v1/object/upload/sign/reviews/" + path, {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: 600 }),
    });
    if (!res.ok) {
      console.error("review upload sign failed", res.status, (await res.text()).slice(0, 200));
      return json({ error: "We couldn't prepare the upload. Please try again." }, 502, cors);
    }
    const d = await res.json();
    /* The signed URL comes back as a path; the browser needs the whole address. */
    out.push({ path, url: env.SUPABASE_URL + "/storage/v1" + String(d.url || "").replace(/^\/storage\/v1/, "") });
  }
  return json({ ok: true, uploads: out, publicBase: env.SUPABASE_URL + "/storage/v1/object/public/reviews/" }, 200, cors);
}

/* POST /reviews/invite — the scheduled job. Asks how it went, once, a few days
   after the order arrived: long enough to have used it, soon enough to remember. */
async function handleReviewInvite(request, env, cors) {
  if (!features(env).database || !env.RESEND_API_KEY) return json({ ok: true, sent: 0, skipped: "not configured" }, 200, cors);
  const data = await storeData(env);
  const cfg = data.reviews || {};
  if (cfg.invite === false) return json({ ok: true, sent: 0, skipped: "turned off" }, 200, cors);

  const days = Math.min(Math.max(Math.round(Number(cfg.inviteDays) || 5), 1), 60);
  const after = new Date(Date.now() - days * 86400000).toISOString();
  /* A floor as well as a ceiling: an order delivered long before this feature existed
     should not get an email out of the blue. */
  const floor = new Date(Date.now() - (days + 21) * 86400000).toISOString();

  const due = await db(env, "orders?status=eq.delivered&review_invited_at=is.null" +
    "&delivered_at=lt." + encodeURIComponent(after) +
    "&delivered_at=gt." + encodeURIComponent(floor) +
    "&select=*,order_items(product_id,name,image)&order=delivered_at.asc&limit=40");

  let sent = 0;
  for (const order of (Array.isArray(due) ? due : [])) {
    /* Marked first. A send that fails is better than one that goes twice. */
    await patchOrder(env, "id=eq." + order.id + "&review_invited_at=is.null", { review_invited_at: new Date().toISOString() });
    if (await sendOrderEmail(env, "review", order, {})) sent++;
  }
  return json({ ok: true, sent, considered: Array.isArray(due) ? due.length : 0 }, 200, cors);
}

/* ---------------------------------------------------------------- *
 * The newsletter.
 *
 * Two things the law asks of a marketing email in the United States: a way
 * out that works without signing in, and a real postal address. Both are in
 * the footer of every one of these, and the way out is checked here rather
 * than taken on trust — the link carries a signature derived from the
 * address it belongs to, so nobody can unsubscribe anyone but themselves.
 * ---------------------------------------------------------------- */
async function unsubToken(env, email) {
  return hexOf(await hmacBytes(await accountKey(env), "unsub:" + String(email || "").toLowerCase())).slice(0, 16);
}

async function unsubUrl(env, data, email) {
  const base = String(env.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1/hw/newsletter/unsubscribe";
  return base + "?e=" + encodeURIComponent(email) + "&t=" + (await unsubToken(env, email));
}

/* A plain page rather than a redirect: the person clicked to be done with it, and
   should see that it worked without being sent anywhere else. */
function unsubPage(title, line) {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${esc(title)}</title></head>` +
    `<body style="margin:0;background:#F7F4EF;font-family:Arial,Helvetica,sans-serif;color:#2A2622">` +
    `<div style="max-width:460px;margin:12vh auto;background:#fff;border:1px solid #E6E0D6;border-radius:6px;padding:28px 26px">` +
    `<h1 style="font-family:Georgia,serif;font-weight:400;font-size:23px;margin:0 0 10px">${esc(title)}</h1>` +
    `<p style="font-size:15px;line-height:1.6;margin:0">${esc(line)}</p></div></body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function handleUnsubscribe(request, env) {
  const url = new URL(request.url);
  const email = String(url.searchParams.get("e") || "").toLowerCase().trim();
  const token = String(url.searchParams.get("t") || "");
  if (!email || !token || token !== (await unsubToken(env, email))) {
    return unsubPage("That link didn’t work", "Please use the unsubscribe link from the bottom of a recent email, or reply to any of ours and we’ll take you off the list.");
  }
  try {
    await db(env, "subscribers?email=eq." + encodeURIComponent(email), { method: "DELETE" });
  } catch (e) {
    console.error("unsubscribe failed", e && e.message);
    return unsubPage("Something went wrong", "We couldn’t update the list just now. Reply to any of our emails and we’ll do it by hand.");
  }
  return unsubPage("You’re unsubscribed", "You won’t get any more marketing email from us. Order updates for anything you’ve bought will still arrive.");
}

/* POST /newsletter/send — admins only. A test goes to one address; a real send
   goes to the list, in batches, each with its own way out. */
async function handleNewsletterSend(request, env, cors) {
  const denied = await requireAdmin(request, env);
  if (denied) return json({ error: denied }, 401, cors);
  if (!env.RESEND_API_KEY) return json({ error: "Email isn’t set up on the server yet." }, 501, cors);

  const b = await readJson(request);
  const subject = str(b.subject, 200);
  const title = str(b.title, 200) || subject;
  const bodyHtml = String(b.html || "").slice(0, 60000);
  if (!subject) return json({ error: "Give it a subject line." }, 400, cors);
  if (!bodyHtml.trim()) return json({ error: "There’s nothing to send." }, 400, cors);

  const data = await storeData(env);
  const brand = (data.brand && data.brand.name) || "Home Weavers";
  const site = String((data.settings && data.settings.siteUrl) || "").replace(/\/?$/, "/");
  const address = String((data.contact && data.contact.address) || "").split("\n").map((x) => x.trim()).filter(Boolean).join(", ");

  let list;
  if (b.test) {
    const one = str(b.test, 254).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(one)) return json({ error: "That test address doesn’t look right." }, 400, cors);
    list = [one];
  } else {
    const rows = await db(env, "subscribers?select=email&order=created_at.asc&limit=5000");
    list = (Array.isArray(rows) ? rows : []).map((r) => r.email).filter(Boolean);
  }
  if (!list.length) return json({ error: "Nobody is on the list yet." }, 400, cors);

  /* A line of categories under the logo: somewhere to go for a reader who likes the look
     of the email but not the particular thing in it. Newsletters only — an order
     confirmation should not be trying to sell anything. */
  const nav = (data.categories || []).filter((c) => c.hidden !== true).slice(0, 4).map((c) =>
    `<a href="${esc(site)}category/${encodeURIComponent(c.slug)}" style="color:#D8D2C6;text-decoration:none;font-size:11px;letter-spacing:.14em;text-transform:uppercase;padding:0 9px">${esc(c.name)}</a>`).join("");

  /* Only the places the shop actually has. A row of icons to empty profiles is worse
     than no row: it asks the reader to go somewhere and then shows them nothing. */
  const SOCIALS = [["instagram", "Instagram"], ["pinterest", "Pinterest"], ["facebook", "Facebook"],
    ["tiktok", "TikTok"], ["x", "X"], ["linkedin", "LinkedIn"], ["youtube", "YouTube"]];
  const social = SOCIALS
    .filter(([k]) => /^https?:\/\//i.test(String((data.social || {})[k] || "").trim()))
    .map(([k, label]) =>
      `<a href="${esc(String(data.social[k]).trim())}" style="color:#C9C2B4;text-decoration:none;font-size:11px;letter-spacing:.12em;text-transform:uppercase;padding:0 8px">${esc(label)}</a>`)
    .join("");

  let sent = 0, failed = 0;
  /* Resend takes a hundred at a time, and each message is built separately because
     the unsubscribe link is particular to the person it goes to. */
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const messages = await Promise.all(chunk.map(async (to) => {
      const out = await unsubUrl(env, data, to);
      const foot =
        `<br><br><span style="color:#8A8178">${esc(address)}</span>` +
        `<br><a href="${esc(out)}" style="color:#3A5A52">Unsubscribe</a>`;
      return {
        from: env.NEWSLETTER_FROM || env.EMAIL_FROM || EMAIL_FROM_DEFAULT,
        to: [to],
        /* The newsletter may go out from an address that has no mailbox behind it, so a
           reply has to be pointed somewhere a person actually reads. */
        reply_to: env.EMAIL_REPLY_TO || (data.contact && data.contact.email) || undefined,
        subject,
        html: emailLayout(brand, site, title, bodyHtml, "You’re getting this because you asked us for news and offers.", foot, nav, social),
        headers: { "List-Unsubscribe": "<" + out + ">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      };
    }));
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(messages),
    });
    if (res.ok) { sent += chunk.length; }
    else {
      failed += chunk.length;
      console.error("newsletter batch failed", res.status, (await res.text()).slice(0, 200));
    }
  }
  return json({ ok: true, sent, failed, test: !!b.test }, 200, cors);
}

const US_STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");
const str = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

/* One saved address, checked and trimmed; throws a shopper-friendly message. */
function cleanAddress(a, i) {
  const out = {
    id: /^[A-Za-z0-9-]{1,40}$/.test(String(a && a.id || "")) ? String(a.id) : crypto.randomUUID(),
    label: str(a && a.label, 40),
    name: str(a && a.name, 120), phone: str(a && a.phone, 40),
    line1: str(a && a.line1, 200), line2: str(a && a.line2, 200), city: str(a && a.city, 100),
    state: str(a && a.state, 2).toUpperCase(), zip: str(a && a.zip, 10), country: "US",
    is_default: !!(a && a.is_default),
  };
  const n = "Address " + (i + 1) + ": ";
  if (!out.name) throw new Error(n + "enter the full name.");
  if (!out.line1 || !out.city) throw new Error(n + "enter the street address and city.");
  if (!US_STATES.includes(out.state)) throw new Error(n + "choose a US state.");
  if (!/^\d{5}(-\d{4})?$/.test(out.zip)) throw new Error(n + "enter a 5-digit ZIP code.");
  return out;
}

/* POST /account/profile { first_name?, last_name?, phone?, addresses?, subscribed? } — only the fields sent are changed. */
async function handleAccountProfile(request, env, cors) {
  if (!features(env).database) return json({ error: "Your account isn’t available right now." }, 501, cors);
  const s = await customerSession(request, env);
  if (!s) return signedOut(cors);
  const body = await readJson(request);
  const patch = {};
  if ("first_name" in body) patch.first_name = str(body.first_name, 60) || null;
  if ("last_name" in body) patch.last_name = str(body.last_name, 60) || null;
  if ("phone" in body) patch.phone = str(body.phone, 40) || null;
  if ("addresses" in body) {
    if (!Array.isArray(body.addresses) || body.addresses.length > 10) return json({ error: "You can save up to 10 addresses." }, 400, cors);
    try { patch.addresses = body.addresses.map(cleanAddress); } catch (e) { return json({ error: e.message }, 400, cors); }
    // Exactly one default (the first one if none was chosen).
    const d = Math.max(0, patch.addresses.findIndex((a) => a.is_default));
    patch.addresses.forEach((a, i) => { a.is_default = i === d; });
  }
  let profile = s.profile;
  if (Object.keys(patch).length) {
    const rows = await db(env, "customer_profiles?on_conflict=email", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(Object.assign({ email: s.email }, patch)),
    });
    profile = Array.isArray(rows) && rows[0] ? rows[0] : Object.assign({}, profile, patch);
  }
  let subscribed;
  if ("subscribed" in body) {
    if (body.subscribed) {
      await db(env, "subscribers?on_conflict=email", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({ email: s.email, source: "account" }) });
      subscribed = true;
    } else {
      await db(env, "subscribers?email=eq." + encodeURIComponent(s.email), { method: "DELETE" });
      subscribed = false;
    }
  }
  return json({ ok: true, profile: publicProfile(profile), subscribed }, 200, cors);
}

/* POST /account/signout-all — ends every session for this email (this one too). */
async function handleAccountSignoutAll(request, env, cors) {
  if (!features(env).database) return json({ error: "Not available right now." }, 501, cors);
  const s = await customerSession(request, env);
  if (!s) return signedOut(cors);
  await db(env, "customer_profiles?on_conflict=email", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ email: s.email, signed_out_at: new Date().toISOString() }) });
  return json({ ok: true }, 200, cors);
}

/* POST /account/delete — removes the profile, saved addresses and email sign-up, and ends every session.
   Orders stay (needed for taxes, returns and warranty), as the Privacy Policy explains. */
async function handleAccountDelete(request, env, cors) {
  if (!features(env).database) return json({ error: "Not available right now." }, 501, cors);
  const s = await customerSession(request, env);
  if (!s) return signedOut(cors);
  await Promise.all([
    db(env, "customer_profiles?on_conflict=email", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ email: s.email, first_name: null, last_name: null, phone: null, addresses: [], signed_out_at: new Date().toISOString() }),
    }),
    db(env, "subscribers?email=eq." + encodeURIComponent(s.email), { method: "DELETE" }),
    db(env, "customer_login_codes?email=eq." + encodeURIComponent(s.email), { method: "DELETE" }),
  ]);
  return json({ ok: true }, 200, cors);
}

const RETURN_REASONS = ["Doesn’t fit or wrong size", "Not as described or pictured", "Arrived damaged or defective", "Wrong item sent", "Changed my mind", "Other"];
const RETURN_DAYS = 45; // from shipping; the policy gives 30 days from delivery

/* POST /account/return { order_number, reason, items: [index…], details } — asks us to take a shipped order back. */
async function handleAccountReturn(request, env, cors) {
  if (!features(env).database) return json({ error: "Returns can’t be requested here right now. Please contact us." }, 501, cors);
  const s = await customerSession(request, env);
  if (!s) return signedOut(cors);
  const body = await readJson(request);
  const number = String(body.order_number || "").trim().toUpperCase();
  if (!/^[A-Z]{2,4}-\d{1,12}$/.test(number)) return json({ error: "Order not found" }, 404, cors);
  if (!RETURN_REASONS.includes(body.reason)) return json({ error: "Choose a reason for the return." }, 400, cors);
  const order = await loadOrder(env, "order_number=eq." + encodeURIComponent(number) + "&email=eq." + encodeURIComponent(s.email));
  if (!order) return json({ error: "Order not found" }, 404, cors);
  if (order.return_requested_at) return json({ ok: true, already: true, return_requested_at: order.return_requested_at }, 200, cors);
  if (!/^(shipped|delivered)$/.test(order.status) || order.payment_status !== "paid") return json({ error: "This order can’t be returned here. Please contact us." }, 409, cors);
  const shipped = Date.parse(order.shipped_at || order.accepted_at || order.created_at);
  if (!(shipped > Date.now() - RETURN_DAYS * 86400000)) return json({ error: "The return window for this order has passed. Please contact us and we’ll see what we can do." }, 409, cors);
  const items = order.order_items || [];
  const picked = (Array.isArray(body.items) ? body.items : []).map(Number).filter((i) => Number.isInteger(i) && items[i]);
  if (!picked.length) return json({ error: "Choose at least one item to return." }, 400, cors);
  const names = [...new Set(picked)].map((i) => items[i].name + (items[i].variant ? " (" + items[i].variant + ")" : "") + " × " + items[i].qty);
  const text = ("Reason: " + body.reason + ". Items: " + names.join("; ") + "." + (str(body.details, 500) ? " Details: " + str(body.details, 500) : "")).slice(0, 1000);
  const rows = await patchOrder(env, "id=eq." + order.id + "&return_requested_at=is.null", { return_requested_at: new Date().toISOString(), return_reason: text });
  if (!Array.isArray(rows) || !rows.length) return json({ ok: true, already: true }, 200, cors);
  const fresh = Object.assign({}, order, rows[0]);
  await Promise.all([sendOrderEmail(env, "return", fresh, { items: names }), notifyStore(env, "Return requested: " + order.order_number, order.order_number + " (" + s.email + ")\n" + text + "\n\nOpen Admin › Orders to handle it.")]);
  return json({ ok: true, return_requested_at: fresh.return_requested_at }, 200, cors);
}

/* A plain note to the store's own contact email (Admin › Storefront). Never blocks the customer's request. */
async function notifyStore(env, subject, text) {
  if (!env.RESEND_API_KEY) return false;
  try {
    const data = await storeData(env);
    const to = env.EMAIL_REPLY_TO || (data.contact && data.contact.email);
    if (!to || !EMAIL_RE.test(to)) return false;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": "store-" + subject.replace(/[^\w-]/g, "").slice(0, 60) },
      body: JSON.stringify({ from: env.EMAIL_FROM || EMAIL_FROM_DEFAULT, to: [to], subject, text }),
    });
    if (!res.ok) console.error("store email failed", res.status);
    return res.ok;
  } catch (e) { console.error("store email failed", e && e.message); return false; }
}

/* ---------------------------------------------------------------- *
 * POST /order/placed { order_number, pay_token } — a cash-on-delivery order was just placed (card orders get this
 * email from the Stripe webhook instead). The pay token is only known to the browser that placed the order.
 * Sent once: Resend's idempotency key is the same as for the card flow.
 * ---------------------------------------------------------------- */
async function handleOrderPlaced(request, env, cors) {
  if (!features(env).database) return json({ ok: true }, 200, cors);
  const body = await readJson(request);
  const number = String(body.order_number || "").trim().toUpperCase();
  const token = String(body.pay_token || "");
  if (!/^[A-Z]{2,4}-\d{1,12}$/.test(number) || !UUID.test(token)) return json({ error: "Order not found" }, 404, cors);
  const order = await loadOrder(env, "order_number=eq." + encodeURIComponent(number) + "&pay_token=eq." + encodeURIComponent(token));
  if (!order) return json({ error: "Order not found" }, 404, cors);
  if (order.payment_method !== "cod" || order.status !== "new") return json({ ok: true, skipped: true }, 200, cors);
  if (Date.now() - Date.parse(order.created_at) > 3600000) return json({ ok: true, skipped: true }, 200, cors);
  await sendOrderEmail(env, "received", order);
  return json({ ok: true }, 200, cors);
}

/* ---------------------------------------------------------------- *
 * Rate limits for visitor forms: a keyed hash of the IP (never the IP itself) per bucket, kept a day.
 * ---------------------------------------------------------------- */
async function rateLimited(env, request, bucket, max, windowSec) {
  if (!features(env).database) return false;
  const key = hexOf(await hmacBytes(await accountKey(env), "rl:" + clientIp(request))).slice(0, 32);
  const since = encodeURIComponent(new Date(Date.now() - windowSec * 1000).toISOString());
  const rows = await db(env, "rate_hits?bucket=eq." + bucket + "&key=eq." + key + "&at=gt." + since + "&select=at&limit=" + max);
  if (Array.isArray(rows) && rows.length >= max) return true;
  await db(env, "rate_hits", { method: "POST", body: JSON.stringify({ bucket, key }) });
  if (Math.random() < 0.05) await db(env, "rate_hits?at=lt." + encodeURIComponent(new Date(Date.now() - 86400000).toISOString()), { method: "DELETE" }).catch(() => {});
  return false;
}

/* The signed "cancel" part of the link in the order email (only this server can make one). */
async function cancelToken(env, orderId) {
  return b64url(await hmacBytes(await accountKey(env), "cancel:" + orderId)).slice(0, 32);
}
async function cancelAllowed(request, env, order, body) {
  if (body.pay_token && UUID.test(String(body.pay_token)) && safeEqual(String(order.pay_token), String(body.pay_token))) return true;
  if (body.cancel_token && safeEqual(String(body.cancel_token), await cancelToken(env, order.id))) return true;
  if (/^Bearer\s/.test(request.headers.get("Authorization") || "")) {
    const s = await customerSession(request, env).catch(() => null);
    if (s && s.email === order.email) return true;
  }
  return false;
}

/* POST /order/status { order_number, pay_token } — lets the confirmation page check the payment instead of trusting the URL. */
async function handleOrderStatus(request, env, cors) {
  if (!features(env).database) return json({ error: "Not available" }, 501, cors);
  const body = await readJson(request);
  const number = String(body.order_number || "").trim().toUpperCase();
  const token = String(body.pay_token || "");
  if (!/^[A-Z]{2,4}-\d{1,12}$/.test(number) || !UUID.test(token)) return json({ error: "Order not found" }, 404, cors);
  const rows = await db(env, "orders?order_number=eq." + encodeURIComponent(number) + "&pay_token=eq." + encodeURIComponent(token) + "&select=status,payment_status,payment_method,paid_at,total&limit=1");
  const o = Array.isArray(rows) && rows[0];
  if (!o) return json({ error: "Order not found" }, 404, cors);
  return json({ ok: true, status: o.status, payment_status: o.payment_status, payment_method: o.payment_method, paid_at: o.paid_at, total: o.total }, 200, cors);
}

/* POST /account/signout — this session stops working everywhere, not just on this device. */
async function handleAccountSignout(request, env, cors) {
  if (!features(env).database) return json({ ok: true }, 200, cors);
  const s = await customerSession(request, env);
  if (s && s.nonce) {
    await db(env, "customer_revoked?on_conflict=n", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({ n: s.nonce.slice(0, 64), exp: new Date(s.exp * 1000).toISOString() }) }).catch(() => {});
    await db(env, "customer_revoked?exp=lt." + encodeURIComponent(new Date().toISOString()), { method: "DELETE" }).catch(() => {});
  }
  return json({ ok: true }, 200, cors);
}

/* ---------------------------------------------------------------- *
 * Visitor forms (were direct database calls; now rate-limited here). Errors keep the database's codes.
 * ---------------------------------------------------------------- */
const PUBLIC_LIMITS = { "/public/track": 30, "/public/cancel-request": 10, "/public/contact": 5, "/public/subscribe": 5, "/public/stock-alert": 10 };
async function handlePublic(path, request, env, cors) {
  if (!features(env).database) return json({ error: "Not available right now." }, 501, cors);
  const body = await readJson(request);
  if (path === "/public/contact" && str(body.website, 200)) return json({ ok: true }, 200, cors); // honeypot: pretend it worked
  if (await rateLimited(env, request, path.slice(8), PUBLIC_LIMITS[path], 3600)) return json({ error: "Too many tries. Please wait a while and try again.", code: "RATE_LIMIT" }, 429, cors);
  const rpc = (fn, args) => db(env, "rpc/" + fn, { method: "POST", body: JSON.stringify(args) });
  const email = String(body.email || "").trim().toLowerCase();
  const fail = (e) => {
    const code = (/(?:Database error \d+: )?([A-Z_]{4,40})/.exec(String(e && e.message)) || [])[1] || "ERROR";
    return json({ error: code, code }, code === "RATE_LIMIT" ? 429 : 400, cors);
  };
  if (path !== "/public/track" && path !== "/public/cancel-request" && !EMAIL_RE.test(email)) return json({ error: "INVALID_EMAIL", code: "INVALID_EMAIL" }, 400, cors);
  try {
    if (path === "/public/track") {
      const order = await rpc("track_order", { p_number: str(body.number, 20), p_email: str(body.email, 254) });
      /* Once it has shipped, say when it should arrive. The window is the same one the
         product page quotes, measured from the day it actually went out. The address stays
         on the server: only the dates come back. */
      if (order && (order.status === "shipped" || order.status === "delivered")) {
        try {
          const extra = await db(env, "orders?order_number=eq." + encodeURIComponent(order.order_number) + "&select=tracking_status,tracking_eta,delivered_at&limit=1");
          if (Array.isArray(extra) && extra[0]) Object.assign(order, extra[0]);
        } catch (e) { console.error("track extras failed", e && e.message); }
      }
      if (order && order.shipped_at && order.status === "shipped") {
        try {
          const rows = await db(env, "orders?order_number=eq." + encodeURIComponent(order.order_number) + "&select=shipping_address&limit=1");
          const zip = (Array.isArray(rows) && rows[0] && rows[0].shipping_address && rows[0].shipping_address.zip) || "";
          const [lo, hi] = transitDays(zip);
          const from = new Date(order.shipped_at);
          order.expected_by = addBusinessDays(from, hi).toISOString();
          order.expected_from = addBusinessDays(from, lo).toISOString();
        } catch (e) { console.error("expected delivery failed", e && e.message); }
      }
      return json({ ok: true, order: order || null }, 200, cors);
    }
    if (path === "/public/cancel-request") {
      return json(await rpc("request_cancel", { p_number: str(body.number, 20), p_email: str(body.email, 254), p_reason: str(body.reason, 500) }), 200, cors);
    }
    if (path === "/public/contact") {
      const name = str(body.name, 120), message = String(body.message == null ? "" : body.message).slice(0, 5000).trim();
      if (!name || !message) return json({ error: "Please fill in your name and message.", code: "INVALID" }, 400, cors);
      await db(env, "contact_messages", { method: "POST", body: JSON.stringify({ name, email, phone: str(body.phone, 40) || null, subject: str(body.subject, 200) || null, message }) });
      return json({ ok: true }, 200, cors);
    }
    if (path === "/public/subscribe") {
      return json(await rpc("subscribe", { p_email: email, p_source: str(body.source, 40) || "newsletter" }), 200, cors);
    }
    if (path === "/public/stock-alert") {
      return json(await rpc("request_stock_alert", { p_email: email, p_product_id: str(body.product_id, 80), p_sku: str(body.sku, 80), p_product_name: str(body.product_name, 300) }), 200, cors);
    }
  } catch (e) { return fail(e); }
  return json({ error: "Not found" }, 404, cors);
}
