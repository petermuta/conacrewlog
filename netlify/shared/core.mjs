// Conacrew server core: one office book, shared by every phone.
// - Phones send only what changed; the server merges record by record (newest edit wins per record).
// - Sign-in is checked here (PIN, approved phone, lock after 5 wrong PINs), and every request needs a signed token.
// - Photos, voice notes and files are moved out of the book into their own storage, so the book stays small.
// Storage is passed in (Netlify Blobs in production, memory in tests).
import crypto from "node:crypto";
import webpush from "web-push";
import "../../daylog.js"; // the daily log rules, shared with the phones
import { FRESH_ID, COPY_KEY, freshFleet } from "./clean-2027.mjs";

const DayLog = globalThis.DayLog;

export const SESSION_HOURS = 24;
const MAIN_ADMIN_DAYS = 30;
const MAX_TRIES = 5;
const MEDIA_MIN = 1500; // data URLs longer than this go to media storage
const TOMBSTONE_DAYS = 180;
const LOCAL_ONLY = new Set(["updatedAt", "mediaTrimmedAt", "_meta"]);
const SERVER_ONLY = new Set(["loginLog"]); // phones can't write these
const MAIN_ADMIN_ONLY = new Set(["users", "trustedDevices", "payInfo", "taxInfo"]); // only the main admin can change logins
const ADMIN_ONLY = new Set(["bookings", "parts", "payables"]); // client booking requests: admin and Admin II only

export const isMainAdmin = (u) => !!u && u.role === "admin" && !u.assistant;
export function phoneKey(v) {
  let p = String(v || "").replace(/\D/g, "");
  if (p.startsWith("256")) p = p.slice(3);
  if (p.length === 9) p = "0" + p;
  return p;
}
export const pinHash = (userId, pin) => crypto.createHash("sha256").update(String(userId) + ":" + String(pin)).digest("hex");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const isRecList = (v) => Array.isArray(v) && v.every((x) => x && typeof x === "object" && !Array.isArray(x) && (typeof x.id === "string" || typeof x.id === "number"));
const now = () => Date.now();

// ---------- storage helpers ----------
export async function loadBook(kv) {
  const got = await kv.get("book");
  if (!got) return { book: null, etag: null };
  return { book: JSON.parse(got.text), etag: got.etag };
}
// read-modify-write with a retry if another phone saved at the same moment
export async function updateBook(kv, fn) {
  for (let i = 0; i < 6; i++) {
    const { book, etag } = await loadBook(kv);
    const res = await fn(book);
    if (res.write === false) return res;
    const ok = await kv.set("book", JSON.stringify(res.book), etag ? { etag } : { onlyIfNew: true });
    if (ok) return res;
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
  }
  throw Object.assign(new Error("The office book is busy, try again"), { status: 503 });
}
async function secretOf(kv) {
  if (process.env.CONACREW_SECRET) return process.env.CONACREW_SECRET;
  const got = await kv.get("secret");
  if (got && got.text) return got.text;
  const s = crypto.randomBytes(32).toString("hex");
  await kv.set("secret", s, { onlyIfNew: true });
  const again = await kv.get("secret");
  return again ? again.text : s;
}

// ---------- tokens ----------
const b64 = (s) => Buffer.from(s).toString("base64url");
async function makeToken(kv, user, dev) {
  const hours = isMainAdmin(user) ? MAIN_ADMIN_DAYS * 24 : SESSION_HOURS;
  const body = b64(JSON.stringify({ u: user.id, r: user.role, d: dev || "", e: now() + hours * 3600e3 }));
  const sig = crypto.createHmac("sha256", await secretOf(kv)).update(body).digest("base64url");
  return body + "." + sig;
}
const deviceOk = (book, user, dev) => (user.devices || []).some((d) => d.id === dev) || (book.trustedDevices || []).some((d) => d.id === dev);
export async function readToken(kv, book, token) {
  if (!token || !book) return null;
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return null;
  const want = crypto.createHmac("sha256", await secretOf(kv)).update(body).digest("base64url");
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  let t;
  try { t = JSON.parse(Buffer.from(body, "base64url").toString()); } catch (e) { return null; }
  if (!t.e || t.e < now()) return null;
  const user = (book.users || []).find((u) => u.id === t.u);
  if (!user || user.active === false || user.role !== t.r) return null;
  if (!isMainAdmin(user)) {
    if (user.lockedAt) return null;
    if (!deviceOk(book, user, t.d)) return null; // phone removed by the admin
  }
  return { user, dev: t.d };
}

// ---------- media: big data URLs move out of the book ----------
async function liftMedia(kv, value, depth = 0) {
  if (depth > 6 || value == null) return value;
  if (typeof value === "string") {
    if (value.length < MEDIA_MIN || !value.startsWith("data:")) return value;
    const m = value.match(/^data:([^;,]*)(;[^,]*)?,/);
    if (!m) return value;
    const key = sha(value).slice(0, 40);
    if (!(await kv.has("m/" + key))) await kv.set("m/" + key, value, {});
    return "/.netlify/functions/media?k=" + key + "&t=" + encodeURIComponent(m[1] || "application/octet-stream");
  }
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = await liftMedia(kv, value[i], depth + 1); return value; }
  if (typeof value === "object") { for (const k of Object.keys(value)) value[k] = await liftMedia(kv, value[k], depth + 1); return value; }
  return value;
}
async function readMedia(kv, key) {
  if (!/^[0-9a-f]{40}$/.test(String(key || ""))) return null;
  const got = await kv.get("m/" + key);
  if (!got) return null;
  const comma = got.text.indexOf(",");
  if (!got.text.startsWith("data:") || comma < 0) return null;
  const head = got.text.slice(5, comma).split(";");
  const type = head.filter((x) => x !== "base64").join(";") || "application/octet-stream";
  const data = got.text.slice(comma + 1);
  const bytes = head.includes("base64") ? Buffer.from(data, "base64") : Buffer.from(decodeURIComponent(data));
  return { type, bytes };
}

// ---------- the book ----------
export function meta(book) {
  if (!book._meta) book._meta = { seq: 0, top: {}, del: {} };
  if (!book._meta.top) book._meta.top = {};
  if (!book._meta.del) book._meta.del = {};
  return book._meta;
}
const bump = (book) => ++meta(book).seq;
// one-time clean start (Oct 22, 2026): all activity and money cleared; logins, phones, trucks, drivers, blocks and settings stay
const CLEAN_ID = "clean-2026-10-22";
const CLEAN_WIPE = ["jobs", "jobsTrash", "fuelLogs", "fleetTasks", "inspections", "issues", "services", "disbursements", "moneyRequests", "cash", "payStubs", "notifications", "receivables", "docs", "bookings", "caneBuys", "caneSales", "caneExpenses", "farmWorks", "fruitSales", "harvests", "fieldLogs", "farmInputs", "contractors", "sellers", "mills"];
function cleanStart(book) {
  const m = meta(book); m.mig = m.mig || {};
  if (m.mig[CLEAN_ID]) return null;
  const s = bump(book), counts = {};
  for (const coll of CLEAN_WIPE) {
    const list = Array.isArray(book[coll]) ? book[coll] : [];
    counts[coll] = list.length;
    m.del[coll] = m.del[coll] || {};
    list.forEach((r) => { if (r && r.id != null) m.del[coll][r.id] = { at: now(), s }; });
    book[coll] = [];
    if (m.top[coll]) m.top[coll] = { u: now(), s };
  }
  if (Array.isArray(book.cargoTypes)) { book.cargoTypes = []; m.top.cargoTypes = { u: now(), s }; }
  const touch = (r) => { r._u = now(); r._s = s; };
  (book.trucks || []).forEach((t) => { t.status = "idle"; delete t.fuelCheckedAt; touch(t); });
  (book.drivers || []).forEach((d) => { d.advanceUgx = 0; touch(d); });
  (book.users || []).forEach((u) => { u.pendingDevices = []; u.failCount = 0; delete u.lockedAt; touch(u); });
  book.loginLog = []; m.top.loginLog = { u: now(), s };
  m.mig[CLEAN_ID] = new Date().toISOString();
  return counts;
}
// one-time fixes to office data, run once on the server
function migrateBook(book) {
  const m = meta(book); m.mig = m.mig || {};
  let changed = false;
  if (!m.mig.trucks8x4 && Array.isArray(book.trucks)) {
    const drivers = book.drivers || [];
    book.trucks.forEach((t) => {
      const d = drivers.find((x) => x.id === t.assignedDriverId) || drivers.find((x) => x.assignedTruckId === t.id);
      const hp = d && /paul/i.test(d.name || "") ? 420 : d && /meddy/i.test(d.name || "") ? 370 : t.hp || 370;
      t.model = "Sinotruk HOWO 8×4"; t.hp = hp;
      t._u = now(); t._s = bump(book); changed = true;
    });
    m.mig.trucks8x4 = true;
  }
  return changed;
}

