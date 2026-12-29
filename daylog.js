// Daily log rules, shared by the driver's page (log.js), the office app (app.js, store.js) and the server (core.mjs).
// One copy, so all three always agree. Uganda time everywhere.
(() => {
  const EAT = 3 * 3600e3;
  const day = (t) => new Date((t == null ? Date.now() : new Date(t).getTime()) + EAT).toISOString().slice(0, 10);
  const clock = (t) => new Date((t == null ? Date.now() : new Date(t).getTime()) + EAT).toISOString().slice(11, 16);
  const iso = (t) => new Date(t).toISOString();
  const span = (ms) => { const m = Math.max(0, Math.round(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d ? d + "d " + h + "h" : h ? h + "h " + (m % 60) + "m" : m + "m"; };
  const txt = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, n || 120);
  const num = (v) => Math.max(0, Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")) || 0);
  const km = (n) => Number(n).toLocaleString("en-UG") + " km";
  const bad = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
  const REASONS = ["Waiting to load or offload", "Waiting on tyre", "No job", "Waiting for payment", "Police or weighbridge", "Rain or bad road", "Traffic", "Food or rest", "Fuel", "Other"];
  const FAULT_STATUS = ["Waiting for a mechanic", "Mechanic is checking", "Waiting for parts", "Being repaired", "Fixed"];
  const TYRE_WHY = ["Worn out", "Burst", "Puncture", "Damaged", "Moved", "Other"];
  const STEPS = ["rolling", "pickup", "loaded", "delivered"];
  // 12 wheels on 4 axles, plus the one spare carried on every load
  const POS = ["Front 1 left", "Front 1 right", "Front 2 left", "Front 2 right", "Rear 1 left outer", "Rear 1 left inner", "Rear 1 right inner", "Rear 1 right outer", "Rear 2 left outer", "Rear 2 left inner", "Rear 2 right inner", "Rear 2 right outer", "Spare"];
  const SPARE = "Spare";

  // ---------- tyres ----------
  const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const tyreId = (truckId, pos) => "ty-" + truckId + "-" + POS.indexOf(pos);
  const slot = (db, truckId, pos) => (db.tyres || []).find((x) => x.truckId === truckId && x.pos === pos);
  function makeSlot(db, truckId, pos) {
    if (!db.tyres) db.tyres = [];
    let s = slot(db, truckId, pos);
    if (!s) { s = { id: tyreId(truckId, pos), truckId, pos, serial: "", history: [] }; db.tyres.unshift(s); }
    return s;
  }
  // km on the road: what it did before (ran) plus since it was last put on a wheel; the spare gains nothing
  const tyreKm = (s, odo) => (s && s.serial ? (s.ran || 0) + (s.pos !== SPARE && s.fittedKm && odo > s.fittedKm ? odo - s.fittedKm : 0) : 0);
  const findSerial = (db, serial) => (norm(serial) ? (db.tyres || []).find((x) => norm(x.serial) === norm(serial)) : null);
  const plateOf = (db, id) => ((db.trucks || []).find((t) => t.id === id) || {}).plate || "another truck";
  function takeOff(s, why, at, odo) {
    if (!s.serial) return;
    s.history = [{ serial: s.serial, brand: s.brand || "", fittedOn: s.fittedOn || "", fittedKm: s.fittedKm || 0, offOn: day(at), offKm: odo || 0, ran: tyreKm(s, odo), why: why || "" }].concat(s.history || []).slice(0, 40);
  }
  function putOn(s, t) { Object.assign(s, { serial: txt(t.serial, 40).toUpperCase(), brand: txt(t.brand, 40), fittedOn: t.fittedOn || "", fittedKm: t.fittedKm || 0, ran: t.ran || 0, by: t.by || "", seenOn: t.seenOn || "" }); }
  // the office adds, corrects or changes one tyre
  function saveTyre(db, truck, b, by, at) {
    if (!POS.includes(b.pos)) bad("Choose the tyre position");
    const serial = txt(b.serial, 40).toUpperCase(), s = makeSlot(db, truck.id, b.pos);
    if (!norm(serial)) bad("Enter the serial number");
    const other = findSerial(db, serial);
    if (other && other !== s) bad("That serial is already on " + plateOf(db, other.truckId) + ", " + other.pos.toLowerCase() + ".");
    if (s.serial && norm(s.serial) !== norm(serial) && b.change === "new") takeOff(s, txt(b.why, 40), at, truck.odometerKm);
    const same = s.serial && norm(s.serial) === norm(serial);
    putOn(s, { serial, ran: same ? s.ran : 0, brand: b.brand, fittedOn: /^\d{4}-\d{2}-\d{2}$/.test(b.fittedOn || "") ? b.fittedOn : "", fittedKm: Math.round(num(b.fittedKm)), by, seenOn: day(at) });
    return s;
  }
  function swapTyres(db, truck, a, b) {
    const x = makeSlot(db, truck.id, a), y = makeSlot(db, truck.id, b), keys = ["serial", "brand", "fittedOn", "fittedKm", "by", "seenOn"];
    if (x === y) bad("Choose another position");
    const o = truck.odometerKm || 0;
    [x, y].forEach((s) => { const n = tyreKm(s, o); s.ran = n; if (s.serial) s.fittedKm = o; });
    keys.concat("ran").forEach((k) => { const v = x[k]; x[k] = y[k]; y[k] = v; });
    return [x, y];
  }
  function tyreChange(db, truck, rec, at) {
    const s = makeSlot(db, truck.id, rec.position), touched = [s], alerts = [];
    const o = rec.odometerKm || truck.odometerKm || 0, right = norm(s.serial) === norm(rec.oldSerial);
    const old = { serial: rec.oldSerial, brand: right ? s.brand : "", fittedOn: right ? s.fittedOn : "", fittedKm: o, ran: right ? tyreKm(s, o) : 0 };
    let was = {};
    if (s.serial && norm(s.serial) !== norm(rec.oldSerial)) alerts.push("The old tyre should be " + s.serial + ", but the driver wrote " + (rec.oldSerial || "nothing"));
    const from = findSerial(db, rec.newSerial);
    const before = (db.tyres || []).find((x) => (x.history || []).some((h) => norm(h.serial) === norm(rec.newSerial)));
    if (from && from !== s && from.truckId === truck.id && from.pos === SPARE) { rec.fromSpare = true; was = { brand: from.brand, ran: from.ran || 0 }; from.ran = 0; from.serial = ""; from.brand = ""; from.fittedOn = ""; from.fittedKm = 0; touched.push(from); }
    else if (from && from !== s) alerts.push("The new serial is already listed on " + plateOf(db, from.truckId) + ", " + from.pos.toLowerCase());
    else if (from === s && s.serial) alerts.push("The new serial is the same as the old one");
    else if (before) alerts.push("This tyre was already taken off before");
    takeOff(s, rec.why, at, rec.odometerKm || truck.odometerKm);
    putOn(s, { ...was, serial: rec.newSerial, fittedOn: day(at), fittedKm: rec.odometerKm || truck.odometerKm || 0, by: rec.driverName, seenOn: day(at) });
    if (rec.keptSpare && rec.position !== SPARE && norm(old.serial)) {
      const sp = makeSlot(db, truck.id, SPARE);
      if (!sp.serial) { putOn(sp, { ...old, by: rec.driverName, seenOn: day(at) }); s.history = (s.history || []).slice(1); if (!touched.includes(sp)) touched.push(sp); }
    }
    if (alerts.length) rec.alert = alerts.join(". ");
    return touched;
  }
  // the driver reads the numbers off the wheels: empty places are filled, differences are flagged for the office
  function tyreCheck(db, truck, rec, at) {
    const touched = [], wrong = [];
    for (const [pos, serial] of Object.entries(rec.serials)) {
      const s = makeSlot(db, truck.id, pos), other = findSerial(db, serial);
      if (!s.serial) {
        if (other) wrong.push(pos + ": " + serial + " is already listed on " + plateOf(db, other.truckId) + ", " + other.pos.toLowerCase());
        else { putOn(s, { serial, by: rec.driverName, seenOn: day(at) }); touched.push(s); }
      } else if (norm(s.serial) === norm(serial)) { s.seenOn = day(at); touched.push(s); }
      else wrong.push(pos + ": should be " + s.serial + ", found " + serial);
    }
    if (wrong.length) rec.alert = wrong.join(". ");
    return touched;
  }

  // ---------- what a driver can send ----------
  // the time he typed, on the day it was written (just after midnight, 23:50 means yesterday)
  function when(b, now) {
    const at = Math.min(now, Math.max(now - 3 * 864e5, Date.parse(b.at) || now));
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.time || "")) || b.time === clock(at)) return at;
    let t = Date.parse(day(at) + "T" + b.time + ":00+03:00");
    if (t > at + 60e3) { if (clock(at) < "06:00") t -= 864e5; else bad("That time is in the future. Check it."); }
    return t;
  }
  const kmsOf = (x) => [x.odometerKm, x.rollKm, x.loadKm, x.deliverKm].filter((n) => n > 0);
  function odo(v, logs, date, trip, need) {
    const n = Math.round(num(v));
    if (!n) { if (need) bad("Enter the odometer (km)"); return 0; }
    const seen = logs.filter((x) => x.date === date || x === trip).flatMap(kmsOf), top = seen.length ? Math.max(...seen) : 0;
    if (top && n < top) bad("The odometer is lower than the last reading (" + km(top) + "). Check it.");
    if (top && n > top + 2500) bad("That is " + km(n - top) + " more than the last reading. Check it.");
    return n;
  }
  const spot = (g) => (g && isFinite(g.lat) && isFinite(g.lng) && g.lat !== null && Math.abs(g.lat) <= 90 && Math.abs(g.lng) <= 180 ? { lat: Math.round(g.lat * 1e5) / 1e5, lng: Math.round(g.lng * 1e5) / 1e5, acc: Math.round(num(g.acc)) } : null);
  const shots = (p) => Object.fromEntries(Object.entries(p || {}).filter(([, v]) => v).slice(0, 3).map(([k, v]) => [txt(k, 12), v]));
  const count = (x) => (x.rollAt ? 1 + (x.pickupAt ? 1 : 0) + (x.loadAt ? 1 : 0) + (x.deliverAt ? 1 : 0) : x.kind === "fault" ? 1 + (x.updates || []).length : 1);

  // Apply one thing a driver sent. Changes db in place, returns [[list, record]] it touched, or null when already done.
  function apply(db, who, b, now = Date.now()) {
    const { drv, truck } = who, logs = db.dayLogs || (db.dayLogs = []);
    if (!truck) bad("No truck is linked to you. Ask the office.");
    const mine = logs.filter((x) => x.driverId === drv.id), t = when(b, now), date = day(t), photos = shots(b.photos), gps = spot(b.gps);
    const openStop = mine.find((x) => x.kind === "stop" && !x.closedAt), openTrip = mine.find((x) => x.rollAt && !x.deliverAt);
    const out = [];
    const touch = (c, r) => { if (!out.some((o) => o[1] === r)) out.push([c, r]); };
    const seenKm = (n) => { if (n > (truck.odometerKm || 0)) { truck.odometerKm = n; touch("trucks", truck); } };

    if (b.op === "add") {
      const id = "dl-" + b.cid;
      if (logs.some((x) => x.id === id)) return null;
      const kind = b.kind;
      if (!["start", "trip", "stop", "fault", "tyre", "check", "fuel", "other", "end"].includes(kind)) bad("Choose what you are doing");
      if (mine.filter((x) => x.date === date).length >= 80) bad("Too many entries today. Call the office.");
      const rec = { id, date, at: iso(t), sentAt: iso(now), kind, driverId: drv.id, driverName: drv.name || "", truckId: truck.id, plate: truck.plate, time: clock(t), note: txt(b.note, 1000), photos, via: "link" };
      if (gps) rec.gps = { a: gps };
      const has = (k) => mine.some((x) => x.kind === k && x.date === date);
      if (kind === "start") {
        if (has("start")) bad("You already started today.");
        rec.odometerKm = odo(b.odometerKm, mine, date, null, true);
        rec.safe = ["yes", "no"].includes(b.safe) ? b.safe : bad("Say if the truck is safe to drive");
        if (rec.safe === "no" && !rec.note) bad("Write what is wrong with the truck");
      }
      if (kind === "end") { if (has("end")) bad("You already ended today."); rec.odometerKm = odo(b.odometerKm, mine, date, openTrip, true); }
      if (kind === "trip") {
        if (openTrip) bad("Finish the trip you are on first.");
        Object.assign(rec, { from: txt(b.from, 80), pickup: txt(b.pickup, 80), to: txt(b.to, 80), client: txt(b.client, 80), rollAt: iso(t), status: "rolling" });
        if (!rec.from) bad("Enter where you are leaving from");
        if (!rec.pickup) bad("Enter the pickup place");
        rec.rollKm = odo(b.odometerKm, mine, date, null, true);
        rec.spare = ["yes", "no"].includes(b.spare) ? b.spare : bad("Say if the spare tyre is on the truck");
        if (rec.spare === "no") rec.alert = "Left without a spare tyre";
      }
      if (kind === "stop") {
        if (openStop) bad("The truck is already marked as stopped. Tap Moving again first.");
        rec.reason = txt(b.reason, 40) || bad("Choose why the truck stopped");
        rec.place = txt(b.place, 80);
        if (rec.reason === "Other" && !rec.note) bad("Write why the truck stopped");
        rec.startAt = iso(t);
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(b.until || "")) {
          let u = Date.parse(date + "T" + b.until + ":00+03:00"); if (u < t && u + 864e5 <= now) u += 864e5;
          if (u < t) bad("You moved again before you stopped? Check the times.");
          if (u > now + 60e3) bad("The time you moved again is in the future. Check it.");
          rec.closedAt = iso(u);
        }
      }
      if (kind === "fault") {
        rec.part = txt(b.part, 80) || bad("Write what is wrong");
        rec.drive = ["yes", "no"].includes(b.drive) ? b.drive : bad("Say if the truck can still drive");
        rec.place = txt(b.place, 80); rec.startAt = iso(t); rec.updates = [];
        rec.status = FAULT_STATUS.includes(b.status) && b.status !== "Fixed" ? b.status : FAULT_STATUS[0];
      }
      if (["stop", "fault", "tyre", "fuel", "other"].includes(kind) && openTrip && t >= Date.parse(openTrip.rollAt)) rec.tripId = openTrip.id;
      if (kind === "tyre") {
        Object.assign(rec, { job: b.job === "new" ? "new" : "puncture", position: POS.includes(b.position) ? b.position : bad("Choose the tyre position"), oldSerial: txt(b.oldSerial, 40).toUpperCase(), newSerial: txt(b.newSerial, 40).toUpperCase(), why: txt(b.why, 40), keptSpare: b.keptSpare === "yes" });
        rec.odometerKm = odo(b.odometerKm, mine, date, openTrip, false);
        if (rec.job === "new") {
          const empty = rec.position === SPARE && !norm(rec.oldSerial);
          if (!norm(rec.newSerial) || (!norm(rec.oldSerial) && !empty)) bad("Enter both tyre serial numbers");
          if (!photos.new || (!photos.old && !empty)) bad("Add a photo of the old tyre and the new tyre");
          tyreChange(db, truck, rec, t).forEach((s) => touch("tyres", s));
        }
      }
      if (kind === "check") {
        rec.serials = {};
        POS.forEach((p, i) => { const v = txt((b.serials || {})[p] || b["s" + i], 40).toUpperCase(); if (norm(v)) rec.serials[p] = v; });
        const list = Object.values(rec.serials).map(norm);
        if (!list.length) bad("Enter at least one serial number");
        if (new Set(list).size !== list.length) bad("The same serial number is written twice. Check it.");
        tyreCheck(db, truck, rec, t).forEach((s) => touch("tyres", s));
      }
      if (kind === "fuel") { rec.litres = num(b.litres) || bad("Enter the litres"); rec.amountUgx = Math.round(num(b.amountUgx)); rec.station = txt(b.station, 80); rec.odometerKm = odo(b.odometerKm, mine, date, openTrip, false); }
      if (kind === "other" && !rec.note) bad("Write what happened");
      logs.unshift(rec); touch("dayLogs", rec); kmsOf(rec).forEach(seenKm);
      if (openStop && kind === "trip") { openStop.closedAt = iso(Math.max(Date.parse(openStop.startAt), t)); touch("dayLogs", openStop); }
      return out;
    }

    const x = mine.find((r) => r.id === b.id);
    if (!x) return null;
    if (b.op === "step") {
      const i = STEPS.indexOf(b.step), cur = STEPS.indexOf(x.status);
      if (!x.rollAt || i <= cur) return null;
      if (i !== cur + 1) bad("Fill in the step before this one first");
      const last = Date.parse(x.loadAt || x.pickupAt || x.rollAt);
      const at = t >= last ? t : last - t < 60e3 ? last : bad("That time is before the last step (" + clock(last) + "). Check it.");
      const set = {};
      if (b.step === "pickup") set.pickupAt = iso(at);
      if (b.step === "loaded") {
        Object.assign(set, { loadAt: iso(at), cargo: txt(b.cargo, 60) || bad("Enter what you loaded"), tonnes: num(b.tonnes), to: txt(b.to, 80) || bad("Enter where you are taking it"), client: txt(b.client, 80) || x.client || "" });
        set.loadKm = odo(b.odometerKm, mine, day(at), x, true);
      }
      if (b.step === "delivered") {
        Object.assign(set, { deliverAt: iso(at), received: txt(b.received, 80) });
        set.deliverKm = odo(b.odometerKm, mine, day(at), x, true);
      }
      if (txt(b.note, 1)) set.notes = { ...(x.notes || {}), [b.step]: txt(b.note, 400) };
      if (gps) set.gps = { ...(x.gps || {}), [b.step]: gps };
      if (Object.keys(photos).length) set.photos = { ...(x.photos || {}), ...Object.fromEntries(Object.values(photos).map((v) => [b.step, v])) };
      Object.assign(x, set, { status: b.step }); touch("dayLogs", x); kmsOf(set).forEach(seenKm);
      // forgot to tap Moving again: the next step shows he was moving
      if (openStop && b.step !== "pickup") { openStop.closedAt = iso(Math.max(Date.parse(openStop.startAt), at)); touch("dayLogs", openStop); }
      return out;
    }
    if (b.op === "update") return addUpdate(x, b, drv.name, t, photos) ? [["dayLogs", x]] : null;
    if (b.op === "move") {
      if (x.kind !== "stop" || x.closedAt) return null;
      x.closedAt = iso(Math.max(Date.parse(x.startAt), Math.min(now, Date.parse(b.at) || now)));
      return [["dayLogs", x]];
    }
    if (b.op === "remove") {
      // takes back the last thing written on this record; n stops a repeat on weak signal from removing two
      if (count(x) !== Number(b.n)) return null;
      const last = events(x).pop();
      if (day(last.t) !== day(now)) bad("Only today's entries can be removed. Ask the office.");
      if (x.kind === "tyre" && x.job === "new") bad("Tyre changes can only be corrected by the office.");
      if (count(x) === 1) { db.dayLogs = logs.filter((r) => r !== x); return [["-dayLogs", x]]; }
      if (x.kind === "fault") { x.updates.pop(); x.closedAt = ""; x.status = x.updates.length ? x.updates[x.updates.length - 1].status : FAULT_STATUS[0]; }
      else { const s = x.status, k = { pickup: ["pickupAt"], loaded: ["loadAt", "loadKm", "cargo", "tonnes"], delivered: ["deliverAt", "deliverKm", "received"] }[s]; k.forEach((n) => delete x[n]); [x.notes, x.gps, x.photos].forEach((o) => { if (o) delete o[s]; }); x.status = STEPS[STEPS.indexOf(s) - 1]; }
      return [["dayLogs", x]];
    }
    bad("Try again");
  }
  function addUpdate(x, b, by, t, photos) {
    if (x.kind !== "fault") bad("Not a mechanical problem");
    x.updates = x.updates || [];
    if (x.updates.some((u) => u.id === b.cid)) return false;
    const status = FAULT_STATUS.includes(b.status) ? b.status : bad("Choose how the repair is going");
    const note = txt(b.note, 600), cost = Math.round(num(b.costUgx));
    if (!note && !cost && status === x.status) bad("Write what has changed");
    if (x.closedAt) bad("This problem is already marked as fixed");
    const prev = Date.parse(x.updates.length ? x.updates[x.updates.length - 1].at : x.startAt);
    const at = Math.max(prev, t);
    x.updates.push({ id: b.cid, at: iso(at), by: by || "", status, note, costUgx: cost, photo: Object.values(photos || {})[0] || "" });
    x.status = status;
    if (status === "Fixed") x.closedAt = iso(at);
    return true;
  }

  // ---------- reading it back ----------
  const ugx = (n) => "UGX " + Number(n).toLocaleString("en-UG");
  const join = (...a) => a.filter(Boolean).join(" · ");
  // every record becomes one or more lines, each at the time it happened
  function events(x, now = Date.now()) {
    const at = (v) => Date.parse(v), ph = (k) => (x.photos || {})[k], one = (o) => ({ rec: x, photos: [], ...o });
    const all = Object.values(x.photos || {}), g = x.gps || {};
    const t0 = x.time && x.date ? Date.parse(x.date + "T" + x.time + ":00+03:00") : at(x.at);
    if (x.rollAt) {
      const n = x.notes || {}, own = Object.entries(x.photos || {}).filter(([k]) => !STEPS.includes(k)).map(([, v]) => v);
      const e = [one({ t: at(x.rollAt), icon: "go", title: "Started rolling to " + x.pickup, detail: join("from " + x.from, km(x.rollKm), x.spare === "yes" ? "spare tyre on" : "NO SPARE TYRE", x.note), km: x.rollKm, gps: g.a, photos: own })];
      if (x.pickupAt) e.push(one({ t: at(x.pickupAt), icon: "pin", title: "Arrived at " + x.pickup, detail: join("drove " + span(at(x.pickupAt) - at(x.rollAt)), n.pickup), gps: g.pickup, photos: [ph("pickup")] }));
      if (x.loadAt) e.push(one({ t: at(x.loadAt), icon: "load", title: "Loaded, going to " + x.to, detail: join(x.cargo, x.tonnes ? x.tonnes + " t" : "", x.client, km(x.loadKm - x.rollKm) + " to pickup", "loading took " + span(at(x.loadAt) - at(x.pickupAt || x.rollAt)), n.loaded), km: x.loadKm, gps: g.loaded, photos: [ph("loaded")] }));
      if (x.deliverAt) e.push(one({ t: at(x.deliverAt), icon: "done", title: "Delivered at " + x.to, detail: join(km(x.deliverKm - x.loadKm) + " loaded", km(x.deliverKm - x.rollKm) + " whole trip", span(at(x.deliverAt) - at(x.rollAt)) + " from start", x.received ? "received by " + x.received : "", n.delivered), km: x.deliverKm, gps: g.delivered, photos: [ph("delivered")] }));
      return e.map((v) => ({ ...v, photos: v.photos.filter(Boolean) }));
    }
    if (x.kind === "stop") return [one({ t: at(x.startAt), icon: "stop", title: "Stopped: " + x.reason, detail: join(x.closedAt ? span(at(x.closedAt) - at(x.startAt)) + ", moving again " + clock(x.closedAt) : "still stopped, " + span(now - at(x.startAt)), x.place, x.note), gps: g.a, photos: all })];
    if (x.kind === "fault") return [one({ t: at(x.startAt), icon: "fault", title: "Mechanical problem: " + x.part, detail: join(x.drive === "no" ? "truck cannot drive" : "truck can still drive", x.place, x.note), gps: g.a, photos: all })]
      .concat((x.updates || []).map((u) => one({ t: at(u.at), icon: u.status === "Fixed" ? "done" : "fault", title: x.part + ": " + u.status.toLowerCase(), detail: join(u.note, u.costUgx ? ugx(u.costUgx) : "", u.status === "Fixed" ? "took " + span(at(u.at) - at(x.startAt)) : "", u.by && u.by !== x.driverName ? "by " + u.by : ""), photos: u.photo ? [u.photo] : [] })));
    const base = { t: t0, km: x.odometerKm || 0, gps: g.a, photos: all }, odoText = x.odometerKm ? km(x.odometerKm) : "";
    if (x.kind === "trip") return [one({ ...base, icon: "done", title: (x.trips > 1 ? x.trips + " trips: " : "Trip: ") + x.from + " → " + x.to, detail: join(x.cargo, x.tonnes ? x.tonnes + " t" + (x.trips > 1 ? " a trip" : "") : "", x.client, x.note) })];
    if (x.kind === "tyre") return [one({ ...base, icon: "tyre", title: (x.job === "new" ? "Tyre changed: " : "Puncture fixed: ") + x.position, detail: join(x.job === "new" ? "old " + (x.oldSerial || "none") + ", new " + x.newSerial : "", x.why, x.fromSpare ? "spare was used" : "", x.keptSpare ? "old tyre kept as spare" : "", odoText, x.note) })];
    if (x.kind === "check") return [one({ ...base, icon: "tyre", title: "Tyre serials read: " + Object.keys(x.serials || {}).length + " of 13", detail: join(x.note) })];
    if (x.kind === "repair") return [one({ ...base, icon: "fault", title: "Repair: " + x.part, detail: join(x.place && "at " + x.place, x.note) })];
    if (x.kind === "fuel") return [one({ ...base, icon: "fuel", title: "Fuel: " + (x.litres ? x.litres + " L" : ugx(x.amountUgx)), detail: join(x.litres && x.amountUgx ? ugx(x.amountUgx) : "", x.station, odoText) })];
    if (x.kind === "start") return [one({ ...base, icon: "go", title: "Started the day" + (x.safe === "no" ? ": truck NOT safe" : ""), detail: join(odoText, x.note) })];
    if (x.kind === "end") return [one({ ...base, icon: "done", title: "Ended the day", detail: join(odoText, x.note) })];
    return [one({ ...base, icon: "note", title: x.note || "Other", detail: "" })];
  }
  // one truck (or one driver) on one Uganda day
  function dayOf(logs, d, now = Date.now()) {
    const a = Date.parse(d + "T00:00:00+03:00"), z = a + 864e5, today = day(now), carry = (x) => ["stop", "fault"].includes(x.kind) || x.rollAt;
    const end = (x) => (x.rollAt ? x.deliverAt : x.closedAt), start = (x) => Date.parse(x.rollAt || x.startAt || x.at);
    const list = (logs || []).filter((x) => x.date === d || (carry(x) && start(x) < a && d <= today && (!end(x) || Date.parse(end(x)) >= a)));
    const ev = list.flatMap((x) => events(x, now)).filter((e) => e.t >= a && e.t < z).sort((p, q) => p.t - q.t);
    const isOpen = (x, k) => (k ? x.kind === k : x.rollAt) && !end(x);
    const trips = list.filter((x) => (x.rollAt ? x.deliverAt && day(x.deliverAt) === d : x.kind === "trip"));
    // time the truck could not move: stops and breakdowns, counted once where they overlap
    const halts = list.filter((x) => x.kind === "stop" || (x.kind === "fault" && x.drive === "no")).map((x) => [Math.max(a, start(x)), Math.min(z, end(x) ? Date.parse(end(x)) : now)]).filter(([s, e]) => e > s).sort((p, q) => p[0] - q[0]);
    let stopMs = 0, upto = 0; halts.forEach(([s, e]) => { s = Math.max(s, upto); if (e > s) { stopMs += e - s; upto = e; } });
    const kms = ev.map((e) => e.km).filter((n) => n > 0), legs = trips.filter((x) => x.rollAt);
    const n = d === today ? { stop: list.find((x) => isOpen(x, "stop")), trip: list.find((x) => isOpen(x)), faults: list.filter((x) => isOpen(x, "fault")) } : { faults: [] };
    const st = list.find((x) => x.kind === "start" && x.date === d), en = list.find((x) => x.kind === "end" && x.date === d);
    const down = n.faults.find((x) => x.drive === "no");
    const state = down ? ["bad", "Broken down"] : n.stop ? ["bad", "Stopped: " + n.stop.reason] : n.trip ? ["good", { rolling: "Rolling to pickup", pickup: "At pickup", loaded: "Loaded, on the way" }[n.trip.status]] : en ? ["", "Day ended"] : st && st.safe === "no" ? ["bad", "Not safe"] : ev.length ? ["good", d === today ? "Working" : trips.length ? "Worked" : "No trips"] : ["", "No entry"];
    return { list, events: ev, start: st, end: en, trips: trips.reduce((s, x) => s + (x.trips || 1), 0), tonnes: Math.round(trips.reduce((s, x) => s + (x.tonnes || 0) * (x.trips || 1), 0) * 10) / 10,
      km: kms.length > 1 ? Math.max(...kms) - Math.min(...kms) : 0, loadedKm: legs.reduce((s, x) => s + x.deliverKm - x.loadKm, 0), pickupKm: legs.reduce((s, x) => s + x.loadKm - x.rollKm, 0),
      stopMs, stops: list.filter((x) => x.kind === "stop").length, open: n.stop, trip: n.trip, faults: n.faults, state, alerts: list.filter((x) => x.alert && !x.alertOk) };
  }
  const dayName = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  function report(plate, name, d, s, link) {
    return ["*" + plate + (name ? " · " + name : "") + "*", dayName(d), "", "Trips: " + s.trips + (s.tonnes ? " (" + s.tonnes + " t)" : ""), "Distance: " + (s.km ? km(s.km) + (s.loadedKm ? ", " + km(s.loadedKm) + " loaded" : "") : "not filled in"), "Stopped: " + (s.stopMs ? span(s.stopMs) : "none"),
      ...s.faults.map((x) => "Problem: " + x.part + " (" + x.status.toLowerCase() + ")"), "", ...s.events.map((e) => "• " + clock(e.t) + " " + e.title + (e.detail ? " (" + e.detail + ")" : "")), "", "Daily log: " + link].join("\n");
  }
  globalThis.DayLog = { day, clock, span, km, num, dayName, REASONS, FAULT_STATUS, TYRE_WHY, STEPS, POS, SPARE, norm, slot, tyreKm, saveTyre, swapTyres, apply, addUpdate, events, count, dayOf, report };
})();
