// One-time clean start for the fleet (asked for by the owner on 1 January 2027).
// Fleet records from before 1 January 2027 are taken out of the office book. A full copy is kept first, under COPY_KEY.
// Not touched: cane, passion fruit and general records, trucks, drivers, logins, clients, tyres, service history, papers, parts, own money put in,
// and repairs that are not finished yet.
export const FRESH_ID = "fleet-2027", COPY_KEY = "backup/before-" + "fleet-2027";
const CUT = "2027-01-01";
// the day in Uganda, for a plain date or a full time
const day = (v) => { const s = String(v || ""); if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return ""; if (/T.*(Z|[+-]\d\d:\d\d)$/.test(s)) { const t = Date.parse(s); return t ? new Date(t + 108e5).toISOString().slice(0, 10) : ""; } return s.slice(0, 10); };
const arr = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const last = (...v) => v.flat().map(day).sort().pop() || "";
// a record with no date at all goes by when it was last saved
const old = (r, ...v) => { const d = last(...v); return d ? d < CUT : Number(r._u || 0) < Date.parse(CUT + "T00:00:00+03:00"); };

export function freshFleet(book, fuelNow) {
  const m = book._meta, drivers = new Set((book.drivers || []).map((d) => d.id));
  const fleet = (r) => (r.tag || "trucking") === "trucking", mine = (r) => r.tag === "trucking", rm = (r) => String(r.id).startsWith("rm-");
  const ended = (s) => ["done", "cancelled", "closed", "fixed"].includes(s);
  const s = ++m.seq, at = Date.now(), counts = {};
  const touch = (r) => { r._u = at; r._s = s; };
  // how much diesel each truck has now, so its tank does not lose count when the old daily entries go
  const litres = (t) => { try { const n = fuelNow(book, t); return Number.isFinite(n) ? n : null; } catch (e) { return null; } };
  const tanks = (book.trucks || []).map((t) => [t, litres(t)]);
  const drop = (coll, test) => {
    const list = Array.isArray(book[coll]) ? book[coll] : [], gone = list.filter((r) => r && r.id != null && test(r));
    if (!gone.length) return;
    const del = (m.del[coll] = m.del[coll] || {}), ids = new Set(gone.map((r) => r.id));
    gone.forEach((r) => { del[r.id] = { at, s }; });
    book[coll] = list.filter((r) => !(r && ids.has(r.id)));
    counts[coll] = gone.length;
  };
  // money given to the team: one that is still being spent this year keeps only this year's part
  (book.disbursements || []).filter(fleet).forEach((f) => {
    const was = arr(f.usages), now = was.filter((u) => day(u.date || f.date) >= CUT);
    if (day(f.date) < CUT && now.length && now.length < was.length) { f.amountUgx = Math.max(0, (Number(f.amountUgx) || 0) - was.filter((u) => !now.includes(u)).reduce((n, u) => n + (Number(u.amountUgx) || 0), 0)); f.usages = now; touch(f); }
  });
  const jobDays = (j) => [j.startDate, j.pickupAt, j.dropAt, j.deliveredAt, j.invoicedAt, j.paidAt, j.createdAt, arr(j.trips).map((t) => t.at)];
  drop("jobs", (r) => old(r, jobDays(r)));
  drop("jobsTrash", (r) => old(r, jobDays(r)));
  drop("bookings", (r) => old(r, r.date, r.pickupDate, r.pickupAt, r.startDate, r.createdAt, r.at));
  drop("cash", (r) => mine(r) && !rm(r) && old(r, r.date));
  drop("disbursements", (r) => fleet(r) && old(r, r.date, arr(r.usages).map((u) => u.date)));
  drop("moneyRequests", (r) => mine(r) && old(r, r.date, r.createdAt));
  drop("receivables", (r) => mine(r) && !rm(r) && old(r, r.date));
  drop("payables", (r) => mine(r) && !rm(r) && old(r, r.date));
  drop("payStubs", (r) => (r.role === "driver" || drivers.has(r.personId)) && old(r, r.paidAt, r.requestedAt, r.date, r.createdAt));
  drop("fuelLogs", (r) => old(r, r.date));
  drop("inspections", (r) => old(r, r.date));
  drop("issues", (r) => ended(r.status) && old(r, r.date, r.createdAt, r.at));
  drop("fleetTasks", (r) => ended(r.status) && old(r, r.date, r.createdAt, r.doneAt, r.closedAt));
  drop("notifications", (r) => old(r, r.createdAt) && (drivers.has(r.toDriverId) || ["scale", "task"].includes(r.type)));
  drop("dayLogs", (r) => !(["fault", "stop"].includes(r.kind) && !r.closedAt) && old(r, r.date, r.at, r.rollAt, r.pickupAt, r.loadAt, r.deliverAt, r.startAt, r.closedAt));
  const holding = new Set((book.disbursements || []).map((f) => f.toDriverId));
  (book.drivers || []).forEach((d) => { if (d.advanceUgx && !holding.has(d.id)) { d.advanceUgx = 0; touch(d); } });
  (book.trucks || []).forEach((t) => { if (["on_trip", "loading"].includes(t.status) && !(book.jobs || []).some((j) => j.truckId === t.id && !["delivered", "invoiced", "paid", "cancelled"].includes(j.status))) { t.status = "idle"; touch(t); } });
  if (counts.dayLogs || counts.fuelLogs) tanks.forEach(([t, f]) => { if (f !== null && !(t.fuelSet && t.fuelSet.t > at - 1000)) { t.fuelSet = { ...(t.fuelSet || {}), litres: Math.round(f), t: at }; touch(t); } });
  m.mig[FRESH_ID] = { at: new Date(at).toISOString(), n: Object.values(counts).reduce((a, b) => a + b, 0), counts };
  return m.mig[FRESH_ID];
}