// Turn a whole phone book into a server book (first upload from the main admin)
async function fromWholeBook(kv, whole) {
  const book = { _meta: { seq: 0, top: {}, del: {} } };
  const s = bump(book);
  for (const [k, v] of Object.entries(whole || {})) {
    if (LOCAL_ONLY.has(k) || k === "_meta") continue;
    if (isRecList(v)) {
      book[k] = [];
      for (const r of v) { const rec = await liftMedia(kv, JSON.parse(JSON.stringify(r))); rec._u = rec._u || 0; rec._s = s; book[k].push(rec); }
    } else {
      book[k] = await liftMedia(kv, JSON.parse(JSON.stringify(v)));
      book._meta.top[k] = { u: 0, s };
    }
  }
  return book;
}

function mayWrite(user, coll, rec, prev) {
  if (SERVER_ONLY.has(coll)) return false;
  if (ADMIN_ONLY.has(coll) && user.role !== "admin") return false;
  if (MAIN_ADMIN_ONLY.has(coll) && !isMainAdmin(user)) {
    // Admin II can add a new driver (its login has no PIN until the main admin sets one)
    if (coll === "users" && user.role === "admin" && !prev && rec && rec.role === "driver") return true;
    return false;
  }
  return true;
}
const MEDIA_KEYS = ["photos", "voice", "clip", "photo", "file", "licensePhoto"];

// Apply one phone's changes. Returns the list of records the phone sent that were refused (it gets the office copy back).
async function applyChanges(kv, book, user, ch) {
  const m = meta(book);
  const s = bump(book);
  const refused = {};
  const refuse = (c, id) => { (refused[c] = refused[c] || []).push(id); };
  for (const [coll, recs] of Object.entries(ch.set || {})) {
    if (LOCAL_ONLY.has(coll) || !Array.isArray(recs)) continue;
    if (!Array.isArray(book[coll]) || !isRecList(book[coll])) book[coll] = [];
    const list = book[coll];
    const dels = m.del[coll] || {};
    for (const raw of recs) {
      if (!raw || raw.id == null) continue;
      const i = list.findIndex((x) => x.id === raw.id);
      const prev = i >= 0 ? list[i] : null;
      if (!mayWrite(user, coll, raw, prev)) { if (prev) refuse(coll, raw.id); continue; }
      const u = Math.min(Number(raw._u) || 0, now() + 60e3); // no edits from the future
      if (dels[raw.id] && dels[raw.id].at >= u) continue; // deleted after this edit
      if (prev && (Number(prev._u) || 0) > u) { refuse(coll, raw.id); continue; } // office copy is newer
      const rec = await liftMedia(kv, JSON.parse(JSON.stringify(raw)));
      // a phone that freed space by dropping old photos must not wipe them here
      if (prev && rec.mediaRemoved) MEDIA_KEYS.forEach((k) => { if (prev[k] && !rec[k]) rec[k] = prev[k]; });
      if (prev && rec.reply && prev.reply && rec.reply.mediaRemoved) MEDIA_KEYS.forEach((k) => { if (prev.reply[k] && !rec.reply[k]) rec.reply[k] = prev.reply[k]; });
      rec._u = u; rec._s = s;
      if (i >= 0) list[i] = rec; else list.unshift(rec);
      if (dels[raw.id]) delete dels[raw.id];
    }
  }
  for (const [coll, ids] of Object.entries(ch.del || {})) {
    if (!Array.isArray(ids) || !Array.isArray(book[coll])) continue;
    for (const id of ids) {
      const prev = book[coll].find((x) => x.id === id);
      if (!mayWrite(user, coll, null, prev || {})) { if (prev) refuse(coll, id); continue; }
      book[coll] = book[coll].filter((x) => x.id !== id);
      (m.del[coll] = m.del[coll] || {})[id] = { at: Math.max(now(), Number((ch.delU || {})[coll + ":" + id]) || 0), s };
    }
  }
  for (const [k, v] of Object.entries(ch.top || {})) {
    if (LOCAL_ONLY.has(k) || SERVER_ONLY.has(k)) continue;
    if (MAIN_ADMIN_ONLY.has(k) && !isMainAdmin(user)) continue;
    const u = Math.min(Number((ch.topU || {})[k]) || 0, now() + 60e3);
    if (m.top[k] && m.top[k].u > u) { refuse("_top", k); continue; }
    book[k] = await liftMedia(kv, JSON.parse(JSON.stringify(v)));
    m.top[k] = { u, s };
  }
  // forget very old deletions
  const cut = now() - TOMBSTONE_DAYS * 864e5;
  for (const c of Object.keys(m.del)) for (const id of Object.keys(m.del[c])) if (m.del[c][id].at < cut) delete m.del[c][id];
  return refused;
}

// What one person is allowed to receive
function viewRecord(viewer, coll, rec) {
  if (coll === "users" && !isMainAdmin(viewer)) {
    const { pin, ...rest } = rec;
    return { ...rest, pinHash: pin ? pinHash(rec.id, pin) : "" };
  }
  return rec;
}
function viewTop(viewer, k, v) {
  if (k === "loginLog" && !isMainAdmin(viewer)) return [];
  return v;
}
// Records changed after `since` (or everything when since is 0 / unknown)
function delta(book, viewer, since, refused) {
  const m = meta(book);
  const full = !since || since > m.seq;
  const out = { seq: m.seq, now: now(), full, set: {}, del: {}, top: {} };
  for (const [k, v] of Object.entries(book)) {
    if (k === "_meta") continue;
    if (isRecList(v) && !(m.top[k])) {
      const want = refused && refused[k] ? new Set(refused[k]) : null;
      if (ADMIN_ONLY.has(k) && viewer.role !== "admin") continue;
      const recs = v.filter((r) => full || r._s > since || (want && want.has(r.id))).map((r) => viewRecord(viewer, k, r));
      if (recs.length || full) out.set[k] = recs;
    } else {
      const t = m.top[k] || { s: 0 };
      if (full || t.s > since || (refused && (refused._top || []).includes(k))) { out.top[k] = viewTop(viewer, k, v); out.topU = out.topU || {}; out.topU[k] = t.u || 0; }
    }
  }
  if (!full) for (const [c, ids] of Object.entries(m.del)) {
    const gone = Object.keys(ids).filter((id) => ids[id].s > since);
    if (gone.length) out.del[c] = gone;
  }
  return out;
}

function logSignIn(book, user, result, extra) {
  if (!Array.isArray(book.loginLog)) book.loginLog = [];
  book.loginLog.unshift({ at: new Date().toISOString(), userId: user ? user.id : "", name: user ? user.name : (extra && extra.phone) || "", result, ...(extra || {}) });
  if (book.loginLog.length > 300) book.loginLog.length = 300;
  const m = meta(book);
  m.top.loginLog = { u: now(), s: m.seq };
}
const userTouched = (book, user) => { user._u = now(); user._s = meta(book).seq; };

// ---------- sign-in guard: wrong tries are counted per device, per connection and per login ----------
const GUARD_WINDOW = 2 * 3600e3; // 2 hours
const DEVICE_TRIES = 3;           // wrong tries on one device before it is blocked for 2 hours
const IP_TRIES = 10;              // wrong tries from one internet connection
const LOGIN_TRIES = 10;           // wrong tries on one login from devices it has never signed in on
const QUIET = "Phone or PIN is wrong.";
const BLOCKED = "Sign-in isn't available right now. Try again later.";
async function loadGuard(kv) { const g = await kv.get("guard"); try { return g ? JSON.parse(g.text) : {}; } catch (e) { return {}; } }
async function saveGuard(kv, g) {
  const t = now();
  for (const k of ["d", "i", "p"]) for (const [id, v] of Object.entries(g[k] || {})) if ((v.until || 0) < t && t - (v.t0 || 0) > GUARD_WINDOW) delete g[k][id];
  await kv.set("guard", JSON.stringify(g), {});
}
const isBlocked = (g, k, id) => !!(id && g[k] && g[k][id] && (g[k][id].until || 0) > now());
function strike(g, k, id, limit) {
  if (!id) return;
  g[k] = g[k] || {};
  const t = now();
  let v = g[k][id];
  if (!v || t - v.t0 > GUARD_WINDOW) v = g[k][id] = { n: 0, t0: t };
  v.n++; v.last = t;
  if (v.n >= limit) v.until = t + GUARD_WINDOW;
}

