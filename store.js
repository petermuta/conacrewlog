const KEY_DB = "conacrew.db.v2";
const KEY_USER = "conacrew.user.v2";


function phoneKey(v) {
  let p = String(v || "").replace(/[^\d]/g, "");
  if (p.startsWith("256")) p = "0" + p.slice(3);
  if (p.length === 9) p = "0" + p;
  return p;
}
function ensureDriverLogins(db) {
  if (!db.users) db.users = [];
  if (!db.drivers) db.drivers = [];
  db.drivers.forEach((d) => {
    let u = d.userId && db.users.find((x) => x.id === d.userId);
    if (!u) u = db.users.find((x) => x.role === "driver" && x.driverId === d.id);
    if (!u) {
      u = { id: "u-" + d.id, name: d.name, phone: d.phone || "", pin: "", role: "driver", driverId: d.id, active: true };
      db.users.push(u);
    }
    d.userId = u.id;
    u.driverId = d.id;
    if (u.role !== "driver") u.role = "driver";
  });
  return db;
}
const plateKey = (p) => String(p || "").replace(/\s+/g, "").toUpperCase();
// One-time setup of the current fleet: Paul drives UA 764AN, Meddy drives UA 687BH.
function ensureRoster(db) {
  if (db.rosterV1) return false;
  const pairs = [["Paul", "UA 764AN"], ["Meddy", "UA 687BH"]];
  pairs.forEach(([first, plate]) => {
    let d = db.drivers.find((x) => new RegExp("^\\s*" + first + "\\b", "i").test(x.name || ""));
    if (!d) {
      d = { id: "d-" + first.toLowerCase(), name: first, phone: "", licenceClass: "CM", licenceExpiry: "", assignedTruckId: "", advanceUgx: 0, payType: "trip", monthRateUgx: 0 };
      db.drivers.push(d);
    }
    let t = db.trucks.find((x) => plateKey(x.plate) === plateKey(plate));
    if (!t) {
      t = { id: "t-" + plateKey(plate).toLowerCase(), plate, model: "Sinotruk HOWO", year: 2021, odometerKm: 0, kmPerLitre: 2.9, hp: 370, status: "idle", nextServiceKm: 0, insuranceExpiry: "", roadLicenceExpiry: "", assignedDriverId: "" };
      db.trucks.push(t);
    }
    db.trucks.forEach((x) => { if (x.assignedDriverId === d.id && x.id !== t.id) x.assignedDriverId = ""; });
    d.assignedTruckId = t.id;
    t.assignedDriverId = d.id;
  });
  ensureDriverLogins(db);
  db.rosterV1 = 1;
  return true;
}
// ---- dates: every record keeps the date it happened (default today, never in the future) ----
function todayStr() { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
// the team works on Uganda time, wherever the phone reading it is
function ugandaDay(at) { return new Date((at ? new Date(at).getTime() : Date.now()) + 3 * 3600e3).toISOString().slice(0, 10); }
function ugandaClock(at) { return new Date((at ? new Date(at).getTime() : Date.now()) + 3 * 3600e3).toISOString().slice(11, 16); }
function dayOf(body, key) {
  const v = String((body && body[key || "date"]) || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return todayStr();
  return v > todayStr() ? todayStr() : v;
}
// One load = one income line, whichever button recorded it
function recordJobIncome(db, job, amount, date, method, reference) {
  if (!amount) return null;
  // only what isn't in yet (a client may already have paid a deposit on the booking)
  const already = (db.cash || []).filter((c) => c.direction === "in" && (c.refId === job.id || c.jobId === job.id) && c.category !== "advance_return").reduce((s, c) => s + (Number(c.amountUgx) || 0), 0);
  const rest = amount - already;
  if (rest <= 0) return null;
  const c = (db.contractors || []).find((x) => x.id === job.contractorId);
  const row = { id: uid("k"), date: date || todayStr(), direction: "in", amountUgx: rest, tag: "trucking", category: "load_income", method: method || "invoice", reference: String(reference || "").slice(0, 60), note: "Load " + (job.code || job.id) + (job.cargo ? " · " + job.cargo : "") + (already ? " · balance" : ""), refId: job.id, jobId: job.id, truckId: job.truckId, payeeName: c ? c.name : "" };
  db.cash.unshift(row);
  return row;
}

// ---- sign-in security ----
const SESSION_HOURS = 24;
const MAX_TRIES = 5;
const isMainAdmin = (u) => !!u && u.role === "admin" && !u.assistant;
function deviceId() {
  let id = "";
  try { id = localStorage.getItem("conacrew.device") || ""; } catch (e) {}
  if (!id) {
    id = "dev-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    try { localStorage.setItem("conacrew.device", id); } catch (e) {}
  }
  return id;
}
function deviceLabel() {
  const ua = navigator.userAgent || "";
  const m = ua.match(/Android [\d.]+; ([^;)]+)/);
  const kind = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : m ? m[1].replace(/ Build.*/, "").trim() : /Android/.test(ua) ? "Android phone" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : /Linux|CrOS/.test(ua) ? "Computer" : "Phone";
  const br = /CriOS|Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : /Firefox/.test(ua) ? "Firefox" : "Browser";
  return kind + " · " + br;
}
function deviceOk(db, user, dev) {
  return (user.devices || []).some((d) => d.id === dev) || (db.trustedDevices || []).some((d) => d.id === dev);
}
function logSignIn(db, user, result, extra) {
  if (!db.loginLog) db.loginLog = [];
  db.loginLog.unshift({ at: new Date().toISOString(), userId: user ? user.id : "", name: user ? user.name : extra && extra.phone || "", result, device: deviceLabel(), deviceId: deviceId(), ...(extra || {}) });
  if (db.loginLog.length > 300) db.loginLog.length = 300;
}
// ---- phone storage: photos and voice notes are big; free space from old finished items if full ----
function stripMedia(db, olderThanDays) {
  const cut = new Date(Date.now() - olderThanDays * 864e5).toISOString().slice(0, 10);
  let n = 0;
  const strip = (o) => { if (!o) return; if (o.photos && Object.keys(o.photos).length) { o.photos = {}; n++; } if (o.voice) { o.voice = ""; n++; } if (o.photo) { o.photo = ""; n++; } o.mediaRemoved = true; };
  (db.fleetTasks || []).forEach((t) => { if (t.status === "closed" && String(t.closedAt || t.doneAt || "") < cut) { strip(t.reply); (t.history || []).forEach((h) => strip(h.reply)); } });
  (db.inspections || []).forEach((r) => { if (String(r.date || "") < cut) strip(r); });
  (db.issues || []).forEach((i) => { if (i.status !== "open" && String(i.date || i.createdAt || "") < cut) strip(i); });
  (db.disbursements || []).forEach((f) => { if (f.status === "closed" && String(f.closedAt || "") < cut) (f.usages || []).forEach(strip); });
  (db.fuelLogs || []).forEach((l) => { if (String(l.date || "") < cut) strip(l); });
  return n;
}
function storeBook(db) {
  const text = JSON.stringify(db);
  try { localStorage.setItem(KEY_DB, text); return db; } catch (e) {}
  for (const days of [60, 30, 14, 7, 0]) {
    if (!stripMedia(db, days)) continue;
    try { db.mediaTrimmedAt = new Date().toISOString(); localStorage.setItem(KEY_DB, JSON.stringify(db)); return db; } catch (e) {}
  }
  throw new Error("This phone's storage for Conacrew is full. Photos and voice notes from old finished items were removed but it is still full — ask the admin.");
}
const hasAdmin = (db) => !!(db && (db.users || []).some((u) => u.role === "admin"));
function pruneFleet(db) {
  ["users", "trucks", "drivers", "jobs", "jobsTrash", "fuelLogs", "fleetTasks", "inspections", "issues", "services", "disbursements", "contractors", "sellers", "mills", "caneBuys", "caneSales", "caneExpenses", "blocks", "farmWorks", "fruitSales", "cash", "payStubs", "notifications", "moneyRequests", "receivables", "harvests", "fieldLogs", "farmInputs", "docs", "bookings", "parts", "capital"].forEach((k) => {
    if (!db[k]) db[k] = [];
  });
  if (!db.blocks.length) {
    db.blocks = ["B1", "B2", "B3", "B4"].map((id) => ({ id, name: "Block " + id, acres: 0, status: "Producing" }));
  }
  ensureDriverLogins(db);
  return db;
}
function nextLoadCode(db, date, plate) {
  const day = date || todayStr();
  const md = day.slice(5, 7) + day.slice(8, 10);
  const mark = (String(plate || "").replace(/[^A-Za-z]/g, "").slice(-2) || "XX").toUpperCase();
  const prefix = mark + md + "_";
  const n = (db.jobs || []).filter((j) => String(j.code || "").startsWith(prefix)).length + 1;
  return prefix + String(n).padStart(2, "0");
}
function uid(prefix) {
  return prefix + "-" + Math.random().toString(36).slice(2, 8);
}

function deep(v) {
  return JSON.parse(JSON.stringify(v));
}

function estimateFuel(distanceKm, kmPerLitre, dieselUgx) {
  const litres = kmPerLitre > 0 ? distanceKm / kmPerLitre : 0;
  return { litres: Math.round(litres * 10) / 10, fuelUgx: Math.round(litres * dieselUgx) };
}
const HOWO = { 370: { emptyL100: 16, loadedL100: 34 }, 420: { emptyL100: 17, loadedL100: 36 } };
function howoRates(hp) { return Number(hp) >= 400 ? HOWO[420] : HOWO[370]; }
// litres per 100 km for one truck: its own figures when the office set them, else the HOWO figures for its engine
function truckRates(t) {
  const base = howoRates(t && typeof t === "object" ? t.hp : t);
  if (!t || typeof t !== "object") return { loaded: base.loadedL100, empty: base.emptyL100 };
  return { loaded: Number(t.loadedL100) || base.loadedL100, empty: Number(t.emptyL100) || base.emptyL100 };
}
// emptyKm at the empty rate, loadedKm at the loaded rate; hpOrTruck is the engine hp or the truck itself
function estimateTripFuel(emptyKm, loadedKm, hpOrTruck, dieselUgx) {
  const r = truckRates(hpOrTruck);
  const litres = ((Number(emptyKm) || 0) * r.empty + (Number(loadedKm) || 0) * r.loaded) / 100;
  return { litres: Math.round(litres * 10) / 10, fuelUgx: Math.round(litres * (Number(dieselUgx) || 0)) };
}
// what one load should burn: to the pickup and back empty, the haul loaded
function loadFuelExpected(j, t) {
  const haul = Number(j.kmHaul || j.km) || 0;
  const empty = (Number(j.kmToPickup) || 0) + haul; // run to the pickup, then back after tipping
  return estimateTripFuel(empty, haul, t, 0).litres;
}

function weekStart() {
  // Monday 00:00 of the current week
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
function daysFromToday(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (x) => String(x).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

const PAY_FIELDS = ["payPlan", "tripAllowanceUgx", "monthRateUgx", "perTripUgx", "perSaleUgx", "perSalePct", "payMethod", "payPhone", "bankName", "bankAccount", "accountName"];
function payProfile(rec) {
  const out = {};
  PAY_FIELDS.forEach((k) => { if (rec && rec[k] !== undefined && rec[k] !== "") out[k] = rec[k]; });
  return out;
}
function publicUser(user) {
  return { id: user.id, name: user.name, phone: user.phone, role: user.role, driverId: user.driverId, active: user.active, removedAt: user.removedAt || "", hasPin: !!user.pin, assistant: !!user.assistant, ...payProfile(user) };
}
// Who was paid and how. Mobile money needs a number, bank needs an account.
const METHOD_NAMES = { cash: "Cash", mtn_momo: "MTN MoMo", airtel_money: "Airtel Money", bank: "Bank transfer", mobile_money: "Mobile money" };
// EFRIS e-receipt from the supplier: its fiscal document number (FDN) and the supplier's TIN
function efrisFrom(body) {
  const out = {};
  const no = String(body.efrisNo || "").replace(/[^0-9A-Za-z-]/g, "").slice(0, 30);
  const tin = String(body.supplierTin || "").replace(/\D/g, "").slice(0, 12);
  if (no) out.efrisNo = no;
  if (tin) out.supplierTin = tin;
  return out;
}
const TAX_START = { company: "Conacrew Logistics Ltd", tin: "1049236818", vat: true, vatRate: 18, inclusive: true, tags: ["trucking"] };
function payeeFrom(body, required) {
  const p = {
    payeeName: String(body.payeeName || "").trim(),
    method: body.method || "cash",
    payeePhone: String(body.payeePhone || "").trim(),
    bankName: String(body.bankName || "").trim(),
    bankAccount: String(body.bankAccount || "").trim(),
    reference: String(body.reference || "").trim(),
  };
  if (required) {
    if (!p.payeeName) throw new Error("Enter the name of the person paid");
    if ((p.method === "mtn_momo" || p.method === "airtel_money") && !p.payeePhone) throw new Error("Enter the mobile money number");
    if (p.method === "bank" && (!p.bankName || !p.bankAccount)) throw new Error("Enter the bank and account number");
  }
  if (p.method !== "bank") { p.bankName = ""; p.bankAccount = ""; }
  if (p.method === "bank" || p.method === "cash") p.payeePhone = p.method === "cash" ? p.payeePhone : "";
  Object.assign(p, efrisFrom(body));
  return p;
}
function weekStartOf(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function homeFor(role) {
  return {
    admin: "app.html#home",
    driver: "app.html#drive",
    cane_manager: "app.html#cane-cal",
    passion_manager: "app.html#passion-cal",
  }[role];
}

function adminKpis(db) {
  const start = weekStart();
  const cashWeek = db.cash
    .filter((c) => new Date(c.date) >= start)
    .reduce((s, c) => s + (c.direction === "in" ? c.amountUgx : -c.amountUgx), 0);
  const tasks = db.fleetTasks || [];
  return {
    cashWeek,
    onRoad: db.trucks.filter((t) => t.status === "on_trip").length,
    idle: db.trucks.filter((t) => t.status === "idle").length,
    workshop: db.trucks.filter((t) => t.status === "workshop").length,
    openTasks: tasks.filter((t) => !["done", "cancelled"].includes(t.status)).length,
    incomingReports: (db.issues || []).filter((i) => i.status === "open" || i.status === "replied").length,
    bought: db.caneBuys
      .filter((b) => !["settled", "seller_paid"].includes(b.status))
      .reduce((s, b) => s + b.expectedTonnes, 0),
    harvestKg: db.harvests.filter((h) => new Date(h.date) >= start).reduce((s, h) => s + h.kg, 0),
  };
}

function caneKpis(db) {
  return {
    bought: db.caneBuys.reduce((s, b) => s + (b.millTonnes || b.expectedTonnes), 0),
    sold: db.caneBuys.reduce((s, b) => s + (b.millTonnes || 0), 0),
    oweSellers: db.caneBuys.filter((b) => !b.sellerPaid).reduce((s, b) => s + b.buyPriceUgx, 0),
    millOwes: db.caneBuys.filter((b) => b.millSaleUgx && !b.millPaid).reduce((s, b) => s + (b.millSaleUgx || 0), 0),
    moving: db.caneBuys.filter((b) => ["cutting", "loading", "in_transit"].includes(b.status)).length,
  };
}

function farmWorksOf(db) {
  return db.farmWorks || [];
}
function harvestedKg(db) {
  const works = farmWorksOf(db);
  if (works.length) return works.filter((w) => w.kind === "harvest").reduce((s, w) => s + (Number(w.kg) || 0), 0);
  return (db.harvests || []).reduce((s, h) => s + (Number(h.kg) || 0), 0);
}
function soldKg(db) {
  return (db.fruitSales || []).reduce((s, x) => s + (Number(x.kg) || 0), 0);
}
function fruitStock(db) {
  return Math.max(0, harvestedKg(db) - soldKg(db));
}
function workCost(db) {
  return farmWorksOf(db).reduce((s, w) => s + (Number(w.costUgx) || 0), 0);
}
function passionKpis(db) {
  const start = weekStart();
  const works = farmWorksOf(db);
  return {
    stockKg: fruitStock(db),
    harvestedKg: harvestedKg(db),
    soldKg: soldKg(db),
    weekKg: works.filter((w) => w.kind === "harvest" && new Date(w.date) >= start).reduce((s, w) => s + (Number(w.kg) || 0), 0),
    weekSales: (db.fruitSales || []).filter((h) => new Date(h.date) >= start).reduce((s, h) => s + (h.amountUgx || 0), 0),
    workCost: workCost(db),
  };
}

function buildAlerts(db) {
  const alerts = [];
  const dueBy = daysFromToday(30); // warn 30 days ahead
  for (const t of db.trucks) {
    if (t.odometerKm >= t.nextServiceKm - 4000) {
      alerts.push({ id: "svc-" + t.id, tone: "warn", text: t.plate + " is near service", href: "#trucks" });
    }
  }
  for (const b of db.caneBuys) {
    if (["cutting", "loading"].includes(b.status)) {
      alerts.push({
        id: "cane-" + b.id,
        tone: "bad",
        text: "Cane " + b.id.toUpperCase() + " must move within 24 hours",
        href: "#cane/" + b.id,
      });
    }
  }
  const mites = db.fieldLogs.find((f) => f.tag === "mites");
  if (mites) alerts.push({ id: "mites", tone: "warn", text: mites.blockId + " has a mite note", href: "#passion" });
  for (const t of db.trucks) {
    if (t.insuranceExpiry && t.insuranceExpiry <= dueBy) {
      alerts.push({ id: "ins-" + t.id, tone: "warn", text: t.plate + " insurance due " + t.insuranceExpiry, href: "#trucks" });
    }
    if (t.roadLicenceExpiry && t.roadLicenceExpiry <= dueBy) {
      alerts.push({ id: "lic-" + t.id, tone: "bad", text: t.plate + " road licence due " + t.roadLicenceExpiry, href: "#trucks" });
    }
  }
  for (const task of (db.fleetTasks || []).filter((x) => !["done", "cancelled"].includes(x.status))) {
    const truck = db.trucks.find((t) => t.id === task.truckId);
    alerts.push({
      id: "task-" + task.id,
      tone: task.priority === "urgent" ? "bad" : "warn",
      text: (truck?.plate || "Truck") + ": " + task.title,
      href: "#trucks",
    });
  }
  const soon = todayStr().slice(0, 10);
  const in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  (db.docs || []).filter((x) => x.expiry && x.expiry <= in30).forEach((x) => {
    alerts.push({ id: "doc-" + x.id, tone: x.expiry < soon ? "bad" : "warn", text: x.title + (x.expiry < soon ? " expired " : " expires ") + x.expiry, href: { trucking: "#trucks-docs", sugarcane: "#cane-docs", passion: "#passion-docs" }[x.tag] });
  });
  return alerts.slice(0, 12);
}

function statement(db) {
  const books = {};
  for (const tag of ["trucking", "sugarcane", "passion", "overhead"]) {
    books[tag] = { in: 0, out: 0, profit: 0 };
  }
  for (const c of db.cash || []) {
    const tag = books[c.tag] ? c.tag : "overhead";
    if (c.direction === "in") books[tag].in += c.amountUgx || 0;
    else books[tag].out += c.amountUgx || 0;
  }
  for (const tag of Object.keys(books)) books[tag].profit = books[tag].in - books[tag].out;
  const owed = (db.receivables || []).filter((r) => r.status === "open").reduce((s, r) => s + (r.amountUgx || 0), 0);
  const inAll = Object.values(books).reduce((s, b) => s + b.in, 0);
  const outAll = Object.values(books).reduce((s, b) => s + b.out, 0);
  return { books, inAll, outAll, profit: inAll - outAll, owed };
}

function scopedDb(db, user) {
  if (user.role === "admin") {
    return {
      role: user.role,
      me: publicUser(user),
      users: (db.users || []).map((u) => (user.assistant ? publicUser(u) : { ...publicUser(u), pinLen: String(u.pin || "").length, devices: u.devices || [], pendingDevices: u.pendingDevices || [], locked: !!u.lockedAt, failCount: u.failCount || 0 })),
      loginLog: user.assistant ? [] : (db.loginLog || []).slice(0, 60),
      trustedDevices: user.assistant ? [] : db.trustedDevices || [],
      docs: db.docs || [],
      bookings: db.bookings || [],
      parts: db.parts || [],
      capital: db.capital || [],
      payInfo: db.payInfo || null,
      pricing: db.pricing || null,
      taxInfo: { ...TAX_START, ...(db.taxInfo || {}) },
      dieselDefaultUgx: db.dieselDefaultUgx,
      trucks: db.trucks,
      drivers: db.drivers,
      contractors: db.contractors,
      jobs: db.jobs,
      jobsTrash: db.jobsTrash || [],
      inspections: db.inspections || [],
      payStubs: db.payStubs || [],
      cargoTypes: db.cargoTypes || [],
      fuelLogs: db.fuelLogs,
      sellers: db.sellers,
      mills: db.mills,
      caneBuys: db.caneBuys,
      blocks: db.blocks,
      fieldLogs: db.fieldLogs,
      harvests: db.harvests,
      fruitSales: db.fruitSales,
      farmInputs: db.farmInputs,
      farmWorks: db.farmWorks || [],
      stockKg: fruitStock(db),
      cash: db.cash,
      receivables: db.receivables || [],
      disbursements: db.disbursements || [],
      caneSales: db.caneSales || [],
      caneExpenses: db.caneExpenses || [],
      moneyRequests: db.moneyRequests || [],
      statement: statement(db),
      dayLogs: db.dayLogs || [],
      fleetTasks: db.fleetTasks || [],
      issues: db.issues || [],
      services: db.services || [],
      notifications: db.notifications || [],
      alerts: buildAlerts(db),
      kpis: adminKpis(db),
    };
  }
  if (user.role === "driver") {
    if (!user.driverId) throw new Error("No access");
    const myId = user.driverId;
    const jobs = db.jobs.filter((j) => j.driverId === myId).map(({ materialCostUgx, driverPayUgx, ...j }) => j);
    const myDriver = db.drivers.find((d) => d.id === myId);
    if (!myDriver || myDriver.userId !== user.id) throw new Error("No access");
    const rawTruck = db.trucks.find((t) => t.id === myDriver.assignedTruckId) || null;
    const truck = rawTruck
      ? {
          id: rawTruck.id,
          plate: rawTruck.plate,
          model: rawTruck.model,
          odometerKm: rawTruck.odometerKm,
          kmPerLitre: rawTruck.kmPerLitre,
          hp: rawTruck.hp || 370, loadedL100: rawTruck.loadedL100 || "", emptyL100: rawTruck.emptyL100 || "",
          status: rawTruck.status,
        }
      : null;
    return {
      role: user.role,
      me: publicUser(user),
      driver: {
        id: myDriver.id,
        name: myDriver.name,
        phone: myDriver.phone,
        licenceClass: myDriver.licenceClass,
        licenceExpiry: myDriver.licenceExpiry,
        assignedTruckId: myDriver.assignedTruckId,
        advanceUgx: myDriver.advanceUgx,
        payType: myDriver.payType || "trip",
        monthRateUgx: myDriver.monthRateUgx || 0,
        ...payProfile(myDriver),
      },
      truck,
      jobs,
      fuelLogs: db.fuelLogs.filter((f) => f.driverId === myId),
      contractors: (db.contractors || []).map((c) => ({ id: c.id, name: c.name, phone: c.phone || "" })),
      cargoTypes: db.cargoTypes || [],
      dieselDefaultUgx: db.dieselDefaultUgx,
      inspections: (db.inspections || []).filter((x) => x.driverId === myId),
      dayLogs: (db.dayLogs || []).filter((x) => x.driverId === myId),
      fleetTasks: (db.fleetTasks || []).filter((t) => t.driverId === myId),
      issues: (db.issues || []).filter((i) => i.driverId === myId).map(({ repair, ...i }) => (repair ? { ...i, repair: { date: repair.date } } : i)),
      notifications: (db.notifications || []).filter((n) => n.toDriverId === myId && n.status !== "cleared"),
      disbursements: (db.disbursements || []).filter((x) => x.toDriverId === myId),
      moneyRequests: (db.moneyRequests || []).filter((r) => r.driverId === myId),
      payStubs: (db.payStubs || []).filter((x) => x.personId === myId),
      docs: (db.docs || []).filter((x) => x.byId === user.id || (truck && x.truckId === truck.id && ["licence", "truck_papers"].includes(x.type))),
    };
  }
  if (user.role === "cane_manager") {
    return {
      role: user.role,
      me: publicUser(user),
      dieselDefaultUgx: db.dieselDefaultUgx,
      sellers: db.sellers,
      mills: db.mills,
      caneBuys: db.caneBuys,
      caneSales: db.caneSales || [],
      caneExpenses: db.caneExpenses || [],
      moneyRequests: (db.moneyRequests || []).filter((r) => r.tag === "sugarcane" && (!r.userId || r.userId === user.id)),
      disbursements: (db.disbursements || []).filter((x) => x.tag === "sugarcane" && x.toUserId === user.id),
      docs: (db.docs || []).filter((x) => x.tag === "sugarcane"),
      jobs: [],
      kpis: caneKpis(db),
      payStubs: (db.payStubs || []).filter((x) => x.role === "cane_manager"),
    };
  }
  return {
    role: user.role,
    me: publicUser(user),
    blocks: db.blocks,
    fieldLogs: db.fieldLogs,
    harvests: db.harvests,
    fruitSales: db.fruitSales,
    farmInputs: db.farmInputs,
    farmWorks: db.farmWorks || [],
    stockKg: fruitStock(db),
    kpis: passionKpis(db),
    payStubs: (db.payStubs || []).filter((x) => x.role === "passion_manager"),
    moneyRequests: (db.moneyRequests || []).filter((r) => r.tag === "passion" && r.userId === user.id),
    disbursements: (db.disbursements || []).filter((x) => x.tag === "passion" && x.toUserId === user.id),
    docs: (db.docs || []).filter((x) => x.tag === "passion"),
    jobs: [],
  };
}

function roleAllowedAction(role, action) {
  const map = {
    admin: ["delete_day_log", "close_day_log", "delete_float_use", "delete_float", "settle_pay", "review_inspection", "repair_issue", "unshop_issue", "tidy_parts", "set_client_fuel", "make_per_trip", "edit_repair", "save_capital", "delete_capital", "delete_cash", "add_income", "set_invest", "add_trip", "undo_trip", "remove_trip", "approve_trip", "end_trips", "update_farm_work", "delete_farm_work", "update_pay", "delete_pay", "update_cane_sale", "remove_driver", "save_taxinfo", "save_client_tax", "set_efris", "save_load_costs", "quote_booking", "decline_booking", "note_booking", "booking_payment", "trash_booking", "restore_booking", "purge_booking", "seen_doc", "save_pricing", "save_payinfo", "trust_device", "untrust_device", "save_doc", "delete_doc", "review_fleet_task", "approve_device", "reject_device", "remove_device", "unlock_login", "finalize_request", "close_advance", "move_advance", "decline_advance", "save_login", "pay_worker", "save_pay_profile", "pay_stub", "create_job", "update_job", "add_contractor", "save_truck", "save_driver", "mark_job_paid", "log_scale", "log_invoice", "add_cargo_type", "trash_job", "restore_job", "purge_job", "log_fuel", "create_cane_buy", "update_cane_buy", "record_mill", "pay_seller", "create_cane_sale", "log_cane_expense", "request_money", "decide_request", "log_harvest", "add_field_log", "log_farm_work", "create_fruit_sale", "record_sale_pay", "record_sale_expense", "add_cash", "record_receipt", "send_float", "create_fleet_task", "update_fleet_task", "log_service", "report_issue", "reply_issue"],
    driver: ["add_day_log", "close_day_log", "delete_day_log", "add_trip", "undo_trip", "remove_trip", "end_trips", "log_spend", "read_note", "save_doc", "delete_doc", "request_advance", "submit_inspect", "request_pay", "update_job", "log_fuel", "ack_fleet_task", "complete_fleet_task", "report_issue", "ack_float", "log_float_use", "log_trip_result", "create_job", "add_contractor", "mark_job_paid", "log_scale", "log_invoice", "add_cargo_type", "trash_job"],
    cane_manager: ["log_spend", "update_cane_sale", "save_doc", "delete_doc", "request_advance", "ack_float", "log_float_use", "log_direct_spend", "request_pay", "create_cane_buy", "update_cane_buy", "record_mill", "pay_seller", "create_cane_sale", "log_cane_expense", "request_money"],
    passion_manager: ["update_farm_work", "delete_farm_work", "log_spend", "save_doc", "delete_doc", "request_advance", "ack_float", "log_float_use", "log_direct_spend", "request_pay", "log_harvest", "add_field_log", "log_farm_work", "create_fruit_sale", "record_sale_pay", "record_sale_expense"],
  };
  return (map[role] || []).includes(action);
}

const TAG_OF_ROLE = { driver: "trucking", cane_manager: "sugarcane", passion_manager: "passion" };
function ownsFloat(fl, user) {
  if (user.role === "admin") return true;
  if (user.role === "driver") return fl.toDriverId === user.driverId;
  return fl.toUserId === user.id && fl.tag === TAG_OF_ROLE[user.role];
}
// Manager spending: from a float (breakdown only) or from cash on hand such as sale money (counted as money out).
function spendFromAdvanceOrCash(db, user, body, tag, refs) {
  if (body.floatId) {
    const fl = (db.disbursements || []).find((x) => x.id === body.floatId);
    if (!fl || !ownsFloat(fl, user)) throw new Error("Float not found");
    return { use: addFloatUse(db, fl, body, user) };
  }
  const amount = Number(body.amountUgx) || 0;
  if (amount <= 0) throw new Error("Enter the amount");
  const payee = payeeFrom({ ...body, method: body.method || "cash" }, !!body.payeeName || user.role !== "admin");
  const row = { id: uid("k"), date: dayOf(body), direction: "out", amountUgx: amount, tag, category: body.category || "other", note: String(body.note || "").trim(), source: user.role === "admin" ? "office" : "cash_on_hand", by: user.name, ...payee, ...(refs || {}) };
  db.cash.unshift(row);
  return { cash: row };
}

// Where a work cost is paid from. Three choices, and each shilling is counted once:
//   "adv:<floatId>"            float still on hand  -> becomes float spending (no new money out)
//   "use:<floatId>:<usageId>"  spending already recorded from a float but not yet given to a block/buy/load -> assigned only
//   ""                         cash on hand / office  -> new money out
function unassignedOf(u) { return u.blockId || u.caneBuyId || u.jobId ? 0 : Math.max(0, (Number(u.amountUgx) || 0) - (Number(u.assignedUgx) || 0)); }
function payFromSource(db, user, body, tag, amount, link, spend) {
  const src = String(body.source || (body.floatId ? "adv:" + body.floatId : ""));
  if (src.startsWith("use:")) {
    const [, fid, uidv] = src.split(":");
    const fl = (db.disbursements || []).find((x) => x.id === fid);
    if (!fl || !ownsFloat(fl, user) || (fl.tag || "trucking") !== tag) throw new Error("Float not found");
    const u = (fl.usages || []).find((x) => x.id === uidv);
    if (!u) throw new Error("Spending not found");
    const free = unassignedOf(u);
    if (amount > free + 0.5) throw new Error("Only UGX " + free.toLocaleString("en-UG") + " of that spending is still unassigned");
    u.assignedUgx = (Number(u.assignedUgx) || 0) + amount;
    (u.assigned = u.assigned || []).push({ ...link, amountUgx: amount, at: todayStr() });
    return { floatId: fl.id, usageId: u.id, assigned: true };
  }
  if (src.startsWith("adv:")) {
    const fl = (db.disbursements || []).find((x) => x.id === src.slice(4));
    if (!fl || !ownsFloat(fl, user) || (fl.tag || "trucking") !== tag) throw new Error("Float not found");
    if (fl.status === "sent" && user.role !== "admin") { fl.status = "received"; fl.receivedAt = todayStr(); }
    const use = addFloatUse(db, fl, { ...spend, amountUgx: amount, ...link }, user);
    return { floatId: fl.id, usageId: use && use.id };
  }
  const done = spendFromAdvanceOrCash(db, user, { ...spend, floatId: "", amountUgx: amount }, tag, link);
  return { cashId: done.cash && done.cash.id };
}
// Draw a cost from the float balance: first float money already spent but not yet given to a block/buy/load
// (only when useSpent), then money still on hand (oldest float first). Returns what came from the float;
// the caller pays any rest from cash on hand. Each shilling is used once.
function advancePool(db, user, tag) { return (db.disbursements || []).filter((f) => (f.tag || "trucking") === tag && f.status !== "closed" && ownsFloat(f, user)); }
function advanceAvailable(db, user, tag, useSpent) {
  return advancePool(db, user, tag).reduce((a, f) => {
    const used = (f.usages || []).reduce((t, u) => t + (u.amountUgx || 0), 0);
    const hand = f.status === "sent" && user.role === "admin" ? 0 : Math.max(0, f.amountUgx - used - (f.returnedUgx || 0) - (f.movedUgx || 0));
    return a + hand + (useSpent ? (f.usages || []).reduce((t, u) => t + unassignedOf(u), 0) : 0);
  }, 0);
}
function drawAdvance(db, user, tag, amount, o) {
  let need = amount, got = 0; const parts = [];
  const pool = advancePool(db, user, tag).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (o.useSpent) {
    const same = (k) => o.cat && String(k || "").slice(0, 4) === String(o.cat).slice(0, 4);
    const spent = pool.flatMap((f) => (f.usages || []).map((u) => ({ f, u }))).filter(({ u }) => unassignedOf(u) > 0).sort((a, b) => (same(b.u.category) ? 1 : 0) - (same(a.u.category) ? 1 : 0));
    for (const { f, u } of spent) {
      if (need <= 0) break;
      const take = Math.min(need, unassignedOf(u));
      u.assignedUgx = (Number(u.assignedUgx) || 0) + take;
      (u.assigned = u.assigned || []).push({ ...o.link, amountUgx: take, at: todayStr() });
      parts.push({ floatId: f.id, usageId: u.id, amountUgx: take, kind: "spent" }); need -= take; got += take;
    }
  }
  for (const f of pool) {
    if (need <= 0) break;
    if (f.status === "sent") { if (user.role === "admin") continue; f.status = "received"; f.receivedAt = todayStr(); }
    const used = (f.usages || []).reduce((t, u) => t + (u.amountUgx || 0), 0);
    const left = Math.max(0, f.amountUgx - used - (f.returnedUgx || 0) - (f.movedUgx || 0));
    if (left <= 0) continue;
    const take = Math.min(need, left), share = amount ? take / amount : 1;
    const use = addFloatUse(db, f, { ...o.spend, ...o.link, amountUgx: take, litres: o.spend && o.spend.litres ? Math.round(Number(o.spend.litres) * share * 10) / 10 : 0 }, user);
    parts.push({ floatId: f.id, usageId: use.id, amountUgx: take, kind: "hand" }); need -= take; got += take;
  }
  return { fromAdvance: got, rest: need, parts };
}
// Passion work cost: from the float balance (spent-not-assigned first, then on hand) or cash on hand
function payWorkCost(db, user, rec, body) {
  Object.assign(rec, { fromAdvanceUgx: 0, fromCashUgx: 0, advParts: [], cashId: "", floatId: "", usageId: "", paidFrom: "" });
  if (!(rec.costUgx > 0)) return;
  const spend = { category: rec.kind, payeeName: body.payeeName || "Farm workers", method: body.method || "cash", payeePhone: body.payeePhone || "", note: (rec.note || rec.kind) + " · Block " + (rec.blockId || ""), photo: body.photo || "", date: rec.date };
  if (body.source === "advance") {
    const d = drawAdvance(db, user, "passion", rec.costUgx, { useSpent: true, cat: rec.kind, link: { blockId: rec.blockId, workId: rec.id }, spend });
    const cash = d.rest > 0 ? spendFromAdvanceOrCash(db, user, { ...spend, floatId: "", amountUgx: d.rest, note: spend.note + " · float ran out" }, "passion", { blockId: rec.blockId, refId: rec.id }).cash : null;
    Object.assign(rec, { fromAdvanceUgx: d.fromAdvance, fromCashUgx: d.rest, advParts: d.parts, cashId: cash ? cash.id : "", paidFrom: d.rest ? (d.fromAdvance ? "mixed" : "cash") : "advance" });
  } else {
    const how = payFromSource(db, user, body, "passion", rec.costUgx, { blockId: rec.blockId, refId: rec.id }, spend);
    Object.assign(rec, { floatId: how.floatId || "", usageId: how.usageId || "", cashId: how.cashId || "", paidFrom: how.assigned || how.floatId ? "advance" : "cash" });
  }
}
// Put back whatever a work record took: float spending is released, assignments undone, cash lines removed
function undoWorkCost(db, rec) {
  const fls = db.disbursements || [];
  const resettle = (fl) => { const used = (fl.usages || []).reduce((t, u) => t + (u.amountUgx || 0), 0); if (fl.status === "spent" && used < fl.amountUgx) fl.status = "received"; };
  const unassign = (u, amt) => { u.assignedUgx = Math.max(0, (Number(u.assignedUgx) || 0) - amt); const i = (u.assigned || []).findIndex((a) => a.workId === rec.id || (a.blockId === rec.blockId && Math.abs((a.amountUgx || 0) - amt) < 1)); if (i >= 0) u.assigned.splice(i, 1); };
  const dropUse = (fl, uidv) => { fl.usages = (fl.usages || []).filter((u) => u.id !== uidv); resettle(fl); };
  (rec.advParts || []).forEach((pt) => { const fl = fls.find((f) => f.id === pt.floatId); if (!fl) return; if (pt.kind === "spent") { const u = (fl.usages || []).find((x) => x.id === pt.usageId); if (u) unassign(u, pt.amountUgx); } else dropUse(fl, pt.usageId); });
  if (!(rec.advParts || []).length && rec.floatId) { // older records
    const fl = fls.find((f) => f.id === rec.floatId);
    if (fl) {
      const u = rec.usageId ? (fl.usages || []).find((x) => x.id === rec.usageId) : (fl.usages || []).find((x) => (x.amountUgx || 0) === rec.costUgx && String(x.note || "").includes("Block " + rec.blockId));
      if (u) { if ((u.assigned || []).some((a) => a.blockId === rec.blockId)) unassign(u, rec.costUgx); else dropUse(fl, u.id); }
    }
  }
  db.cash = (db.cash || []).filter((c) => !(c.id && c.id === rec.cashId) && !(c.refId === rec.id && c.direction === "out"));
}
// Spending recorded against a float. It explains where the float went; the money
// already left the business when the float was sent, so no new cash line is added.
function addFloatUse(db, fl, body, user) {
  if (fl.status === "sent") throw new Error("Confirm you received this float first");
  if (fl.status === "closed") throw new Error("This float is closed");
  const amount = Number(body.amountUgx) || 0;
  if (amount <= 0) throw new Error("Enter the amount spent");
  const usedSoFar = (fl.usages || []).reduce((t, u) => t + (u.amountUgx || 0), 0);
  const left = fl.amountUgx - usedSoFar - (fl.returnedUgx || 0) - (fl.movedUgx || 0);
  if (amount > left + 0.5) throw new Error("Only UGX " + left.toLocaleString("en-UG") + " left on this float");
  const payee = payeeFrom({ ...body, method: body.method || "cash" }, true);
  const use = {
    id: uid("fu"), amountUgx: amount, category: body.category || "other",
    note: String(body.note || "").trim(), date: dayOf(body),
    photo: body.photo || "", litres: Number(body.litres) || 0, ...payee,
    ...(body.blockId ? { blockId: body.blockId } : {}), ...(body.caneBuyId ? { caneBuyId: body.caneBuyId } : {}), ...(body.jobId ? { jobId: body.jobId } : {}),
  };
  fl.usages = fl.usages || [];
  fl.usages.unshift(use);
  fl.status = usedSoFar + amount >= fl.amountUgx ? "spent" : "received";
  if (use.category === "diesel" && use.litres > 0) {
    db.fuelLogs.unshift({ id: uid("f"), truckId: fl.truckId, driverId: fl.toDriverId, litres: use.litres, amountUgx: amount, odometerKm: Number(body.odometerKm) || 0, station: payee.payeeName, date: use.date, floatId: fl.id });
    const truck = db.trucks.find((t) => t.id === fl.truckId);
    if (truck && Number(body.odometerKm) > (truck.odometerKm || 0)) truck.odometerKm = Number(body.odometerKm);
  }
  return use;
}

function parseRepairParts(body) {
  const num = (v) => Math.max(0, Math.round(Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")) || 0)), txt = (v) => String(v || "").trim();
  let rows = body.parts; if (typeof rows === "string") { try { rows = JSON.parse(rows); } catch (e) { rows = []; } }
  return (Array.isArray(rows) ? rows : []).map((x) => ({ pid: txt(x.pid), name: txt(x.name), purpose: txt(x.purpose), supplier: txt(x.supplier), phone: txt(x.phone), qty: Math.max(1, num(x.qty) || 1), priceUgx: num(x.priceUgx), priceMode: x.priceMode === "each" ? "each" : "total", fixedBy: txt(x.fixedBy), fixerPhone: txt(x.fixerPhone), chargeUgx: num(x.chargeUgx), photo: x.photo || "" })).filter((x) => x.name).map(partMoney);
}
// "total" = what was paid for all of them (prices can differ); "each" = one price times qty
function partMoney(x) {
  const partUgx = x.priceMode === "each" ? x.qty * x.priceUgx : x.priceUgx;
  const { priceMode, ...v } = x;
  return { ...v, partUgx, priceUgx: Math.round(partUgx / x.qty), totalUgx: partUgx + x.chargeUgx };
}
function applyAction(db, user, body) {
  const action = body.action;
  if (!roleAllowedAction(user.role, action)) throw new Error("No access");
  if (!db.fleetTasks) db.fleetTasks = [];
  if (!db.notifications) db.notifications = [];
  if (!db.issues) db.issues = [];
  if (!db.services) db.services = [];

  if (user.role === "driver") {
    if (!user.driverId) throw new Error("No access");
    const mine = db.drivers.find((d) => d.id === user.driverId && d.userId === user.id);
    if (!mine) throw new Error("No access");
    if (action === "update_job" || action === "mark_job_paid" || action === "log_trip_result" || action === "log_scale" || action === "log_invoice") {
      const job = db.jobs.find((j) => j.id === body.id);
      if (!job || job.driverId !== user.driverId) throw new Error("No access");
    }
    if (action === "save_doc") {
      body.truckId = mine.assignedTruckId || "";
      if (body.jobId && !db.jobs.some((j) => j.id === body.jobId && j.driverId === user.driverId)) body.jobId = "";
    }
    if (action === "ack_fleet_task" || action === "complete_fleet_task") {
      const task = db.fleetTasks.find((t) => t.id === body.id);
      if (!task || task.driverId !== user.driverId) throw new Error("No access");
    }
    if (action === "log_fuel" || action === "report_issue") {
      if (body.truckId && body.truckId !== mine.assignedTruckId) throw new Error("No access");
    }
    if (action === "ack_float" || action === "log_float_use") {
      const fl = (db.disbursements || []).find((x) => x.id === body.id);
      if (!fl || fl.toDriverId !== user.driverId) throw new Error("No access");
    }
    if (action === "create_job") {
      body.driverId = user.driverId;
      body.truckId = mine.assignedTruckId || body.truckId;
    }
    if (action === "trash_job") {
      const job = db.jobs.find((j) => j.id === body.id);
      if (!job || job.driverId !== user.driverId) throw new Error("No access");
      if (job.paid || job.incomeUgx) throw new Error("Paid load stays. Ask the admin.");
      if (job.fromOffice || job.bookingId || job.source !== "driver") throw new Error("Loads from the office stay. Ask the office to remove it.");
    }
    if (body.driverId && body.driverId !== user.driverId) throw new Error("No access");
  }

  if (action === "save_pricing") {
    const n = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(String(v || "").replace(/[^\d.]/g, "")) || 0));
    db.pricing = { marginPct: n(body.marginPct, 0, 300), wearPerKm: n(body.wearPerKm, 0, 20000), driverPerTrip: n(body.driverPerTrip, 0, 5e6), extraPerTrip: n(body.extraPerTrip, 0, 5e7), minTrip: n(body.minTrip, 0, 1e8), updatedAt: new Date().toISOString(), by: user.name };
    if (Number(body.dieselUgx) > 0) db.dieselDefaultUgx = n(body.dieselUgx, 1000, 20000);
  }
  if (action === "save_payinfo") {
    if (!isMainAdmin(user)) throw new Error("Only the main admin can change payment details");
    const t = (v, n) => String(v || "").trim().slice(0, n || 80);
    db.payInfo = { airtel: { number: t(body.airtelNumber, 20), name: t(body.airtelName) }, bank: { bank: t(body.bankName), name: t(body.bankAccountName), account: t(body.bankAccount, 30), code: t(body.bankCode, 20) } };
  }
  // a closed booking that never became a load can go to the trash; restore or delete it from there
  if (action === "trash_booking" || action === "restore_booking" || action === "purge_booking") {
    const bk = (db.bookings || []).find((x) => x.id === body.id);
    if (!bk) throw new Error("Booking not found");
    if (bk.jobId || !["declined", "client_declined"].includes(bk.status)) throw new Error("Only closed bookings without a load can be removed");
    if (action === "trash_booking") bk.trashed = { at: todayStr(), by: user.name };
    if (action === "restore_booking") delete bk.trashed;
    if (action === "purge_booking") { if (!bk.trashed) throw new Error("Move it to trash first"); db.bookings = db.bookings.filter((x) => x.id !== bk.id); }
    if (action !== "purge_booking") bk.updatedAt = new Date().toISOString();
  }
  if (action === "booking_payment") {
    const bk = (db.bookings || []).find((x) => x.id === body.id);
    if (!bk) throw new Error("Booking not found");
    const at = new Date().toISOString();
    const c = bk.client || {};
    const job = bk.jobId ? db.jobs.find((j) => j.id === bk.jobId) : null;
    const cashIn = (amt, what, method, ref) => { db.cash.unshift({ id: uid("k"), date: todayStr(), direction: "in", amountUgx: amt, tag: "trucking", category: "load_income", method: method || "cash", reference: ref || "", note: "Booking " + bk.ref + " · " + what, refId: job ? job.id : bk.id, bookingId: bk.id, jobId: job ? job.id : "", truckId: job ? job.truckId : "", payeeName: c.company || c.name || "", by: user.name }); };
    bk.history = bk.history || [];
    const p = bk.payment;
    if (body.kind === "confirm") {
      if (!p || p.status !== "checking") throw new Error("No payment to confirm");
      p.status = "received"; p.receivedAt = at; p.receivedBy = user.name;
      bk.status = job ? "confirmed" : "accepted";
      cashIn(p.due, p.plan === "full" ? "paid 100% (5% off)" : "75% deposit", p.method === "bank" ? "bank" : "airtel_money", p.txn);
      bk.history.push({ at, what: "Payment received · UGX " + p.due.toLocaleString("en-UG"), by: user.name });
    } else if (body.kind === "reject") {
      if (!p || p.status !== "checking") throw new Error("No payment to check");
      p.status = "rejected"; p.note = String(body.note || "We couldn't find this payment.").trim().slice(0, 200);
      bk.status = "quoted";
      bk.history.push({ at, what: "Payment not found · " + p.note, by: user.name });
    } else if (body.kind === "account") {
      if (!bk.quote) throw new Error("Save a quote first");
      bk.payment = { plan: "account", total: bk.quote.amountUgx, due: 0, balance: bk.quote.amountUgx, status: "account", at, by: user.name };
      bk.status = job ? "confirmed" : "accepted";
      bk.history.push({ at, what: "Booked without payment (pays on delivery)", by: user.name });
    } else if (body.kind === "balance") {
      if (!p || !p.balance || p.balancePaidAt) throw new Error("No balance waiting");
      p.balancePaidAt = at;
      cashIn(p.balance, p.plan === "account" ? "paid on delivery" : "balance on delivery", body.method || "cash", body.reference || "");
      if (job) { job.paid = true; job.status = "paid"; job.paidAt = todayStr(); job.paidUgx = p.total; }
      bk.history.push({ at, what: "Balance received · UGX " + p.balance.toLocaleString("en-UG"), by: user.name });
    } else throw new Error("Unknown");
    bk.updatedAt = at;
  }
  if (action === "quote_booking" || action === "decline_booking" || action === "note_booking") {
    const bk = (db.bookings || []).find((x) => x.id === body.id);
    if (!bk) throw new Error("Booking not found");
    const at = new Date().toISOString();
    bk.history = bk.history || [];
    if (action === "quote_booking") {
      const amt = Number(body.amountUgx) || 0;
      if (amt <= 0) throw new Error("Enter the quote amount");
      const days = Math.max(1, Math.min(30, Number(body.validDays) || 3));
      bk.quote = { amountUgx: amt, note: String(body.note || "").trim().slice(0, 300), at, by: user.name, validUntil: new Date(Date.now() + days * 864e5).toISOString().slice(0, 10) };
      bk.status = "quoted";
      bk.clientAnswer = null;
      bk.history.push({ at, what: "Quote sent · UGX " + amt.toLocaleString("en-UG"), by: user.name });
    } else if (action === "decline_booking") {
      bk.status = "declined";
      bk.declineNote = String(body.note || "").trim().slice(0, 300);
      bk.history.push({ at, what: "Declined" + (bk.declineNote ? " · " + bk.declineNote : ""), by: user.name });
    } else {
      bk.history.push({ at, what: String(body.note || "Contacted client").trim().slice(0, 200), by: user.name });
      if (bk.status === "new") bk.status = "seen";
    }
    bk.updatedAt = at;
  }
  if (action === "save_truck") {
    if (!db.trucks) db.trucks = [];
    const plate = String(body.plate || "").trim().toUpperCase().replace(/\s+/g, " ");
    let t = body.id ? db.trucks.find((x) => x.id === body.id) : null;
    if (plate && db.trucks.some((x) => x.id !== (t && t.id) && plateKey(x.plate) === plateKey(plate))) throw new Error("A truck with plate " + plate + " is already saved");
    const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? v : "");
    if (!t) {
      if (!plate) throw new Error("Enter the number plate");
      t = { id: uid("t"), plate, model: "Sinotruk HOWO 8×4", year: 2021, odometerKm: 0, kmPerLitre: 2.9, hp: 370, status: "idle", nextServiceKm: 0, insuranceExpiry: "", roadLicenceExpiry: "", assignedDriverId: "" };
      db.trucks.push(t);
    } else if (plate) t.plate = plate;
    if (body.model) t.model = String(body.model).trim().slice(0, 60);
    if (body.hp) t.hp = Number(body.hp) >= 400 ? 420 : 370;
    if (body.year) t.year = Number(body.year) || t.year;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(body.fuelCheckedAt || ""))) t.fuelCheckedAt = body.fuelCheckedAt;
    if (body.loadedL100 !== undefined) t.loadedL100 = Math.min(90, Math.max(0, Number(body.loadedL100) || 0)) || "";
    if (body.emptyL100 !== undefined) t.emptyL100 = Math.min(90, Math.max(0, Number(body.emptyL100) || 0)) || "";
    if (body.odometerKm !== undefined && body.odometerKm !== "") t.odometerKm = Number(body.odometerKm) || 0;
    if (body.nextServiceKm !== undefined && body.nextServiceKm !== "") t.nextServiceKm = Number(body.nextServiceKm) || 0;
    if (body.insuranceExpiry !== undefined) t.insuranceExpiry = day(body.insuranceExpiry);
    if (body.roadLicenceExpiry !== undefined) t.roadLicenceExpiry = day(body.roadLicenceExpiry);
    if (body.status && ["idle", "workshop", "parked"].includes(body.status)) t.status = body.status;
    if (body.assignedDriverId !== undefined) {
      t.assignedDriverId = body.assignedDriverId || "";
      (db.trucks || []).forEach((x) => { if (x.id !== t.id && t.assignedDriverId && x.assignedDriverId === t.assignedDriverId) x.assignedDriverId = ""; });
      db.drivers.forEach((d) => {
        if (d.id === t.assignedDriverId) d.assignedTruckId = t.id;
        else if (d.assignedTruckId === t.id) d.assignedTruckId = "";
      });
    }
  }
  if (action === "save_driver") {
    if (!db.drivers) db.drivers = [];
    let d = body.id ? db.drivers.find((x) => x.id === body.id) : null;
    if (!d) throw new Error("Add new drivers on the Team page, so they get a login and PIN");
    {
      d.name = body.name || d.name;
      if (body.phone) d.phone = body.phone;
      if (body.licenseId) d.licenseId = body.licenseId;
      if (body.licensePhoto) d.licensePhoto = body.licensePhoto;
      if (body.licenceExpiry !== undefined) d.licenceExpiry = /^\d{4}-\d{2}-\d{2}$/.test(String(body.licenceExpiry || "")) ? body.licenceExpiry : "";
      if (body.assignedTruckId !== undefined) {
        const before = d.assignedTruckId;
        d.assignedTruckId = body.assignedTruckId || "";
        (db.trucks || []).forEach((t) => { if (t.id === before && t.id !== d.assignedTruckId && t.assignedDriverId === d.id) t.assignedDriverId = ""; });
        if (d.assignedTruckId) db.drivers.forEach((x) => { if (x.id !== d.id && x.assignedTruckId === d.assignedTruckId) x.assignedTruckId = ""; });
      }
      const u = db.users.find((x) => x.id === d.userId);
      if (u) { u.name = d.name; if (body.phone) u.phone = body.phone; }
    }
    if (d.assignedTruckId) {
      const t = db.trucks.find((x) => x.id === d.assignedTruckId);
      if (t) t.assignedDriverId = d.id;
    }
  }

  if (action === "remove_driver") {
    if (!isMainAdmin(user)) throw new Error("Only the main admin can remove a driver");
    const d = db.drivers.find((x) => x.id === body.id);
    if (!d) throw new Error("Driver not found");
    const u = (db.users || []).find((x) => x.id === d.userId || x.driverId === d.id);
    if (u) { u.active = false; u.devices = []; u.pendingDevices = []; u.removedAt = todayStr(); }
    (db.trucks || []).forEach((t) => { if (t.assignedDriverId === d.id) t.assignedDriverId = ""; });
    (db.jobs || []).forEach((j) => { if (j.driverId === d.id && j.status === "booked" && !j.paid) j.driverId = ""; }); // loads not started go back to the office
    d.archived = true; d.removedAt = todayStr(); d.assignedTruckId = "";
    return;
  }
  if (action === "save_taxinfo") {
    if (!isMainAdmin(user)) throw new Error("Only the main admin can change the company tax details");
    const rate = Math.min(50, Math.max(0, Number(body.vatRate) || 0));
    const tags = ["trucking", "sugarcane", "passion"].filter((t) => String(body.tags || "").split(",").includes(t));
    db.taxInfo = { company: String(body.company || "").trim().slice(0, 120), tin: String(body.tin || "").replace(/\D/g, "").slice(0, 12), vat: body.vat === "1" || body.vat === true, vatRate: rate || 18, inclusive: body.inclusive !== "0" && body.inclusive !== false, tags: tags.length ? tags : ["trucking"], updatedAt: new Date().toISOString(), by: user.name };
    return;
  }
  if (action === "save_client_tax") {
    const c = (db.contractors || []).find((x) => x.id === body.id);
    if (!c) throw new Error("Client not found");
    c.taxId = String(body.taxId || "").replace(/[^0-9A-Za-z]/g, "").slice(0, 20).toUpperCase();
    return;
  }
  if (action === "set_efris") {
    const e = efrisFrom(body);
    if (!e.efrisNo) throw new Error("Enter the EFRIS receipt number (FDN)");
    let rec = null;
    if (body.ref === "use") { const fl = (db.disbursements || []).find((x) => x.id === body.floatId); rec = fl && (fl.usages || []).find((u) => u.id === body.id); }
    else rec = (db.cash || []).find((x) => x.id === body.id);
    if (!rec) throw new Error("Payment not found");
    Object.assign(rec, e);
    if (rec.refId) { const fuel = (db.fuelLogs || []).find((f) => f.id === rec.refId); if (fuel) Object.assign(fuel, e); }
    return;
  }
  if (action === "save_load_costs") {
    const job = db.jobs.find((j) => j.id === body.id);
    if (!job) throw new Error("Load not found");
    const amt = (v) => Math.max(0, Math.round(Number(String(v).replace(/[^\d.]/g, "")) || 0));
    job.materialBy = body.materialBy === "us" ? "us" : "client";
    job.materialCostUgx = job.materialBy === "us" ? amt(body.materialCostUgx) : 0;
    if (body.fuelCostUgx !== undefined && String(body.fuelCostUgx).trim() !== "" && amt(body.fuelCostUgx) !== Number(job.fuelCostUgx || 0)) { job.fuelCostUgx = amt(body.fuelCostUgx); job.fuelEdited = true; }
    if (body.driverPayUgx !== undefined) { if (String(body.driverPayUgx).trim() === "") delete job.driverPayUgx; else job.driverPayUgx = amt(body.driverPayUgx); }
    if (body.rateUgx !== undefined && String(body.rateUgx).trim() !== "" && !job.bookingId) job.rateUgx = amt(body.rateUgx);
    return;
  }
  if (action === "add_contractor") {
    if (!db.contractors) db.contractors = [];
    const name = (body.name || body.contractorName || "").trim();
    if (!name) throw new Error("Contractor name needed");
    let c = db.contractors.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!c) {
      c = { id: uid("co"), name, phone: body.phone || body.contractorPhone || "", note: body.note || "" };
      db.contractors.unshift(c);
    } else {
      if (body.phone || body.contractorPhone) c.phone = body.phone || body.contractorPhone;
    }
    return;
  }

  if (action === "create_job" && body.bookingId && user.role === "admin") {
    // a load from a client booking keeps what the client gave and the agreed price
    const bk = (db.bookings || []).find((x) => x.id === body.bookingId);
    if (!bk) throw new Error("Booking not found");
    if (bk.jobId) throw new Error("This booking already has a load");
    const c = bk.client || {};
    if (!db.contractors) db.contractors = [];
    const digits = (p) => { let d = String(p || "").replace(/\D/g, ""); if (/^0\d{9}$/.test(d)) d = "256" + d.slice(1); else if (/^\d{9}$/.test(d)) d = "256" + d; return d; };
    let co = db.contractors.find((x) => x.phone && digits(x.phone) === digits(c.phone));
    if (!co) { co = { id: uid("co"), name: c.company || c.name, phone: c.phone || "", note: "From booking " + bk.ref }; db.contractors.unshift(co); }
    Object.assign(body, {
      contractorId: co.id, contractorName: "", cargo: bk.cargo, cargoOther: "",
      origin: bk.pickup.name || "Pickup", destination: bk.drop.name || "Drop-off", km: bk.km, kmHaul: bk.km,
      rateUgx: bk.payment && bk.payment.total ? bk.payment.total : bk.quote ? bk.quote.amountUgx : 0,
      notes: [Number(bk.trips) > 1 ? bk.trips + " trips" : "", bk.tonnes ? bk.tonnes + " t per trip" : "", bk.notes || ""].filter(Boolean).join(" · "),
      startDate: bk.date || body.startDate,
    });
  }
  if (action === "create_job") {
    if (!db.contractors) db.contractors = [];
    let contractorId = body.contractorId && body.contractorId !== "new" ? body.contractorId : "";
    const newName = body.contractorId === "new" ? (body.contractorName || "").trim() : "";
    if (body.contractorId === "new" && !newName && !body.bookingId) throw new Error("Enter the new client's name");
    if (newName) {
      let c = db.contractors.find((x) => x.name.toLowerCase() === newName.toLowerCase());
      if (!c) {
        c = { id: uid("co"), name: newName, phone: body.contractorPhone || "", note: "", taxId: String(body.contractorTaxId || "").replace(/[^0-9A-Za-z]/g, "").slice(0, 20).toUpperCase() };
        db.contractors.unshift(c);
      } else if (body.contractorPhone) c.phone = body.contractorPhone;
      contractorId = c.id;
    }
    if (body.cargo === "Other" && (body.cargoOther || "").trim()) {
      if (!db.cargoTypes) db.cargoTypes = [];
      const name = body.cargoOther.trim();
      if (!db.cargoTypes.some((x) => x.toLowerCase() === name.toLowerCase())) db.cargoTypes.unshift(name);
    }
    const startDate = body.startDate || todayStr();
    let truckId = body.truckId || "";
    let driverId = body.driverId || "";
    if (user.role === "driver") {
      driverId = user.driverId;
      const mine = db.drivers.find((d) => d.id === driverId);
      if (!truckId && mine) truckId = mine.assignedTruckId || "";
    }
    const truck = db.trucks.find((t) => t.id === truckId);
    const loadCode = nextLoadCode(db, startDate, truck ? truck.plate : "");
    db.jobs.unshift({
      id: uid("j"),
      code: loadCode,
      contractorId,
      cargo: (body.cargo === "Other" ? (body.cargoOther || "Other") : body.cargo) || body.cargo,
      origin: body.origin,
      destination: body.destination,
      pickupAt: body.pickupAt || "",
      dropAt: body.dropAt || "",
      km: Number(body.km) || 0,
      hoursEst: Number(body.hoursEst) || (Number(body.km) ? Math.round((Number(body.km) / 50) * 10) / 10 : 0),
      rateUgx: body.payBasis === "count" ? 0 : Number(body.rateUgx) || 0,
      payBasis: body.payBasis === "tonne" ? "tonne" : body.payBasis === "count" ? "count" : "trip",
      payPerTonne: Number(body.payPerTonne) || 0,
      ...(body.payBasis === "count" ? { ratePerTrip: Math.max(0, Number(String(body.ratePerTrip || "").replace(/[^\d.]/g, "")) || 0), driverPerTrip: Math.max(0, Number(String(body.driverPerTrip || "").replace(/[^\d.]/g, "")) || 0), clientFuel: body.clientFuel !== "0", clientFuelUgx: Math.max(0, Number(String(body.clientFuelUgx || "").replace(/[^\d.]/g, "")) || 0), trips: [] } : {}),
      driverId,
      truckId,
      status: "booked",
      paid: false,
      startDate,
      notes: body.notes || "",
      loggedBy: user.name,
      source: user.role === "driver" ? "driver" : "admin",
      tonnesDelivered: Number(body.tonnes) || 0,
      fuelLitres: Number(body.fuelLitres) || 0,
      fuelCostUgx: body.payBasis === "count" && body.clientFuel !== "0" ? 0 : Number(body.fuelCostUgx) || 0,
      ...(Number(body.pickupLat) && Number(body.pickupLng) ? { pickupPin: { lat: Number(body.pickupLat), lng: Number(body.pickupLng) } } : {}),
      ...(Number(body.dropLat) && Number(body.dropLng) ? { dropPin: { lat: Number(body.dropLat), lng: Number(body.dropLng) } } : {}),
      dieselUgxPerLitre: Number(body.dieselUgxPerLitre) || db.dieselDefaultUgx || 0,
      kmToPickup: Number(body.kmToPickup) || 0,
      kmHaul: Number(body.kmHaul) || 0,
      materialBy: user.role === "admin" && body.materialBy === "us" ? "us" : "client",
      materialCostUgx: user.role === "admin" && body.materialBy === "us" ? Math.max(0, Number(body.materialCostUgx) || 0) : 0,
    });
    const job0 = db.jobs[0];
    if (body.bookingId && user.role === "admin") {
      const bk = (db.bookings || []).find((x) => x.id === body.bookingId);
      if (bk) {
        job0.bookingId = bk.id; job0.bookingRef = bk.ref; job0.fromOffice = true;
        job0.pickupPin = { lat: bk.pickup.lat, lng: bk.pickup.lng }; job0.dropPin = { lat: bk.drop.lat, lng: bk.drop.lng };

        bk.status = "confirmed"; bk.jobId = job0.id; bk.updatedAt = new Date().toISOString();
        if (bk.payment && bk.payment.total) job0.rateUgx = bk.payment.total; // 100% paid gets the 5% off
        (db.cash || []).forEach((c) => { if (c.bookingId === bk.id) { c.jobId = job0.id; c.truckId = job0.truckId; } });
        if (bk.payment && bk.payment.status === "received" && !bk.payment.balance) job0.prepaid = true; // marked paid once delivered
        (bk.history = bk.history || []).push({ at: bk.updatedAt, what: "Load " + job0.code + " created", by: user.name });
      }
    }
    if (user.role === "admin") job0.fromOffice = true;
    if (job0.payBasis === "count" && user.role === "admin") { // trips already done when the office enters the load
      const n = Math.min(100, Math.max(0, Math.round(Number(body.tripsDone) || 0))), t0 = Date.now() - n * 60000;
      for (let k = 0; k < n; k++) job0.trips.push({ id: uid("tr"), at: new Date(t0 + k * 60000).toISOString(), by: user.name, ok: true, office: true, lat: null, lng: null });
      job0.rateUgx = n * (job0.ratePerTrip || 0); if (n) job0.status = "en_route";
    }
    if (job0 && job0.km && !job0.fuelLitres) {
      const truck = db.trucks.find((t) => t.id === job0.truckId) || {};
      const diesel = job0.dieselUgxPerLitre || db.dieselDefaultUgx;
      const dead = job0.kmToPickup || 0;
      const haul = job0.kmHaul || job0.km || 0;
      const f = estimateTripFuel(dead + haul, haul, truck, diesel);
      job0.fuelLitres = f.litres;
      job0.fuelCostUgx = f.fuelUgx;
    }
    if (user.role === "driver") {
      db.notifications.unshift({
        id: uid("n"),
        toRole: "admin",
        type: "load",
        title: "New load",
        body: user.name + " · " + (body.cargo || "Load"),
        status: "unread",
        createdAt: new Date().toISOString(),
      });
    }
  }

  if (action === "trash_job") {
    if (!db.jobsTrash) db.jobsTrash = [];
    const i = db.jobs.findIndex((j) => j.id === body.id);
    if (i < 0) throw new Error("Load not found");
    const job = db.jobs[i];
    if (user.role === "driver" && (job.paid || job.incomeUgx || job.status === "paid")) {
      throw new Error("Paid load stays. Ask the admin.");
    }
    db.jobs.splice(i, 1);
    db.jobsTrash.unshift({ ...job, deletedAt: todayStr(), deletedBy: user.name });
  }

  if (action === "restore_job") {
    if (!db.jobsTrash) db.jobsTrash = [];
    const i = db.jobsTrash.findIndex((j) => j.id === body.id);
    if (i < 0) throw new Error("Not in trash");
    const job = db.jobsTrash[i];
    db.jobsTrash.splice(i, 1);
    delete job.deletedAt;
    delete job.deletedBy;
    db.jobs.unshift(job);
  }

  if (action === "purge_job") {
    if (!db.jobsTrash) db.jobsTrash = [];
    db.jobsTrash = db.jobsTrash.filter((j) => j.id !== body.id);
  }


  if (action === "request_pay") {
    if (!db.payStubs) db.payStubs = [];
    const year = new Date().getFullYear();
    let stub = {
      id: uid("ps"),
      role: user.role,
      personId: user.driverId || user.id,
      personName: user.name,
      kind: body.kind || "trip",
      refId: body.refId || "",
      refLabel: body.refLabel || "",
      amountUgx: Number(body.amountUgx) || 0,
      status: "pending",
      requestedAt: todayStr(),
      paidAt: "",
      year,
    };
    if (user.role === "driver") {
      stub.personId = user.driverId;
      const job = db.jobs.find((j) => j.id === body.refId);
      if (!job || job.driverId !== user.driverId) throw new Error("Load not found");
      if (db.payStubs.some((x) => x.refId === job.id && x.personId === user.driverId && x.status !== "rejected")) throw new Error("Already requested");
      stub.kind = "trip";
      stub.refLabel = (job.cargo || "Load") + " · " + (job.origin || "") + " → " + (job.destination || "");
      stub.amountUgx = Number(body.amountUgx) || job.paidUgx || job.rateUgx || job.incomeUgx || 0;
    }
    if (user.role === "cane_manager") {
      const sale = (db.caneSales || []).find((x) => x.id === body.refId);
      if (!sale) throw new Error("Sale not found");
      if (db.payStubs.some((x) => x.refId === sale.id && x.role === "cane_manager" && x.status !== "rejected")) throw new Error("Already requested");
      stub.kind = "trip";
      stub.refLabel = "Cane sale " + (sale.tonnes || "") + " t";
      stub.amountUgx = Number(body.amountUgx) || sale.totalUgx || sale.amountUgx || 0;
    }
    if (user.role === "passion_manager") {
      const sale = (db.fruitSales || []).find((x) => x.id === body.refId);
      if (!sale) throw new Error("Sale not found");
      if (db.payStubs.some((x) => x.refId === sale.id && x.role === "passion_manager" && x.status !== "rejected")) throw new Error("Already requested");
      stub.kind = "sale";
      stub.refLabel = "Fruit " + (sale.kg || "") + " kg";
      stub.amountUgx = Number(body.amountUgx) || sale.totalUgx || sale.amountUgx || 0;
    }
    if (!stub.amountUgx) throw new Error("Amount needed");
    db.payStubs.unshift(stub);
    if (!db.notifications) db.notifications = [];
    db.notifications.unshift({ id: uid("n"), toRole: "admin", type: "pay", title: "Pay request", body: stub.personName + " · " + stub.refLabel, status: "unread", createdAt: new Date().toISOString() });
  }

  if (action === "pay_stub") {
    if (!db.payStubs) db.payStubs = [];
    if (body.kind === "month") {
      db.payStubs.unshift({
        id: uid("ps"),
        role: "driver",
        personId: body.personId,
        personName: body.personName || "",
        kind: "month",
        refId: body.month || "",
        refLabel: "Month " + (body.month || ""),
        amountUgx: Number(body.amountUgx) || 0,
        status: body.status || "paid",
        requestedAt: todayStr(),
        paidAt: body.status === "pending" ? "" : todayStr(),
        year: new Date().getFullYear(),
      });
    } else {
      const st = db.payStubs.find((x) => x.id === body.id) || db.payStubs.find((x) => x.refId === body.id);
      const job = db.jobs.find((j) => j.id === (body.jobId || body.id) || (st && j.id === st.refId));
      const sale = (db.caneSales || []).find((s) => s.id === body.id || (st && s.id === st.refId));
      const drv = db.drivers.find((d) => d.id === (body.personId || (st && st.personId) || (job && job.driverId)));
      const mgr = (db.users || []).find((u) => u.role === "cane_manager");
      if (!st && !job && !sale) throw new Error("Load not found");
      const phone = (body.phone || (drv && drv.phone) || (mgr && mgr.phone) || (st && st.phone) || "").trim();
      if (drv && phone) drv.phone = phone;
      if (mgr && sale && phone) mgr.phone = phone;
      const amount = Number(body.amountUgx) || (st && st.amountUgx) || 0;
      if (!amount) throw new Error("Enter the pay amount");
      const row = st || { id: uid("ps"), role: sale ? "cane_manager" : "driver", personId: (drv && drv.id) || (mgr && mgr.id), personName: (drv && drv.name) || (mgr && mgr.name), kind: sale ? "sale" : "trip", refId: (job && job.id) || (sale && sale.id), year: new Date().getFullYear() };
      if (!st) db.payStubs.unshift(row);
      row.phone = phone;
      row.method = "mobile_money";
      row.amountUgx = amount;
      row.loadId = (job && job.code) || (sale && sale.tonnes + " t") || row.loadId || row.refLabel;
      row.refLabel = row.loadId;
      row.drop = (job && job.destination) || row.drop || "";
      row.status = "paid";
      row.paidAt = todayStr();
      if (!db.cash) db.cash = [];
      db.cash.unshift({
        id: uid("k"),
        date: row.paidAt,
        direction: "out",
        amountUgx: amount,
        tag: row.role === "cane_manager" ? "sugarcane" : "trucking",
        method: "mobile_money",
        category: "employee_pay",
        note: "Employee pay " + (row.personName || "") + " · " + (row.loadId || ""),
        refId: row.id,
        truckId: job && job.truckId,
      });
      if (!db.notifications) db.notifications = [];
      db.notifications.unshift({
        id: uid("n"),
        toDriverId: row.personId,
        type: "pay",
        title: "Payment sent",
        body: "Load " + (row.loadId || "") + " paid by mobile money to " + phone + ".",
        status: "unread",
        createdAt: new Date().toISOString(),
      });
    }
  }

  if (action === "log_scale") {
    const job = db.jobs.find((j) => j.id === body.id);
    if (!job) throw new Error("Load not found");
    if (user.role === "driver" && job.driverId !== user.driverId) throw new Error("No access");
    const tonnes = Number(body.tonnes) || 0;
    if (tonnes <= 0) throw new Error("Enter tonnes");
    if (!body.scaleTicket) throw new Error("Add the scale ticket");
    job.tonnesDelivered = tonnes;
    job.scaleTicket = body.scaleTicket;
    job.scaledAt = todayStr();
    if (job.payBasis === "tonne" && job.payPerTonne) job.rateUgx = Math.round(tonnes * job.payPerTonne);
    job.incomeUgx = job.rateUgx || 0;
    if (!db.notifications) db.notifications = [];
    db.notifications.unshift({ id: uid("n"), toRole: "admin", type: "scale", title: "Scale ticket", body: (job.code || job.id) + " · " + tonnes + " t", status: "unread", createdAt: new Date().toISOString() });
  }

  if (action === "log_invoice") {
    const job = db.jobs.find((j) => j.id === body.id);
    if (!job) throw new Error("Load not found");
    if (user.role === "driver" && job.driverId !== user.driverId) throw new Error("No access");
    const amount = Number(body.amountUgx) || job.rateUgx || job.incomeUgx || 0;
    if (!amount) throw new Error("Enter the amount");
    if (!body.invoice) throw new Error("Add the invoice");
    job.invoice = body.invoice;
    job.rateUgx = amount;
    job.incomeUgx = amount;
    job.invoicedAt = todayStr();
    if (body.paidNow === "1" || body.paidNow === true) {
      job.paid = true;
      job.status = "paid";
      job.paidAt = job.invoicedAt;
      job.paidUgx = amount;
      recordJobIncome(db, job, amount, job.paidAt, "invoice");
    }
    if (!db.notifications) db.notifications = [];
    db.notifications.unshift({ id: uid("n"), toRole: "admin", type: "invoice", title: job.paid ? "Load paid" : "Invoice in", body: (job.code || job.id) + " · UGX " + amount.toLocaleString("en-UG"), status: "unread", createdAt: new Date().toISOString() });
  }

  if (action === "mark_job_paid") {
    const job = db.jobs.find((j) => j.id === body.id);
    if (!job) throw new Error("Load not found");
    job.paid = true;
    job.status = "paid";
    job.paidAt = dayOf(body, body.paidAt ? "paidAt" : "date");
    job.paidUgx = Number(body.paidUgx) || job.rateUgx || job.incomeUgx || 0;
    job.paidMethod = body.method || job.paidMethod || "";
    // Customer payment only. Driver trip allowance is paid separately on Money › Pay.
    recordJobIncome(db, job, job.paidUgx, job.paidAt, body.method || "invoice", body.reference);
  }

  if (action === "add_cargo_type") {
    if (!db.cargoTypes) db.cargoTypes = [];
    const name = (body.name || "").trim();
    if (name && !db.cargoTypes.some((x) => x.toLowerCase() === name.toLowerCase())) db.cargoTypes.unshift(name);
  }

  if (action === "update_job") {
    const job = db.jobs.find((j) => j.id === body.id);
    if (!job) throw new Error("Load not found");
    if (user.role === "driver" && job.driverId !== user.driverId) throw new Error("No access");
    // trip steps keep their time and who set them; steps nobody tapped are marked as passed
    const STEPS = ["booked", "to_pickup", "loading", "en_route", "delivered"];
    const from = STEPS.indexOf(job.status), to = STEPS.indexOf(body.status);
    if (to >= 0) {
      job.steps = job.steps || {};
      const at = new Date().toISOString();
      for (let i = Math.max(1, from + 1); i < to; i++) if (!job.steps[STEPS[i]]) job.steps[STEPS[i]] = { skipped: true, by: user.name };
      job.steps[body.status] = { at, by: user.name, office: user.role === "admin" };
    }
    job.status = body.status;
    const truck = db.trucks.find((t) => t.id === job.truckId);
    if (truck) {
      if (body.status === "to_pickup") truck.status = "on_trip";
      if (body.status === "loading") truck.status = "loading";
      else if (body.status === "en_route") truck.status = "on_trip";
      else if (["delivered", "invoiced", "paid"].includes(body.status)) truck.status = "idle";
    }
    if (body.status === "delivered") {
      job.deliveredAt = job.deliveredAt || todayStr();
      if (job.prepaid && !job.paid) { job.paid = true; job.paidAt = job.deliveredAt; job.paidUgx = job.rateUgx; } // client paid in full when booking
      if (!db.payStubs) db.payStubs = [];
      const drv = db.drivers.find((d) => d.id === job.driverId);
      if (drv && (drv.payType || "trip") === "trip" && !db.payStubs.some((x) => x.refId === job.id)) {
        db.payStubs.unshift({
          id: uid("ps"),
          role: "driver",
          personId: job.driverId,
          personName: drv.name,
          phone: drv.phone || "",
          kind: "trip",
          refId: job.id,
          refLabel: job.code || job.id,
          loadId: job.code || job.id,
          drop: job.destination || "",
          tripIncome: job.rateUgx || job.incomeUgx || 0,
          amountUgx: 0,
          status: "pending",
          requestedAt: todayStr(),
          paidAt: "",
          year: new Date().getFullYear(),
        });
      }
    }
    if (body.status === "paid") {
      job.paid = true; job.paidAt = job.paidAt || dayOf(body); job.paidUgx = job.paidUgx || job.rateUgx || job.incomeUgx || 0;
      recordJobIncome(db, job, job.paidUgx, job.paidAt, body.method || "cash");
    }
  }

  // driver fuel: Paid by cash on hand (float first, then his own cash), office, or client
  if (action === "log_fuel" && user.role === "driver" && body.paidBy) {
    if (body.paidBy === "cash") { body.source = advanceAvailable(db, user, "trucking", false) > 0 ? "advance" : ""; }
    else {
      if (body.paidBy === "office" && !(Number(body.amountUgx) > 0)) throw new Error("Enter the amount");
      if (!(Number(body.litres) > 0)) throw new Error("Enter the litres");
      const truck = db.trucks.find((t) => t.id === body.truckId);
      const log = { id: uid("f"), truckId: body.truckId, driverId: user.driverId, litres: Number(body.litres) || 0, amountUgx: Number(body.amountUgx) || 0, odometerKm: Number(body.odometerKm) || 0, station: body.station || "", date: dayOf(body), photo: body.photo || "", paidBy: body.paidBy, ...efrisFrom(body) };
      db.fuelLogs.unshift(log);
      if (truck && log.odometerKm > truck.odometerKm) truck.odometerKm = log.odometerKm;
      if (body.paidBy === "office") db.cash.unshift({ id: uid("k"), date: log.date, direction: "out", amountUgx: log.amountUgx, tag: "trucking", method: "office", category: "diesel", note: "Fuel " + (truck?.plate || "") + " · office paid", refId: log.id, truckId: log.truckId, payeeName: log.station || "Fuel station", ...efrisFrom(body) });
      return;
    }
  }
  if (action === "log_fuel" && user.role === "driver" && body.source === "advance") {
    const amount = Number(body.amountUgx) || 0;
    if (amount <= 0) throw new Error("Enter the amount");
    const d = drawAdvance(db, user, "trucking", amount, { useSpent: false, link: {}, spend: { ...body, category: "diesel", payeeName: body.station || "Fuel station" } });
    if (d.rest > 0) { // float ran out: the rest is the driver's own money, flagged like any fuel not from a float
      const share = d.rest / amount;
      db.fuelLogs.unshift({ id: uid("f"), truckId: body.truckId, driverId: user.driverId, litres: Math.round((Number(body.litres) || 0) * share * 10) / 10, amountUgx: d.rest, odometerKm: Number(body.odometerKm) || 0, station: body.station || "", date: dayOf(body), photo: body.photo || "", notFromAdvance: true, ...efrisFrom(body) });
    }
  } else if (action === "log_fuel" && user.role === "driver" && body.floatId) {
    const fl = (db.disbursements || []).find((x) => x.id === body.floatId && x.toDriverId === user.driverId);
    if (!fl) throw new Error("Float not found");
    addFloatUse(db, fl, { ...body, category: "diesel", payeeName: body.station || "Fuel station" }, user);
  } else if (action === "log_fuel") {
    if (user.role === "driver" && !(Number(body.amountUgx) > 0)) throw new Error("Enter the amount");
    const driverId = user.role === "driver" ? user.driverId : body.driverId;
    const log = {
      id: uid("f"),
      truckId: body.truckId,
      driverId,
      litres: Number(body.litres) || 0,
      amountUgx: Number(body.amountUgx) || 0,
      odometerKm: Number(body.odometerKm) || 0,
      station: body.station || "",
      date: dayOf(body),
      photo: body.photo || "",
      ...efrisFrom(body),
    };
    db.fuelLogs.unshift(log);
    const truck = db.trucks.find((t) => t.id === log.truckId);
    if (truck && log.odometerKm > truck.odometerKm) truck.odometerKm = log.odometerKm;
    if (user.role === "driver") {
      log.notFromAdvance = true; log.paidBy = "cash"; // driver used money that didn't come through an advance: flag it, don't count it twice
    } else {
      db.cash.unshift({ id: uid("k"), date: log.date, direction: "out", amountUgx: log.amountUgx, tag: "trucking", method: body.method || "cash", category: "diesel", note: "Fuel " + (truck?.plate || log.truckId), refId: log.id, truckId: log.truckId, payeeName: log.station, ...efrisFrom(body) });
    }
  }

  if (action === "create_cane_buy") {
    const type = body.type === "trip" ? "trip" : "acre";
    const kmPerLitre = Number(body.kmPerLitre) || 3.1;
    const diesel = Number(body.dieselUgxPerLitre) || db.dieselDefaultUgx;
    const transportKm = Number(body.transportKm) || 0;
    const fuel = estimateFuel(transportKm, kmPerLitre, diesel);
    const acres = type === "acre" ? Number(body.acres) || 0 : undefined;
    const trips = type === "trip" ? Number(body.tripsAgreed) || 0 : undefined;
    if (!db.sellers) db.sellers = [];
    let sellerId = body.sellerId || "";
    const newName = (body.sellerName || "").trim();
    if (sellerId === "new" && !newName) throw new Error("Enter the new seller's name");
    if (sellerId === "new") sellerId = "";
    if (newName) {
      let s = db.sellers.find((x) => x.name.toLowerCase() === newName.toLowerCase());
      if (!s) {
        s = { id: uid("s"), name: newName, phone: body.sellerPhone || "", location: body.location || "" };
        db.sellers.unshift(s);
      }
      sellerId = s.id;
    }
    const seller = db.sellers.find((x) => x.id === sellerId);
    if (seller && body.sellerPhone) seller.phone = body.sellerPhone;
    db.caneBuys.unshift({
      id: uid("cb"),
      date: dayOf(body),
      type,
      sellerId,
      location: body.location || "",
      acres,
      tripsAgreed: trips,
      expectedTonnes: 0,
      buyPriceUgx: Number(body.buyPriceUgx) || 0,
      buyPriceBasis: type === "acre" ? "per_acre" : "per_trip",
      status: "booked",
      cuttingCostUgx: 0,
      loadingCostUgx: 0,
      transportKm: 0,
      fuelLitres: 0,
      fuelUgx: 0,
      sellerPaid: false,
      millPaid: false,
      createdAt: todayStr(),
    });
  }

  if (action === "update_cane_buy") {
    const buy = db.caneBuys.find((b) => b.id === body.id);
    if (!buy) throw new Error("Buy not found");
    if (body.status) buy.status = body.status;
    ["cuttingCostUgx", "loadingCostUgx", "transportKm", "kmPerLitre", "dieselUgxPerLitre"].forEach((k) => {
      if (body[k] != null && body[k] !== "") buy[k] = Number(body[k]);
    });
    if (body.hiredTruckNote != null) buy.hiredTruckNote = body.hiredTruckNote;
    if (body.cuttingDate) buy.cuttingDate = body.cuttingDate;
    const fuel = estimateFuel(buy.transportKm, buy.kmPerLitre, buy.dieselUgxPerLitre);
    buy.fuelLitres = fuel.litres;
    buy.fuelUgx = fuel.fuelUgx;
  }

  if (action === "record_mill") {
    const buy = db.caneBuys.find((b) => b.id === body.id);
    if (!buy) throw new Error("Buy not found");
    buy.millId = body.millId || buy.millId;
    buy.millTonnes = Number(body.millTonnes) || 0;
    buy.millPriceUgx = Number(body.millPriceUgx) || 0;
    buy.millSaleUgx = Math.round(buy.millTonnes * buy.millPriceUgx);
    buy.status = "weighed";
  }

  if (action === "pay_seller") {
    const buy = db.caneBuys.find((b) => b.id === body.id);
    if (!buy) throw new Error("Buy not found");
    if (buy.sellerPaid) throw new Error("Seller already paid");
    const seller = (db.sellers || []).find((x) => x.id === buy.sellerId);
    const sp = { amountUgx: buy.buyPriceUgx, category: "buy", payeeName: (seller && seller.name) || "Seller", method: body.method || (seller && seller.phone ? "mtn_momo" : "cash"), reference: String(body.reference || "").slice(0, 60), date: body.date || "", payeePhone: (seller && seller.phone) || "", note: "Paid seller · " + (buy.location || buy.id), floatId: body.floatId || "" };
    let how;
    if (body.source === "advance") {
      const d = drawAdvance(db, user, "sugarcane", sp.amountUgx, { useSpent: true, cat: "buy", link: { caneBuyId: buy.id }, spend: { ...sp, refId: buy.id } });
      const c = d.rest > 0 ? spendFromAdvanceOrCash(db, user, { ...sp, floatId: "", amountUgx: d.rest }, "sugarcane", { caneBuyId: buy.id, refId: buy.id }).cash : null;
      how = { floatId: (d.parts[0] || {}).floatId || "", cashId: c ? c.id : "" };
    } else how = payFromSource(db, user, body, "sugarcane", sp.amountUgx, { caneBuyId: buy.id }, { ...sp, refId: buy.id });
    const done = { cash: how.cashId ? (db.cash || []).find((c) => c.id === how.cashId) : null };
    buy.sellerPaid = true;
    buy.payMethod = sp.method;
    buy.paidFromFloat = how.floatId || "";
    buy.status = buy.millPaid ? "settled" : "seller_paid";
    if (done.cash) done.cash.note = "Paid seller · " + (seller ? seller.name : buy.id);
  }

  // One way for staff to record spending: from a float on hand first, anything above what is left from cash on hand.
  // The float part only explains the float (no new money out); the cash part is new money out. Never both for the same shilling.
  if (action === "log_spend") {
    const tag = TAG_OF_ROLE[user.role];
    if (!tag) throw new Error("Not available");
    const amount = Math.round(Number(String(body.amountUgx || "").replace(/[^\d.]/g, "")) || 0);
    if (amount <= 0) throw new Error("Enter the amount spent");
    const refs = { caneBuyId: body.caneBuyId || "", blockId: body.blockId || "", jobId: body.jobId || "", truckId: user.role === "driver" ? ((db.drivers.find((d) => d.id === user.driverId) || {}).assignedTruckId || "") : body.truckId || "" };
    let fromAdv = 0;
    if (body.source === "advance") {
      fromAdv = drawAdvance(db, user, tag, amount, { useSpent: false, link: refs, spend: { ...body, note: body.note || "" } }).fromAdvance;
    } else if (body.floatId) {
      const fl = (db.disbursements || []).find((x) => x.id === body.floatId);
      if (!fl || !ownsFloat(fl, user)) throw new Error("Float not found");
      if (fl.status === "sent") { fl.status = "received"; fl.receivedAt = todayStr(); } // spending it confirms it arrived
      const used = (fl.usages || []).reduce((t, u) => t + (u.amountUgx || 0), 0);
      const left = Math.max(0, fl.amountUgx - used - (fl.returnedUgx || 0) - (fl.movedUgx || 0));
      fromAdv = Math.min(left, amount);
      if (fromAdv > 0) addFloatUse(db, fl, { ...body, amountUgx: fromAdv, note: [body.note, fromAdv < amount ? "part of UGX " + amount.toLocaleString("en-UG") : ""].filter(Boolean).join(" · ") }, user);
    }
    const rest = amount - fromAdv;
    if (rest > 0) spendFromAdvanceOrCash(db, user, { ...body, floatId: "", amountUgx: rest, note: [body.note, fromAdv ? "rest of UGX " + amount.toLocaleString("en-UG") + " (float ran out)" : ""].filter(Boolean).join(" · ") }, tag, refs);
    return { fromAdvance: fromAdv, fromCash: rest };
  }
  // Trip-counting loads (e.g. murram): one load for the day, the driver taps +1 per trip
  if (["add_trip", "undo_trip", "remove_trip", "approve_trip", "end_trips"].includes(action)) {
    const job = db.jobs.find((j) => j.id === body.id);
    if (!job || job.payBasis !== "count") throw new Error("Load not found");
    if (user.role === "driver" && job.driverId !== user.driverId) throw new Error("Not your load");
    if (user.role !== "driver" && user.role !== "admin") throw new Error("No access");
    job.trips = job.trips || [];
    const sync = () => { job.rateUgx = job.trips.filter((t) => t.ok).length * (job.ratePerTrip || 0); };
    if (action === "add_trip") {
      if (["delivered", "invoiced", "paid"].includes(job.status) && user.role === "driver") throw new Error("This load's day is closed");
      const late = !!body.at && user.role === "driver"; // a trip he forgot to tap: the office confirms it
      const at = body.at ? new Date(body.at).toISOString() : new Date().toISOString();
      const n = user.role === "admin" ? Math.min(100, Math.max(1, Math.round(Number(body.count) || 1))) : 1; // office can enter a whole day at once
      for (let k = 0; k < n; k++) job.trips.push({ id: uid("tr"), at: n > 1 ? new Date(new Date(at).getTime() + k * 60000).toISOString() : at, lat: Number(body.lat) || null, lng: Number(body.lng) || null, by: user.name, late, ok: !late, ...(n > 1 ? { office: true } : {}) });
      job.trips.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      if (job.status === "booked") job.status = "en_route";
    } else if (action === "undo_trip") {
      const mine = job.trips.filter((t) => t.by === user.name && !t.late).slice(-1)[0];
      if (!mine) throw new Error("Nothing to undo");
      if (user.role === "driver" && Date.now() - new Date(mine.at).getTime() > 15 * 60000) throw new Error("Too late to undo. Ask the office to remove it.");
      job.trips = job.trips.filter((t) => t !== mine);
    } else if (action === "remove_trip") {
      const t = job.trips.find((x) => x.id === body.tripId);
      if (!t) throw new Error("Trip not found");
      if (user.role === "driver" && !(t.late && !t.ok)) throw new Error("Ask the office to remove it");
      job.trips = job.trips.filter((x) => x !== t);
    } else if (action === "approve_trip") {
      if (user.role !== "admin") throw new Error("Only the office can confirm");
      const t = job.trips.find((x) => x.id === body.tripId);
      if (t) { t.ok = true; t.okBy = user.name; }
    } else if (action === "end_trips") {
      job.status = "delivered"; job.deliveredAt = new Date().toISOString();
      job.timeline = job.timeline || []; job.timeline.push({ status: "delivered", at: job.deliveredAt });
    }
    sync();
    return;
  }
  if (action === "update_pay" || action === "delete_pay") {
    const stub = (db.payStubs || []).find((x) => x.id === body.id && x.status === "paid");
    if (!stub) throw new Error("Payment not found");
    const cash = (db.cash || []).find((c) => c.refId === stub.id && c.category === "employee_pay");
    if (action === "delete_pay") {
      if (cash) db.cash = db.cash.filter((c) => c !== cash);
      if (stub.kind === "extra" || stub.kind === "month") db.payStubs = db.payStubs.filter((x) => x !== stub);
      else Object.assign(stub, { status: "pending", paidAt: "", paidVia: "", method: "", reference: "", undoneBy: user.name, undoneAt: todayStr() }); // the trip shows as waiting again
      return;
    }
    const amount = Math.round(Number(String(body.amountUgx || "").replace(/[^\d.]/g, "")) || 0);
    if (amount <= 0) throw new Error("Enter the amount paid");
    const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || "") ? body.date : stub.paidAt;
    const upd = { amountUgx: amount, paidAt: date, method: body.method || stub.method, reference: String(body.reference || "").slice(0, 60), payeePhone: String(body.payeePhone || stub.payeePhone || "").trim(), editedBy: user.name, editedAt: todayStr() };
    if (stub.kind === "extra" && String(body.forWhat || "").trim()) upd.refLabel = String(body.forWhat).trim().slice(0, 80);
    Object.assign(stub, upd);
    if (cash) Object.assign(cash, { amountUgx: amount, date, method: upd.method, reference: upd.reference, payeePhone: upd.payeePhone, note: (stub.refLabel || "Pay") + " · " + (stub.personName || "") });
    return;
  }
  if (action === "update_cane_sale") {
    const sale = (db.caneSales || []).find((x) => x.id === body.id);
    if (!sale) throw new Error("Sale not found");
    if (user.role === "cane_manager" && sale.byUserId && sale.byUserId !== user.id) throw new Error("No access");
    const num = (v) => Math.max(0, Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")) || 0);
    const tonnes = num(body.tonnes), price = num(body.pricePerTonne);
    if (tonnes <= 0 || price <= 0) throw new Error("Enter tonnes and price");
    Object.assign(sale, { date: body.date || sale.date, tonnes, pricePerTonne: price, amountUgx: Math.round(tonnes * price), method: body.method || sale.method, note: body.note != null ? String(body.note) : sale.note,
      cuttingCostUgx: num(body.cuttingCostUgx), loadingCostUgx: num(body.loadingCostUgx), transportUgx: num(body.transportUgx), fuelUgx: num(body.fuelUgx), editedBy: user.name, editedAt: todayStr() });
    // keep the money-in line and the manager's pay line in step
    const cash = (db.cash || []).find((c) => c.refId === sale.id && c.direction === "in");
    if (cash) Object.assign(cash, { amountUgx: sale.amountUgx, date: sale.date, method: sale.method, note: "Cane sale " + sale.tonnes + " t" });
    const stub = (db.payStubs || []).find((x) => x.refId === sale.id && x.status !== "paid");
    if (stub) Object.assign(stub, { refLabel: sale.tonnes + " t", tripIncome: sale.amountUgx });
    const buy = sale.buyId && (db.caneBuys || []).find((b) => b.id === sale.buyId);
    if (buy) Object.assign(buy, { millTonnes: tonnes, millPriceUgx: price, millSaleUgx: sale.amountUgx, cuttingCostUgx: sale.cuttingCostUgx, loadingCostUgx: sale.loadingCostUgx, fuelUgx: sale.transportUgx + sale.fuelUgx });
    return;
  }
  if (action === "create_cane_sale") {
    if (!db.caneSales) db.caneSales = [];
    const tonnes = Number(body.tonnes) || 0;
    const price = Number(body.pricePerTonne) || 0;
    if (tonnes <= 0 || price <= 0) throw new Error("Enter tonnes and price");
    // a new mill can be added right here
    if (!db.mills) db.mills = [];
    let millId = body.millId && body.millId !== "new" ? body.millId : "";
    if (body.millId === "new" || (!millId && body.millName)) {
      const nm = String(body.millName || "").trim();
      if (!nm) throw new Error("Enter the mill's name");
      let m = db.mills.find((x) => String(x.name).toLowerCase() === nm.toLowerCase());
      if (!m) { m = { id: uid("m"), name: nm }; db.mills.push(m); }
      millId = m.id;
    }
    if (!millId) throw new Error("Choose the mill");
    const sale = {
      id: uid("cs"),
      date: dayOf(body),
      millId,
      buyId: body.buyId || "",
      tonnes,
      pricePerTonne: price,
      amountUgx: Math.round(tonnes * price),
      method: body.method || "cash",
      note: body.note || "",
      by: user.name,
      byUserId: user.role === "cane_manager" ? user.id : "",
      cuttingCostUgx: Number(body.cuttingCostUgx) || 0,
      loadingCostUgx: Number(body.loadingCostUgx) || 0,
      transportUgx: Number(body.transportUgx) || 0,
      fuelUgx: Number(body.fuelUgx) || 0,
    };
    db.caneSales.unshift(sale);
    const forBuy = sale.buyId && db.caneBuys.find((b) => b.id === sale.buyId);
    if (forBuy) { forBuy.millPaid = true; forBuy.millSaleUgx = forBuy.millSaleUgx || sale.amountUgx; if (forBuy.sellerPaid) forBuy.status = "settled"; }
    if (!db.payStubs) db.payStubs = [];
    const mgr = (db.users || []).find((u) => u.role === "cane_manager" && u.active);
    if (mgr && !db.payStubs.some((x) => x.refId === sale.id)) {
      db.payStubs.unshift({
        id: uid("ps"),
        role: "cane_manager",
        personId: mgr.id,
        personName: mgr.name,
        phone: mgr.phone || "",
        kind: "sale",
        refId: sale.id,
        refLabel: sale.tonnes + " t",
        drop: sale.note || "",
        tripIncome: sale.amountUgx,
        amountUgx: 0,
        status: "pending",
        requestedAt: sale.date,
        paidAt: "",
        year: new Date().getFullYear(),
      });
    }
    if (sale.buyId) {
      const buy = db.caneBuys.find((b) => b.id === sale.buyId);
      if (buy) {
        buy.millTonnes = tonnes;
        buy.millId = sale.millId || buy.millId;
        buy.millPriceUgx = price;
        buy.millSaleUgx = sale.amountUgx;
        buy.cuttingCostUgx = sale.cuttingCostUgx;
        buy.loadingCostUgx = sale.loadingCostUgx;
        buy.fuelUgx = sale.transportUgx;
        buy.status = "weighed";
      }
    }
    db.cash.unshift({
      id: uid("k"),
      date: sale.date,
      direction: "in",
      amountUgx: sale.amountUgx,
      tag: "sugarcane",
      method: sale.method,
      note: "Cane sale " + sale.tonnes + " t",
      caneBuyId: sale.buyId,
      refId: sale.id,
    });
  }

  if (action === "log_cane_expense") {
    if (!db.caneExpenses) db.caneExpenses = [];
    const amount = Number(body.amountUgx) || 0;
    if (amount <= 0) throw new Error("Enter amount");
    const row = {
      id: uid("ce"),
      date: dayOf(body),
      category: body.category || "other",
      amountUgx: amount,
      note: body.note || "",
      buyId: body.buyId || "",
      by: user.name,
    };
    db.caneExpenses.unshift(row);
    db.cash.unshift({
      id: uid("k"),
      date: row.date,
      direction: "out",
      amountUgx: amount,
      tag: "sugarcane",
      method: body.method || "cash",
      note: row.category + (row.note ? " · " + row.note : ""),
      caneBuyId: row.buyId,
      refId: row.id,
    });
  }

  if (action === "request_money") {
    if (!db.moneyRequests) db.moneyRequests = [];
    let lines = body.lines;
    if (typeof lines === "string") {
      try { lines = JSON.parse(lines); } catch (e) { lines = []; }
    }
    lines = (lines || []).filter((l) => l && (Number(l.amountUgx) || 0) > 0).map((l) => ({
      activity: l.activity || "other",
      amountUgx: Number(l.amountUgx) || 0,
    }));
    if (!lines.length) throw new Error("Add at least one activity");
    const total = lines.reduce((s, l) => s + l.amountUgx, 0);
    const req = {
      id: uid("mr"),
      tag: body.tag || "sugarcane",
      date: todayStr(),
      lines,
      totalUgx: total,
      note: body.note || "",
      status: "open",
      by: user.name,
      byRole: user.role,
    };
    db.moneyRequests.unshift(req);
    db.notifications.unshift({
      id: uid("n"),
      toRole: "admin",
      type: "money_request",
      title: "Money request",
      body: req.by + " · UGX " + total.toLocaleString("en-UG"),
      status: "unread",
      createdAt: new Date().toISOString(),
    });
  }

  if (action === "decide_request") {
    const req = (db.moneyRequests || []).find((r) => r.id === body.id);
    if (!req) throw new Error("Request not found");
    req.status = body.status === "rejected" ? "rejected" : "approved";
    req.decidedAt = todayStr();
    if (req.status === "approved") {
      db.cash.unshift({
        id: uid("k"),
        date: req.decidedAt,
        direction: "out",
        amountUgx: req.totalUgx,
        tag: req.tag,
        method: body.method || "cash",
        note: "Approved request · " + req.by,
        refId: req.id,
      });
    }
  }

  if (action === "log_harvest") body.kind = "harvest";
  if (action === "add_field_log") {
    body.kind = body.tag === "prune" ? "prune" : body.tag === "weeding" ? "weed" : "spray";
    body.costUgx = body.costUgx || 0;
  }

  if (action === "update_farm_work" || action === "delete_farm_work") {
    const rec = (db.farmWorks || []).find((w) => w.id === body.id);
    if (!rec) throw new Error("Work record not found");
    if (user.role !== "admin" && user.role !== "passion_manager") throw new Error("No access");
    undoWorkCost(db, rec);
    if (action === "delete_farm_work") { db.farmWorks = db.farmWorks.filter((w) => w !== rec); return; }
    const kg = rec.kind === "harvest" ? Number(body.kg) || 0 : 0;
    if (rec.kind === "harvest" && kg <= 0) throw new Error("Enter kg picked");
    Object.assign(rec, { blockId: body.blockId || rec.blockId, date: dayOf(body), costUgx: Math.round(Number(String(body.costUgx || "").replace(/[^\d.]/g, "")) || 0), kg, note: body.note != null ? String(body.note) : rec.note, editedBy: user.name, editedAt: todayStr() });
    payWorkCost(db, user, rec, body);
    return;
  }
  if (action === "log_farm_work" || action === "log_harvest" || action === "add_field_log") {
    if (!db.farmWorks) db.farmWorks = [];
    const kind = body.kind || "weed";
    const allowed = ["harvest", "prune", "spray", "fertilize", "weed"];
    if (!allowed.includes(kind)) throw new Error("Unknown work");
    const kg = kind === "harvest" ? Number(body.kg) || 0 : 0;
    if (kind === "harvest" && kg <= 0) throw new Error("Enter kg picked");
    const rec = {
      id: uid("fw"),
      blockId: body.blockId,
      kind,
      date: dayOf(body),
      costUgx: Number(body.costUgx) || 0,
      kg,
      note: body.note || "",
      by: user.name,
    };
    payWorkCost(db, user, rec, body);
    db.farmWorks.unshift(rec);
  }

  if (action === "create_fruit_sale") {
    if (!db.farmWorks) db.farmWorks = [];
    const kg = Number(body.kg) || 0;
    if (kg <= 0) throw new Error("Enter kg");
    if (kg > fruitStock(db)) throw new Error("Only " + fruitStock(db) + " kg in stock");
    const sale = {
      id: uid("fs"),
      date: dayOf(body),
      buyer: body.buyer || "Buyer",
      kg,
      amountUgx: Number(body.amountUgx) || 0,
      paidUgx: Number(body.paidUgx != null && body.paidUgx !== "" ? body.paidUgx : body.amountUgx) || 0,
      expenseUgx: Number(body.expenseUgx) || 0,
      expenseNote: body.expenseNote || "",
      payMethod: body.payMethod || "cash",
    };
    db.fruitSales.unshift(sale);
    if (sale.paidUgx > 0) {
      db.cash.unshift({
        id: uid("k"),
        date: sale.date,
        direction: "in",
        amountUgx: sale.paidUgx,
        tag: "passion",
        method: sale.payMethod,
        note: sale.buyer + " · " + sale.kg + " kg",
        refId: sale.id,
      });
    }
    if (sale.expenseUgx > 0) {
      db.cash.unshift({
        id: uid("k"),
        date: sale.date,
        direction: "out",
        amountUgx: sale.expenseUgx,
        tag: "passion",
        method: sale.payMethod,
        note: (sale.expenseNote || "Sale cost") + " · " + sale.buyer,
        refId: sale.id,
      });
    }
  }

  if (action === "record_sale_pay") {
    const sale = db.fruitSales.find((x) => x.id === body.id);
    if (!sale) throw new Error("Sale not found");
    const extra = Number(body.paidUgx) || 0;
    sale.paidUgx = (sale.paidUgx || 0) + extra;
    if (extra > 0) {
      db.cash.unshift({
        id: uid("k"),
        date: todayStr(),
        direction: "in",
        amountUgx: extra,
        tag: "passion",
        method: body.method || sale.payMethod || "cash",
        note: "Payment · " + sale.buyer,
        refId: sale.id,
      });
    }
  }

  if (action === "record_sale_expense") {
    const sale = db.fruitSales.find((x) => x.id === body.id);
    if (!sale) throw new Error("Sale not found");
    const extra = Number(body.expenseUgx) || 0;
    sale.expenseUgx = (sale.expenseUgx || 0) + extra;
    if (body.expenseNote) sale.expenseNote = (sale.expenseNote ? sale.expenseNote + "; " : "") + body.expenseNote;
    if (extra > 0) {
      db.cash.unshift({
        id: uid("k"),
        date: todayStr(),
        direction: "out",
        amountUgx: extra,
        tag: "passion",
        method: body.method || "cash",
        note: (body.expenseNote || "Sale cost") + " · " + sale.buyer,
        refId: sale.id,
      });
    }
  }

  if (action === "create_fleet_task") {
    const truck = db.trucks.find((t) => t.id === body.truckId);
    if (!truck) throw new Error("Truck not found");
    const driverId = body.driverId || truck.assignedDriverId || "";
    let parts = body.parts;
    if (typeof parts === "string") parts = parts.split(",");
    parts = (parts || []).map((p) => String(p).trim()).filter(Boolean);
    if (!parts.length && body.part) parts = [body.part];
    const partNames = body.partNames && typeof body.partNames === "object" ? body.partNames : {};
    const instructions = String(body.instructions || body.note || "").trim();
    const kindName = { inspect: "Inspect", service: "Service", repair: "Repair", tyres: "Check tyres", fuel: "Fuel", wash: "Wash", papers: "Papers / licence", other: "Task" }[body.kind] || "Task";
    const title = String(body.title || "").trim() || (parts.length ? kindName + ": " + parts.map((p) => partNames[p] || p).join(", ") : kindName);
    if (!instructions && !parts.length) throw new Error("Write what the driver must do");
    const task = {
      id: uid("ft"),
      truckId: truck.id,
      driverId,
      kind: body.kind || "other",
      title,
      instructions,
      note: instructions,
      parts,
      partNames,
      part: parts[0] || "",
      needPhoto: body.needPhoto === "1" || body.needPhoto === true,
      needVoice: body.needVoice === "1" || body.needVoice === true,
      history: [],
      dueDate: body.dueDate || "",
      priority: body.priority === "urgent" ? "urgent" : "normal",
      status: "open",
      createdBy: user.name,
      createdAt: todayStr(),
      seenAt: "",
      doneAt: "",
      driverNote: "",
    };
    db.fleetTasks.unshift(task);
    if (driverId) {
      db.notifications.unshift({
        id: uid("n"),
        toDriverId: driverId,
        truckId: truck.id,
        taskId: task.id,
        type: "task",
        title: task.priority === "urgent" ? "Urgent from admin" : "New work from admin",
        text: (task.priority === "urgent" ? "URGENT · " : "") + truck.plate + " — " + task.title + (task.instructions ? ": " + task.instructions : ""),
        body: truck.plate + " — " + task.title,
        status: "unread",
        createdAt: new Date().toISOString(),
      });
    }
    if (task.kind === "service" || task.kind === "repair") truck.status = truck.status === "on_trip" ? truck.status : "workshop";
  }

  if (action === "update_fleet_task") {
    const task = db.fleetTasks.find((t) => t.id === body.id);
    if (!task) throw new Error("Task not found");
    if (body.status) task.status = body.status;
    if (body.note != null && body.note !== "") task.note = body.note;
  }

  if (action === "read_note") {
    const n = (db.notifications || []).find((x) => x.id === body.id);
    if (!n || (user.role === "driver" && n.toDriverId !== user.driverId)) throw new Error("Notice not found");
    n.status = "read"; n.readAt = new Date().toISOString();
  }

  if (action === "ack_fleet_task") {
    const task = db.fleetTasks.find((t) => t.id === body.id);
    if (!task) throw new Error("Task not found");
    task.status = "seen";
    task.seenAt = todayStr();
    db.notifications.forEach((n) => {
      if (n.taskId === task.id && n.toDriverId === user.driverId) n.status = "read";
    });
  }


  if (action === "submit_inspect") {
    if (!db.inspections) db.inspections = [];
    const driverId = user.role === "driver" ? user.driverId : body.driverId;
    const truckId = body.truckId;
    const items = body.items && typeof body.items === "object" ? body.items : {};
    Object.keys(body).forEach((k) => {
      if (k.startsWith("p_")) items[k.slice(2)] = body[k];
    });
    const fails = Object.keys(items).filter((k) => items[k] === "fail");
    const warns = Object.keys(items).filter((k) => items[k] === "warn");
    const rec = {
      id: uid("in"),
      truckId,
      driverId,
      by: user.name,
      date: dayOf(body),
      odometerKm: Number(body.odometerKm) || 0,
      items,
      photos: body.photos || {},
      voice: body.voice || "",
      failCount: fails.length,
      warnCount: warns.length,
      note: body.note || "",
      status: fails.length ? "fail" : warns.length ? "warn" : "pass",
    };
    db.inspections.unshift(rec);
    // every part marked Needs attention / Not OK becomes something to fix (one open item per truck + part)
    if (!db.issues) db.issues = [];
    const names = body.partNames && typeof body.partNames === "object" ? body.partNames : {};
    [...fails, ...warns].forEach((part) => {
      const open = db.issues.find((i) => i.truckId === truckId && i.part === part && !["fixed", "closed"].includes(i.status));
      if (open) { open.seenAgain = (open.seenAgain || 0) + 1; open.lastSeen = rec.date; if (items[part] === "fail") open.severity = "urgent"; return; }
      db.issues.unshift({ id: uid("is"), truckId, driverId, part, title: (names[part] || part) + (items[part] === "fail" ? " · Not OK" : " · Needs attention"),
        note: rec.note || "", severity: items[part] === "fail" ? "urgent" : "normal", status: "open", date: rec.date, by: user.name,
        photos: rec.photos[part] ? [rec.photos[part]] : [], voice: rec.voice || "", voiceSec: Number(body.voiceSec) || 0, replies: [], source: "inspection", inspectionId: rec.id });
    });
    if (!db.notifications) db.notifications = [];
    db.notifications.unshift({
      id: uid("n"),
      toRole: "admin",
      type: "inspect",
      title: rec.status === "fail" ? "Inspect fail" : "Inspect done",
      body: user.name + " · " + rec.failCount + " fail",
      status: "unread",
      createdAt: new Date().toISOString(),
      truckId,
    });
  }

  if (action === "complete_fleet_task") {
    const task = db.fleetTasks.find((t) => t.id === body.id);
    if (!task) throw new Error("Task not found");
    if (user.role === "driver" && task.driverId && task.driverId !== user.driverId) throw new Error("No access");
    const items = body.items && typeof body.items === "object" ? body.items : {};
    const photos = body.photos && typeof body.photos === "object" ? body.photos : {};
    const parts = task.parts || [];
    for (const p of parts) if (!items[p]) throw new Error("Mark every part: OK, needs attention, or not OK");
    if (task.needPhoto) {
      if (parts.length) { for (const p of parts) if (items[p] !== "pass" && !photos[p]) throw new Error("Add a photo for " + ((task.partNames || {})[p] || p)); }
      else if (!photos.work) throw new Error("Add a photo of the work");
    }
    if (task.needVoice && !body.voice && (!parts.length || parts.some((p) => items[p] !== "pass"))) throw new Error("Record a voice note");
    const now = new Date().toISOString();
    const reply = { at: now, by: user.name, items, photos, voice: body.voice || "", voiceSec: Number(body.voiceSec) || 0, note: String(body.driverNote || body.note || "").trim(), odometerKm: Number(body.odometerKm) || 0 };
    task.reply = reply;
    task.history = (task.history || []).concat([{ at: now, by: user.name, what: "replied" }]);
    task.status = "done";
    task.doneAt = todayStr();
    task.driverNote = reply.note;
    if (parts.length) {
      // keep the truck's inspection history complete too
      if (!db.inspections) db.inspections = [];
      const fails = parts.filter((p) => items[p] === "fail"), warns = parts.filter((p) => items[p] === "warn");
      const insp = { id: uid("in"), truckId: task.truckId, driverId: task.driverId || user.driverId, by: user.name, date: todayStr(), odometerKm: reply.odometerKm, items, photos, voice: reply.voice, failCount: fails.length, warnCount: warns.length, note: reply.note, status: fails.length ? "fail" : warns.length ? "warn" : "pass", taskId: task.id, partial: true };
      db.inspections.unshift(insp);
      task.inspectionId = insp.id;
      const truck = db.trucks.find((t) => t.id === task.truckId);
      if (truck && reply.odometerKm > (truck.odometerKm || 0)) truck.odometerKm = reply.odometerKm;
    }
    db.notifications.forEach((n) => {
      if (n.taskId === task.id && n.toDriverId === user.driverId) n.status = "cleared";
    });
    db.notifications.unshift({
      id: uid("n"),
      toDriverId: "",
      toRole: "admin",
      truckId: task.truckId,
      taskId: task.id,
      type: "done",
      title: "Driver replied to a task",
      body: task.title + (task.driverNote ? " — " + task.driverNote : ""),
      status: "unread",
      createdAt: new Date().toISOString(),
    });
  }

  if (action === "save_doc") {
    if (!db.docs) db.docs = [];
    const tag = user.role === "admin" ? body.tag : TAG_OF_ROLE[user.role];
    if (!["trucking", "sugarcane", "passion"].includes(tag)) throw new Error("Choose the business");
    const title = String(body.title || "").trim();
    if (!title) throw new Error("Give the document a name");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ""))) throw new Error("Enter the document date");
    if (!body.file) throw new Error("Attach a photo or PDF of the document");
    if (String(body.file).length > 1600000) throw new Error("That file is too big. Use a photo, or a PDF under 1 MB.");
    const doc = {
      id: uid("doc"), tag, type: body.type || "other", title, date: dayOf(body), amountUgx: Number(body.amountUgx) || 0,
      party: String(body.party || "").trim(), number: String(body.number || "").trim(),
      expiry: /^\d{4}-\d{2}-\d{2}$/.test(String(body.expiry || "")) ? body.expiry : "",
      truckId: body.truckId || "", jobId: body.jobId || "", caneBuyId: body.caneBuyId || "", blockId: body.blockId || "",
      file: body.file, fileName: String(body.fileName || "").slice(0, 80), mime: String(body.mime || ""),
      note: String(body.note || "").trim(), by: user.name, byId: user.id, byRole: user.assistant ? "admin" : user.role, addedAt: new Date().toISOString(),
    };
    db.docs.unshift(doc);
  }

  if (action === "seen_doc") {
    const doc = (db.docs || []).find((x) => x.id === body.id);
    if (!doc) throw new Error("Document not found");
    doc.seenAt = new Date().toISOString(); doc.seenBy = user.name;
  }

  if (action === "delete_doc") {
    const doc = (db.docs || []).find((x) => x.id === body.id);
    if (!doc) throw new Error("Document not found");
    if (user.role !== "admin" && doc.byId !== user.id) throw new Error("Only the admin or the person who added it can remove it");
    db.docs = db.docs.filter((x) => x.id !== doc.id);
  }

  if (action === "review_fleet_task") {
    const task = db.fleetTasks.find((t) => t.id === body.id);
    if (!task) throw new Error("Task not found");
    const now = new Date().toISOString();
    body.decision = body.decision || body.status;
    if (body.decision === "accept") {
      task.status = "closed"; task.closedAt = todayStr();
      task.history = (task.history || []).concat([{ at: now, by: user.name, what: "accepted" }]);
    } else if (body.decision === "back") {
      const why = String(body.reason || "").trim();
      if (!why) throw new Error("Say what still needs doing");
      task.history = (task.history || []).concat([{ at: now, by: user.name, what: "sent back", reason: why, reply: task.reply }]);
      task.status = "open"; task.reply = null; task.doneAt = ""; task.sentBack = why;
      if (task.driverId) db.notifications.unshift({ id: uid("n"), toDriverId: task.driverId, truckId: task.truckId, taskId: task.id, type: "task", title: "Task sent back", text: "Sent back: " + task.title + " — " + why, status: "unread", createdAt: now });
    } else throw new Error("Choose accept or send back");
  }

  if (action === "log_service") {
    const truck = db.trucks.find((t) => t.id === body.truckId);
    if (!truck) throw new Error("Truck not found");
    const rec = {
      id: uid("sv"),
      truckId: truck.id,
      date: dayOf(body),
      kind: body.kind || "service",
      odometerKm: Number(body.odometerKm) || truck.odometerKm,
      costUgx: Number(body.costUgx) || 0,
      note: body.note || "",
      garage: body.garage || "",
    };
    db.services.unshift(rec);
    if (rec.odometerKm > truck.odometerKm) truck.odometerKm = rec.odometerKm;
    if (body.nextServiceKm) truck.nextServiceKm = Number(body.nextServiceKm);
    else truck.nextServiceKm = truck.odometerKm + 10000;
    truck.status = "idle";
    if (rec.costUgx) {
      db.cash.unshift({
        id: uid("k"),
        date: rec.date,
        direction: "out",
        amountUgx: rec.costUgx,
        tag: "trucking",
        method: body.method || "cash",
        note: "Service " + truck.plate,
        refId: rec.id,
      });
    }
  }

  // ---- daily log: one record for each thing a driver does (no money is recorded here) ----
  if (action === "add_day_log") {
    const drv = db.drivers.find((d) => d.id === user.driverId);
    const truck = drv && db.trucks.find((t) => t.id === drv.assignedTruckId);
    if (!truck) throw new Error("No truck is linked to your login. Ask the office.");
    if (!db.dayLogs) db.dayLogs = [];
    const kinds = ["start", "trip", "stop", "tyre", "repair", "other", "end"];
    const kind = kinds.includes(body.kind) ? body.kind : "";
    if (!kind) throw new Error("Choose what you are doing");
    const txt = (v, n) => String(v == null ? "" : v).trim().slice(0, n || 120);
    const num = (v) => Math.max(0, Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")) || 0);
    const clock = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
    const today = ugandaDay();
    const mine = db.dayLogs.filter((x) => x.driverId === drv.id && x.date === today);
    const rec = { id: uid("dl"), date: today, at: new Date().toISOString(), kind, driverId: drv.id, driverName: drv.name || user.name, truckId: truck.id, plate: truck.plate, time: clock(body.time) || ugandaClock(), note: txt(body.note, 400), photos: {} };
    Object.entries(body.photos || {}).slice(0, 3).forEach(([k, v]) => { if (v) rec.photos[txt(k, 12)] = v; });
    if (kind === "start" || kind === "end") {
      if (mine.some((x) => x.kind === kind)) throw new Error(kind === "start" ? "You already started today." : "You already ended today.");
      rec.odometerKm = Math.round(num(body.odometerKm));
      if (!rec.odometerKm) throw new Error("Enter the odometer (km)");
      const st = mine.find((x) => x.kind === "start");
      if (kind === "end" && st && rec.odometerKm < st.odometerKm) throw new Error("The odometer is lower than this morning (" + st.odometerKm + " km). Check it.");
      if (kind === "start") { rec.safe = body.safe === "yes" ? "yes" : body.safe === "no" ? "no" : ""; if (!rec.safe) throw new Error("Say if the truck is safe to drive"); if (rec.safe === "no" && !rec.note) throw new Error("Write what is wrong with the truck"); }
      if (rec.odometerKm > (truck.odometerKm || 0)) truck.odometerKm = rec.odometerKm;
    }
    if (kind === "trip") {
      rec.from = txt(body.from, 80); rec.to = txt(body.to, 80); rec.cargo = txt(body.cargo, 60);
      rec.tonnes = num(body.tonnes); rec.trips = Math.min(20, Math.max(1, Math.round(num(body.trips)) || 1)); rec.client = txt(body.client, 80);
      if (!rec.from || !rec.to) throw new Error("Enter where the trip started and ended");
      const job = body.jobId && db.jobs.find((j) => j.id === body.jobId && j.driverId === drv.id);
      if (job) { rec.jobId = job.id; rec.jobCode = job.code || ""; }
    }
    if (kind === "stop") {
      rec.reason = txt(body.reason, 40);
      if (!rec.reason) throw new Error("Choose why the truck stopped");
      if (mine.concat(db.dayLogs.filter((x) => x.driverId === drv.id)).some((x) => x.kind === "stop" && !x.closedAt)) throw new Error("The truck is already marked as stopped. Tap Moving again first.");
      rec.startAt = new Date(today + "T" + rec.time + ":00+03:00").toISOString();
      if (Date.parse(rec.startAt) > Date.now() + 60e3) throw new Error("The stop time is in the future. Check it.");
    }
    if (kind === "tyre") {
      rec.job = body.job === "new" ? "new" : "puncture";
      rec.position = txt(body.position, 40);
      if (!rec.position) throw new Error("Choose the tyre position");
      rec.oldSerial = txt(body.oldSerial, 40); rec.newSerial = txt(body.newSerial, 40);
      if (rec.job === "new" && (!rec.oldSerial || !rec.newSerial)) throw new Error("Enter both tyre serial numbers");
      if (rec.job === "new" && (!rec.photos.old || !rec.photos.new)) throw new Error("Add a photo of the old tyre and the new tyre");
    }
    if (kind === "repair") { rec.part = txt(body.part, 80); rec.place = txt(body.place, 80); if (!rec.part) throw new Error("Enter what was repaired"); }
    if (kind === "other" && !rec.note) throw new Error("Write what you are doing");
    db.dayLogs.unshift(rec);
  }
  if (action === "close_day_log" || action === "delete_day_log") {
    const rec = (db.dayLogs || []).find((x) => x.id === body.id);
    if (!rec || (user.role === "driver" && rec.driverId !== user.driverId)) throw new Error("No access");
    if (action === "close_day_log") { if (rec.kind === "stop" && !rec.closedAt) rec.closedAt = new Date().toISOString(); }
    else {
      if (user.role === "driver" && rec.date !== ugandaDay()) throw new Error("Only today's entries can be removed. Ask the office.");
      db.dayLogs = db.dayLogs.filter((x) => x.id !== rec.id);
    }
  }

  if (action === "report_issue") {
    const truckId = body.truckId || (user.role === "driver" ? db.drivers.find((d) => d.id === user.driverId)?.assignedTruckId : "");
    const truck = db.trucks.find((t) => t.id === truckId);
    if (!truck) throw new Error("Truck not found");
    const issue = {
      id: uid("is"),
      truckId: truck.id,
      driverId: user.role === "driver" ? user.driverId : body.driverId || truck.assignedDriverId || "",
      title: body.title || "Issue on truck",
      note: body.note || "",
      severity: body.severity || "normal",
      status: "open",
      date: todayStr(),
      by: user.name,
      photos: Array.isArray(body.photos) ? body.photos.slice(0, 4) : [],
      voice: body.voice || "",
      voiceSec: Number(body.voiceSec) || 0,
      replies: [],
      source: body.inspectionId ? "inspection" : user.role === "admin" ? "office" : "driver",
      ...(body.inspectionId ? { inspectionId: body.inspectionId, part: body.part || "" } : {}),
    };
    db.issues.unshift(issue);
    if (user.role === "driver") {
      db.notifications.unshift({
        id: uid("n"),
        toRole: "admin",
        toDriverId: "",
        truckId: truck.id,
        type: "issue",
        title: "Driver reported an issue",
        body: truck.plate + " — " + issue.title,
        status: "unread",
        createdAt: new Date().toISOString(),
      });
    } else if (issue.driverId) {
      db.notifications.unshift({
        id: uid("n"),
        toDriverId: issue.driverId,
        truckId: truck.id,
        type: "issue",
        title: "Admin flagged a truck issue",
        body: truck.plate + " — " + issue.title,
        status: "unread",
        createdAt: new Date().toISOString(),
      });
    }
  }

  if (action === "review_inspection") {
    const r = (db.inspections || []).find((x) => x.id === body.id);
    if (!r) throw new Error("Not found");
    r.reviewedAt = new Date().toISOString(); r.reviewedBy = user.name;
    return;
  }
  if (action === "edit_repair") {
    const issue = (db.issues || []).find((i) => i.id === body.id);
    if (!issue || !issue.repair) throw new Error("Repair not found");
    const r = issue.repair, rows = parseRepairParts(body), truck = db.trucks.find((t) => t.id === issue.truckId);
    if (!rows.length) throw new Error("Add at least one part or job");
    const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || "") ? body.date : r.date;
    const cost = rows.reduce((t, x) => t + x.totalUgx, 0);
    const garage = [...new Set(rows.map((x) => x.fixedBy).filter(Boolean))].join(", ");
    const fault = String(issue.title || "").replace(/ · (Not OK|Needs attention)$/, "");
    if (!db.parts) db.parts = [];
    const old = new Map(db.parts.filter((p) => (r.partIds || []).includes(p.id)).map((p) => [p.id, p]));
    const ids = rows.map((x) => {
      const prev = x.pid && old.get(x.pid); const { pid, ...v } = x;
      const rec = { ...(prev || { id: uid("pt"), truckId: issue.truckId, issueId: issue.id, by: user.name, createdAt: new Date().toISOString() }), ...v, photo: v.photo || (prev && prev.photo) || "", date, fault, garage: v.fixedBy || garage, editedBy: user.name };
      if (!rec.photo) delete rec.photo;
      if (prev) db.parts[db.parts.indexOf(prev)] = rec; else db.parts.unshift(rec);
      old.delete(rec.id); return rec.id;
    });
    db.parts = db.parts.filter((p) => !old.has(p.id)); // parts taken off the repair
    // money: the float part stays, the rest is the cash row
    const fromAdv = Math.min(r.fromAdvanceUgx || 0, cost), rest = cost - fromAdv;
    let row = r.cashId && (db.cash || []).find((c) => c.id === r.cashId);
    const note = "Repair · " + issue.title + (truck ? " · " + truck.plate : "");
    if (rest > 0) {
      if (row) Object.assign(row, { amountUgx: rest, date, payeeName: garage || row.payeeName, note });
      else { row = { id: uid("k"), date, direction: "out", amountUgx: rest, tag: "trucking", method: "cash", category: "workshop", note, truckId: issue.truckId, payeeName: garage || "Workshop", refId: issue.id }; db.cash.unshift(row); }
    } else if (row) { db.cash = db.cash.filter((c) => c !== row); row = null; }
    r.invest = body.invest === "1"; if (row) row.invest = r.invest;
    Object.assign(r, { costUgx: cost, cashId: row ? row.id : "", garage, note: String(body.note || "").trim(), date, partIds: ids, labourUgx: 0, editedBy: user.name, editedAt: todayStr() });
    return;
  }
  if (action === "tidy_parts") { // remove parts and cash rows left by a repair saved twice
    const keep = new Set(), cashKeep = {};
    (db.issues || []).forEach((i) => { if (i.repair) { (i.repair.partIds || []).forEach((x) => keep.add(x)); cashKeep[i.id] = i.repair.cashId || ""; } });
    const before = (db.parts || []).length;
    db.parts = (db.parts || []).filter((p) => keep.has(p.id));
    db.cash = (db.cash || []).filter((c) => !(c.category === "workshop" && c.refId && c.refId in cashKeep && c.id !== cashKeep[c.refId]));
    return { removed: before - db.parts.length };
  }
  // Capital: money the owner puts into a business (the base for return on investment). Not income.
  if (action === "save_capital") {
    if (!db.capital) db.capital = [];
    const amt = Math.max(0, Math.round(Number(String(body.amountUgx || "").replace(/[^\d.]/g, "")) || 0));
    if (!amt) throw new Error("Enter the amount");
    const tag = ["trucking", "sugarcane", "passion", "overhead"].includes(body.tag) ? body.tag : "trucking";
    const v = { date: /^\d{4}-\d{2}-\d{2}$/.test(body.date || "") ? body.date : todayStr(), amountUgx: amt, tag, kind: body.kind === "asset" ? "asset" : "cash", method: body.method || "bank", note: String(body.note || "").trim().slice(0, 200) };
    const old = body.id && db.capital.find((c) => c.id === body.id);
    if (old) Object.assign(old, v, { editedBy: user.name });
    else db.capital.unshift({ id: uid("cap"), ...v, by: user.name, byId: user.id, at: new Date().toISOString() });
    return;
  }
  if (action === "delete_capital") { db.capital = (db.capital || []).filter((c) => c.id !== body.id); return; }
  // remove an entry typed in by hand (Expense / Money in); entries made from a load, float, pay, fuel or repair are undone where they were made
  if (action === "delete_cash") {
    const row = (db.cash || []).find((c) => c.id === body.id);
    if (!row) return;
    if (row.refId || row.bookingId || ["load_income", "advance_return"].includes(row.category)) throw new Error("This entry was made from another record. Undo it from that record's page.");
    db.cash = db.cash.filter((c) => c.id !== body.id);
    if (db.receivables) db.receivables = db.receivables.filter((r) => r.cashId !== body.id);
    return;
  }
  // Money in that isn't a load, cane or fruit sale (truck hire, scrap, refund…)
  if (action === "add_income") {
    const amt = Math.max(0, Math.round(Number(String(body.amountUgx || "").replace(/[^\d.]/g, "")) || 0));
    if (!amt) throw new Error("Enter the amount");
    const tag = ["trucking", "sugarcane", "passion", "overhead"].includes(body.tag) ? body.tag : "overhead";
    const note = String(body.note || "").trim().slice(0, 200); if (!note) throw new Error("Say what the money is for");
    db.cash.unshift({ id: uid("k"), date: /^\d{4}-\d{2}-\d{2}$/.test(body.date || "") ? body.date : todayStr(), direction: "in", amountUgx: amt, tag, category: "other_income", method: body.method || "cash", note, payeeName: String(body.from || "").trim().slice(0, 80), truckId: body.truckId || "" });
    return;
  }
  // a spending line can be marked as an investment (lasts for years) instead of a running cost
  if (action === "set_invest") {
    const c = (db.cash || []).find((x) => x.id === body.id); if (!c) throw new Error("Not found");
    c.invest = body.on === "1" || body.on === true; return;
  }
  if (action === "make_per_trip") { // an existing load becomes a per-trip load
    const job = db.jobs.find((j) => j.id === body.id); if (!job) throw new Error("Load not found");
    const n0 = (v) => Math.max(0, Math.round(Number(String(v || "").replace(/[^\d.]/g, "")) || 0));
    job.payBasis = "count"; job.ratePerTrip = n0(body.ratePerTrip); job.driverPerTrip = n0(body.driverPerTrip);
    job.clientFuel = body.clientFuel === "1"; job.clientFuelUgx = n0(body.clientFuelUgx); if (job.clientFuel) job.fuelCostUgx = 0;
    job.trips = job.trips || [];
    const n = Math.min(100, n0(body.tripsDone)), at = body.at ? new Date(body.at).getTime() : Date.now();
    for (let k = 0; k < n; k++) job.trips.push({ id: uid("tr"), at: new Date(at - (n - 1 - k) * 60000).toISOString(), by: user.name, ok: true, office: true, lat: null, lng: null });
    job.rateUgx = job.trips.filter((t) => t.ok).length * job.ratePerTrip;
    return;
  }
  if (action === "set_client_fuel") {
    const job = db.jobs.find((j) => j.id === body.id); if (!job) throw new Error("Load not found");
    job.clientFuelUgx = Math.max(0, Math.round(Number(String(body.clientFuelUgx || "").replace(/[^\d.]/g, "")) || 0));
    return;
  }
  if (action === "unshop_issue") {
    const issue = (db.issues || []).find((i) => i.id === body.id);
    if (!issue || !issue.inspectionId) throw new Error("Not from an inspection");
    if (["fixed", "closed"].includes(issue.status)) throw new Error("Already done");
    db.issues = db.issues.filter((i) => i.id !== issue.id);
    const r = (db.inspections || []).find((x) => x.id === issue.inspectionId); if (r) delete r.reviewedAt;
    return;
  }
  if (action === "repair_issue") {
    if (user.role !== "admin") throw new Error("Only the office can close a repair");
    const issue = (db.issues || []).find((i) => i.id === body.id);
    if (!issue) throw new Error("Not found");
    if (issue.status === "fixed" && issue.repair) throw new Error("Already saved");
    const num = (v) => Math.max(0, Math.round(Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")) || 0));
    let rows = body.parts; if (typeof rows === "string") { try { rows = JSON.parse(rows); } catch (e) { rows = []; } }
    const txt = (v) => String(v || "").trim();
    rows = parseRepairParts({ parts: rows }).map(({ pid, ...x }) => x);
    const labour = num(body.labourUgx);
    const cost = rows.length || labour ? rows.reduce((t, x) => t + x.totalUgx, 0) + labour : num(body.costUgx);
    if (!body.garage && rows.length) body.garage = [...new Set(rows.map((x) => x.fixedBy).filter(Boolean))].join(", ");
    const date = dayOf(body), truck = db.trucks.find((t) => t.id === issue.truckId);
    const spend = { category: "workshop", payeeName: body.garage || "Workshop", method: body.method || "cash", note: "Repair · " + issue.title + (truck ? " · " + truck.plate : ""), date, truckId: issue.truckId , invest: body.invest === "1" };
    let fromAdv = 0, cashId = "";
    if (cost > 0) {
      if (body.source === "advance") fromAdv = drawAdvance(db, user, "trucking", cost, { useSpent: false, link: {}, spend }).fromAdvance;
      if (cost - fromAdv > 0) { const row = { id: uid("k"), date, direction: "out", amountUgx: cost - fromAdv, tag: "trucking", method: body.method || "cash", category: "workshop", note: spend.note, truckId: issue.truckId, payeeName: spend.payeeName, refId: issue.id }; db.cash.unshift(row); cashId = row.id; }
    }
    issue.status = "fixed";
    if (!db.parts) db.parts = [];
    const fault = String(issue.title || "").replace(/ · (Not OK|Needs attention)$/, "");
    const partIds = rows.map((x) => { const rec = { id: uid("pt"), ...x, date, truckId: issue.truckId, issueId: issue.id, fault, garage: body.garage || "", by: user.name, createdAt: new Date().toISOString() }; if (!rec.photo) delete rec.photo; db.parts.unshift(rec); return rec.id; });
    issue.repair = { costUgx: cost, fromAdvanceUgx: fromAdv, cashId, garage: body.garage || "", note: body.note || "", date, by: user.name, labourUgx: labour, partIds, invest: body.invest === "1" };
    if (issue.repair.invest && cashId) { const cr = db.cash.find((c) => c.id === cashId); if (cr) cr.invest = true; }
    // no driver notice: the office tells the driver another way
    return;
  }
  if (action === "reply_issue") {
    const issue = db.issues.find((i) => i.id === body.id);
    if (!issue) throw new Error("Report not found");
    if (!issue.replies) issue.replies = [];
    issue.replies.unshift({
      id: uid("rp"),
      by: user.name,
      text: body.text || body.nextStep || "",
      date: todayStr(),
    });
    issue.status = body.close ? "closed" : "replied";
    if (issue.driverId) {
      db.notifications.unshift({
        id: uid("n"),
        toDriverId: issue.driverId,
        truckId: issue.truckId,
        type: "reply",
        title: "Admin reply",
        body: issue.replies[0].text,
        status: "unread",
        createdAt: new Date().toISOString(),
      });
    }
  }

  if (action === "add_cash") {
    if (!db.receivables) db.receivables = [];
    const row = {
      id: uid("k"),
      date: dayOf(body),
      direction: body.direction || "out",
      amountUgx: Number(body.amountUgx) || 0,
      tag: body.tag || "overhead",
      method: body.method || "cash",
      note: body.note || "",
      category: body.category || "",
      truckId: body.truckId || "",
      caneBuyId: body.caneBuyId || "",
      jobId: body.jobId || "",
      blockId: body.blockId || "",
      driverId: body.driverId || "",
    };
    if (body.ownMoney === "1") row.ownMoney = true; // paid with the owner's own money (saved as capital too)
    if (row.direction === "out") {
      if (row.amountUgx <= 0) throw new Error("Enter the amount");
      Object.assign(row, payeeFrom(body, body.payee === "1"));
    }
    db.cash.unshift(row);
    if (row.direction === "out" && (body.awaitPay === true || body.awaitPay === "1" || body.awaitPay === "on")) {
      db.receivables.unshift({
        id: uid("rv"),
        cashId: row.id,
        tag: row.tag,
        amountUgx: row.amountUgx,
        truckId: row.truckId,
        jobId: row.jobId,
        caneBuyId: row.caneBuyId,
        note: row.note,
        status: "open",
        date: row.date,
      });
    }
  }

  if (action === "trust_device" || action === "untrust_device") {
    if (!isMainAdmin(user)) throw new Error("Only the main admin can trust a computer");
    db.trustedDevices = (db.trustedDevices || []).filter((d) => d.id !== body.deviceId);
    if (action === "trust_device") {
      db.trustedDevices.push({ id: body.deviceId, label: String(body.label || "Computer").slice(0, 60), addedAt: new Date().toISOString(), by: user.name });
      // anyone waiting on this computer is let in too
      (db.users || []).forEach((u) => { u.pendingDevices = (u.pendingDevices || []).filter((d) => d.id !== body.deviceId); });
    }
    logSignIn(db, user, action === "trust_device" ? "computer_trusted" : "computer_untrusted", { by: user.name });
  }

  if (["save_login", "approve_device", "reject_device", "remove_device", "unlock_login"].includes(action) && user.assistant) throw new Error("Only the main admin manages logins");

  if (action === "save_login") {
    const name = String(body.name || "").trim();
    const phone = phoneKey(body.phone);
    const pin = String(body.pin || "").trim();
    let u = body.id ? db.users.find((x) => x.id === body.id) : null;
    const wantAssistant = !u && body.role === "admin2";
    const role = u ? u.role : wantAssistant ? "admin" : body.role;
    if (!["driver", "cane_manager", "passion_manager", "admin"].includes(role)) throw new Error("Choose a role");
    if (!u && role === "admin" && !wantAssistant) throw new Error("Only one main admin login");
    // Admin II manages drivers and managers, but only the main admin can add or change admin logins
    if (user.assistant && (wantAssistant || (u && u.role === "admin" && u.id !== user.id))) throw new Error("Only the main admin can add or change admin logins");
    if (!name && !u) throw new Error("Enter the name");
    if (!phone) throw new Error("Enter the phone number they will sign in with");
    if (db.users.some((x) => x !== u && phoneKey(x.phone) === phone && x.active !== false)) throw new Error("Another login already uses " + phone);
    if (pin && !/^\d{6}$/.test(pin)) throw new Error("PIN must be exactly 6 digits");
    if (!u && !pin) throw new Error("Set a PIN for the new login");
    if (!u) { u = { id: uid("u"), role, active: true, pin: "" }; if (wantAssistant) u.assistant = true; db.users.push(u); }
    if (name) u.name = name;
    u.phone = phone;
    if (pin) { u.pin = pin; u.failCount = 0; u.lockedAt = ""; }
    if (body.active !== undefined && (u.role !== "admin" || (u.assistant && !user.assistant))) u.active = body.active === "1" || body.active === true;
    if (role === "driver") {
      let d = db.drivers.find((x) => x.id === u.driverId);
      if (!d) {
        d = { id: uid("d"), userId: u.id, name: u.name, phone, licenceClass: "CM", licenceExpiry: "", assignedTruckId: "", advanceUgx: 0, payType: "trip", monthRateUgx: 0 };
        db.drivers.unshift(d);
        u.driverId = d.id;
      }
      d.name = u.name; d.phone = phone; d.userId = u.id;
      if (body.truckId !== undefined) {
        db.trucks.forEach((t) => { if (t.assignedDriverId === d.id) t.assignedDriverId = ""; });
        d.assignedTruckId = body.truckId || "";
        const t = db.trucks.find((x) => x.id === body.truckId);
        if (t) {
          db.drivers.forEach((o) => { if (o !== d && o.assignedTruckId === t.id) o.assignedTruckId = ""; });
          t.assignedDriverId = d.id;
        }
      }
    }
  }

  if (["approve_device", "reject_device", "remove_device", "unlock_login"].includes(action)) {
    const u = (db.users || []).find((x) => x.id === body.userId);
    if (!u) throw new Error("Login not found");
    if (user.assistant && u.role === "admin" && u.id !== user.id) throw new Error("Only the main admin can change admin logins");
    u.devices = u.devices || []; u.pendingDevices = u.pendingDevices || [];
    if (action === "approve_device") {
      const d = u.pendingDevices.find((x) => x.id === body.deviceId);
      if (!d) throw new Error("Phone request not found");
      u.pendingDevices = u.pendingDevices.filter((x) => x.id !== d.id);
      u.devices.push({ ...d, approvedAt: new Date().toISOString(), approvedBy: user.name });
      logSignIn(db, u, "phone_approved", { by: user.name, device: d.label, deviceId: d.id });
    }
    if (action === "reject_device") u.pendingDevices = u.pendingDevices.filter((x) => x.id !== body.deviceId);
    if (action === "remove_device") { u.devices = u.devices.filter((x) => x.id !== body.deviceId); logSignIn(db, u, "phone_removed", { by: user.name }); }
    if (action === "unlock_login") { u.failCount = 0; u.lockedAt = ""; logSignIn(db, u, "unlocked", { by: user.name }); }
  }

  if (action === "save_pay_profile") {
    const rec = body.who === "driver" ? db.drivers.find((d) => d.id === body.id) : (db.users || []).find((u) => u.id === body.id);
    if (!rec) throw new Error("Worker not found");
    ["payPlan", "payMethod", "payPhone", "bankName", "bankAccount", "accountName"].forEach((k) => { if (body[k] !== undefined) rec[k] = String(body[k]).trim(); });
    ["tripAllowanceUgx", "monthRateUgx", "perTripUgx", "perSaleUgx", "perSalePct"].forEach((k) => { if (body[k] !== undefined) rec[k] = Number(body[k]) || 0; });
    if (body.payDay !== undefined) rec.payDay = Math.max(0, Math.min(31, Math.round(Number(body.payDay) || 0))); // 0 = no set day
    if (body.who === "driver" && body.payPlan) rec.payType = body.payPlan === "month" ? "month" : "trip";
  }

  // a salary month already paid outside the app: mark it settled without adding money out
  if (action === "settle_pay") {
    if (!db.payStubs) db.payStubs = [];
    const person = (db.drivers || []).find((d) => d.id === body.personId);
    if (!person) throw new Error("Driver not found");
    if (!/^\d{4}-\d{2}$/.test(body.refId || "")) throw new Error("Choose the month");
    if (db.payStubs.some((x) => x.personId === person.id && x.refId === body.refId && x.kind === "month" && x.status === "paid")) throw new Error("This month is already settled");
    db.payStubs.unshift({ id: uid("ps"), role: "driver", personId: person.id, personName: person.name, kind: "month", refId: body.refId,
      refLabel: "Monthly salary · " + new Date(body.refId + "-15").toLocaleString("en-UG", { month: "long", year: "numeric" }),
      amountUgx: 0, status: "paid", paidAt: dayOf(body), year: new Date().getFullYear(), paidVia: "outside", note: "Paid outside the app" });
    return;
  }
  if (action === "pay_worker") {
    if (!db.payStubs) db.payStubs = [];
    const kind = body.kind; // trip | month | cane_trip | sale
    const amount = Number(body.amountUgx) || 0;
    if (amount <= 0) throw new Error("Enter the amount to pay");
    const payee = payeeFrom(body, true);
    const today = dayOf(body);
    let role, person, refId = body.refId || "", loadId = "", refLabel = "", drop = "", tag, tripIncome = 0, truckId = "", jobId = "";
    if (kind === "trip" || kind === "month") {
      role = "driver";
      person = db.drivers.find((d) => d.id === body.personId);
      if (!person) throw new Error("Driver not found");
      tag = "trucking";
      if (kind === "trip") {
        const job = db.jobs.find((j) => j.id === refId);
        if (!job || job.driverId !== person.id) throw new Error("Load not found for this driver");
        if (!(["delivered", "invoiced", "paid"].includes(job.status) || job.paid)) throw new Error("Only delivered loads can be paid");
        loadId = job.code || job.id; refLabel = "Trip allowance · Load " + loadId;
        drop = (job.origin || "") + " → " + (job.destination || ""); tripIncome = job.paidUgx || job.rateUgx || job.incomeUgx || 0;
        truckId = job.truckId || ""; jobId = job.id;
      } else {
        if (!/^\d{4}-\d{2}$/.test(refId)) throw new Error("Choose the month");
        refLabel = "Monthly salary · " + new Date(refId + "-15").toLocaleString("en-UG", { month: "long", year: "numeric" });
      }
    } else if (kind === "pertrip") {
      role = "driver"; tag = "trucking";
      person = db.drivers.find((d) => d.id === body.personId);
      const job = db.jobs.find((j) => j.id === String(body.refId || "").split("#")[0]);
      if (!person || !job || job.driverId !== person.id || job.payBasis !== "count") throw new Error("Load not found for this driver");
      const ok = (job.trips || []).filter((t) => t.ok).length;
      const paidT = (db.payStubs || []).filter((x) => x.kind === "pertrip" && x.jobId === job.id && x.status === "paid").reduce((a, x) => a + (x.trips || 0), 0);
      const n = Math.min(Number(body.trips) || 0, ok - paidT);
      if (n <= 0) throw new Error("No unpaid trips on this load");
      refId = job.id + "#" + (paidT + n); loadId = job.code || job.id; refLabel = n + " trip" + (n > 1 ? "s" : "") + " · Load " + loadId;
      truckId = job.truckId || ""; jobId = job.id; tripIncome = n * (job.ratePerTrip || 0);
      body._trips = n;
    } else if (kind === "cane_trip") {
      role = "cane_manager"; tag = "sugarcane";
      person = (db.users || []).find((u) => u.id === body.personId && u.role === "cane_manager");
      const sale = (db.caneSales || []).find((x) => x.id === refId);
      if (!person || !sale) throw new Error("Trip not found");
      refLabel = "Delivered trip · " + (sale.tonnes || 0) + " t · " + sale.date; tripIncome = sale.amountUgx || 0;
    } else if (kind === "sale") {
      role = "passion_manager"; tag = "passion";
      person = (db.users || []).find((u) => u.id === body.personId && u.role === "passion_manager");
      const sale = (db.fruitSales || []).find((x) => x.id === refId);
      if (!person || !sale) throw new Error("Sale not found");
      refLabel = "Fruit sale · " + (sale.kg || 0) + " kg · " + (sale.buyer || "") + " · " + sale.date; tripIncome = sale.amountUgx || 0;
    } else if (kind === "extra") {
      // pay without a trip: lump sum, catch-up or bonus
      const m = { driver: ["driver", "trucking"], cane: ["cane_manager", "sugarcane"], passion: ["passion_manager", "passion"] }[body.who];
      if (!m) throw new Error("Choose who is paid");
      role = m[0]; tag = m[1];
      person = role === "driver" ? db.drivers.find((d) => d.id === body.personId) : (db.users || []).find((u) => u.id === body.personId && u.role === role);
      if (!person) throw new Error("Person not found");
      refId = uid("x");
      refLabel = String(body.forWhat || "").trim().slice(0, 80) || "Pay";
      if (role === "driver") truckId = person.assignedTruckId || "";
    } else throw new Error("Unknown payment");
    const same = (x) => x.personId === person.id && x.refId === refId && (x.kind === kind || (kind === "cane_trip" && x.role === "cane_manager") || (kind === "sale" && x.role === "passion_manager") || (kind === "trip" && x.kind === "trip"));
    if (db.payStubs.some((x) => same(x) && x.status === "paid" && (x.method || x.paidVia))) throw new Error("This was already paid");
    let stub = db.payStubs.find((x) => same(x) && x.status !== "paid");
    if (!stub) { stub = { id: uid("ps"), requestedAt: today }; db.payStubs.unshift(stub); }
    Object.assign(stub, {
      role, personId: person.id, personName: person.name, kind, refId, refLabel, loadId, drop, tripIncome,
      amountUgx: amount, status: "paid", paidAt: today, year: new Date().getFullYear(), paidVia: "payroll",
      phone: payee.payeePhone, note: body.note || "", ...payee, ...(kind === "pertrip" ? { jobId, trips: body._trips } : {}),
    });
    db.cash.unshift({
      id: uid("k"), date: today, direction: "out", amountUgx: amount, tag, category: "employee_pay",
      note: refLabel + " · " + person.name, refId: stub.id, truckId, jobId, driverId: role === "driver" ? person.id : "", ...payee,
    });
    if (body.remember === "1") {
      person.payMethod = payee.method;
      if (payee.payeePhone) person.payPhone = payee.payeePhone;
      if (payee.method === "bank") { person.bankName = payee.bankName; person.bankAccount = payee.bankAccount; }
      person.accountName = payee.payeeName;
    }
    if (role === "driver") {
      const how = (METHOD_NAMES[payee.method] || payee.method) + (payee.payeePhone ? " " + payee.payeePhone : payee.bankAccount ? " · " + payee.bankName + " " + payee.bankAccount : "");
      db.notifications.unshift({ id: uid("n"), toDriverId: person.id, type: "pay", title: "Payment sent", text: refLabel + " · UGX " + amount.toLocaleString("en-UG") + " · " + how, body: refLabel, status: "unread", createdAt: new Date().toISOString() });
    }
  }

  if (action === "send_float") {
    // Admin sends trip money to a driver. This is the ONLY place the money is counted as going out.
    if (!db.disbursements) db.disbursements = [];
    const amount = Number(body.amountUgx) || 0;
    if (amount <= 0) throw new Error("Enter the amount");
    const tag = ["trucking", "sugarcane", "passion"].includes(body.tag) ? body.tag : "trucking";
    const reqPre = body.requestId ? (db.moneyRequests || []).find((r) => r.id === body.requestId) : null;
    const mgrRole = { sugarcane: "cane_manager", passion: "passion_manager" }[tag];
    const drv = tag === "trucking"
      ? db.drivers.find((d) => d.id === (body.toDriverId || body.driverId))
      : (db.users || []).find((u) => u.id === (body.toUserId || (reqPre && reqPre.userId)) && u.role === mgrRole)
        || (!body.toUserId && (db.users || []).find((u) => u.role === mgrRole && u.active !== false));
    if (!drv) throw new Error(tag === "trucking" ? "Choose the driver" : "Choose who receives the money");
    const method = body.method || "mtn_momo";
    const phone = String(body.payeePhone || "").trim();
    if ((method === "mtn_momo" || method === "airtel_money") && !phone) throw new Error("Enter the driver's mobile money number");
    if (method === "bank" && (!String(body.bankName || "").trim() || !String(body.bankAccount || "").trim())) throw new Error("Enter the bank and account number");
    const req = body.requestId ? (db.moneyRequests || []).find((r) => r.id === body.requestId && (r.status === "open" || r.status === "partial")) : null;
    if (body.requestId && !req) throw new Error("This request is already settled");
    const asked = req ? Number(req.amountUgx || req.totalUgx) || 0 : 0;
    const sentBefore = req ? Number(req.sentUgx) || 0 : 0;
    if (req && amount > asked - sentBefore + 0.5) throw new Error("Only UGX " + (asked - sentBefore).toLocaleString("en-UG") + " is still requested. Send extra money without a request.");
    const fl = {
      id: uid("fl"),
      tag,
      activity: body.activity || (req && (req.activity || (req.lines && req.lines[0] && req.lines[0].activity))) || "other",
      amountUgx: amount,
      toDriverId: tag === "trucking" ? drv.id : "",
      toUserId: tag === "trucking" ? "" : drv.id,
      truckId: tag === "trucking" ? body.truckId || drv.assignedTruckId || "" : "",
      jobId: body.jobId || (req && req.jobId) || "",
      caneBuyId: body.caneBuyId || (req && req.caneBuyId) || "",
      blockId: body.blockId || (req && req.blockId) || "",
      note: body.note || (req && req.note) || "",
      status: "sent",
      date: dayOf(body),
      usages: [],
      requestId: req ? req.id : "",
      payeeName: drv.name,
      method,
      payeePhone: method === "mtn_momo" || method === "airtel_money" ? phone : "",
      bankName: method === "bank" ? String(body.bankName).trim() : "",
      bankAccount: method === "bank" ? String(body.bankAccount).trim() : "",
      reference: String(body.reference || "").trim(),
    };
    if (body.saveNumber === "1" && fl.payeePhone) { drv.payPhone = fl.payeePhone; drv.payMethod = method; }
    if (req) {
      req.sentUgx = sentBefore + amount;
      req.floatIds = (req.floatIds || []).concat(fl.id);
      req.floatId = fl.id;
      req.decidedAt = fl.date;
      const short = req.sentUgx < asked;
      req.status = !short ? "sent" : body.final === "1" ? "final" : "partial";
      fl.requestedUgx = asked;
      fl.part = short && body.final !== "1" ? "partial" : short ? "final" : "full";
    }
    db.disbursements.unshift(fl);
    db.cash.unshift({
      id: uid("k"), date: fl.date, direction: "out", amountUgx: amount, tag,
      category: fl.activity, note: "Float to " + drv.name + (fl.note ? " · " + fl.note : ""),
      truckId: fl.truckId, jobId: fl.jobId, caneBuyId: fl.caneBuyId, blockId: fl.blockId, driverId: fl.toDriverId, userId: fl.toUserId, refId: fl.id,
      payeeName: fl.payeeName, method: fl.method, payeePhone: fl.payeePhone, bankName: fl.bankName, bankAccount: fl.bankAccount, reference: fl.reference,
    });
    const how = (METHOD_NAMES[method] || method) + (fl.payeePhone ? " " + fl.payeePhone : "");
    if (tag === "trucking") db.notifications.unshift({
      id: uid("n"), toDriverId: drv.id, truckId: fl.truckId, type: "float", title: "Money sent",
      text: "Float UGX " + amount.toLocaleString("en-UG") + " sent by " + how + (req ? (req.status === "partial" ? " (part of your UGX " + asked.toLocaleString("en-UG") + " request, rest to follow)" : req.status === "final" ? " (final for your UGX " + asked.toLocaleString("en-UG") + " request)" : "") : "") + ". Confirm it on Float.",
      body: "UGX " + amount.toLocaleString("en-UG"), status: "unread", createdAt: new Date().toISOString(),
    });
  }

  if (action === "request_advance") {
    const amount = Number(body.amountUgx) || 0;
    if (amount <= 0) throw new Error("Enter how much you need");
    const tag = TAG_OF_ROLE[user.role];
    if (!tag) throw new Error("No access");
    const drv = user.role === "driver" ? db.drivers.find((d) => d.id === user.driverId) : null;
    if (!db.moneyRequests) db.moneyRequests = [];
    const req = {
      id: uid("mr"), tag, date: todayStr(),
      driverId: user.role === "driver" ? user.driverId : "", userId: user.role === "driver" ? "" : user.id,
      truckId: (drv && drv.assignedTruckId) || "", jobId: body.jobId || "", caneBuyId: body.caneBuyId || "", blockId: body.blockId || "",
      activity: body.activity || "other", amountUgx: amount, totalUgx: amount,
      lines: [{ activity: body.activity || "other", amountUgx: amount }],
      note: String(body.note || "").trim(), status: "open", by: user.name, byRole: user.role,
      neededBy: /^\d{4}-\d{2}-\d{2}$/.test(String(body.neededBy || "")) ? body.neededBy : "", requestedAt: new Date().toISOString(),
    };
    db.moneyRequests.unshift(req);
    db.notifications.unshift({ id: uid("n"), toRole: "admin", type: "money_request", title: "Money request", body: user.name + " · UGX " + amount.toLocaleString("en-UG"), status: "unread", createdAt: new Date().toISOString() });
  }

  if (action === "decline_advance") {
    const req = (db.moneyRequests || []).find((r) => r.id === body.id && r.status === "open");
    if (!req) throw new Error("Request not found");
    req.status = "rejected";
    req.decidedAt = todayStr();
    req.reason = String(body.reason || "").trim();
    if (req.driverId) db.notifications.unshift({ id: uid("n"), toDriverId: req.driverId, type: "float", title: "Request declined", text: "Your request for UGX " + (req.amountUgx || req.totalUgx || 0).toLocaleString("en-UG") + " was declined" + (req.reason ? ": " + req.reason : "."), status: "unread", createdAt: new Date().toISOString() });
  }

  if (action === "log_direct_spend") {
    const tag = user.role === "admin" ? (body.tag || "overhead") : TAG_OF_ROLE[user.role];
    spendFromAdvanceOrCash(db, user, { ...body, floatId: "" }, tag, { caneBuyId: body.caneBuyId || "", blockId: body.blockId || "", jobId: body.jobId || "", truckId: body.truckId || "" });
  }

  if (action === "finalize_request") {
    // Part was sent; the rest will not be paid. Not declined, settled at the amount sent.
    const req = (db.moneyRequests || []).find((r) => r.id === body.id && r.status === "partial");
    if (!req) throw new Error("Request not found");
    req.status = "final";
    req.decidedAt = todayStr();
    req.reason = String(body.reason || "").trim();
    if (req.driverId) db.notifications.unshift({ id: uid("n"), toDriverId: req.driverId, type: "float", title: "Request settled", text: "Your request was settled at UGX " + (req.sentUgx || 0).toLocaleString("en-UG") + " (asked UGX " + (req.amountUgx || req.totalUgx || 0).toLocaleString("en-UG") + ").", status: "unread", createdAt: new Date().toISOString() });
  }

  if (action === "close_advance") {
    const fl = (db.disbursements || []).find((x) => x.id === body.id);
    if (!fl) throw new Error("Float not found");
    if (fl.status === "closed") throw new Error("Already closed");
    const used = (fl.usages || []).reduce((t, u) => t + (u.amountUgx || 0), 0);
    const left = Math.max(0, fl.amountUgx - used - (fl.movedUgx || 0));
    const back = Number(body.returnedUgx) || 0;
    if (back < 0 || back > left) throw new Error("Returned cash can be 0 to " + left.toLocaleString("en-UG"));
    // anything neither spent on record nor returned was still spent: count it, marked as not accounted for
    if (left - back > 0) { fl.usages = fl.usages || []; fl.usages.unshift({ id: uid("fu"), amountUgx: left - back, category: "unaccounted", note: "Not accounted for when closed" + (body.note ? " · " + String(body.note).trim() : ""), date: dayOf(body), method: "cash", payeeName: "", unaccounted: true }); }
    fl.status = "closed";
    fl.closedAt = dayOf(body);
    fl.returnedUgx = back;
    fl.closeNote = String(body.note || "").trim();
    if (back > 0) {
      const who = db.drivers.find((d) => d.id === fl.toDriverId) || (db.users || []).find((u) => u.id === fl.toUserId);
      db.cash.unshift({ id: uid("k"), date: fl.closedAt, direction: "in", amountUgx: back, tag: fl.tag || "trucking", category: "advance_return", method: body.method || "cash", note: "Float balance returned · " + (who ? who.name : ""), refId: fl.id, driverId: fl.toDriverId || "", userId: fl.toUserId || "", truckId: fl.truckId || "" });
    }
  }

  // the leftover of one float goes to another team member: no new money leaves the company
  if (action === "move_advance") {
    const fl = (db.disbursements || []).find((x) => x.id === body.id);
    if (!fl) throw new Error("Float not found");
    if (fl.status === "closed") throw new Error("This float is closed");
    if (fl.status === "sent") throw new Error("Wait until it's confirmed as received");
    const used = (fl.usages || []).reduce((t, u) => t + (u.amountUgx || 0), 0);
    const left = Math.max(0, fl.amountUgx - used - (fl.returnedUgx || 0) - (fl.movedUgx || 0));
    if (left <= 0) throw new Error("Nothing left to move");
    const [kind, pid] = String(body.to || "").split(":");
    const d = kind === "d" ? db.drivers.find((x) => x.id === pid) : null;
    const u = kind === "u" ? (db.users || []).find((x) => x.id === pid && ["cane_manager", "passion_manager"].includes(x.role)) : null;
    if (!d && !u) throw new Error("Choose who gets it");
    const from = db.drivers.find((x) => x.id === fl.toDriverId) || (db.users || []).find((x) => x.id === fl.toUserId);
    const now = todayStr();
    const nf = { id: uid("fl"), tag: d ? "trucking" : u.role === "cane_manager" ? "sugarcane" : "passion", toDriverId: d ? d.id : "", toUserId: u ? u.id : "", truckId: d ? d.assignedTruckId || "" : "", amountUgx: left, activity: fl.activity || "other", method: "moved", note: String(body.note || "").trim() || "Leftover from " + (from ? from.name : "a float"), date: now, status: "sent", usages: [], movedFrom: fl.id, by: user.name };
    db.disbursements.unshift(nf);
    fl.movedUgx = (fl.movedUgx || 0) + left; fl.movedTo = nf.id;
    fl.status = "closed"; fl.closedAt = now; fl.closeNote = "Leftover " + left.toLocaleString("en-UG") + " moved to " + (d ? d.name : u.name);
    if (d) db.notifications.unshift({ id: uid("n"), toDriverId: d.id, type: "float", title: "Money sent", text: "UGX " + left.toLocaleString("en-UG") + " from " + (from ? from.name + "'s" : "an") + " float. Confirm you have it.", status: "unread", createdAt: new Date().toISOString() });
  }

  if (action === "ack_float") {
    const fl = (db.disbursements || []).find((x) => x.id === body.id);
    if (!fl || !ownsFloat(fl, user)) throw new Error("Not found");
    fl.status = "received";
    fl.receivedAt = todayStr();
  }

  // delete one spending line on a float: its money goes back on the float; a diesel line takes its fuel log with it
  if (action === "delete_float_use") {
    const fl = (db.disbursements || []).find((x) => x.id === body.floatId);
    if (!fl) throw new Error("Float not found");
    const u = (fl.usages || []).find((x) => x.id === body.useId);
    if (!u) return;
    if ((Number(u.assignedUgx) || 0) > 0) throw new Error("Part of this spending is on a farm work record. Delete that farm work first.");
    fl.usages = fl.usages.filter((x) => x.id !== u.id);
    if (u.category === "diesel" && u.litres) {
      const i = (db.fuelLogs || []).findIndex((l) => l.floatId === fl.id && l.date === u.date && Number(l.amountUgx) === Number(u.amountUgx) && Number(l.litres) === Number(u.litres));
      if (i >= 0) db.fuelLogs.splice(i, 1);
    }
    if (fl.status === "spent" || fl.status === "received") {
      const used = fl.usages.reduce((t, x) => t + (x.amountUgx || 0), 0);
      fl.status = used >= fl.amountUgx ? "spent" : "received";
    }
    return;
  }
  // delete a whole float sent by mistake: only before anything was spent, returned or moved, so nothing is left half-removed
  if (action === "delete_float") {
    const fl = (db.disbursements || []).find((x) => x.id === body.id);
    if (!fl) return;
    if ((fl.usages || []).length) throw new Error("This float has spending on it. Delete those spending lines first.");
    if (fl.status === "closed" || (Number(fl.returnedUgx) || 0) > 0 || (Number(fl.movedUgx) || 0) > 0) throw new Error("Money on this float was already returned or moved, so it can't be deleted.");
    db.disbursements = db.disbursements.filter((x) => x.id !== fl.id);
    db.cash = (db.cash || []).filter((c) => c.refId !== fl.id);
    const req = fl.requestId ? (db.moneyRequests || []).find((r) => r.id === fl.requestId) : null;
    if (req) {
      req.sentUgx = Math.max(0, (Number(req.sentUgx) || 0) - (Number(fl.amountUgx) || 0));
      req.floatIds = (req.floatIds || []).filter((id) => id !== fl.id);
      req.floatId = req.floatIds[req.floatIds.length - 1] || "";
      req.status = req.sentUgx > 0 ? "partial" : "open";
    }
    return;
  }
  if (action === "log_float_use") {
    const fl = (db.disbursements || []).find((x) => x.id === body.id);
    if (!fl || !ownsFloat(fl, user)) throw new Error("Float not found");
    addFloatUse(db, fl, body, user);
  }

  if (action === "log_trip_result") {
    const job = db.jobs.find((j) => j.id === body.id);
    if (!job) throw new Error("Load not found");
    job.tonnesDelivered = Number(body.tonnesDelivered) || 0;
    job.payPerTonne = Number(body.payPerTonne) || 0;
    job.incomeUgx = Math.round((job.tonnesDelivered || 0) * (job.payPerTonne || 0)) || Number(body.incomeUgx) || job.rateUgx || 0;
    job.status = "delivered";
    job.deliveredAt = job.deliveredAt || dayOf(body);
    job.paid = true; job.paidAt = dayOf(body); job.paidUgx = job.incomeUgx;
    recordJobIncome(db, job, job.incomeUgx, job.paidAt, body.method || "cash");
  }

  if (action === "record_receipt") {
    if (!db.receivables) db.receivables = [];
    const rec = db.receivables.find((r) => r.id === body.id);
    if (!rec) throw new Error("Not found");
    rec.status = "paid";
    rec.paidDate = todayStr();
    db.cash.unshift({
      id: uid("k"),
      date: rec.paidDate,
      direction: "in",
      amountUgx: rec.amountUgx,
      tag: rec.tag,
      method: body.method || "cash",
      note: "Contractor paid · " + (rec.note || rec.id),
      truckId: rec.truckId || "",
      jobId: rec.jobId || "",
      refId: rec.id,
    });
  }
}

// ---- office sync: phones send only what changed; the server merges record by record ----
const KEY_BASE = "conacrew.base.v1";
const SYNC_URL = "/.netlify/functions/sync";
const MEDIA_URL = "/.netlify/functions/media";
const SYNC_LOCAL = new Set(["updatedAt", "mediaTrimmedAt", "_meta"]);
const MEDIA_MIN = 1500;
const isRecList = (v) => Array.isArray(v) && v.every((x) => x && typeof x === "object" && !Array.isArray(x) && (typeof x.id === "string" || typeof x.id === "number"));
function hashOf(v) {
  const s = JSON.stringify(v === undefined ? null : v);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}
// small SHA-256 (for checking a PIN on a phone that is offline)
function sha256hex(str) {
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const bytes = Array.from(unescape(encodeURIComponent(str)), (c) => c.charCodeAt(0));
  const l = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (l >>> (i * 8)) & 255);
  let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < bytes.length; o += 64) {
    const w = [];
    for (let i = 0; i < 16; i++) w[i] = (bytes[o + i * 4] << 24) | (bytes[o + i * 4 + 1] << 16) | (bytes[o + i * 4 + 2] << 8) | bytes[o + i * 4 + 3];
    for (let i = 16; i < 64; i++) { const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3); const s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H = H.map((x, i) => (x + [a, b, c, d, e, f, g, h][i]) | 0);
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
function readBase() {
  try { const b = JSON.parse(localStorage.getItem(KEY_BASE) || "null"); if (b && b.h) return b; } catch (e) {}
  return { seq: 0, skew: 0, h: {}, t: {} };
}
function writeBase(b) { try { localStorage.setItem(KEY_BASE, JSON.stringify(b)); } catch (e) {} }
// What this phone changed since the last sync
function diffBook(db, base) {
  const ch = { set: {}, del: {}, top: {}, topU: {} };
  let n = 0;
  for (const k of Object.keys(db)) {
    if (SYNC_LOCAL.has(k)) continue;
    const v = db[k];
    if (isRecList(v) && !(k in base.t)) {
      const bh = base.h[k] || {};
      const seen = new Set();
      v.forEach((r) => { seen.add(String(r.id)); if (bh[r.id] !== hashOf(r)) { (ch.set[k] = ch.set[k] || []).push(r); n++; } });
      Object.keys(bh).forEach((id) => { if (!seen.has(id)) { (ch.del[k] = ch.del[k] || []).push(id); n++; } });
    } else if (base.t[k] !== hashOf(v)) { ch.top[k] = v; n++; }
  }
  return n ? ch : null;
}
async function liftMediaIn(value, token, depth) {
  depth = depth || 0;
  if (depth > 6 || value == null) return value;
  if (typeof value === "string") {
    if (value.length < MEDIA_MIN || !value.startsWith("data:")) return value;
    const res = await fetch(MEDIA_URL, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify({ data: value }) });
    if (!res.ok) throw Object.assign(new Error("media upload " + res.status), { status: res.status });
    return (await res.json()).url || value;
  }
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = await liftMediaIn(value[i], token, depth + 1); return value; }
  if (typeof value === "object") { for (const k of Object.keys(value)) value[k] = await liftMediaIn(value[k], token, depth + 1); return value; }
  return value;
}
const hasDataUrl = (v) => JSON.stringify(v).indexOf('"data:') >= 0;
// Put the office's answer into this phone's book. `pre` holds each record's fingerprint at send time:
// a record edited again while the request was on its way keeps the newer phone copy (it goes up next time).
function applyDelta(db, base, d, pre) {
  const preOf = (k, id) => (pre.h[k] && id in pre.h[k] ? pre.h[k][id] : (pre.base.h[k] || {})[id]);
  let foreign = 0;
  const mine = (k, id) => pre.h[k] && id in pre.h[k];
  if (d.full) {
    const out = {};
    SYNC_LOCAL.forEach((k) => { if (k in db) out[k] = db[k]; });
    base.h = {}; base.t = {};
    for (const [k, recs] of Object.entries(d.set || {})) {
      base.h[k] = {};
      const local = new Map((Array.isArray(db[k]) ? db[k] : []).filter((r) => r && r.id != null).map((r) => [String(r.id), r]));
      const list = [];
      recs.forEach((r) => {
        base.h[k][r.id] = hashOf(r);
        const cur = local.get(String(r.id));
        local.delete(String(r.id));
        if (!pre.replace && cur && preOf(k, r.id) !== undefined && hashOf(cur) !== preOf(k, r.id)) list.push(cur); else { list.push(r); if (!cur || hashOf(cur) !== hashOf(r)) foreign++; }
      });
      // new on this phone while the request was on its way: keep
      if (!pre.replace) local.forEach((r, id) => { if (preOf(k, id) === undefined) list.unshift(r); });
      out[k] = list;
    }
    for (const [k, v] of Object.entries(d.top || {})) { out[k] = v; base.t[k] = hashOf(v); if (hashOf(db[k]) !== base.t[k] && !(pre.t && k in pre.t)) foreign++; }
    if (!pre.replace) for (const k of Object.keys(db)) if (!(k in out)) out[k] = db[k]; // keys the office doesn't have yet
    base.seq = d.seq;
    return { db: out, foreign };
  }
  for (const [k, recs] of Object.entries(d.set || {})) {
    if (!Array.isArray(db[k]) || !isRecList(db[k])) db[k] = [];
    if (!base.h[k]) base.h[k] = {};
    recs.forEach((r) => {
      const i = db[k].findIndex((x) => String(x.id) === String(r.id));
      const cur = i >= 0 ? db[k][i] : null;
      base.h[k][r.id] = hashOf(r);
      if (cur && preOf(k, r.id) !== undefined && hashOf(cur) !== preOf(k, r.id)) return; // edited again meanwhile
      if (!mine(k, r.id)) foreign++;
      if (i >= 0) db[k][i] = r; else db[k].unshift(r);
    });
  }
  for (const [k, ids] of Object.entries(d.del || {})) {
    if (!Array.isArray(db[k])) continue;
    const gone = new Set(ids.map(String));
    const before = db[k].length;
    db[k] = db[k].filter((x) => !gone.has(String(x.id)));
    if (db[k].length !== before) foreign++;
    if (base.h[k]) gone.forEach((id) => { delete base.h[k][id]; });
  }
  for (const [k, v] of Object.entries(d.top || {})) {
    base.t[k] = hashOf(v);
    if (pre.t && k in pre.t && hashOf(db[k]) !== pre.t[k]) continue;
    if (hashOf(db[k]) !== base.t[k]) foreign++;
    db[k] = v;
    if (base.h[k]) delete base.h[k];
  }
  base.seq = d.seq;
  return { db, foreign };
}

