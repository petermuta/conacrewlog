// The 2027 booklet, shared by the owner and the office (admin logins only).
// Kept apart from the office book, record by record; the newest save of a record wins.
// The plan's own text and figures are encrypted in plan-data.mjs, because this code is public. The key is CONACREW_PLAN_KEY on Netlify.
import crypto from "node:crypto";
import { loadBook, readToken, isMainAdmin } from "./core.mjs";
import DATA from "./plan-data.mjs";
import { saveToBook, appRows } from "./plan-money.mjs";

const KEY = /^(steps|routine|events|fixes|ideas|scores|notes|practice|money)\/[A-Za-z0-9_-]{1,60}$/;
const MAX_DOC = 8000, MAX_WRITES = 500, MAX_DOCS = 20000;

function openPlan() {
  const key = Buffer.from(String(process.env.CONACREW_PLAN_KEY || ""), "hex");
  if (key.length !== 32) return null;
  try {
    const raw = Buffer.from(DATA, "base64"), d = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"));
  } catch (e) { return null; }
}
// paying is always allowed: ticking a trip as paid, or adding a payment to a debt
function onlySettles(a, b) {
  if (!b) return false;
  const rest = ({ paid, paidOn, pays, _by, _c, sy, ...r }) => JSON.stringify(r, Object.keys(r).sort());
  const old = a.pays || [], now = b.pays || [];
  return rest(a) === rest(b) && !(a.paid && !b.paid) && (!a.paid || a.paidOn === b.paidOn) && old.every((p) => now.some((q) => q.i === p.i && q.a === p.a && q.d === p.d));
}
async function loadPlan(kv) {
  const got = await kv.get("plan");
  return got ? { store: JSON.parse(got.text), etag: got.etag } : { store: null, etag: null };
}
const good = (w) => !!w && typeof w.k === "string" && KEY.test(w.k) && (w.d === null || (typeof w.d === "object" && !Array.isArray(w.d) && JSON.stringify(w.d).length <= MAX_DOC));

// one private link per office login, so the booklet opens on its own; it stops when the login is turned off, locked or gets a new link
const office = (book) => ((book && book.users) || []).filter((u) => u.role === "admin" && u.active !== false && !u.lockedAt);
async function linkKey(kv, userId, reset) {
  for (let i = 0; i < 6; i++) {
    const got = await kv.get("planlinks"), all = got ? JSON.parse(got.text) : {};
    if (all[userId] && !reset) return all[userId];
    all[userId] = crypto.randomBytes(24).toString("base64url");
    if (await kv.set("planlinks", JSON.stringify(all), got ? { etag: got.etag } : { onlyIfNew: true })) return all[userId];
  }
  throw Object.assign(new Error("Busy, try again"), { status: 503 });
}
async function byLink(kv, book, key) {
  if (typeof key !== "string" || key.length < 20) return null;
  const got = await kv.get("planlinks"), all = got ? JSON.parse(got.text) : {};
  const id = Object.keys(all).find((u) => all[u] === key), user = id && office(book).find((u) => u.id === id);
  return user ? { user } : null;
}

export async function handlePlan(kv, { method, token, body }) {
  if (method !== "POST") return { status: 405, body: { error: "method" } };
  const { book } = await loadBook(kv);
  const who = body && body.k ? await byLink(kv, book, body.k) : await readToken(kv, book, token);
  if (!who) return { status: 401, body: { error: "signin" } };
  if (who.user.role !== "admin") return { status: 403, body: { error: "not allowed" } };
  if (body && body.op === "link") return { status: 200, body: { key: await linkKey(kv, who.user.id) } };
  if (body && body.op === "reset") {
    const id = body.who || who.user.id;
    if (id !== who.user.id && !(isMainAdmin(who.user) && office(book).some((u) => u.id === id))) return { status: 403, body: { error: "not allowed" } };
    const key = await linkKey(kv, id, true);
    return { status: 200, body: id === who.user.id ? { key } : { ok: true } };
  }
  // the link alone can add money and mark it paid; changing or removing an entry older than a day needs a sign-in on this phone
  const signed = body && body.k ? ((await readToken(kv, book, token)) || { user: {} }).user.role === "admin" : true;
  const sealed = openPlan();
  if (!sealed) return { status: 503, body: { error: "The booklet is not set up yet" } };
  const me = String(who.user.name || "").trim().split(/\s+/)[0].slice(0, 40);
  const asked = Array.isArray(body && body.writes) ? body.writes : [];
  if (asked.length > MAX_WRITES) return { status: 400, body: { error: "too many entries at once" } };
  const writes = asked.filter(good);
  let store = null, locked = [], news = [];
  for (let i = 0; i < 8; i++) {
    const got = await loadPlan(kv);
    store = got.store;
    const first = !store;
    if (first) store = { seq: 1, docs: Object.fromEntries(Object.entries(sealed.seed || {}).map(([k, d]) => [k, { d, s: 1 }])) };
    if (!first && !writes.length) break;
    if (writes.length) {
      const s = ++store.seq;
      locked = []; news = [];
      for (const w of writes) {
        const prev = (store.docs[w.k] || {}).d, money = w.k.startsWith("money/");
        if (money && prev && prev.sy && !signed && Date.now() - (prev._c || 0) > 864e5 && !onlySettles(prev, w.d)) { locked.push(w.k); continue; }
        if (!store.docs[w.k] && Object.keys(store.docs).length >= MAX_DOCS) return { status: 400, body: { error: "The booklet is full" } };
        store.docs[w.k] = { d: w.d === null ? null : { ...w.d, _by: money && prev ? prev._by || me : me, ...(money ? { _c: prev ? prev._c || prev.at || Date.now() : Date.now(), ...(prev && prev.sy ? { sy: 1 } : {}) } : {}) }, s };
        if (money && ((prev && prev.sy) || (w.d && w.d.sy))) news.push(w.k.slice(6));
      }
      if (news.length) store.pend = [...new Set([...(store.pend || []), ...news])]; // still to be written into the office book
    }
    if (await kv.set("plan", JSON.stringify(store), got.etag ? { etag: got.etag } : { onlyIfNew: true })) break;
    store = null; // the other phone saved at the same moment: read again
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
  }
  if (!store) return { status: 503, body: { error: "busy, try again" } };
  if ((store.pend || []).length) {
    const ids = store.pend;
    await saveToBook(kv, store.docs, ids);
    for (let i = 0; i < 6; i++) { // done: take them off the list, unless a newer save put them back
      const got = await loadPlan(kv), cur = got.store; if (!cur || !(cur.pend || []).length) break;
      cur.pend = cur.pend.filter((x) => !ids.includes(x) || (cur.docs["money/" + x] || {}).s !== (store.docs["money/" + x] || {}).s);
      if (await kv.set("plan", JSON.stringify(cur), { etag: got.etag })) break;
    }
  }
  const app = appRows(book), av = crypto.createHash("sha1").update(JSON.stringify(app)).digest("hex").slice(0, 12);
  const since = Number(body && body.since) || 0;
  const changes = Object.entries(store.docs).filter(([, r]) => r.s > since || since > store.seq).map(([k, r]) => [k, r.d]);
  return { status: 200, body: { seq: store.seq, me, changes, av, ...(body && body.av === av ? {} : { app }), ...(locked.length ? { locked } : {}), ...(isMainAdmin(who.user) ? { people: office(book).filter((u) => u.id !== who.user.id).map((u) => ({ id: u.id, name: u.name })) } : {}), ...(body && body.plan ? { plan: sealed.plan } : {}), ...(asked.length > writes.length ? { refused: asked.length - writes.length } : {}) } };
}