// ---------- the request handler (method, headers, body) -> { status, body } ----------
// where a sign-in came from: the network's city, plus the phone's own GPS when the person shares it
function placeOf(geo, ip, gps) {
  const out = {};
  if (geo) { const text = [geo.city, geo.region, geo.country].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", "); if (text) out.place = text.slice(0, 120); if (geo.lat && geo.lng) out.placeLat = geo.lat, out.placeLng = geo.lng; }
  if (ip) out.ip = String(ip).slice(0, 60);
  if (gps && isFinite(gps.lat) && isFinite(gps.lng) && Math.abs(gps.lat) <= 90 && Math.abs(gps.lng) <= 180) out.gps = { lat: Math.round(gps.lat * 1e5) / 1e5, lng: Math.round(gps.lng * 1e5) / 1e5, acc: Math.round(Number(gps.acc) || 0), at: new Date().toISOString() };
  return out;
}
// ---- web push: notifications on phones even when the app is closed ----
// The server makes its own key pair once and keeps it in storage.
async function vapidKeys(kv) {
  const got = await kv.get("push/vapid");
  if (got) return JSON.parse(got.text);
  const k = webpush.generateVAPIDKeys();
  await kv.set("push/vapid", JSON.stringify(k), { onlyIfNew: true });
  const again = await kv.get("push/vapid");
  return again ? JSON.parse(again.text) : k;
}
async function loadJson(kv, key, empty) { const g = await kv.get(key); try { return g ? JSON.parse(g.text) : empty; } catch (e) { return empty; } }
// what is waiting on this person right now (same idea as the app's ring)
function waitingFor(book, user) {
  const out = [];
  const add = (key, title, body, url) => out.push({ key, title, body, url });
  const name = (b) => (b.client || {}).company || (b.client || {}).name || b.ref;
  const task = (t) => t.title || (t.kind ? t.kind.charAt(0).toUpperCase() + t.kind.slice(1) : "Task");
  if (user.role === "admin") {
    (book.bookings || []).filter((b) => !b.trashed && ["new", "seen", "payment_check", "accepted"].includes(b.status)).forEach((b) => add("bk:" + b.id + ":" + (b.status === "seen" ? "new" : b.status), b.status === "payment_check" ? "Payment to check" : b.status === "accepted" ? "Booking confirmed" : "New booking", name(b) + " · " + (b.cargo || ""), "#trucks-book"));
    (book.moneyRequests || []).filter((r) => r.status === "open" || r.status === "partial").forEach((r) => add("rq:" + r.id, "Money request", (r.byName || r.by || "") + (r.amountUgx ? " · UGX " + Number(r.amountUgx).toLocaleString("en-UG") : ""), "#money-spend"));
    (book.fleetTasks || []).filter((t) => t.status === "done").forEach((t) => add("tk:" + t.id + ":" + (t.doneAt || ""), "Task reply", task(t), "#trucks-work"));
    (book.issues || []).filter((i) => i.status === "open").forEach((i) => add("is:" + i.id, "Driver issue", i.title || "", "#trucks-issues"));
    (book.dayLogs || []).filter((x) => x.kind === "stop" && !x.closedAt).forEach((x) => add("dl:" + x.id, "Truck stopped", (x.plate || "") + " · " + (x.reason || "") + " · " + (x.driverName || ""), "#trucks-daily"));
    (book.dayLogs || []).filter((x) => x.kind === "fault" && !x.closedAt).forEach((x) => { const u = (x.updates || []).filter((v) => !v.office), l = u[u.length - 1]; add("fa:" + x.id + ":" + u.length, l ? "Repair update" : "Mechanical problem", (x.plate || "") + " · " + x.part + (l ? " · " + l.status + (l.note ? " · " + l.note : "") : x.drive === "no" ? " · cannot drive" : ""), "#trucks-daily"); });
    (book.dayLogs || []).filter((x) => x.alert && !x.alertOk).forEach((x) => add("al:" + x.id, "Check this", (x.plate || "") + " · " + x.alert, "#trucks-daily"));
    if (isMainAdmin(user)) (book.users || []).forEach((u) => (u.pendingDevices || []).forEach((p) => add("ph:" + p.id, "New phone", u.name + " wants to sign in", "#team")));
    (book.docs || []).filter((x) => x.byRole && x.byRole !== "admin" && !x.seenAt).forEach((x) => add("dc:" + x.id, "New document", (x.by || "") + " · " + (x.title || ""), "#home"));
  } else if (user.role === "driver") {
    const my = user.driverId;
    (book.fleetTasks || []).filter((t) => t.driverId === my && t.status === "open").forEach((t) => add("tk:" + t.id + ":" + (t.sentBack || ""), t.sentBack ? "Task sent back" : "New task", task(t), "#drive-tasks"));
    (book.jobs || []).filter((j) => j.driverId === my && j.fromOffice && j.status === "booked" && !j.paid).forEach((j) => add("ld:" + j.id, "New load", (j.code || "") + " · " + (j.cargo || "") + " · " + (j.origin || "") + " → " + (j.destination || ""), "#drive-jobs"));
    (book.notifications || []).filter((n) => n.toDriverId === my && n.status === "unread" && !n.taskId).forEach((n) => add("nt:" + n.id, n.title || "From the office", n.text || n.body || "", "#drive"));
    (book.disbursements || []).filter((f) => f.toDriverId === my && f.status === "sent").forEach((f) => add("fl:" + f.id, "Money sent", "UGX " + Number(f.amountUgx || 0).toLocaleString("en-UG"), "#drive-money"));
  } else {
    (book.disbursements || []).filter((f) => f.toUserId === user.id && f.status === "sent").forEach((f) => add("fl:" + f.id, "Money sent", "UGX " + Number(f.amountUgx || 0).toLocaleString("en-UG"), user.role === "cane_manager" ? "#cane-spend" : "#passion-spend"));
  }
  return out;
}
// after a change: tell everyone with notifications on about anything new for them (not the person who made the change)
export async function pushNews(kv, book, actorId, sender) {
  try {
    const subs = await loadJson(kv, "push/subs", {});
    const ids = Object.keys(subs).filter((id) => (subs[id] || []).length);
    if (!ids.length || !book) return 0;
    const seen = await loadJson(kv, "push/seen", {});
    const keys = await vapidKeys(kv);
    const send = sender || ((sub, payload) => webpush.sendNotification(sub, payload, { vapidDetails: { subject: "mailto:noreply@conacrewlogs.com", publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 3600 * 12, urgency: "high" }));
    let sent = 0, subsChanged = false;
    for (const id of ids) {
      const user = (book.users || []).find((u) => u.id === id && u.active !== false);
      if (!user) continue;
      const now = waitingFor(book, user);
      const before = seen[id];
      seen[id] = now.map((x) => x.key).slice(0, 400);
      if (!before || id === actorId) continue;
      const fresh = now.filter((x) => !before.includes(x.key));
      if (!fresh.length) continue;
      const first = fresh[0];
      const payload = JSON.stringify({ title: first.title + (fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ""), body: first.body, url: fresh.length > 1 && user.role === "admin" ? "#home" : first.url, tag: "conacrew-" + id });
      for (const sub of subs[id].slice()) {
        try { await send(sub, payload); sent++; }
        catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) { subs[id] = subs[id].filter((s) => s.endpoint !== sub.endpoint); subsChanged = true; } }
      }
    }
    await kv.set("push/seen", JSON.stringify(seen), {});
    if (subsChanged) await kv.set("push/subs", JSON.stringify(subs), {});
    return sent;
  } catch (e) { return 0; }
}