const Conacrew = {
  seed: null,
  // background: show the app from this phone's copy straight away and sync with the office behind it
  init(opts) {
    if (!this._local) this._local = this.initLocal();
    if (!this._net) this._net = this._local.then(() => this.initNet());
    return opts && opts.background ? this._local : this._net;
  },
  async initLocal() {
    const res = await fetch("./seed.json");
    this.seed = await res.json();
    if (!localStorage.getItem(KEY_DB)) {
      const fresh = pruneFleet(deep(this.seed));
      fresh.bookVersion = 2;
      fresh.updatedAt = 0; // an empty new phone is never "newer" than the office book
      storeBook(fresh);
    } else {
      const db = JSON.parse(localStorage.getItem(KEY_DB));
      ["fleetTasks", "notifications", "issues", "services", "farmWorks", "receivables", "disbursements", "caneSales", "caneExpenses", "moneyRequests", "jobsTrash", "cargoTypes", "payStubs", "inspections"].forEach((k) => {
        if (!db[k]) db[k] = this.seed[k] || [];
      });
      pruneFleet(db);
      storeBook(db);
    }
  },
  async initNet() {
    await this.probe();
    if (this.server === "empty" || this.token()) await this.syncNow();
    const db = this.db();
    if (hasAdmin(db) && ensureRoster(db)) this.push(db);
    this.autoSync();
  },
  // server: "ok" (office book reachable) | "empty" (server has no book yet) | "none" (no sync server: this phone only)
  //         | "offline" | "signin" (signed in without the office: sign in again to sync)
  server: "",
  lastOk: 0,
  syncing: null,
  again: false,
  token() { const s = this.session(); return (s && s.token) || ""; },
  async probe() {
    try {
      const res = await fetch(SYNC_URL, { cache: "no-store" });
      if (!res.ok) { this.server = res.status === 404 ? "none" : "offline"; return; }
      const j = await res.json().catch(() => null);
      if (!j || j.server !== 2) { this.server = "none"; return; } // old sync function: not supported
      this.server = j.exists ? (this.token() || !this.session() ? "ok" : "signin") : "empty";
    } catch (e) { this.server = "offline"; }
    this.emit();
  },
  emit(name) { try { window.dispatchEvent(new CustomEvent(name || "conacrew:sync", { detail: { server: this.server, lastOk: this.lastOk } })); } catch (e) {} },
  syncNow() {
    if (this.syncing) { this.again = true; return this.syncing; }
    this.syncing = (async () => {
      try { do { this.again = false; await this.syncOnce(); } while (this.again); }
      catch (e) { if (this.server === "ok") this.server = "offline"; }
      finally { this.syncing = null; this.emit(); }
    })();
    return this.syncing;
  },
  async pull() { await this.syncNow(); },
  async syncOnce() {
    if (this.server === "" || this.server === "offline") await this.probe();
    if (this.server === "none" || this.server === "offline") return;
    let db = this.db();
    const base = readBase();
    if (this.server === "empty") {
      // First time: the main admin's phone starts the office book
      const real = this.realUser();
      if (!real || !isMainAdmin(real) || !hasAdmin(db)) return;
      if (hasDataUrl(db)) { await liftMediaIn(db, ""); storeBook(db); }
      const res = await fetch(SYNC_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "seed", book: db, userId: real.id, deviceId: deviceId() }) });
      if (res.status === 409) { this.server = "ok"; this.again = true; return; }
      const d = await res.json();
      if (!res.ok || d.error) throw new Error(d.error || "seed failed");
      const s = this.session(); s.token = d.token; this.setSession(s);
      const got = applyDelta(db, base, d, { h: {}, t: {}, base: { h: {}, t: {} } });
      base.skew = d.now - Date.now();
      storeBook(pruneFleet(got.db)); writeBase(base);
      this.server = "ok"; this.lastOk = Date.now();
      return;
    }
    const token = this.token();
    if (!token) { this.server = "signin"; return; }
    const fresh = this._fresh;
    const ch = fresh ? null : diffBook(db, base);
    const pre = fresh ? { h: {}, t: {}, base: { h: {}, t: {} }, replace: true } : { h: {}, t: {}, base: JSON.parse(JSON.stringify(base)) };
    if (ch) {
      const at = Date.now() + (base.skew || 0);
      if (base.seq) { Object.values(ch.set).forEach((recs) => recs.forEach((r) => { r._u = at; })); Object.keys(ch.top).forEach((k) => { ch.topU[k] = at; }); }
      ch.delU = {}; Object.entries(ch.del).forEach(([c, ids]) => ids.forEach((id) => { ch.delU[c + ":" + id] = at; }));
      if (hasDataUrl(ch.set) || hasDataUrl(ch.top)) await liftMediaIn(ch, token); // photos go up on their own
      storeBook(db);
      Object.entries(ch.set).forEach(([k, recs]) => { pre.h[k] = {}; recs.forEach((r) => { pre.h[k][r.id] = hashOf(r); }); });
      Object.keys(ch.top).forEach((k) => { pre.t[k] = hashOf(ch.top[k]); });
    }
    const res = await fetch(SYNC_URL, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify({ op: "sync", since: fresh ? 0 : base.seq, changes: ch || {} }) });
    if (res.status === 401) {
      // token expired, phone removed or login turned off: this person must sign in again
      const s = this.session(); if (s) { delete s.token; this.setSession(s); }
      this.logout(); this.server = "ok"; this.emit("conacrew:signin"); return;
    }
    const d = await res.json();
    if (d.empty) { this.server = "empty"; this.again = true; return; }
    if (!res.ok || d.error) throw new Error(d.error || "sync failed");
    db = this.db(); // the phone may have saved more while waiting
    const got = applyDelta(db, base, d, pre);
    base.skew = d.now - Date.now();
    storeBook(pruneFleet(got.db)); writeBase(base);
    this._fresh = false;
    this.server = "ok"; this.lastOk = Date.now();
    if (got.foreign) this.emit("conacrew:changed");
  },
  autoSync() {
    if (this._auto || typeof window === "undefined") return;
    this._auto = true;
    // on screen: every 45 s; in a background tab (office computer): every 90 s so new items still ring
    let n = 0;
    const tick = () => { n++; if (document.hidden && n % 2) return; if (this.session() && this.server !== "none") this.syncNow(); };
    setInterval(tick, 45000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
    window.addEventListener("online", () => { this.server = ""; tick(); });
  },
  push(db) {
    if (!hasAdmin(db)) { storeBook(db); return; } // never upload an empty book
    db.updatedAt = Date.now();
    storeBook(db);
    if (this.server === "none") return;
    clearTimeout(this._pushT);
    this._pushT = setTimeout(() => this.syncNow(), 300);
  },
  setSession(s) { try { localStorage.setItem(KEY_USER, JSON.stringify(s)); sessionStorage.removeItem(KEY_USER); } catch (e) {} },
  db() {
    let db = null;
    try { db = JSON.parse(localStorage.getItem(KEY_DB) || "null"); } catch (e) {}
    return pruneFleet(db || deep(this.seed));
  },
  save(db) {
    this.push(db);
  },
  reset() {
    localStorage.setItem(KEY_DB, JSON.stringify(pruneFleet(deep(this.seed))));
    localStorage.removeItem(KEY_USER);
  },
  session() {
    let raw = null;
    try { raw = localStorage.getItem(KEY_USER) || sessionStorage.getItem(KEY_USER); } catch (e) {}
    return raw ? JSON.parse(raw) : null;
  },
  // "View as" (admins, look only): see the app as another person without their PIN
  viewing() {
    let id = "";
    try { id = sessionStorage.getItem("conacrew.viewAs") || ""; } catch (e) {}
    return id;
  },
  viewAs(userId) { try { sessionStorage.setItem("conacrew.viewAs", userId); } catch (e) {} },
  stopViewing() { try { sessionStorage.removeItem("conacrew.viewAs"); } catch (e) {} },
  realUser() {
    const s = this.session();
    if (!s) return null;
    const u = this.db().users.find((x) => x.id === s.userId && x.active !== false) || null;
    if (!u) return null;
    if (u.role !== s.role) return null;
    if (u.role === "driver") {
      if (!u.driverId || u.driverId !== s.driverId) return null;
    }
    if (!isMainAdmin(u)) {
      if (!s.at || Date.now() - s.at > SESSION_HOURS * 3600e3) { this.logout(); return null; } // sign in again every 24h
      if (u.lockedAt) { this.logout(); return null; }
      if (!deviceOk(this.db(), u, s.deviceId)) { this.logout(); return null; } // phone removed by admin
    }
    return u;
  },
  user() {
    const real = this.realUser();
    if (!real) return null;
    const v = real.role === "admin" ? this.viewing() : "";
    if (v && v !== real.id) {
      const target = this.db().users.find((x) => x.id === v);
      if (target) return target;
    }
    return real;
  },
  createOwner(name, phone, pin) {
    const n = String(name || "").trim();
    const p = phoneKey(phone);
    const code = String(pin || "").trim();
    if (!n || !p || !/^\d{6}$/.test(code)) throw new Error("Enter your name, phone, and a 6-digit PIN.");
    const db = this.db();
    if ((db.users || []).some((u) => u.role === "admin")) throw new Error("Admin already exists.");
    db.users.unshift({ id: uid("u"), name: n, phone: p, pin: code, role: "admin", active: true });
    db.bookVersion = 2;
    this.save(db);
  },
  async login(phone, pin, gps, probe) {
    const p = phoneKey(phone);
    if (!p) throw new Error("Enter your phone number.");
    if (!this.server || this.server === "offline") await this.probe();
    if (this.server === "ok" || this.server === "signin") {
      let j;
      try {
        const res = await fetch(SYNC_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "login", phone: p, pin: String(pin || "").trim(), deviceId: deviceId(), label: deviceLabel(), ...(gps ? { gps } : {}), ...(probe ? { probe: true } : {}) }) });
        j = await res.json();
      } catch (e) {
        this.server = "offline";
        return this.localLogin(phone, pin); // no signal: check the PIN on this phone, sync later
      }
      if (j.empty) { this.server = "empty"; return this.localLogin(phone, pin); }
      if (j.needLocation) { const e = new Error(j.error || "Turn on location to sign in."); e.needLocation = true; throw e; }
      if (j.error) throw new Error(j.error);
      if (j.needsApproval) return { ok: false, needsApproval: true, name: j.name };
      const prev = this.session();
      if (!prev || prev.userId !== j.user.id || !prev.token) this._fresh = true; // new person on this phone: take the office copy
      this.setSession({ userId: j.user.id, role: j.user.role, driverId: j.user.driverId || null, at: Date.now(), deviceId: deviceId(), token: j.token });
      this.stopViewing();
      this.server = "ok";
      try { await this.syncNow(); } catch (e) {}
      const u = this.db().users.find((x) => x.id === j.user.id);
      if (!u) throw new Error("Signed in, but this phone could not load the office book. Check the connection and try again.");
      return { ok: true, role: j.user.role, name: j.user.name, home: homeFor(j.user.role) };
    }
    return this.localLogin(phone, pin);
  },
  localLogin(phone, pin) {
    const p = phoneKey(phone);
    if (!p) throw new Error("Enter your phone number.");
    // this phone also counts wrong tries (offline sign-in): 3 wrong, then 2 hours
    let g = {};
    try { g = JSON.parse(localStorage.getItem("conacrew.guard") || "{}") || {}; } catch (e) {}
    const db = this.db();
    const matches = db.users.filter((u) => phoneKey(u.phone) === p);
    const user = matches.find((u) => u.active !== false) || matches[0];
    if (!isMainAdmin(user) && (g.until || 0) > Date.now()) throw new Error("Sign-in isn't available right now. Try again later.");
    const fail = (msg, result) => { logSignIn(db, user, result, user ? {} : { phone: p }); this.save(db); throw new Error(msg); };
    const pinOk = !!user && (user.pin ? String(user.pin) === String(pin || "").trim() : !!user.pinHash && sha256hex(user.id + ":" + String(pin || "").trim()) === user.pinHash);
    const main = isMainAdmin(user);
    if (!pinOk && isMainAdmin(user)) fail("Phone or PIN is wrong.", "wrong_pin");
    if (!pinOk) {
      if (!g.t0 || Date.now() - g.t0 > 2 * 3600e3) g = { n: 0, t0: Date.now() };
      g.n++; if (g.n >= 3) g.until = Date.now() + 2 * 3600e3;
      try { localStorage.setItem("conacrew.guard", JSON.stringify(g)); } catch (e) {}
      if (user && (user.pin || user.pinHash) && !main) {
        user.failCount = (user.failCount || 0) + 1;
        if (user.failCount >= MAX_TRIES && !user.lockedAt) user.lockedAt = new Date().toISOString();
      }
      fail("Phone or PIN is wrong.", !user ? "unknown_phone" : "wrong_pin");
    }
    try { localStorage.removeItem("conacrew.guard"); } catch (e) {}
    if (user.active === false) fail("This login is turned off. Ask the admin.", "turned_off");
    if (!main && user.lockedAt) fail("This login is locked. Ask the admin to unlock it.", "locked");
    if (user.role === "driver" && !user.driverId) throw new Error("This driver login is not linked to a driver record.");
    user.failCount = 0;
    const dev = deviceId();
    if (!main && !deviceOk(db, user, dev)) {
      // new phone: ask the admin to approve it
      user.pendingDevices = (user.pendingDevices || []).filter((d) => d.id !== dev);
      user.pendingDevices.push({ id: dev, label: deviceLabel(), requestedAt: new Date().toISOString() });
      logSignIn(db, user, "new_phone");
      this.save(db);
      return { ok: false, needsApproval: true, name: user.name };
    }
    logSignIn(db, user, "ok");
    this.save(db);
    this.setSession({ userId: user.id, role: user.role, driverId: user.driverId || null, at: Date.now(), deviceId: dev });
    this.stopViewing();
    return { ok: true, role: user.role, name: user.name, home: homeFor(user.role) };
  },
  logout() {
    this.flush();
    try { localStorage.removeItem(KEY_USER); sessionStorage.removeItem(KEY_USER); } catch (e) {}
    this.stopViewing();
  },
  // send anything not yet synced before this person leaves the phone
  flush() {
    try {
      const token = this.token();
      if (!token || this.server === "none") return;
      const base = readBase();
      const ch = diffBook(this.db(), base);
      if (!ch || hasDataUrl(ch)) return;
      const at = Date.now() + (base.skew || 0);
      if (base.seq) { Object.values(ch.set).forEach((recs) => recs.forEach((r) => { r._u = at; })); Object.keys(ch.top).forEach((k) => { ch.topU[k] = at; }); }
      fetch(SYNC_URL, { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify({ op: "sync", since: base.seq, changes: ch }) }).catch(() => {});
    } catch (e) {}
  },
  bootstrap() {
    const user = this.user();
    if (!user) throw Object.assign(new Error("Sign in required"), { status: 401 });
    const data = scopedDb(this.db(), user);
    const real = this.realUser();
    if (real && real.id !== user.id) data.viewingAs = { by: real.name, name: user.name, role: user.role };
    return data;
  },
  act(action, payload) {
    const real = this.realUser();
    if (real && this.user() && this.user().id !== real.id) throw new Error("Look only: you're viewing as someone else. Go back to your own view to make changes.");
    const user = this.user();
    if (!user) throw Object.assign(new Error("Sign in required"), { status: 401 });
    const db = this.db();
    const seen = new Set((db.cash || []).map((c) => c.id)), seenUse = new Set((db.disbursements || []).flatMap((f) => (f.usages || []).map((u) => u.id)));
    const seenFl = new Set((db.disbursements || []).map((f) => f.id));
    applyAction(db, user, { action, ...payload });
    const stamp = (r) => { if (!r.by) r.by = user.name; if (!r.byId) r.byId = user.id; if (!r.at) r.at = new Date().toISOString(); };
    (db.cash || []).forEach((c) => { if (!seen.has(c.id)) stamp(c); });
    (db.disbursements || []).forEach((f) => { if (!seenFl.has(f.id)) stamp(f); (f.usages || []).forEach((u) => { if (!seenUse.has(u.id)) stamp(u); }); });
    this.save(db);
    return scopedDb(db, user);
  },
};

window.Conacrew = Conacrew;
