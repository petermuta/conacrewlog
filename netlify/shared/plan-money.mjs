// The roadmap's money entries and the office book are one set of records.
// - An entry made on the roadmap (sy: 1) is written into the book as rows with ids "rm-<entry>-<part>", so saving it again never doubles it.
// - Fleet money recorded in the app is read here for the roadmap, without the rows that came from the roadmap.
import { updateBook, meta } from "./core.mjs";

const n0 = (v) => Math.max(0, Math.min(1e10, Math.round(Number(v) || 0)));
const txt = (v, n = 120) => String(v || "").replace(/[<>]/g, "").trim().slice(0, n);
const tail = (plate) => String(plate || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().replace(/^UA/, "");
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const DEBT_CAT = { Garage: "workshop", "Spare parts": "parts", Tyres: "tyres", Insurance: "papers", "Driver or turnboy": "employee_pay" };

export function rowsFor(book, id, e) {
  const out = { cash: [], receivables: [], payables: [] };
  if (!e || !e.sy || !isDay(e.date)) return out;
  const truck = (book.trucks || []).find((t) => tail(t.plate) === e.truck) || {}, truckId = truck.id || "";
  const drv = (book.drivers || []).find((d) => d.id === truck.assignedDriverId) || {};
  const base = { tag: "trucking", truckId, refId: "roadmap:" + id, by: txt(e._by, 40) };
  const cash = (part, direction, amountUgx, category, date, note, payeeName) => { if (amountUgx > 0) out.cash.push({ id: "rm-" + id + "-" + part, date: isDay(date) ? date : e.date, direction, amountUgx, category, method: "cash", note: txt(note, 200), payeeName: txt(payeeName, 80), ...base }); };
  const word = txt(e.t, 160), join = (...a) => a.filter(Boolean).join(" · ");
  if (e.kind === "trip") {
    const n = Math.max(1, Math.min(99, n0(e.n))), what = n > 1 ? n + " trips" : "1 trip";
    if (e.paid) cash("in", "in", n * n0(e.price), "load_income", e.paidOn, join(what, word), word);
    else if (n0(e.price)) out.receivables.push({ id: "rm-" + id + "-r", ...base, amountUgx: n * n0(e.price), note: join(word, what + " not paid"), status: "open", date: e.date });
    cash("f", "out", n0(n * (Number(e.fuel) || 0)), "diesel", e.date, join("Fuel", what, word));
    cash("o", "out", n0(n * (Number(e.other) || 0)), "trip", e.date, join("Trip costs", what, word));
  } else if (e.kind === "tyres") cash("t", "out", n0(e.price), "tyres", e.date, join("Tyres", word), e.party);
  else if (e.kind === "repairs") cash("w", "out", n0(e.price), "workshop", e.date, join((e.items || []).map((x) => txt(x, 60)).join(", "), word) || "Repair", e.party);
  else if (e.kind === "allow") {
    const d = Math.max(1, Math.min(31, n0(e.days))), what = "Allowance · " + d + (d > 1 ? " days" : " day");
    cash("d", "out", d * n0(e.driver), "employee_pay", e.date, join(what, "Driver"), drv.name || "Driver");
    cash("b", "out", d * n0(e.boy), "employee_pay", e.date, join(what, "Turnboy"), "Turnboy");
    cash("m", "out", d * n0(e.misc), "trip", e.date, join(word || "Other costs", d + (d > 1 ? " days" : " day")));
  } else if (e.kind === "debt") {
    const pays = (Array.isArray(e.pays) ? e.pays : []).slice(0, 60), left = Math.max(0, n0(e.price) - pays.reduce((s, p) => s + n0(p.a), 0));
    const note = join(txt(e.what, 40), (e.items || []).map((x) => txt(x, 60)).join(", "), word);
    pays.forEach((p) => cash("p" + txt(p.i, 20).replace(/[^a-z0-9]/gi, ""), e.side === "owed" ? "in" : "out", n0(p.a), e.side === "owed" ? "load_income" : DEBT_CAT[e.what] || "other", p.d, join(e.side === "owed" ? "Invoice paid" : "Debt paid", note), e.party));
    if (left) out[e.side === "owed" ? "receivables" : "payables"].push({ id: "rm-" + id + "-" + (e.side === "owed" ? "r" : "y"), ...base, amountUgx: left, note: e.side === "owed" ? join(txt(e.party, 80), note) : note, payeeName: txt(e.party, 80), due: isDay(e.due) ? e.due : "", status: "open", date: e.date });
  }
  return out;
}

// write the given entries into the office book; only rows that really changed are touched
export async function saveToBook(kv, docs, ids) {
  await updateBook(kv, async (book) => {
    if (!book) return { write: false };
    const m = meta(book); let s = 0;
    const same = (a, b) => JSON.stringify({ ...a, _u: 0, _s: 0, invest: 0 }, Object.keys({ ...a, ...b }).sort()) === JSON.stringify({ ...b, _u: 0, _s: 0, invest: 0 }, Object.keys({ ...a, ...b }).sort());
    for (const id of ids) {
      const want = rowsFor(book, id, (docs["money/" + id] || {}).d), pre = "rm-" + id + "-";
      for (const coll of ["cash", "receivables", "payables"]) {
        const list = Array.isArray(book[coll]) ? book[coll] : (book[coll] = []), keep = new Set(want[coll].map((r) => r.id)), del = (m.del[coll] = m.del[coll] || {});
        for (const r of list.filter((x) => String(x.id).startsWith(pre) && !keep.has(x.id))) { s = s || ++m.seq; del[r.id] = { at: Date.now(), s }; list.splice(list.indexOf(r), 1); }
        for (const r of want[coll]) {
          const i = list.findIndex((x) => x.id === r.id);
          if (i >= 0 && same(list[i], r)) continue;
          s = s || ++m.seq; const rec = { ...r, ...(i >= 0 && list[i].invest ? { invest: true } : {}), _u: Date.now(), _s: s };
          if (i >= 0) list[i] = rec; else list.unshift(rec);
          delete del[r.id];
        }
      }
    }
    return s ? { book } : { write: false };
  });
}

// fleet money recorded in the app, in the roadmap's words
const KIND = { diesel: "fuel", fuel: "fuel", trip: "cost", road: "cost", labour: "cost", toll: "cost", food: "cost", to_driver: "cost", tyres: "tyres", workshop: "repairs", parts: "repairs", employee_pay: "allow" };
export function appRows(book) {
  const job = Object.fromEntries((book.jobs || []).map((j) => [j.id, j])), truck = Object.fromEntries((book.trucks || []).map((t) => [t.id, t])), float = Object.fromEntries((book.disbursements || []).map((f) => [f.id, f]));
  const stub = Object.fromEntries((book.payStubs || []).map((p) => [p.id, p])), client = Object.fromEntries((book.contractors || []).map((c) => [c.id, c]));
  const ofDriver = (id) => (book.trucks || []).find((t) => t.assignedDriverId === id), plate = (...ids) => { const t = ids.map((i) => truck[i]).find(Boolean); return t ? tail(t.plate) : ""; }, in27 = (d) => String(d || "").startsWith("2027-");
  const rows = [];
  for (const c of book.cash || []) {
    if (String(c.id).startsWith("rm-") || (c.tag || "overhead") !== "trucking" || !in27(c.date) || c.category === "advance_return" || (c.direction === "out" && c.refId && float[c.refId])) continue;
    const p = stub[c.refId], dt = ofDriver(c.driverId || (p && (p.personId || p.driverId)));
    rows.push({ i: c.id, d: c.date, t: plate(c.truckId, (job[c.jobId] || {}).truckId, p && p.truckId, dt && dt.id), k: c.direction === "in" ? (c.category === "other_income" ? "xin" : "in") : KIND[c.category] || "other", a: n0(c.amountUgx), n: txt(c.note, 120), w: txt(c.payeeName, 60) });
  }
  for (const f of book.disbursements || []) if ((f.tag || "trucking") === "trucking") for (const u of f.usages || []) {
    const d = u.date || f.date;
    if (!in27(d) || u.category === "moved") continue;
    const ft = ofDriver(f.toDriverId);
    rows.push({ i: "use-" + u.id, d, t: plate(u.truckId, (job[u.jobId] || {}).truckId, f.truckId, (job[f.jobId] || {}).truckId, ft && ft.id), k: KIND[u.category] || "other", a: n0(u.amountUgx), n: txt(u.note, 120), w: txt(u.payeeName, 60) });
  }
  for (const j of book.jobs || []) {
    const t = plate(j.truckId), d = String(j.deliveredAt || "").slice(0, 10), trips = j.payBasis === "count" ? (j.trips || []).filter((x) => x.ok).length : 1;
    if (in27(d) && trips) rows.push({ i: "n-" + j.id, d, t, k: "done", a: trips, n: "", w: "" });
    if ((["delivered", "invoiced"].includes(j.status) || j.invoice) && !j.paid && j.status !== "paid") { const a = n0(j.incomeUgx || j.rateUgx); if (a) rows.push({ i: "j-" + j.id, d: d || String(j.invoicedAt || "").slice(0, 10), t, k: "owed", a, n: "Load " + txt(j.code || j.id, 30), w: txt((client[j.contractorId] || {}).name, 60) }); }
  }
  for (const r of book.receivables || []) if (!String(r.id).startsWith("rm-") && r.status === "open" && r.tag === "trucking") rows.push({ i: r.id, d: r.date || "", t: plate(r.truckId, (job[r.jobId] || {}).truckId), k: "owed", a: n0(r.amountUgx), n: txt(r.note, 120), w: "" });
  return rows;
}