// ---- backups: a copy of the whole office book every night ----
// daily copies are kept 30 days, one copy per month is kept for a year
export async function runBackup(kv, why) {
  const got = await kv.get("book");
  if (!got) return { ok: false, error: "No office data yet" };
  const d = new Date(), day = d.toISOString().slice(0, 10), month = day.slice(0, 7);
  await kv.set("backup/daily/" + day, got.text, {});
  if (!(await kv.has("backup/month/" + month))) await kv.set("backup/month/" + month, got.text, {});
  const plan = await kv.get("plan"); // the 2027 booklet
  if (plan) { await kv.set("backup/plan/" + day, plan.text, {}); if (kv.list && kv.del) { const old = (await kv.list("backup/plan/")).sort(); for (const k of old.slice(0, Math.max(0, old.length - 30))) await kv.del(k); } }
  const info = { at: d.toISOString(), why: why || "nightly", bytes: got.text.length };
  await kv.set("backup/last", JSON.stringify(info), {});
  if (kv.list && kv.del) {
    const daily = (await kv.list("backup/daily/")).sort();
    for (const k of daily.slice(0, Math.max(0, daily.length - 30))) await kv.del(k);
    const months = (await kv.list("backup/month/")).sort();
    for (const k of months.slice(0, Math.max(0, months.length - 12))) await kv.del(k);
  }
  return { ok: true, ...info };
}
// a copy for the main admin to keep: PINs are left out
function exportCopy(book) {
  const copy = JSON.parse(JSON.stringify(book));
  (copy.users || []).forEach((u) => { delete u.pin; });
  delete copy._meta;
  return copy;
}
export async function handleSync(kv, { method, token, body, ip, geo }) {
  if (method === "GET") {
    const { book } = await loadBook(kv);
    return { status: 200, body: { exists: !!book, server: 2 } };
  }
  if (method !== "POST") return { status: 405, body: { error: "method" } };
  const op = body && body.op;

  if (op === "login") {
    const p = phoneKey(body.phone);
    const pin = String(body.pin || "").trim();
    const dev = String(body.deviceId || "").slice(0, 60);
    const label = String(body.label || "Phone").slice(0, 60);
    const where = String(ip || "").slice(0, 60);
    const from = placeOf(geo, where, body.gps);
    if (!p) return { status: 400, body: { error: "Enter your phone number." } };
    const guard = await loadGuard(kv);
    // the main admin's login is left out of the blocks (his choice)
    const pre = (await loadBook(kv)).book;
    const mainLogin = !!pre && (pre.users || []).some((u) => isMainAdmin(u) && phoneKey(u.phone) === p);
    if (!mainLogin && (isBlocked(guard, "d", dev) || isBlocked(guard, "i", where))) {
      await updateBook(kv, async (book) => { if (!book) return { write: false }; bump(book); logSignIn(book, null, "blocked_device", { phone: p, device: label, deviceId: dev, ...from }); return { book }; });
      return { status: 200, body: { error: BLOCKED } };
    }
    let out, wrong = false, okUser = null;
    await updateBook(kv, async (book) => {
      wrong = false; okUser = null;
      if (!book) { out = { status: 200, body: { empty: true } }; return { write: false }; }
      bump(book);
      const matches = (book.users || []).filter((u) => phoneKey(u.phone) === p);
      const user = matches.find((u) => u.active !== false) || matches[0];
      const fail = (msg, result) => { logSignIn(book, user, result, { phone: p, device: label, deviceId: dev, ...from }); out = { status: 200, body: { error: msg } }; return { book }; };
      const known = user && ((guard.k || {})[user.id] || []).includes(dev);
      if (user && !known && !isMainAdmin(user) && isBlocked(guard, "p", user.id)) return fail(BLOCKED, "blocked_login");
      // the same answer for an unknown phone, a wrong PIN or a login with no PIN: nothing to learn here
      if (!user || !user.pin || String(user.pin) !== pin) {
        wrong = true;
        if (user && user.pin && !isMainAdmin(user)) {
          user.failCount = (user.failCount || 0) + 1;
          userTouched(book, user);
          if (user.failCount >= MAX_TRIES && !user.lockedAt) { user.lockedAt = new Date().toISOString(); return fail(QUIET, "locked_now"); }
        }
        return fail(QUIET, !user ? "unknown_phone" : !user.pin ? "no_pin" : "wrong_pin");
      }
      // right PIN from here on, so it's safe to say what's wrong
      const main = isMainAdmin(user);
      if (user.active === false) return fail("This login is turned off. Ask the admin.", "turned_off");
      if (!main && user.lockedAt) return fail("This login is locked. Ask the admin to unlock it.", "locked");
      if (user.role === "driver" && !user.driverId) { out = { status: 200, body: { error: "This driver login is not linked to a driver record." } }; return { write: false }; }
      if (user.failCount) { user.failCount = 0; userTouched(book, user); }
      // the team signs in with location on; the main admin and the office's trusted computers are left out
      const trustedPc = (book.trustedDevices || []).some((d) => d.id === dev);
      if (!main && !trustedPc && !from.gps) {
        // a first try without GPS just learns that location is needed; only a real refusal is logged
        if (!body.probe) logSignIn(book, user, "no_location", { device: label, deviceId: dev, ...from });
        out = { status: 200, body: { needLocation: true, error: "Turn on location to sign in." } };
        return { book };
      }
      if (!main && !deviceOk(book, user, dev)) {
        const before = (user.pendingDevices || []).find((d) => d.id === dev);
        user.pendingDevices = (user.pendingDevices || []).filter((d) => d.id !== dev);
        // a second ask from the same phone only adds the GPS it shared; it keeps the first ask time
        user.pendingDevices.push({ ...(before || {}), id: dev, label, requestedAt: (before && before.requestedAt) || new Date().toISOString(), ...from, gps: from.gps || (before && before.gps) || null });
        userTouched(book, user);
        if (!before || !from.gps) logSignIn(book, user, "new_phone", { device: label, deviceId: dev, ...from });
        out = { status: 200, body: { needsApproval: true, name: user.name } };
        return { book };
      }
      logSignIn(book, user, "ok", { device: label, deviceId: dev, ...from });
      const myDev = (user.devices || []).find((d) => d.id === dev);
      if (myDev) { myDev.lastAt = new Date().toISOString(); if (from.place) myDev.lastPlace = from.place; if (from.ip) myDev.lastIp = from.ip; if (from.gps) myDev.lastGps = from.gps; userTouched(book, user); }
      okUser = user;
      out = { status: 200, body: { ok: true, user: { id: user.id, role: user.role, driverId: user.driverId || null, name: user.name }, token: await makeToken(kv, user, dev) } };
      return { book };
    });
    if (out && out.body && out.body.needsApproval) { const { book: nb } = await loadBook(kv); await pushNews(kv, nb, null); }
    if (wrong && !mainLogin) {
      strike(guard, "d", dev, DEVICE_TRIES);
      strike(guard, "i", where, IP_TRIES);
      const u = await (async () => { const { book } = await loadBook(kv); return book && (book.users || []).find((x) => phoneKey(x.phone) === p); })();
      if (u && !((guard.k || {})[u.id] || []).includes(dev)) strike(guard, "p", u.id, LOGIN_TRIES);
      if (guard.d && guard.d[dev]) guard.d[dev].label = label;
      await saveGuard(kv, guard);
    } else if (okUser) {
      if (guard.d) delete guard.d[dev];
      guard.k = guard.k || {};
      guard.k[okUser.id] = [dev].concat((guard.k[okUser.id] || []).filter((x) => x !== dev)).slice(0, 10);
      await saveGuard(kv, guard);
    }
    return out;
  }

  // the office's list of personal daily-log links (admins only); reset makes a new one and stops the old one
  if (op === "log_links") {
    const { book } = await loadBook(kv);
    const who = await readToken(kv, book, token);
    if (!who) return { status: 401, body: { error: "signin" } };
    if (who.user.role !== "admin") return { status: 403, body: { error: "Admins only" } };
    return { status: 200, body: { links: await logLinks(kv, book, body.reset ? String(body.reset) : "") } };
  }
  // a signed-in driver opens his own page
  if (op === "my_log_link") {
    const { book } = await loadBook(kv);
    const who = await readToken(kv, book, token);
    if (!who || who.user.role !== "driver") return { status: 401, body: { error: "signin" } };
    return { status: 200, body: { k: (await logLinks(kv, book, ""))[who.user.driverId] || "" } };
  }
  if (op === "push_key") return { status: 200, body: { key: (await vapidKeys(kv)).publicKey } };
  if (op === "push_sub" || op === "push_unsub") {
    const { book } = await loadBook(kv);
    const who = await readToken(kv, book, token);
    if (!who) return { status: 401, body: { error: "signin" } };
    const s = body.sub || {};
    if (!s.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys || !s.keys.p256dh || !s.keys.auth) return { status: 400, body: { error: "bad subscription" } };
    const subs = await loadJson(kv, "push/subs", {});
    const mine = (subs[who.user.id] || []).filter((x) => x.endpoint !== s.endpoint);
    // one phone moves to a new login: drop it from everyone else
    Object.keys(subs).forEach((id) => { if (id !== who.user.id) subs[id] = (subs[id] || []).filter((x) => x.endpoint !== s.endpoint); });
    if (op === "push_sub") mine.unshift({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, dev: String(body.dev || "").slice(0, 60), at: new Date().toISOString() });
    subs[who.user.id] = mine.slice(0, 6);
    await kv.set("push/subs", JSON.stringify(subs), {});
    // start this person's list now, so only things that arrive later notify
    const seen = await loadJson(kv, "push/seen", {});
    if (!seen[who.user.id]) { seen[who.user.id] = waitingFor(book, who.user).map((x) => x.key); await kv.set("push/seen", JSON.stringify(seen), {}); }
    return { status: 200, body: { ok: true } };
  }
  if (op === "backup_status" || op === "backup_now" || op === "backup_download" || op === "backup_old") {
    const { book } = await loadBook(kv);
    const who = await readToken(kv, book, token);
    if (!who || !isMainAdmin(who.user)) return { status: 403, body: { error: "Only the main admin can use backups" } };
    if (op === "backup_now") { const r = await runBackup(kv, "by " + who.user.name); return { status: 200, body: r }; }
    if (op === "backup_download") return { status: 200, body: { ok: true, savedAt: new Date().toISOString(), book: exportCopy(book) } };
    if (op === "backup_old") { const g = await kv.get(COPY_KEY); return g ? { status: 200, body: { ok: true, book: exportCopy(JSON.parse(g.text)) } } : { status: 404, body: { error: "No old records were kept" } }; }
    const last = await kv.get("backup/last");
    const daily = kv.list ? (await kv.list("backup/daily/")).sort().reverse() : [];
    const months = kv.list ? (await kv.list("backup/month/")).sort().reverse() : [];
    return { status: 200, body: { last: last ? JSON.parse(last.text) : null, daily: daily.map((k) => k.slice(13)), months: months.map((k) => k.slice(13)), old: (await kv.has(COPY_KEY)) ? (meta(book).mig || {})[FRESH_ID] || null : null } };
  }
  if (op === "reset") return { status: 410, body: { error: "Start fresh was used for launch and is now turned off." } };
  if (op === "reset_disabled") {
    // Start fresh for launch: main admin only, PIN again, typed confirmation. A full copy is kept first.
    const { book: cur } = await loadBook(kv);
    const who = await readToken(kv, cur, token);
    if (!who || !isMainAdmin(who.user)) return { status: 403, body: { error: "Only the main admin can do this." } };
    if (String(body.pin || "") !== String(who.user.pin)) return { status: 400, body: { error: "Wrong PIN." } };
    if (String(body.confirm || "").trim().toUpperCase() !== "START FRESH") return { status: 400, body: { error: 'Type START FRESH to confirm.' } };
    const keep = body.keep || {};
    const WIPE = ["jobs", "jobsTrash", "fuelLogs", "fleetTasks", "inspections", "issues", "services", "disbursements", "moneyRequests", "cash", "payStubs", "notifications", "receivables", "docs", "bookings", "caneBuys", "caneSales", "caneExpenses", "farmWorks", "fruitSales", "harvests", "fieldLogs", "farmInputs"];
    if (!keep.contractors) WIPE.push("contractors");
    if (!keep.sellers) WIPE.push("sellers", "mills");
    if (!keep.trucks) WIPE.push("trucks", "drivers");
    if (!keep.blocks) WIPE.push("blocks");
    let out;
    await updateBook(kv, async (book) => {
      const stamp = new Date().toISOString();
      await kv.set("backup/" + stamp, JSON.stringify(book), {});
      const m = meta(book);
      const s = bump(book);
      const counts = {};
      for (const coll of WIPE) {
        const list = Array.isArray(book[coll]) ? book[coll] : [];
        counts[coll] = list.length;
        m.del[coll] = m.del[coll] || {};
        list.forEach((r) => { if (r && r.id != null) m.del[coll][r.id] = { at: now(), s }; });
        book[coll] = [];
        if (m.top[coll]) m.top[coll] = { u: now(), s };
      }
      // keep logins, phones, trucks; clear what was test activity on them
      const touch = (r) => { r._u = now(); r._s = s; };
      (book.trucks || []).forEach((t) => { t.status = "idle"; touch(t); });
      (book.drivers || []).forEach((d) => { d.advanceUgx = 0; touch(d); });
      (book.users || []).forEach((u) => { if (u.failCount || u.lockedAt) { u.failCount = 0; delete u.lockedAt; touch(u); } });
      book.loginLog = []; m.top.loginLog = { u: now(), s };
      logSignIn(book, who.user, "fresh_start", { device: "", deviceId: who.dev });
      out = { status: 200, body: { ok: true, cleared: counts, backup: stamp } };
      return { book };
    });
    await kv.set("live", "{}", {});
    await kv.set("guard", "{}", {});
    return out;
  }

  if (op === "blocks" || op === "unblock") {
    // main admin: see and lift sign-in blocks
    const { book } = await loadBook(kv);
    const who = await readToken(kv, book, token);
    if (!who || !isMainAdmin(who.user)) return { status: 403, body: { error: "Only the main admin" } };
    const guard = await loadGuard(kv);
    if (op === "unblock") {
      const k = ["d", "i", "p"].includes(body.kind) ? body.kind : "d";
      if (guard[k]) delete guard[k][String(body.id || "")];
      await saveGuard(kv, guard);
    }
    const list = [];
    const t = now();
    for (const [k, kind] of [["d", "device"], ["i", "connection"], ["p", "login"]]) for (const [id, v] of Object.entries(guard[k] || {})) {
      if ((v.until || 0) > t) list.push({ kind: k, what: kind, id, label: k === "p" ? ((book.users || []).find((u) => u.id === id) || {}).name || id : k === "d" ? v.label || "Device" : "Internet connection", tries: v.n, until: v.until });
    }
    return { status: 200, body: { blocks: list } };
  }

  if (op === "seed") {
    // First upload: only when the server has no book yet, from the main admin's phone.
    const whole = body.book;
    const who = whole && (whole.users || []).find((u) => u.id === body.userId);
    if (!whole || !isMainAdmin(who)) return { status: 400, body: { error: "Only the main admin's phone can start the office book." } };
    let out;
    await updateBook(kv, async (book) => {
      if (book) { out = null; return { write: false }; }
      const fresh = await fromWholeBook(kv, whole);
      logSignIn(fresh, who, "office_book_started", { deviceId: String(body.deviceId || "") });
      out = { status: 200, body: { ...delta(fresh, who, 0), token: await makeToken(kv, who, String(body.deviceId || "")) } };
      return { book: fresh };
    });
    if (out) return out;
    return { status: 409, body: { error: "exists" } };
  }

  if (op === "sync") {
    const ch = body.changes || {};
    let out;
    await updateBook(kv, async (book) => {
      if (!book) { out = { status: 200, body: { empty: true } }; return { write: false }; }
      const who = await readToken(kv, book, token);
      if (!who) { out = { status: 401, body: { error: "signin" } }; return { write: false }; }
      const has = Object.keys(ch.set || {}).some((k) => (ch.set[k] || []).length) || Object.keys(ch.del || {}).some((k) => (ch.del[k] || []).length) || Object.keys(ch.top || {}).length;
      let cleaned = null;
      if (!(meta(book).mig || {})[CLEAN_ID]) { await kv.set("backup/before-" + CLEAN_ID, JSON.stringify(book), {}); cleaned = cleanStart(book); }
      let fresh = null; // fleet clean start, 1 January 2027: the copy first, then the old records
      if (!(meta(book).mig || {})[FRESH_ID]) { if (!(await kv.has(COPY_KEY))) await kv.set(COPY_KEY, JSON.stringify(book), {}); if (await kv.has(COPY_KEY)) { meta(book).mig = meta(book).mig || {}; try { const c = structuredClone(book); fresh = freshFleet(c, (b, t) => DayLog.fuelBook(b, t).left); Object.assign(book, c); } catch (e) { fresh = null; console.error("fleet clean start not done", e); } } }
      const mig = migrateBook(book) || !!cleaned || !!fresh;
      if (cleaned) out = { cleaned: true };
      let refused = null;
      if (has) refused = await applyChanges(kv, book, who.user, ch);
      const wasCleaned = out && out.cleaned;
      out = { status: 200, body: delta(book, who.user, Number(body.since) || 0, refused) };
      if (wasCleaned) out.cleaned = true;
      if (has) { out.news = book; out.actor = who.user.id; }
      return has || mig ? { book } : { write: false };
    });
    if (out && out.cleaned) { delete out.cleaned; await kv.set("live", "{}", {}); await kv.set("guard", "{}", {}); await kv.set("push/seen", "{}", {}); }
    if (out && out.news) { const nb = out.news, actor = out.actor; delete out.news; delete out.actor; await pushNews(kv, nb, actor); }
    return out;
  }
  return { status: 400, body: { error: "unknown op" } };
}

