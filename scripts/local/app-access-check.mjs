// ZAPP-9: checks the app's way into the running local website. Signs in made-up customers with the emailed code and
// calls every route with their token. Works only against this Mac. Never prints a token or a code.
//
//   node scripts/local/app-access-check.mjs         the switch is on (what start.sh writes)
//   node scripts/local/app-access-check.mjs --off   the switch is off or unset: app calls refused, website unaffected
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const env = parseEnv(readFileSync(path.join(here, "../../.env"), "utf8"));
const status = parseEnv(execFileSync("supabase", ["status", "-o", "env", "--workdir", here], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const SITE = env.NEXT_PUBLIC_SITE_URL;
const AUTH = env.NEXT_PUBLIC_SUPABASE_URL;
const MAIL = "http://127.0.0.1:57424";
const BOOKX_DB = "postgresql://postgres:postgres@127.0.0.1:58422/postgres";
for (const address of [SITE, AUTH, MAIL, env.DATABASE_URL, env.BOOK_SPA_FUNCTIONS_URL, BOOKX_DB]) {
  if (!["127.0.0.1", "localhost"].includes(new URL(address).hostname)) throw new Error("This check only runs against this Mac.");
}

const off = process.argv.includes("--off");
let failed = 0;
let passed = 0;
function check(label, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "pass" : "FAIL"}  ${label}${ok || !detail ? "" : `  -> ${detail}`}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sql = (db, query) =>
  execFileSync("/opt/homebrew/opt/libpq/bin/psql", [db, "-At", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
const quote = (v) => `'${String(v).replaceAll("'", "''")}'`;
const market = (query) => sql(env.DATABASE_URL, query);
const bookx = (query) => sql(BOOKX_DB, query);

/** One request to the website. `token` makes it an app call; `cookie` and `origin` make it a browser's. */
async function call(method, route, { token, authorization, origin, cookie, body, form } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (authorization !== undefined) headers.authorization = authorization;
  if (origin) headers.origin = origin;
  if (cookie) headers.cookie = cookie;
  if (body) headers["content-type"] = "application/json";
  const res = await fetch(`${SITE}/api/${route}`, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined), redirect: "manual" });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, cookies: res.headers.getSetCookie() };
}
const show = (r) => `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`;

const mailIds = async (email) =>
  (await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()).messages.map((m) => m.ID);
/** The 6-digit code in the first email to this address that wasn't there before. */
async function newCode(email, before) {
  for (let i = 0; i < 40; i++) {
    const id = (await mailIds(email)).find((m) => !before.includes(m));
    if (id) {
      const message = await (await fetch(`${MAIL}/api/v1/message/${id}`)).json();
      const code = `${message.Text} ${message.HTML.replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ")}`.match(/(?<![#\d])\d{6}(?!\d)/)?.[0];
      if (code) return code;
    }
    await sleep(150);
  }
  return null;
}

const gotrue = async (route, body, token) => {
  const res = await fetch(`${AUTH}/auth/v1/${route}`, {
    method: body ? "POST" : "GET",
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};

/** As the app does it: straight to the account system, with the emailed code. */
async function appSignIn(email, label) {
  await sleep(1100); // the account system allows one email a second per address
  const before = await mailIds(email);
  await gotrue("otp", { email, create_user: true });
  const code = await newCode(email, before);
  check(`${label}: gets a 6-digit code`, Boolean(code));
  const { json } = await gotrue("verify", { type: "email", email, token: code });
  if (!json?.access_token) throw new Error(`Could not sign in (${label}).`);
  return json;
}

/** As the website does it: through our own routes, ending in cookies. */
async function webSignIn(email) {
  await sleep(1100);
  const before = await mailIds(email);
  const sent = await call("POST", "auth/email", { origin: SITE, body: { email } });
  const code = await newCode(email, before);
  const done = await call("POST", "auth/verify", { origin: SITE, body: { email, code } });
  check("website: signs in with an emailed code", sent.status === 200 && done.status === 200, `${show(sent)} / ${show(done)}`);
  return done.cookies.map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
}

const studio = { slug: "nuad-thai-spa", branch: "b0000000-0000-0000-0000-000000000001", service: "4286f5bf-a02c-415d-9dd3-2f02fa107a91" };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const bookingBody = (date, startTime) => ({
  providerSlug: studio.slug,
  branchId: studio.branch,
  serviceId: studio.service,
  date,
  startTime,
  customerName: "App Check",
  customerPhone: "9800000009",
  customerCountry: "NP",
  clientRequestId: randomUUID(),
});

/** Books the first free slot it finds in the next weeks. */
async function book(who) {
  let last;
  for (let i = 0; i < 12; i++) {
    const date = day(3 + Math.floor(Math.random() * 20));
    const time = `${String(10 + Math.floor(Math.random() * 9)).padStart(2, "0")}:00`;
    last = await call("POST", "booking/create", { ...who, body: bookingBody(date, time) });
    if (last.json?.ok || last.status !== 200) break;
  }
  return last;
}

const row = (number) =>
  bookx(`select status || '|' || date || '|' || to_char(start_time, 'HH24:MI') || '|' || coalesce(therapist_id::text, '') || '|' || service_price_snapshot
         from bookings where booking_number = ${quote(number)}`).split("|");

/** A new booking starts as Pending or Confirmed, whichever the studio uses. */
const booked = (number) => ["Pending", "Confirmed"].includes(row(number)[0]);

const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#4a7" } }).png().toBuffer();
const photo = () => {
  const form = new FormData();
  form.set("file", new Blob([png], { type: "image/png" }), "me.png");
  return form;
};

const WEBSITE_ONLY = ["account/profile/backfill", "auth/email", "auth/google", "auth/signout", "auth/verify", "otp/send", "otp/verify"];

/** The 15 routes, each with a request that would work, so a refusal is about who asks and nothing else. */
const requests = (bookingNumber = "none") => [
  ["GET", "auth/me"],
  ["PATCH", "account", { body: { firstName: "Changed" } }],
  ["DELETE", "account", { body: {} }],
  ["POST", "account/avatar", { form: true }],
  ["DELETE", "account/avatar"],
  ["POST", "account/email", { body: { email: `moved-${Date.now()}@sample.test` } }],
  ["POST", "account/email/verify", { body: { code: "123456" } }],
  ["GET", "account/export"],
  ["POST", "account/studio-history", { body: { providerSlug: studio.slug } }],
  ["GET", "saved"],
  ["POST", "saved", { body: { slug: studio.slug, saved: true } }],
  ["POST", "saved/merge", { body: { entries: [{ slug: studio.slug, savedAt: 1 }] } }],
  ["GET", "referral"],
  ["POST", "referral/claim", { body: { code: "ABC123" } }],
  ["POST", "events", { body: { event: "search_run", anonId: ANON, props: {} } }],
  ["POST", "booking/create", { body: bookingBody(day(9), "11:00") }],
  ["POST", "booking/cancel", { body: { providerSlug: studio.slug, bookingNumber, idempotencyKey: randomUUID() } }],
  ["POST", "booking/reschedule", { body: { studio: studio.slug, bookingNumber, action: "busy_times", branchId: studio.branch, startDate: day(1), endDate: day(2) } }],
];
const ANON = randomUUID();
const send = (method, route, spec = {}, who) => call(method, route, { ...who, body: spec.body, form: spec.form ? photo() : undefined });

const stamp = Date.now();
const email = `app-check-${stamp}@sample.test`;
const newEmail = `app-check-${stamp}-new@sample.test`;

/** ZAPP-11: the public reads. No sign-in. */
const READS = [
  `app/v1/home`,
  `app/v1/search?what=massage`,
  `app/v1/search?treatment=massage&branches=true`,
  `app/v1/studios/${studio.slug}`,
  `app/v1/studios/${studio.slug}/team?branch=${studio.branch}&service=${studio.service}`,
  `app/v1/studios/${studio.slug}/days?branch=${studio.branch}&service=${studio.service}`,
];

async function switchOff() {
  for (const route of READS) {
    const r = await call("GET", route);
    check(`switch off: GET ${route.split("?")[0]} refused`, r.status === 403 && r.json?.code === "APP_API_OFF", show(r));
  }
  const session = await appSignIn(email, "new customer");
  const token = session.access_token;
  for (const [method, route, spec] of requests()) {
    const r = await send(method, route, spec, { token });
    check(`switch off: ${method} ${route} refused`, r.status === 403 && r.json?.code === "APP_API_OFF", show(r));
  }
  for (const route of WEBSITE_ONLY) {
    const r = await call(route === "auth/google" ? "GET" : "POST", route, { token });
    check(`switch off: ${route} refused`, r.status === 403 && r.json?.code === "APP_API_OFF", show(r));
  }
  const cookie = await webSignIn(email);
  const who = { origin: SITE, cookie };
  const saved = await call("POST", "saved", { ...who, body: { slug: studio.slug, saved: true } });
  const list = await call("GET", "saved", who);
  check("switch off: website saves a studio", saved.status === 200 && list.json?.data?.some((s) => s.slug === studio.slug), show(list));
  const created = await book(who);
  check("switch off: website books", created.json?.ok === true && booked(created.json.booking.booking_number), show(created));
}

async function publicReads() {
  for (const route of READS) {
    const r = await call("GET", route);
    check(`GET ${route.split("?")[0]} answers without sign-in`, r.status === 200 && r.json?.ok === true, show(r));
  }
  for (const [route, status] of [
    ["app/v1/studios/no-such-studio", 404],
    [`app/v1/studios/no-such-studio/team?branch=${studio.branch}&service=${studio.service}`, 404],
    [`app/v1/studios/${studio.slug}/team?branch=${studio.branch}&service=${randomUUID()}`, 404],
    [`app/v1/studios/${studio.slug}/team?branch=${studio.branch}`, 400],
    ["app/v1/studios/Bad_Slug", 400],
    ["app/v1/search?openNow=yes", 400],
    ["app/v1/search?treatment=no-such-treatment", 400],
    ["app/v1/search?branches=yes", 400],
    [`app/v1/studios/no-such-studio/days?branch=${studio.branch}&service=${studio.service}`, 404],
    [`app/v1/studios/${studio.slug}/days?branch=${studio.branch}`, 400],
  ]) {
    const r = await call("GET", route);
    check(`GET ${route.replace(/=[0-9a-f-]{36}/g, "=…")} is ${status}`, r.status === status, show(r));
  }
}

/** ZAPP-15: what the screens need on top of those reads. */
async function screenData() {
  const get = async (route) => (await call("GET", route)).json.data;
  const about = `branch=${studio.branch}&service=${studio.service}`;
  const { days } = await get(`app/v1/studios/${studio.slug}/days?${about}`);
  check("days: from today, in order", days.length > 1 && days.every((d, i) => i === 0 || d.date > days[i - 1].date), JSON.stringify(days.slice(0, 3)));
  const open = days.slice(1).find((d) => !d.closed && !d.full);
  const times = await get(`app/v1/studios/${studio.slug}/times?${about}&date=${open.date}`);
  // A day the strip shows open may have no free time (it can fill, or be over for today).
  check("times: a day the strip calls open answers", Array.isArray(times.times), JSON.stringify(times));
  check("times: taken and free never overlap", Array.isArray(times.taken) && !times.taken.some((t) => times.times.includes(t)), JSON.stringify(times));

  const detail = await get(`app/v1/studios/${studio.slug}`);
  check("studio: how many services may be picked", detail.maxServices === 3, String(detail.maxServices));
  check("studio: every option says whether it is booked alone", detail.services.every((g) => g.options.every((o) => typeof o.bookedAlone === "boolean")));
  const lazimpat = detail.branches.find((b) => b.id === studio.branch);
  check("studio: Lazimpat's pin", lazimpat?.lat === 27.730428750138067 && lazimpat?.lng === 85.32523153069121, JSON.stringify(lazimpat));

  const home = await get("app/v1/home");
  const lalitpur = home.areas.find((a) => a.name === "Lalitpur");
  check("home: areas grouped by city, with counts", lalitpur?.city === "Lalitpur" && lalitpur.places === 2 && home.areas.every((a) => a.studios > 0), JSON.stringify(home.areas));
  check("home: treatments", home.treatments.some((t) => t.slug === "massage" && t.label === "Massage"), JSON.stringify(home.treatments));

  const results = await get("app/v1/search?treatment=massage&branches=true");
  const found = results.studios.find((s) => s.slug === studio.slug);
  check(
    "search by treatment: only that treatment, names without length",
    found?.services.length > 0 && found.services.every((s) => s.treatments.includes("massage") && s.title && !/\d+ ?min/i.test(s.title)),
    JSON.stringify(found?.services.slice(0, 3)),
  );
  // The same branch as the studio answer; only closing time is search's own, and hours and contacts are the studio's.
  const same = (b) => JSON.stringify(["id", "name", "address", "lat", "lng", "openNow", "serviceIds"].map((k) => b?.[k]));
  const onSearch = found?.branches.find((b) => b.id === studio.branch);
  check("search: the branch equals the studio answer's", same(onSearch) === same(lazimpat), `${same(onSearch)} / ${same(lazimpat)}`);
  check("search: closing time only when open", found?.branches.every((b) => (b.openNow ? /^\d\d:\d\d$/.test(b.closesAt) : b.closesAt === null)), JSON.stringify(found?.branches));
  const plain = await get("app/v1/search?what=massage");
  check("search: no branches unless asked", plain.studios.every((s) => !("branches" in s)));
  const shown = [...home.tiles, ...home.banners];
  check("home: tiles and banners", home.tiles.length > 0 && home.banners.some((b) => b.to.type === "invite"), JSON.stringify(home.tiles.map((t) => t.label)));
  for (const what of new Set(shown.filter((s) => s.to.type === "search").map((s) => s.to.what))) {
    const found = await get(`app/v1/search?what=${encodeURIComponent(what)}`);
    check(`home: the search "${what}" finds a studio`, found.studios.length > 0 || found.incomplete);
  }
  for (const image of new Set(shown.map((s) => s.image))) {
    const res = await fetch(`${SITE}${image}`);
    check(`home: picture ${image}`, res.status === 200, String(res.status));
  }
}

async function switchOn() {
  await publicReads();
  await screenData();
  // AC1: a good token works on all 15.
  let session = await appSignIn(email, "new customer");
  session = await appSignIn(email, "returning customer");
  const userId = session.user.id;
  const app = { token: session.access_token };
  const good = async (label, promise, test) => {
    const r = await promise;
    check(label, r.status < 300 && test(r), show(r));
    return r;
  };

  await good("auth/me", call("GET", "auth/me", app), (r) => r.json.data.email === email);
  await good("account PATCH", call("PATCH", "account", { ...app, body: { firstName: "App" } }), (r) => r.json.ok);
  await good("account/avatar POST", call("POST", "account/avatar", { ...app, form: photo() }), (r) => r.json.ok);
  await good("account/avatar DELETE", call("DELETE", "account/avatar", app), (r) => r.json.ok);
  await good("account/export", call("GET", "account/export", app), (r) => r.json.account.id === userId);
  await good("saved POST", call("POST", "saved", { ...app, body: { slug: studio.slug, saved: true } }), (r) => r.json.ok);
  await good("saved GET", call("GET", "saved", app), (r) => r.json.data.some((s) => s.slug === studio.slug));
  await good("saved/merge", call("POST", "saved/merge", { ...app, body: { entries: [{ slug: "sami-s-brow-and-lashes", savedAt: 1 }] } }), (r) => r.json.data.length === 2);
  const friend = await appSignIn(`app-check-${stamp}-friend@sample.test`, "friend");
  const code = (await good("referral GET", call("GET", "referral", { token: friend.access_token }), (r) => r.json.ok)).json.code;
  await good("referral/claim", call("POST", "referral/claim", { ...app, body: { code } }), (r) => r.json.ok);
  await good("events", call("POST", "events", { ...app, body: { event: "search_run", anonId: ANON, props: {} } }), () =>
    market(`select count(*) from events where anon_id = ${quote(ANON)} and user_id = ${quote(userId)}`) === "1",
  );

  const first = await book(app);
  const number = first.json?.booking?.booking_number;
  check("booking/create: in local bookX", Boolean(number) && booked(number), show(first));
  await good("account/studio-history", call("POST", "account/studio-history", { ...app, body: { providerSlug: studio.slug } }), (r) =>
    JSON.stringify(r.json.data).includes(number),
  );
  const cancel = await call("POST", "booking/cancel", { ...app, body: { providerSlug: studio.slug, bookingNumber: number, idempotencyKey: randomUUID() } });
  check("booking/cancel: cancelled in local bookX", cancel.json?.ok === true && row(number)[0] === "Cancelled", show(cancel));

  const second = await book(app);
  const moving = second.json?.booking?.booking_number;
  const [, date, start, therapist, price] = row(moving);
  // Earlier runs leave bookings behind, so try later days until one is free.
  let target;
  let move;
  const starts = ["12:00", "14:00", "16:00"].filter((t) => t !== start);
  for (let i = 0; i < 6 * starts.length; i++) {
    target = { date: day(24 + (i % 6)), start: starts[Math.floor(i / 6)] };
    move = await call("POST", "booking/reschedule", {
      ...app,
      body: {
        studio: studio.slug,
        bookingNumber: moving,
        action: "move",
        key: randomUUID(),
        newDate: target.date,
        newStart: target.start,
        professionalId: therapist || null,
        expectedPrice: Number(price),
        expectedStarts: [`${date}T${start}`],
      },
    });
    if (move.json?.code !== "TIME_GONE") break;
  }
  const moved = move.json?.moved ? row(move.json.moved.bookingNumber) : [];
  check("booking/reschedule: moved in local bookX", moved[1] === target.date && moved[2] === target.start, show(move));
  // Freed, or these days fill up after a few runs.
  if (move.json?.moved) bookx(`update bookings set status = 'Cancelled' where booking_number = ${quote(move.json.moved.bookingNumber)}`);

  // Email change: a code to each address, then the app must be handed the new session.
  const beforeOld = await mailIds(email);
  const beforeNew = await mailIds(newEmail);
  await good("account/email", call("POST", "account/email", { ...app, body: { email: newEmail } }), (r) => r.json.ok);
  const codes = [await newCode(email, beforeOld), await newCode(newEmail, beforeNew)];
  check("email change: a code reached both addresses", codes.every(Boolean));
  await good("account/email/verify: first code", call("POST", "account/email/verify", { ...app, body: { code: codes[0] } }), (r) => r.json.data.complete === false && !r.json.data.session);
  const done = await good("account/email/verify: second code", call("POST", "account/email/verify", { ...app, body: { code: codes[1] } }), (r) => r.json.data.complete && Boolean(r.json.data.session?.accessToken));
  const next = done.json.data.session;
  await good("email change: the returned access token works", call("GET", "auth/me", { token: next.accessToken }), (r) => r.json.data.email === newEmail);
  const oldToken = await call("GET", "auth/me", app);
  check("email change: the old token is dead", oldToken.status === 401, show(oldToken));
  const refreshed = await gotrue("token?grant_type=refresh_token", { refresh_token: next.refreshToken });
  check("email change: the returned refresh token works", refreshed.status === 200, String(refreshed.status));

  // Account delete, on the friend, who is not needed again.
  await good("account DELETE", call("DELETE", "account", { token: friend.access_token, body: {} }), () =>
    market(`select count(*) from auth.users where id = ${quote(friend.user.id)}`) === "0",
  );

  // AC3: the website-only routes.
  const token = refreshed.json.access_token;
  for (const route of WEBSITE_ONLY) {
    const r = await call(route === "auth/google" ? "GET" : "POST", route, { token });
    check(`website-only: ${route} refused`, r.status === 403 && r.json?.code === "NOT_FOR_APP", show(r));
  }

  // AC2: refusals, on all 15.
  const cookie = await webSignIn(newEmail);
  const withCookie = await call("GET", "auth/me", { origin: SITE, cookie });
  check("control: the website cookie on its own works", withCookie.json?.data?.email === newEmail, show(withCookie));

  const [head, payload] = token.split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url"));
  const sign = (exp) => {
    const data = [{ alg: "HS256", typ: "JWT" }, { ...claims, exp }].map((p) => Buffer.from(JSON.stringify(p)).toString("base64url")).join(".");
    return `${data}.${createHmac("sha256", status.JWT_SECRET).update(data).digest("base64url")}`;
  };
  const control = await call("GET", "auth/me", { token: sign(Math.floor(Date.now() / 1000) + 600) });
  check("control: a token signed this way works while in date", control.status === 200, show(control));
  const tampered = `${head}.${Buffer.from(JSON.stringify({ ...claims, sub: randomUUID() })).toString("base64url")}.${token.split(".")[2]}`;

  const open = await book({ origin: SITE, cookie });
  const openNumber = open.json?.booking?.booking_number;
  const fingerprint = () =>
    [
      market(`select coalesce(first_name,'') || coalesce(avatar_uploaded,'') from profiles where id = ${quote(userId)}`),
      market(`select string_agg(provider_slug, ',' order by provider_slug) from saved_studios where user_id = ${quote(userId)}`),
      market(`select count(*) from events where anon_id = ${quote(ANON)}`),
      market(`select email || coalesce(email_change,'') from auth.users where id = ${quote(userId)}`),
      bookx(`select string_agg(booking_number || status || date || start_time, ',' order by booking_number) from bookings where lower(customer_email) in (${quote(email)}, ${quote(newEmail)})`),
    ].join(" | ");
  const before = fingerprint();

  const refusals = {
    "no token": {},
    "tampered token": { token: tampered },
    "expired token": { token: sign(Math.floor(Date.now() / 1000) - 600) },
    "non-Bearer header": { authorization: `Basic ${Buffer.from("a:b").toString("base64")}` },
    "foreign Origin": { token, origin: "https://elsewhere.example" },
    "bad token with a valid website cookie": { token: tampered, cookie, origin: SITE },
  };
  for (const [label, who] of Object.entries(refusals)) {
    const wrong = [];
    for (const [method, route, spec] of requests(openNumber)) {
      const r = await send(method, route, spec, who);
      // With no token at all it is a website request: auth/me answers "nobody" and the activity sink stays silent.
      const quiet = label === "no token" && ((route === "auth/me" && r.status === 200 && r.json.data === null) || (route === "events" && r.status === 204));
      if (!(quiet || r.status === 401 || r.status === 403)) wrong.push(`${method} ${route} ${show(r)}`);
    }
    check(`refused on all 15: ${label}`, wrong.length === 0, wrong.join("; "));
  }
  check("refused calls wrote nothing", fingerprint() === before, `${before}  ->  ${fingerprint()}`);
}

// ---- ZAPP-14: the app's reschedule times and first sign-in ----

const daysPath = (number) => `app/v1/bookings/${number}/days?studio=${studio.slug}`;
const timesPath = (number, date, staff) => `app/v1/bookings/${number}/times?studio=${studio.slug}&date=${date}${staff ? `&staff=${staff}` : ""}`;

async function zapp14Off() {
  const { access_token: token } = await appSignIn(`a-off-${stamp}@sample.test`, "ZAPP-14 customer");
  for (const [method, route] of [["POST", "app/v1/session"], ["GET", timesPath("none", day(3))], ["GET", daysPath("none")]]) {
    for (const [label, who] of [["with a token", { token }], ["without one", { origin: SITE }]]) {
      const r = await call(method, route, who);
      check(`switch off: ${method} ${route.split("?")[0]} refused ${label}`, r.status === 403 && r.json?.code === "APP_API_OFF", show(r));
    }
  }
}

async function zapp14On() {
  for (const [method, route] of [["POST", "app/v1/session"], ["GET", timesPath("none", day(3))], ["GET", daysPath("none")]]) {
    const r = await call(method, route, { origin: SITE });
    check(`no token: ${method} ${route.split("?")[0]} is 401`, r.status === 401, show(r));
  }

  // AC5: the app signs in with the account system only, so there is no profile until `session`.
  const mine = await appSignIn(`a-${stamp}@sample.test`, "customer a");
  const app = { token: mine.access_token };
  const rows = () => market(`select count(*) from profiles where id = ${quote(mine.user.id)}`);
  check("first sign-in: no profile row yet", rows() === "0", rows());
  const first = await call("POST", "app/v1/session", app);
  const me = await call("GET", "auth/me", app);
  check("session: makes one profile row", first.status === 200 && rows() === "1", `${show(first)} rows ${rows()}`);
  check("session: answers the same user as auth/me", JSON.stringify(first.json) === JSON.stringify(me.json), `${show(first)} / ${show(me)}`);
  await call("PATCH", "account", { ...app, body: { firstName: "Edited", lastName: "Name" } });
  const again = await call("POST", "app/v1/session", app);
  check("session again: no new row, edited names kept", rows() === "1" && again.json?.data?.firstName === "Edited" && again.json?.data?.lastName === "Name", show(again));

  const made = await book(app);
  const number = made.json?.booking?.booking_number;
  if (!number) throw new Error(`Could not book: ${show(made)}`);
  const free = await call("GET", timesPath(number, row(number)[1]), app);
  check("times: the booking's own time is offered", free.json?.data?.times?.includes(row(number)[2]), `${row(number)[2]} ${show(free)}`);
  const strip = await call("GET", daysPath(number), app);
  check("days for a move: the booking's own day is open", strip.json?.data?.days?.find((d) => d.date === row(number)[1])?.full === false, show(strip));
  const bad = await call("GET", timesPath(number, "2000-01-01"), app);
  check("times: a past date is refused", bad.status === 400, show(bad));

  // AC2
  const other = await appSignIn(`b-${stamp}@sample.test`, "customer b");
  const theirs = await call("GET", timesPath(number, row(number)[1]), { token: other.access_token });
  check("another customer: not found and nothing else", JSON.stringify(theirs.json) === JSON.stringify({ ok: false, code: "BOOKING_NOT_FOUND" }), show(theirs));

  const theirStrip = await call("GET", daysPath(number), { token: other.access_token });
  check("another customer: no date strip either", JSON.stringify(theirStrip.json) === JSON.stringify({ ok: false, code: "BOOKING_NOT_FOUND" }), show(theirStrip));

  // AC3: two hours from now on the studio's clock is inside Nuad's 12-hour notice.
  const soon = await book(app);
  const late = soon.json?.booking?.booking_number;
  bookx(`update bookings set date = ((now() + interval '2 hours') at time zone 'Asia/Kathmandu')::date,
           start_time = date_trunc('minute', ((now() + interval '2 hours') at time zone 'Asia/Kathmandu')::time),
           end_time = date_trunc('minute', ((now() + interval '2 hours') at time zone 'Asia/Kathmandu')::time) + interval '1 hour'
         where booking_number = ${quote(late)}`);
  try {
    const tooLate = await call("GET", timesPath(late, day(3)), app);
    check("inside the notice period: TOO_LATE", tooLate.json?.code === "TOO_LATE", show(tooLate));
  } finally {
    // A booking left two hours from now would fill the room for the next run.
    bookx(`update bookings set status = 'Cancelled' where booking_number = ${quote(late)}`);
  }
  await call("POST", "booking/cancel", { ...app, body: { providerSlug: studio.slug, bookingNumber: number, idempotencyKey: randomUUID() } });
  const gone = await call("GET", timesPath(number, day(3)), app);
  check("cancelled booking: the website page's code, NOT_UPCOMING", row(number)[0] === "Cancelled" && gone.json?.code === "NOT_UPCOMING", show(gone));

  // One allowance of 120 reads a minute, shared by the website's reschedule reads and the app's times and date strip.
  const spender = { token: other.access_token };
  const read = { studio: studio.slug, bookingNumber: "none", action: "busy_times", branchId: studio.branch, startDate: day(1), endDate: day(2) };
  const statuses = [];
  for (let i = 0; i < 118; i++) statuses.push((await call("POST", "booking/reschedule", { ...spender, body: read })).status);
  // customer b has already made one times read and one days read above, so this is read 121.
  const over = await call("GET", timesPath("none", day(3)), spender);
  check("read limit covers the times route", !statuses.includes(429) && over.status === 429, show(over));
}

await (off ? switchOff() : switchOn());
await (off ? zapp14Off() : zapp14On());
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