// ---------- live GPS: last position for each truck, plus a short trail ----------
// People (not trucks): the main admin's team map. Kept apart from the truck pings, so Admin II only ever gets trucks.
const HOURS_START = { from: 0, to: 0 }; // Uganda time; from = to means all day, every day
async function trackHours(kv) { try { const g = await kv.get("live/hours"); return g ? { ...HOURS_START, ...JSON.parse(g.text) } : { ...HOURS_START }; } catch (e) { return { ...HOURS_START }; } }
function inHours(h, at) { if (h.from === h.to) return true; const hr = new Date((at || Date.now()) + 3 * 3600000).getUTCHours(); return h.from <= h.to ? hr >= h.from && hr < h.to : hr >= h.from || hr < h.to; }
// a phone that is open but can't send its spot says why (location blocked, no signal)
async function savePersonStatus(kv, user, b) {
  const got = await kv.get("live/people");
  const all = got ? JSON.parse(got.text) : {};
  const prev = all[user.id] || {};
  const status = ["denied", "nosignal", "open"].includes(b.status) ? b.status : "open";
  all[user.id] = { ...prev, userId: user.id, name: user.name || "", role: user.role, assistant: !!user.assistant, status, statusAt: now(), app: b.app === "android" ? "android" : "web" };
  await kv.set("live/people", JSON.stringify(all), {});
  return { ok: true };
}
async function savePerson(kv, user, b) {
  const h = await trackHours(kv);
  if (!inHours(h)) return { off: true };
  const got = await kv.get("live/people");
  const all = got ? JSON.parse(got.text) : {};
  const prev = all[user.id] || {};
  const at = now();
  const p = { userId: user.id, name: user.name || "", role: user.role, assistant: !!user.assistant, lat: Number(b.lat), lng: Number(b.lng), accuracy: Number(b.accuracy) || 0, speed: Number(b.speed) || 0, at, app: b.app === "android" ? "android" : "web" };
  all[user.id] = { ...p, status: "ok", statusAt: at, trail: (prev.trail || []).concat([{ lat: p.lat, lng: p.lng, at }]).slice(-40) };
  await kv.set("live/people", JSON.stringify(all), {});
  return { ok: true };
}
export async function handleLive(kv, { method, token, body, query }) {
  const { book } = await loadBook(kv);
  const who = await readToken(kv, book, token);
  if (!who) return { status: 401, body: { error: "signin" } };
  if (method === "GET" && query && query.people) {
    if (!isMainAdmin(who.user)) return { status: 403, body: { error: "main admin only" } };
    const g = await kv.get("live/people");
    return { status: 200, body: { people: g ? JSON.parse(g.text) : {}, hours: await trackHours(kv) } };
  }
  if (method === "POST" && body && body.kind === "hours") {
    if (!isMainAdmin(who.user)) return { status: 403, body: { error: "main admin only" } };
    const n = (v) => Math.max(0, Math.min(24, Math.round(Number(v)))) % 24;
    const h = { from: n(body.from), to: n(body.to) };
    await kv.set("live/hours", JSON.stringify(h), {});
    return { status: 200, body: { ok: true, hours: h } };
  }
  if (method === "POST" && body && body.kind === "person") {
    if (isMainAdmin(who.user)) return { status: 200, body: { ok: true, skip: true } };
    if (body.lat == null || body.lng == null) return body.status ? { status: 200, body: await savePersonStatus(kv, who.user, body) } : { status: 400, body: { error: "missing" } };
    return { status: 200, body: await savePerson(kv, who.user, body) };
  }
  const got = await kv.get("live");
  const all = got ? JSON.parse(got.text) : {};
  if (method === "GET") {
    if (who.user.role !== "admin") return { status: 403, body: { error: "admin only" } };
    return { status: 200, body: all };
  }
  if (method !== "POST") return { status: 405, body: { error: "method" } };
  if (!body || !body.truckId || body.lat == null || body.lng == null) return { status: 400, body: { error: "missing" } };
  if (who.user.role === "driver") {
    const d = (book.drivers || []).find((x) => x.id === who.user.driverId);
    const t = (book.trucks || []).find((x) => x.id === body.truckId);
    if (!t || (t.assignedDriverId !== who.user.driverId && (!d || d.assignedTruckId !== t.id))) return { status: 403, body: { error: "not your truck" } };
  } else if (who.user.role !== "admin") return { status: 403, body: { error: "drivers only" } };
  const prev = all[body.truckId] || {};
  const ping = {
    truckId: body.truckId, plate: String(body.plate || prev.plate || ""), driverId: who.user.driverId || "", driverName: who.user.name || "",
    lat: Number(body.lat), lng: Number(body.lng), accuracy: Number(body.accuracy) || 0, speed: Number(body.speed) || 0, moving: !!body.moving,
    at: now(), phoneAt: Number(body.at) || now(),
  };
  const trail = (prev.trail || []).concat([{ lat: ping.lat, lng: ping.lng, at: ping.at }]).slice(-60);
  all[body.truckId] = { ...ping, trail };
  await kv.set("live", JSON.stringify(all), {});
  if (who.user.role === "driver") { try { await savePerson(kv, who.user, body); } catch (e) {} }
  return { status: 200, body: { ok: true, at: ping.at } };
}

// ---------- media upload (photos, voice notes, files) ----------
export async function handleMedia(kv, { method, token, body, query }) {
  if (method === "GET") {
    const got = await readMedia(kv, query.k);
    if (!got) return { status: 404, body: { error: "not found" } };
    return { status: 200, raw: got.bytes, type: got.type };
  }
  if (method !== "POST") return { status: 405, body: { error: "method" } };
  const { book } = await loadBook(kv);
  if (book && !(await readToken(kv, book, token))) return { status: 401, body: { error: "signin" } };
  const data = String((body && body.data) || "");
  if (!data.startsWith("data:")) return { status: 400, body: { error: "not a file" } };
  if (data.length > 4.5e6) return { status: 413, body: { error: "File too big (max about 3 MB)" } };
  return { status: 200, body: { url: await liftMedia(kv, data) } };
}

// ---------- public booking page (clients, no sign-in) ----------
// Clients can only add a new request and read their own request with its private key. Nothing else.
const BOOK_PER_PHONE_DAY = 4;
const MAX_TONNES = 40; // one Sinotruk 8x4 trip
// where clients pay (the main admin can change this on Fleet › Bookings)
export const PAY_INFO = {
  airtel: { number: "0705139060", name: "Restatuta" },
  bank: { bank: "Stanbic Bank Uganda", name: "Conacrew Logistics Ltd", account: "9030025603272", code: "042641" },
};
const FULL_OFF = 0.05, DEPOSIT = 0.75;
export const payPlan = (quote, plan) => { const q = Math.round(Number(quote) || 0); if (plan === "full") { const total = Math.round(q * (1 - FULL_OFF)); return { total, due: total, balance: 0 }; } const due = Math.round(q * DEPOSIT); return { total: q, due, balance: q - due }; };
const CARGO_BASE = ["Plaster Sand", "Lake Sand", "Stone dust", "Coal", "Murram (dirt)", "Bumba", "Rocks", "Sugarcane"];
const BOOK_PER_DAY = 150;
const clip = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
// client phones from any country, stored as +<country><number>; a local Ugandan 07... number becomes +256...
function intlPhone(v) {
  const raw = String(v || "").trim(); const d = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return "+" + d;
  if (d.startsWith("00")) return "+" + d.slice(2);
  const ug = phoneKey(raw);
  if (/^0\d{9}$/.test(ug)) return "+256" + ug.slice(1);
  return d ? "+" + d : "";
}
const inArea = (p) => p && isFinite(p.lat) && isFinite(p.lng) && p.lat > -12 && p.lat < 6 && p.lng > 28 && p.lng < 42;
const place = (p) => ({ name: clip(p && p.name, 140), lat: Math.round(Number(p.lat) * 1e6) / 1e6, lng: Math.round(Number(p.lng) * 1e6) / 1e6 });
const ymd = (d) => d.toISOString().slice(0, 10);
const JOB_STEP = { booked: "assigned", to_pickup: "heading", loading: "loading", en_route: "on_the_way", delivered: "delivered", invoiced: "delivered", paid: "delivered" };
export function bookingPublic(b, book) {
  const job = b.jobId ? (book.jobs || []).find((j) => j.id === b.jobId) : null;
  const truck = job ? (book.trucks || []).find((t) => t.id === job.truckId) : null;
  let step = b.status;
  if (job) step = JOB_STEP[job.status] || "assigned";
  return {
    ref: b.ref, step, createdAt: b.createdAt, updatedAt: b.updatedAt || b.createdAt,
    name: b.client && b.client.name, cargo: b.cargo, tonnes: b.tonnes, trips: b.trips, date: b.date,
    pickup: b.pickup, drop: b.drop, km: b.km,
    quote: b.quote && ["quoted", "payment_check", "accepted", "confirmed"].includes(b.status) || (b.quote && job) ? { amountUgx: b.quote.amountUgx, note: b.quote.note || "", at: b.quote.at, validUntil: b.quote.validUntil || "" } : null,
    declineNote: b.status === "declined" ? b.declineNote || "" : "",
    truck: truck ? { plate: truck.plate } : null,
    times: job ? Object.fromEntries(Object.entries(job.steps || {}).map(([k, v]) => [JOB_STEP[k] || k, v && v.at ? v.at : ""])) : {},
    clientAnswer: b.clientAnswer || null,
    payment: b.payment ? { plan: b.payment.plan, total: b.payment.total, due: b.payment.due, balance: b.payment.balance, method: b.payment.method, txn: b.payment.txn, status: b.payment.status, note: b.payment.note || "", at: b.payment.at, balancePaidAt: b.payment.balancePaidAt || "" } : null,
    payInfo: b.quote && ["quoted", "payment_check"].includes(b.status) ? { ...PAY_INFO, ...(book.payInfo || {}) } : null,
    plans: b.quote ? { full: payPlan(b.quote.amountUgx, "full"), deposit: payPlan(b.quote.amountUgx, "deposit") } : null,
  };
}
// a client's visit: rough town from the network and the kind of phone, nothing exact
function deviceKind(ua) {
  const u = String(ua || "");
  if (/iPhone/.test(u)) return "iPhone"; if (/iPad/.test(u)) return "iPad"; if (/Android/.test(u)) return /Mobile/.test(u) ? "Android phone" : "Android tablet";
  if (/Windows/.test(u)) return "Windows computer"; if (/Macintosh|Mac OS X/.test(u)) return "Mac"; if (/Linux/.test(u)) return "Computer"; return "";
}
function visitOf(geo, ip, ua) {
  const v = { at: new Date().toISOString() };
  if (geo) { const t = [geo.city, geo.region, geo.country].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", "); if (t) v.place = t.slice(0, 120); }
  const d = deviceKind(ua); if (d) v.dev = d;
  if (ip) v.ip = String(ip).slice(0, 60);
  return v;
}
export async function handleBook(kv, { method, body, query, ip, geo, ua }) {
  if (method === "GET" && query.list === "cargo") {
    const { book } = await loadBook(kv);
    const all = [...CARGO_BASE];
    ((book && book.cargoTypes) || []).forEach((x) => { const v = clip(x, 50); if (v && !all.some((a) => a.toLowerCase() === v.toLowerCase())) all.push(v); });
    // clients see murram (dirt) once, bumba once, and no sugarcane
    const list = [];
    all.forEach((x) => {
      if (/sugar\s*cane/i.test(x)) return;
      // murram and dirt are one material; bumba is its own
      const vs = /murram|dirt/i.test(x) ? ["Murram (dirt)"].concat(/bumba/i.test(x) ? ["Bumba"] : []) : /bumba/i.test(x) ? ["Bumba"] : [x];
      vs.forEach((v) => { if (!list.some((a) => a.toLowerCase() === v.toLowerCase())) list.push(v); });
    });
    return { status: 200, body: { cargo: list } };
  }
  if (method === "GET") {
    const { book } = await loadBook(kv);
    const b = book && (book.bookings || []).find((x) => x.ref === String(query.r || "") && x.key === String(query.k || ""));
    if (!b) return { status: 404, body: { error: "We couldn't find this booking. Check the link." } };
    if (query.v === "1") {
      // the client opened their link: keep the last few opens (one per visitor per half hour)
      const v = visitOf(geo, ip, ua);
      const last = (b.views || [])[0];
      const same = last && last.ip === v.ip && last.dev === v.dev && now() - Date.parse(last.at) < 30 * 60e3;
      if (!same) {
        await updateBook(kv, async (bk) => {
          const x = bk && (bk.bookings || []).find((y) => y.id === b.id);
          if (!x) return { write: false };
          x.views = [v].concat(x.views || []).slice(0, 12);
          x.viewCount = (x.viewCount || 0) + 1;
          x._u = now(); x._s = bump(bk);
          return { book: bk };
        });
      }
    }
    return { status: 200, body: bookingPublic(b, book) };
  }
  if (method !== "POST") return { status: 405, body: { error: "method" } };
  const op = body && body.op;
  if (op === "request") {
    if (body.website) return { status: 200, body: { ref: "CR-0000-00", key: "x" } }; // spam trap: pretend it worked
    if (Number(body.openedAt) && now() - Number(body.openedAt) < 4000) return { status: 400, body: { error: "Please check the form and send again." } };
    const name = clip(body.name, 80), company = clip(body.company, 80), phone = intlPhone(body.phone), email = clip(body.email, 120);
    if (name.length < 2) return { status: 400, body: { error: "Enter your name." } };
    if (!/^\+\d{8,15}$/.test(phone)) return { status: 400, body: { error: "Enter a valid phone number with the country code." } };
    if (!inArea(body.pickup) || !inArea(body.drop)) return { status: 400, body: { error: "Pin the pickup and drop-off on the map." } };
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || "")) ? String(body.date) : "";
    if (!date || date < ymd(new Date(now() - 864e5))) return { status: 400, body: { error: "Choose the date you need the truck." } };
    const cargo = clip(body.cargo, 60);
    if (!cargo || /sugar\s*cane/i.test(cargo)) return { status: 400, body: { error: "Choose what you're moving." } };
    if (Number(body.tonnes) > MAX_TONNES) return { status: 400, body: { error: "Our truck carries up to 40 tonnes per trip. Add more trips instead." } };
    let out;
    await updateBook(kv, async (book) => {
      if (!book) { out = { status: 503, body: { error: "Booking is not open yet. Please call us." } }; return { write: false }; }
      const list = Array.isArray(book.bookings) ? book.bookings : (book.bookings = []);
      const today = ymd(new Date());
      const todays = list.filter((x) => String(x.createdAt || "").slice(0, 10) === today);
      if (todays.length >= BOOK_PER_DAY || todays.filter((x) => x.client && x.client.phone === phone).length >= BOOK_PER_PHONE_DAY) {
        out = { status: 429, body: { error: "We already have your requests for today. We'll get back to you soon." } };
        return { write: false };
      }
      const s = bump(book);
      const md = today.slice(5, 7) + today.slice(8, 10);
      let n = todays.length + 1, ref;
      do { ref = "CR-" + md + "-" + String(n++).padStart(2, "0"); } while (list.some((x) => x.ref === ref));
      const rec = {
        id: "bk-" + crypto.randomBytes(5).toString("hex"), ref, key: crypto.randomBytes(12).toString("hex"),
        status: "new", createdAt: new Date().toISOString(),
        client: { name, company, phone, email, whatsapp: body.whatsapp !== false },
        cargo, tonnes: Math.max(0, Math.min(MAX_TONNES, Number(body.tonnes) || 0)), trips: Math.max(0, Math.min(200, Math.round(Number(body.trips) || 0))),
        date, time: clip(body.time, 20), pickup: place(body.pickup), drop: place(body.drop),
        km: Math.max(0, Math.min(3000, Math.round(Number(body.km) || 0))), notes: clip(body.notes, 600),
        history: [{ at: new Date().toISOString(), what: "Request received" }], from: visitOf(geo, ip, ua), _u: now(), _s: s,
      };
      list.unshift(rec);
      out = { status: 200, body: { ref: rec.ref, key: rec.key } };
      return { book };
    });
    if (out && out.status === 200) await pushNews(kv, (await loadBook(kv)).book, null);
    return out;
  }
  if (op === "pay") {
    // the client picks 100% (5% off) or 75% now, pays by Airtel Money or bank, and gives the transaction ID
    let out;
    await updateBook(kv, async (book) => {
      const b = book && (book.bookings || []).find((x) => x.ref === String(body.r || "") && x.key === String(body.k || ""));
      if (!b) { out = { status: 404, body: { error: "Booking not found." } }; return { write: false }; }
      if (b.status !== "quoted" || !b.quote) { out = { status: 409, body: { error: "This booking can't be paid now.", ...bookingPublic(b, book) } }; return { write: false }; }
      const plan = body.plan === "full" ? "full" : "deposit";
      const method = body.method === "bank" ? "bank" : "airtel";
      const txn = clip(body.txn, 60);
      if (txn.length < 4) { out = { status: 400, body: { error: "Enter the transaction ID from your payment message." } }; return { write: false }; }
      const pl = payPlan(b.quote.amountUgx, plan);
      const at = new Date().toISOString();
      b.payment = { plan, ...pl, method, txn, payer: clip(body.payer, 80), at, status: "checking" };
      b.status = "payment_check";
      b.clientAnswer = { answer: "accept", at };
      b.updatedAt = at;
      (b.history = b.history || []).push({ at, what: `Client paid ${plan === "full" ? "100% (5% off)" : "75%"}: UGX ${pl.due.toLocaleString("en-UG")} by ${method === "bank" ? "bank" : "Airtel Money"}, ID ${txn}` });
      b._u = now(); b._s = bump(book);
      out = { status: 200, body: bookingPublic(b, book) };
      return { book };
    });
    if (out && out.status === 200) await pushNews(kv, (await loadBook(kv)).book, null);
    return out;
  }
  if (op === "find") {
    // a returning client on a new phone: their phone number + one booking number opens all their bookings
    const where = "find:" + String(ip || "").slice(0, 60);
    const guard = await loadGuard(kv);
    if (isBlocked(guard, "i", where)) return { status: 429, body: { error: "Too many tries. Try again later." } };
    const phone = intlPhone(body.phone);
    const ref = clip(body.ref, 20).toUpperCase().replace(/\s+/g, "");
    const { book } = await loadBook(kv);
    const hit = book && (book.bookings || []).find((x) => x.ref === ref && x.client && x.client.phone === phone);
    if (!hit) {
      strike(guard, "i", where, 10); await saveGuard(kv, guard);
      return { status: 404, body: { error: "No booking matches that phone and booking number." } };
    }
    const list = (book.bookings || []).filter((x) => x.client && x.client.phone === phone).slice(0, 30)
      .map((x) => ({ ref: x.ref, key: x.key, cargo: x.cargo, date: x.date, from: x.pickup && x.pickup.name, to: x.drop && x.drop.name, step: bookingPublic(x, book).step }));
    return { status: 200, body: { bookings: list, client: { name: hit.client.name, company: hit.client.company || "", phone } } };
  }
  if (op === "answer") {
    // the client accepts or turns down the quote from their link
    let out;
    await updateBook(kv, async (book) => {
      const b = book && (book.bookings || []).find((x) => x.ref === String(body.r || "") && x.key === String(body.k || ""));
      if (!b) { out = { status: 404, body: { error: "Booking not found." } }; return { write: false }; }
      if (b.status !== "quoted") { out = { status: 409, body: { error: "This quote can't be changed now.", ...bookingPublic(b, book) } }; return { write: false }; }
      const yes = body.answer === "accept";
      b.status = yes ? "accepted" : "client_declined";
      b.clientAnswer = { answer: yes ? "accept" : "decline", note: clip(body.note, 300), at: new Date().toISOString() };
      b.updatedAt = b.clientAnswer.at;
      (b.history = b.history || []).push({ at: b.updatedAt, what: yes ? "Client accepted the quote" : "Client turned down the quote" });
      b._u = now(); b._s = bump(book);
      out = { status: 200, body: bookingPublic(b, book) };
      return { book };
    });
    if (out && out.status === 200) await pushNews(kv, (await loadBook(kv)).book, null);
    return out;
  }
  return { status: 400, body: { error: "unknown" } };
}

// ---------- daily log by personal link: a driver fills in without signing in ----------
// Each driver has one secret link. It can only read and add that driver's own daily log.
// Keys live outside the book, so no phone but an admin's ever receives them.
const newLogKey = () => crypto.randomBytes(18).toString("base64url");
async function logLinks(kv, book, resetId) {
  for (let i = 0; i < 6; i++) {
    const got = await kv.get("loglinks");
    const all = got ? JSON.parse(got.text) : {};
    let changed = false;
    (book.drivers || []).filter((d) => !d.archived).forEach((d) => { if (!all[d.id] || d.id === resetId) { all[d.id] = newLogKey(); changed = true; } });
    Object.keys(all).forEach((id) => { if (!(book.drivers || []).some((d) => d.id === id && !d.archived)) { delete all[id]; changed = true; } });
    if (!changed || (await kv.set("loglinks", JSON.stringify(all), got ? { etag: got.etag } : { onlyIfNew: true }))) return all;
  }
  throw Object.assign(new Error("Busy, try again"), { status: 503 });
}
function logDriver(book, all, k) {
  const id = k.length >= 20 && Object.keys(all).find((d) => all[d] === k);
  const drv = id && (book.drivers || []).find((d) => d.id === id && !d.archived);
  if (!drv) return null;
  const user = (book.users || []).find((u) => u.driverId === drv.id);
  if (user && (user.active === false || user.lockedAt)) return null;
  // the same truck the office shows him under
  const truck = (book.trucks || []).find((t) => t.assignedDriverId === drv.id) || (book.trucks || []).find((t) => t.id === drv.assignedTruckId) || null;
  return { drv, user, truck };
}
async function roadLeg(a, b) {
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!a || !isFinite(lat) || !isFinite(lng)) return 0;
  const line = DayLog.crow(a, { lat, lng });
  if (line < 0.4 || line > 800) return 0;
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${lng},${lat}?overview=false`, { signal: AbortSignal.timeout(4000) });
    const km = r.ok ? (await r.json()).routes[0].distance / 1000 : 0;
    return km >= line * 0.95 && km < line * 4 + 5 ? km : 0; // a place far from any mapped road gives a silly answer
  } catch (e) { return 0; } // the straight line plus 30% is used instead
}
function tankToday(book, truck, today) {
  const t = Date.parse(today + "T00:00:00+03:00"), before = { dayLogs: (book.dayLogs || []).filter((x) => x.truckId === truck.id && x.date < today), fuelLogs: (book.fuelLogs || []).filter((f) => f.date < today) };
  // an overnight trip belongs to yesterday up to midnight and to today after it
  const cut = before.dayLogs.map((x) => { const y = { ...x }; for (const k of ["pickup", "deliver", "load"]) if (y[k + "At"] && Date.parse(y[k + "At"]) >= t) { delete y[k + "At"]; delete y[{ pickup: "pickKm", deliver: "deliverKm", load: "loadKm" }[k]]; } return y; });
  const f = DayLog.fuelBook({ dayLogs: cut, fuelLogs: before.fuelLogs }, truck, t - 1);
  return { tank: { t, left: f.left, km: f.km }, fuel: (book.fuelLogs || []).filter((x) => x.truckId === truck.id && x.date === today).map((x) => ({ id: x.id, truckId: x.truckId, date: x.date, litres: x.litres })) };
}
function logState(book, { drv, truck }) {
  const today = DayLog.day(), mine = (book.dayLogs || []).filter((x) => x.driverId === drv.id);
  // the driver never sees the office's checks, or which serial number the office expects
  // a recorded serial is locked: the driver sees its last 4 characters, the office sees it all
  const mask = (s) => "••••" + String(s).slice(-4);
  const clean = ({ _u, _s, alert, alertOk, ...x }) => (x.kind === "check" ? { ...x, photos: {}, serials: Object.fromEntries(Object.entries(x.serials || {}).map(([p, v]) => [p, mask(v)])) } : x.kind === "tyre" && x.job === "new" ? { ...x, oldSerial: x.oldSerial && mask(x.oldSerial), newSerial: mask(x.newSerial) } : x);
  const last = mine.find((x) => x.kind === "trip");
  const open = (x) => (DayLog.isTrip(x) ? !x.deliverAt : ["stop", "fault"].includes(x.kind) && !x.closedAt);
  return { drv: { id: drv.id, name: drv.name || "" }, truck: truck ? { id: truck.id, plate: truck.plate, odometerKm: truck.odometerKm || 0, kmLEmpty: truck.kmLEmpty, kmLLoaded: truck.kmLLoaded, tankL: truck.tankL, spot: truck.spot, fuelSet: truck.fuelSet } : null,
    // where the tank stood before today, so the phone can work out litres even without signal
    ...(truck ? tankToday(book, truck, today) : {}),
    logs: mine.filter((x) => x.date === today || open(x) || DayLog.events(x).some((e) => DayLog.day(e.t) === today)).map(clean),
    last: last ? { from: last.to || last.from, pickup: last.pickup || last.goTo || "", to: last.to, cargo: last.cargo, client: last.client } : null,
    tyres: truck ? (book.tyres || []).filter((s) => s.truckId === truck.id && s.serial).map((s) => ({ truckId: s.truckId, pos: s.pos, serial: mask(s.serial) })) : [] };
}
export async function handleLog(kv, { method, body }) {
  if (method !== "POST") return { status: 405, body: { error: "method" } };
  const gone = { status: 403, body: { error: "This link no longer works. Ask the office for a new one.", gone: true } };
  const k = String((body && body.k) || ""), op = body && body.op;
  const first = (await loadBook(kv)).book;
  const got = await kv.get("loglinks"), all = got ? JSON.parse(got.text) : {};
  const me = first && logDriver(first, all, k);
  if (!me) return gone;
  if (op === "open") return { status: 200, body: logState(first, me) };
  if (!["add", "step", "update", "move", "remove"].includes(op)) return { status: 400, body: { error: "unknown" } };
  if ((["add", "update"].includes(op) || (op === "step" && !body.id)) && !/^[a-z0-9]{10,40}$/.test(String(body.cid || ""))) return { status: 400, body: { error: "Try again" } };
  for (const v of Object.values(body.photos || {})) {
    if (v && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(v)) || v.length > 3e6)) return { status: 400, body: { error: "That photo could not be used. Take it again." } };
  }
  // a voice note (up to about 2 minutes) and a short video clip (about 20 seconds) from the driver's phone
  const md = (body && body.media) || {};
  if (md.voice && (!/^data:audio\/(webm|ogg|mp4|mpeg|aac|x-m4a|wav|3gpp|amr)(;codecs=[\w.,-]+)?;base64,[A-Za-z0-9+/=]+$/.test(String(md.voice)) || md.voice.length > 2.2e6)) return { status: 400, body: { error: "That voice note could not be used. Record a shorter one." } };
  if (md.clip && (!/^data:video\/(webm|mp4|quicktime|3gpp)(;codecs=[\w.,-]+)?;base64,[A-Za-z0-9+/=]+$/.test(String(md.clip)) || md.clip.length > 4.4e6)) return { status: 400, body: { error: "That video is too long. Record 15 seconds or less." } };
  if (body.media && typeof body.media !== "object") delete body.media;
  // the road distance since this truck's last entry; looked up here, never taken from the phone
  delete body.legKm;
  if (body.gps && me.truck) body.legKm = await roadLeg(me.truck.spot, body.gps);
  let out = null, changed = false;
  try {
    await updateBook(kv, async (book) => {
      const who = logDriver(book, all, k), m = meta(book);
      if (!who) { out = gone; return { write: false }; }
      if (!Array.isArray(book.dayLogs)) book.dayLogs = [];
      if (!Array.isArray(book.tyres)) book.tyres = [];
      const did = (op === "add" || (op === "step" && !body.id)) && (m.del.dayLogs || {})["dl-" + body.cid] ? null : DayLog.apply(book, who, body);
      if (!did) { out = { status: 200, body: logState(book, who) }; return { write: false }; }
      const s = bump(book);
      for (const [coll, rec] of did) {
        if (coll[0] === "-") { (m.del.dayLogs = m.del.dayLogs || {})[rec.id] = { at: now(), s }; continue; }
        await liftMedia(kv, rec); rec._u = now(); rec._s = s;
      }
      out = { status: 200, body: logState(book, who) }; changed = true;
      return { book };
    });
  } catch (err) { if (err.status === 400) return { status: 400, body: { error: err.message } }; throw err; }
  if (changed) await pushNews(kv, (await loadBook(kv)).book, me.user ? me.user.id : null);
  return out;
}
