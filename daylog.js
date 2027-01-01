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
  // the problems a driver picks from, instead of typing
  const FAULTS = ["Engine will not start", "Engine overheating", "Smoke from the exhaust", "Warning light on the dashboard", "Battery or electrical problem", "Lights not working", "Brakes problem", "Air pressure low or air leak", "Clutch problem", "Gearbox or gears problem", "Oil leak", "Water or coolant leak", "Fuel problem", "Tipper will not lift (hydraulics)", "Hydraulic oil leak", "Broken spring or suspension", "Steering problem", "Propeller shaft or axle noise", "Strange noise", "Tyre burst or puncture", "Accident or body damage", "Other"];
  const FAULT_STATUS = ["Waiting for a mechanic", "Mechanic is checking", "Waiting for parts", "Being repaired", "Fixed"];
  const TYRE_WHY = ["Worn out", "Burst", "Puncture", "Damaged", "Moved", "Other"];
  const STEPS = ["rolling", "pickup", "loaded", "delivered"];
  // 12 wheels on 4 axles, plus the one spare carried on every load
  const POS = ["Front 1 left", "Front 1 right", "Front 2 left", "Front 2 right", "Rear 1 left outer", "Rear 1 left inner", "Rear 1 right inner", "Rear 1 right outer", "Rear 2 left outer", "Rear 2 left inner", "Rear 2 right inner", "Rear 2 right outer", "Spare"];
  const SPARE = "Spare";
  // a trip made of steps; the driver may fill any step, in any order
  const AT = { rolling: "rollAt", pickup: "pickupAt", loaded: "loadAt", delivered: "deliverAt" }, KM = { pickup: "pickKm", delivered: "deliverKm" }, KM_ALL = { rolling: "rollKm", pickup: "pickKm", loaded: "loadKm", delivered: "deliverKm" };
  const FUEL = ["Full", "3/4", "Half", "1/4", "Almost empty"], FUEL_AT = { rolling: "rollFuel", loaded: "loadFuel", delivered: "deliverFuel" };
  const isTrip = (x) => x.kind === "trip" && (x.v === 2 || !!x.rollAt);
  const done = (x) => STEPS.filter((s) => x[AT[s]]);
  const firstAt = (x) => x[AT[done(x)[0]]];

  // ---------- tyres ----------
  const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  // written the same way everywhere: capitals and numbers only, shown in groups of four
  const showSerial = (s) => norm(s).replace(/(.{4})(?=.)/g, "$1 ");
  function goodSerial(v) {
    const n = norm(v);
    if (!n) bad("Enter the serial number");
    if (/^\d{2,5}R\d{2,3}$/.test(n)) bad("That looks like the tyre size, not the serial number. Look for the other number on the side of the tyre.");
    if (n.length < 5) bad("That is too short for a serial number. Check it.");
    if (n.length > 24) bad("That is too long for a serial number. Check it.");
    return n;
  }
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
  function putOn(s, t) { Object.assign(s, { serial: norm(t.serial).slice(0, 24), brand: txt(t.brand, 40), fittedOn: t.fittedOn || "", fittedKm: t.fittedKm || 0, ran: t.ran || 0, by: t.by || "", seenOn: t.seenOn || "" }); }
  // the office adds, corrects or changes one tyre
  function saveTyre(db, truck, b, by, at) {
    if (!POS.includes(b.pos)) bad("Choose the tyre position");
    const serial = goodSerial(b.serial), s = makeSlot(db, truck.id, b.pos);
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
    if (s.serial && norm(s.serial) !== norm(rec.oldSerial)) alerts.push("The old tyre should be " + showSerial(s.serial) + ", but the driver wrote " + (showSerial(rec.oldSerial) || "nothing"));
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
  // the driver records one wheel; once it is in, only the office can change it
  function recordSerial(db, truck, pos, v, by, at) {
    if (!POS.includes(pos)) bad("Choose the tyre on the truck");
    const n = goodSerial(v), s = makeSlot(db, truck.id, pos);
    if (s.serial) bad(pos + " is already recorded and locked. Ask the office to change it.");
    if (findSerial(db, n)) bad("That serial number is already recorded on another tyre. Check it.");
    putOn(s, { serial: n, by, seenOn: day(at) });
    return s;
  }

  // ---------- what a driver can send ----------
  // the time he typed, on the day it was written (just after midnight, 23:50 means yesterday)
  function when(b, now) {
    const at = Math.min(now, Math.max(now - 3 * 864e5, Date.parse(b.at) || now));
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.time || "")) || b.time === clock(at)) return at;
    let t = Date.parse(day(at) + "T" + b.time + ":00+03:00");
    // a few hours back over midnight is last night; anything else is a wrong clock (such as a phone on US time)
    if (t > at + 60e3) { if (clock(at) < "06:00" && at - (t - 864e5) <= 6 * 3600e3) t -= 864e5; else bad("That time has not come yet. It is " + clock(at) + " in Uganda now. Use Uganda time."); }
    return t;
  }
  const kmsOf = (x) => [x.odometerKm, x.rollKm, x.pickKm, x.loadKm, x.deliverKm].filter((n) => n > 0);
  // the reading must fit between the readings before and after it
  function odo(v, logs, t, need) {
    const n = Math.round(num(v));
    if (!n) { if (need) bad("Enter the odometer (km)"); return 0; }
    const near = logs.filter((x) => Math.abs(Date.parse(x.at) - t) < 3 * 864e5).flatMap((x) => events(x)).filter((e) => e.km > 0 && Math.abs(e.t - t) < 36 * 3600e3);
    const under = near.filter((e) => e.t <= t).map((e) => e.km), over = near.filter((e) => e.t > t).map((e) => e.km), lo = under.length ? Math.max(...under) : 0, hi = over.length ? Math.min(...over) : 0;
    if (lo && n < lo) bad("The odometer is lower than the reading before it (" + km(lo) + "). Check it.");
    if (hi && n > hi) bad("The odometer is higher than the reading after it (" + km(hi) + "). Check it.");
    if (lo && n > lo + 2500) bad("That is " + km(n - lo) + " more than the reading before it. Check it.");
    return n;
  }
  // ---------- km without the odometer: from the phone's location at each entry ----------
  const crow = (a, b) => { const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
  // Adds the stretch since the last entry to the truck's km and returns the new total.
  // legKm is the road distance (the server looks it up); without it, the straight line plus 30%.
  // An entry written later than it happened was not sent from that place, so it does not count: the next one picks up the distance.
  function autoKm(truck, gps, t, sent, legKm) {
    const last = truck.spot;
    // a phone outside East Africa is someone in the office looking at the page, not the truck
    if (!gps || gps.lat < -12 || gps.lat > 13 || gps.lng < 24 || gps.lng > 48 || gps.acc > 1500 || Math.abs(sent - t) > 15 * 60e3 || (last && t < last.t - 60e3)) return 0;
    let base = Number(truck.odometerKm) || 1, leg = 0;
    if (last) {
      if (Math.round(last.km) === base) base = last.km;
      leg = legKm > 0 ? legKm : crow(last, gps) * 1.3;
      if (leg < 0.4) return Math.round(base); // standing still; the phone's location wanders a little
      // no truck does that: one of the two locations is wrong. Start again from here without adding any km.
      if (leg > 10 && leg / Math.max(0.02, (t - last.t) / 3600e3) > 140) { truck.spot = { lat: gps.lat, lng: gps.lng, t, km: base }; return 0; }
    }
    truck.spot = { lat: gps.lat, lng: gps.lng, t, km: base + leg };
    return Math.round(base + leg);
  }
  const spot = (g) => (g && isFinite(g.lat) && isFinite(g.lng) && g.lat !== null && Math.abs(g.lat) <= 90 && Math.abs(g.lng) <= 180 ? { lat: Math.round(g.lat * 1e5) / 1e5, lng: Math.round(g.lng * 1e5) / 1e5, acc: Math.round(num(g.acc)) } : null);
  // a voice note and a short video clip, either of which can stand in for typing
  const sounds = (m) => ({ voice: m && typeof m.voice === "string" && m.voice.startsWith("data:audio/") || (m && /^\/\.netlify\/functions\/media\?/.test(m.voice || "")) ? m.voice : "", clip: m && typeof m.clip === "string" && m.clip.startsWith("data:video/") || (m && /^\/\.netlify\/functions\/media\?/.test(m.clip || "")) ? m.clip : "" });
  const shots = (p) => Object.fromEntries(Object.entries(p || {}).filter(([, v]) => v).slice(0, 3).map(([k, v]) => [txt(k, 12), v]));
  const count = (x) => (isTrip(x) ? done(x).length : x.kind === "fault" ? 1 + (x.updates || []).length : 1);

  // Apply one thing a driver sent. Changes db in place, returns [[list, record]] it touched, or null when already done.
  function apply(db, who, b, now = Date.now()) {
    const { drv, truck } = who, logs = db.dayLogs || (db.dayLogs = []);
    if (!truck) bad("No truck is linked to you. Ask the office.");
    const mine = logs.filter((x) => x.driverId === drv.id), t = when(b, now), date = day(t), photos = shots(b.photos), gps = spot(b.gps), med = sounds(b.media), said = !!med.voice;
    const openStop = mine.find((x) => x.kind === "stop" && !x.closedAt), openTrip = mine.find((x) => isTrip(x) && !x.deliverAt);
    if (b.op === "add" && b.kind === "trip") b = { ...b, op: "step", step: "rolling" };
    const sent = Math.min(now, Date.parse(b.at) || now), auto = (at) => { const n = autoKm(truck, gps, at, sent, b.legKm); if (n) touch("trucks", truck); return n; };
    const out = [];
    const touch = (c, r) => { if (!out.some((o) => o[1] === r)) out.push([c, r]); };
    const seenKm = (n) => { if (n > (truck.odometerKm || 0)) { truck.odometerKm = n; touch("trucks", truck); } };

    if (b.op === "add") {
      const id = "dl-" + b.cid;
      if (logs.some((x) => x.id === id)) return null;
      const kind = b.kind;
      if (!["start", "stop", "fault", "tyre", "serial", "fuel", "other", "end"].includes(kind)) bad("Choose what you are doing");
      if (kind === "serial") {
        const pos = b.position, day1 = "dl-ser-" + truck.id + "-" + date + "-" + drv.id;
        let r = logs.find((x) => x.id === day1);
        if (r && (r.cids || []).includes(b.cid)) return null;
        const s = recordSerial(db, truck, pos, b.serial, drv.name, t);
        if (!r) { r = { id: day1, date, at: iso(t), sentAt: iso(now), kind: "check", driverId: drv.id, driverName: drv.name || "", truckId: truck.id, plate: truck.plate, time: clock(t), note: "", photos: {}, serials: {}, cids: [], via: "link" }; logs.unshift(r); }
        r.serials[pos] = s.serial; r.cids.push(b.cid);
        const p = Object.values(photos)[0]; if (p) r.photos["w" + POS.indexOf(pos)] = p;
        return [["tyres", s], ["dayLogs", r]];
      }
      if (mine.filter((x) => x.date === date).length >= 80) bad("Too many entries today. Call the office.");
      const rec = { id, date, at: iso(t), sentAt: iso(now), kind, driverId: drv.id, driverName: drv.name || "", truckId: truck.id, plate: truck.plate, time: clock(t), note: txt(b.note, 1000), photos, via: "link" };
      if (gps) rec.gps = { a: gps };
      if (med.voice) rec.voice = med.voice;
      if (med.clip) rec.clip = med.clip;
      const has = (k) => mine.some((x) => x.kind === k && x.date === date);
      if (kind === "start") {
        if (has("start")) bad("You already started today.");
        rec.safe = ["yes", "no"].includes(b.safe) ? b.safe : bad("Say if the truck is safe to drive");
        if (rec.safe === "no" && !rec.note && !said) bad("Write or record what is wrong with the truck");
      }
      if (kind === "end") { if (has("end")) bad("You already ended today."); }
      if (kind === "stop") {
        if (openStop) bad("The truck is already marked as stopped. Tap Moving again first.");
        rec.reason = txt(b.reason, 40) || bad("Choose why the truck stopped");
        rec.place = txt(b.place, 80);
        if (rec.reason === "Other" && !rec.note && !said) bad("Write or record why the truck stopped");
        rec.startAt = iso(t);
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(b.until || "")) {
          let u = Date.parse(date + "T" + b.until + ":00+03:00"); if (u < t && u + 864e5 <= now) u += 864e5;
          if (u < t) bad("You moved again before you stopped? Check the times.");
          if (u > now + 60e3) bad("The time you moved again is in the future. Check it.");
          rec.closedAt = iso(u);
        }
      }
      if (kind === "fault") {
        rec.part = txt(b.part, 80) || bad("Choose what is wrong");
        if (rec.part === "Other") { if (!rec.note && !said) bad("Write or record what is wrong"); rec.part = "Other problem"; }
        rec.drive = ["yes", "no"].includes(b.drive) ? b.drive : bad("Say if the truck can still drive");
        rec.place = txt(b.place, 80); rec.startAt = iso(t); rec.updates = [];
        rec.status = FAULT_STATUS.includes(b.status) && b.status !== "Fixed" ? b.status : FAULT_STATUS[0];
      }
      if (["stop", "fault", "tyre", "fuel", "other"].includes(kind) && openTrip && t >= Date.parse(firstAt(openTrip))) rec.tripId = openTrip.id;
      if (kind === "tyre") {
        Object.assign(rec, { job: b.job === "new" ? "new" : "puncture", position: POS.includes(b.position) ? b.position : bad("Choose the tyre position"), oldSerial: norm(b.oldSerial).slice(0, 24), newSerial: norm(b.newSerial).slice(0, 24), why: txt(b.why, 40), keptSpare: b.keptSpare === "yes" });
        if (num(b.odometerKm)) rec.odometerKm = odo(b.odometerKm, mine, t, false); else { rec.odometerKm = auto(t); rec.auto = true; }
        if (rec.job === "new") {
          // already on record: he only confirms it is the same tyre. Otherwise he writes the number he sees.
          const on = (slot(db, truck.id, rec.position) || {}).serial;
          if (on && b.oldOk === "yes") { rec.oldSerial = on; rec.oldOk = true; }
          else if (on && !norm(rec.oldSerial)) bad(b.oldOk === "no" ? "Write the serial number of the tyre you took off" : "Say if the tyre you took off is the one on record");
          else if (!on && !norm(rec.oldSerial) && rec.position !== SPARE) bad("Write the serial number of the tyre you took off");
          if (!norm(rec.newSerial)) bad("Write the serial number of the new tyre");
          const empty = rec.position === SPARE && !norm(rec.oldSerial);
          if (!norm(rec.newSerial) || (!norm(rec.oldSerial) && !empty)) bad("Enter both tyre serial numbers");
          goodSerial(rec.newSerial);
          if (!photos.new || (!photos.old && !empty)) bad("Add a photo of the old tyre and the new tyre");
          tyreChange(db, truck, rec, t).forEach((s) => touch("tyres", s));
        }
      }
      if (kind === "fuel") { rec.litres = num(b.litres) || bad("Enter the litres"); rec.amountUgx = Math.round(num(b.amountUgx)); rec.station = txt(b.station, 80); if (b.full === "yes") rec.full = true; }
      if (kind === "other" && !rec.note && !said && !med.clip) bad("Write or record what happened");
      // the km come from the phone; an odometer reading is only used when a page still sends one
      if (!rec.auto) { if (num(b.odometerKm)) rec.odometerKm = odo(b.odometerKm, mine, t, false); else { rec.odometerKm = auto(t); rec.auto = true; } }
      logs.unshift(rec); touch("dayLogs", rec); kmsOf(rec).forEach(seenKm);
      // a full tank is an exact measure, no gauge needed: did it take more than the distance explains?
      if (rec.full) {
        const f = fuelBook(db, truck, now, db.tank).by[rec.id + ":a"];
        if (f && f.gap !== null && -f.gap > Math.max(40, f.since * 0.25)) rec.alert = "It took about " + Math.round(-f.gap) + " L more to fill the tank than the distance explains";
      }
      return out;
    }

    if (b.op === "step") {
      if (!STEPS.includes(b.step)) bad("Choose the step");
      const id = b.id || "dl-" + b.cid;
      let x = mine.find((r) => r.id === id);
      if (b.id && !x) return null;
      if (x && x[AT[b.step]]) return null;
      if (!x && openTrip) bad("Finish the trip you are on first.");
      const y = x || { id, v: 2, date, at: iso(t), sentAt: iso(now), kind: "trip", driverId: drv.id, driverName: drv.name || "", truckId: truck.id, plate: truck.plate, time: clock(t), note: "", photos: {}, via: "link" };
      // the time must fit between the steps already filled in
      const i = STEPS.indexOf(b.step), have = done(y), before = have.filter((s) => STEPS.indexOf(s) < i).pop(), after = have.find((s) => STEPS.indexOf(s) > i);
      const name = { rolling: "Rolling", pickup: "At pickup", loaded: "Loaded", delivered: "Delivered" };
      let at = t;
      if (before) { const p = Date.parse(y[AT[before]]); if (at < p) at = p - at < 60e3 ? p : bad("That time is before " + name[before] + " (" + clock(p) + "). Check it."); }
      if (after) { const p = Date.parse(y[AT[after]]); if (at > p) at = at - p < 60e3 ? p : bad("That time is after " + name[after] + " (" + clock(p) + "). Put the time it really happened."); }
      const set = { [AT[b.step]]: iso(at) }, need = (k, m) => { const v = txt(b[k], 80); if (v) set[k] = v; else if (!y[k]) bad(m); };
      // each thing is asked once: where to, then the place and odometer, then the load, then the delivery
      if (b.step === "rolling") need("goTo", "Enter where you are going");
      if (b.step === "pickup") need("pickup", "Enter the pickup place");
      if (b.step === "loaded") {
        need("cargo", "Enter what you loaded");
        if (num(b.tonnes)) set.tonnes = num(b.tonnes); // only from pages opened before the load photos
        else if (!Object.keys(photos).length && !(y.photos || {}).loaded) bad("Take a photo of the loaded truck before you leave");
      }
      if (b.step === "delivered") need("to", "Enter where you delivered");
      if (FUEL_AT[b.step] && FUEL.includes(b.fuel)) set[FUEL_AT[b.step]] = b.fuel; // only from pages opened before fuel was worked out in litres
      if (!num(b.odometerKm)) { const n = auto(at); if (n) set[KM_ALL[b.step]] = n; set.auto = true; }
      else if (KM[b.step]) {
        const n = set[KM[b.step]] = odo(b.odometerKm, mine, at, true);
        STEPS.forEach((s, j) => { const v = y[KM[s]]; if (v && (j < i ? n < v : j > i && n > v)) bad("The odometer does not fit with " + name[s] + " (" + km(v) + "). Check it."); });
      }
      // the last reading before this trip gives the km driven to the pickup
      if (set.pickKm || set.loadKm) { const p = mine.filter((r) => r !== y).flatMap((r) => events(r)).filter((e) => e.km > 0 && e.t <= at && at - e.t < 36 * 3600e3).map((e) => e.km); if (p.length) set.prevKm = Math.max(...p);
      }
      if (b.step === "loaded" && !y.spare) {
        set.spare = ["yes", "no"].includes(b.spare) ? b.spare : bad("Say if the spare tyre is on the truck");
        if (set.spare === "no") set.alert = "Left without a spare tyre";
      }
      if (txt(b.note, 1)) set.notes = { ...(y.notes || {}), [b.step]: txt(b.note, 400) };
      if (gps) set.gps = { ...(y.gps || {}), [b.step]: gps };
      const pv = Object.values(photos);
      if (pv.length) set.photos = { ...(y.photos || {}), [b.step]: pv[0], ...(pv[1] ? { [b.step + "2"]: pv[1] } : {}) };
      if (med.voice) set.voice = { ...(y.voice || {}), [b.step]: med.voice };
      if (med.clip) set.clip = { ...(y.clip || {}), [b.step]: med.clip };
      Object.assign(y, set); y.status = done(y).pop();
      if (!x) logs.unshift(y);
      touch("dayLogs", y); kmsOf(set).forEach(seenKm);
      // forgot to tap Moving again: the next step shows he was moving
      if (openStop && b.step !== "pickup" && at > Date.parse(openStop.startAt)) { openStop.closedAt = iso(at); touch("dayLogs", openStop); }
      return out;
    }
    const x = mine.find((r) => r.id === b.id);
    if (!x) return null;
    if (b.op === "update") return addUpdate(x, b, drv.name, t, photos, med) ? [["dayLogs", x]] : null;
    if (b.op === "move") {
      if (x.kind !== "stop" || x.closedAt) return null;
      x.closedAt = iso(Math.max(Date.parse(x.startAt), Math.min(now, Date.parse(b.at) || now)));
      return [["dayLogs", x]];
    }
    if (b.op === "remove") {
      // takes back the last thing written on this record; n stops a repeat on weak signal from removing two
      if (isTrip(x)) {
        const k = AT[b.step];
        if (!k || !x[k] || x[k] !== b.was) return null;
        if (day(x[k]) !== day(now)) bad("Only today's entries can be removed. Ask the office.");
        ({ rolling: ["rollAt", "rollKm", "from", "goTo", "rollFuel"], pickup: ["pickupAt", "pickKm", "prevKm"], loaded: ["loadAt", "loadKm", "cargo", "tonnes", "loadFuel"], delivered: ["deliverAt", "deliverKm", "received", "deliverFuel"] })[b.step].forEach((n) => delete x[n]);
        [x.notes, x.gps, x.photos, x.voice, x.clip].forEach((o) => { if (o) delete o[b.step]; });
        if (x.photos) delete x.photos[b.step + "2"];
        x.v = 2; x.status = done(x).pop();
        if (!x.status) { db.dayLogs = logs.filter((r) => r !== x); return [["-dayLogs", x]]; }
        return [["dayLogs", x]];
      }
      if (count(x) !== Number(b.n)) return null;
      const last = events(x).pop();
      if (day(last.t) !== day(now)) bad("Only today's entries can be removed. Ask the office.");
      if (x.kind === "check" || (x.kind === "tyre" && x.job === "new")) bad("Tyre serial numbers can only be changed by the office.");
      if (count(x) === 1) { db.dayLogs = logs.filter((r) => r !== x); return [["-dayLogs", x]]; }
      x.updates.pop(); x.closedAt = ""; x.status = x.updates.length ? x.updates[x.updates.length - 1].status : FAULT_STATUS[0];
      return [["dayLogs", x]];
    }
    bad("Try again");
  }
  function addUpdate(x, b, by, t, photos, med) {
    med = med || sounds(b.media);
    if (x.kind !== "fault") bad("Not a mechanical problem");
    x.updates = x.updates || [];
    if (x.updates.some((u) => u.id === b.cid)) return false;
    const status = FAULT_STATUS.includes(b.status) ? b.status : bad("Choose how the repair is going");
    const note = txt(b.note, 600), cost = Math.round(num(b.costUgx));
    if (!note && !cost && status === x.status && !med.voice && !med.clip) bad("Write or record what has changed");
    if (x.closedAt) bad("This problem is already marked as fixed");
    const prev = Date.parse(x.updates.length ? x.updates[x.updates.length - 1].at : x.startAt);
    const at = Math.max(prev, t);
    x.updates.push({ id: b.cid, at: iso(at), by: by || "", status, note, costUgx: cost, photo: Object.values(photos || {})[0] || "", ...(med.voice ? { voice: med.voice } : {}), ...(med.clip ? { clip: med.clip } : {}) });
    x.status = status;
    if (status === "Fixed") x.closedAt = iso(at);
    return true;
  }

  // ---------- reading it back ----------
  const ugx = (n) => "UGX " + Number(n).toLocaleString("en-UG");
  const join = (...a) => a.filter(Boolean).join(" · ");
  // km driven to the pickup and km driven loaded (older trips took the odometer when rolling and loaded)
  const legs = (x) => { const at = x.pickKm || x.loadKm, prev = x.rollKm || x.prevKm, from = x.loadKm || x.pickKm; return { pickup: at && prev ? at - prev : 0, loaded: from && x.deliverKm ? x.deliverKm - from : 0 }; };
  // every record becomes one or more lines, each at the time it happened
  function events(x, now = Date.now()) {
    const at = (v) => Date.parse(v), ph = (k) => (x.photos || {})[k], one = (o) => ({ rec: x, photos: [], voice: typeof x.voice === "string" ? [x.voice] : [], clips: typeof x.clip === "string" ? [x.clip] : [], ...o });
    const all = Object.values(x.photos || {}), g = x.gps || {};
    const t0 = x.time && x.date ? Date.parse(x.date + "T" + x.time + ":00+03:00") : at(x.at);
    if (isTrip(x)) {
      const n = x.notes || {}, e = [], has = done(x), first = has[0], gap = (a, b) => (x[a] && x[b] ? at(x[b]) - at(x[a]) : 0), fuel = (s) => (x[FUEL_AT[s]] ? "fuel " + x[FUEL_AT[s]].toLowerCase() : ""), L = legs(x);
      const kmAt = { rolling: x.rollKm, pickup: x.pickKm, loaded: x.loadKm, delivered: x.deliverKm };
      const put = (s, icon, title, ...d) => { if (x[AT[s]]) e.push(one({ t: at(x[AT[s]]), step: s, icon, title, detail: join(...d, n[s]), km: kmAt[s] || 0, gps: g[s] || (s === first ? g.a : null), photos: [ph(s), ph(s + "2")].filter(Boolean), voice: [(x.voice || {})[s]].filter(Boolean), clips: [(x.clip || {})[s]].filter(Boolean) })); };
      const old = !!x.rollKm && !x.auto, spare = x.spare ? (x.spare === "yes" ? "spare tyre on" : "NO SPARE TYRE") : ""; // older trips asked for the spare when rolling
      put("rolling", "go", "Started rolling to " + (x.goTo || x.pickup), x.from ? "from " + x.from : "", old ? km(x.rollKm) : "", fuel("rolling"), old ? spare : "", x.note);
      put("pickup", "pin", "Arrived at " + x.pickup, x.pickKm && !x.auto ? km(x.pickKm) : "", x.pickKm && L.pickup ? km(L.pickup) + " to pickup" : "", gap("rollAt", "pickupAt") ? "drove " + span(gap("rollAt", "pickupAt")) : "");
      put("loaded", "load", "Loaded " + (x.cargo || ""), x.tonnes ? x.tonnes + " t" : "", old && x.to ? "going to " + x.to : "", x.client, x.loadKm && !x.pickKm && L.pickup ? km(L.pickup) + " to pickup" : "", fuel("loaded"), gap("pickupAt", "loadAt") ? "loading took " + span(gap("pickupAt", "loadAt")) : "", old ? "" : spare);
      const missed = STEPS.filter((s) => !has.includes(s)).map((s) => ({ rolling: "Rolling", pickup: "At pickup", loaded: "Loaded" }[s]));
      put("delivered", "done", "Delivered at " + x.to, L.loaded ? km(L.loaded) + " loaded" : "", L.loaded && L.pickup ? km(L.loaded + L.pickup) + " whole trip" : "", fuel("delivered"), gap("rollAt", "deliverAt") ? span(gap("rollAt", "deliverAt")) + " from start" : "", x.received ? "received by " + x.received : "", missed.length ? "not filled in: " + missed.join(", ") : "");
      return e;
    }
    if (x.kind === "stop") return [one({ t: at(x.startAt), icon: "stop", title: "Stopped: " + x.reason, detail: join(x.closedAt ? span(at(x.closedAt) - at(x.startAt)) + ", moving again " + clock(x.closedAt) : "still stopped, " + span(now - at(x.startAt)), x.place, x.note), km: x.odometerKm || 0, gps: g.a, photos: all })];
    if (x.kind === "fault") return [one({ t: at(x.startAt), km: x.odometerKm || 0, icon: "fault", title: "Mechanical problem: " + x.part, detail: join(x.drive === "no" ? "truck cannot drive" : "truck can still drive", x.place, x.note, x.byOffice ? "reported by " + x.byOffice : ""), gps: g.a, photos: all })]
      .concat((x.updates || []).map((u) => one({ t: at(u.at), icon: u.status === "Fixed" ? "done" : "fault", title: x.part + ": " + u.status.toLowerCase(), detail: join(u.note, u.costUgx ? ugx(u.costUgx) : "", u.status === "Fixed" ? "took " + span(at(u.at) - at(x.startAt)) : "", u.by && u.by !== x.driverName ? "by " + u.by : ""), photos: u.photo ? [u.photo] : [], voice: u.voice ? [u.voice] : [], clips: u.clip ? [u.clip] : [] })));
    const base = { t: t0, km: x.odometerKm || 0, gps: g.a, photos: all }, odoText = x.odometerKm && !x.auto ? km(x.odometerKm) : "";
    if (x.kind === "trip") return [one({ ...base, icon: "done", title: (x.trips > 1 ? x.trips + " trips: " : "Trip: ") + x.from + " → " + x.to, detail: join(x.cargo, x.tonnes ? x.tonnes + " t" + (x.trips > 1 ? " a trip" : "") : "", x.client, x.note) })];
    if (x.kind === "tyre") return [one({ ...base, icon: "tyre", title: (x.job === "new" ? "Tyre changed: " : "Puncture fixed: ") + x.position, detail: join(x.job === "new" ? "old " + (showSerial(x.oldSerial) || "none") + (x.oldOk ? " (confirmed)" : "") + ", new " + showSerial(x.newSerial) : "", x.why, x.fromSpare ? "spare was used" : "", x.keptSpare ? "old tyre kept as spare" : "", odoText, x.note) })];
    if (x.kind === "check") return [one({ ...base, icon: "tyre", title: "Tyre serials recorded: " + Object.keys(x.serials || {}).length, detail: Object.entries(x.serials || {}).map(([p, v]) => p + " " + showSerial(v)).join(" · ") })];
    if (x.kind === "repair") return [one({ ...base, icon: "fault", title: "Repair: " + x.part, detail: join(x.place && "at " + x.place, x.note) })];
    if (x.kind === "fuel") return [one({ ...base, icon: "fuel", title: "Fuel: " + (x.litres ? x.litres + " L" : ugx(x.amountUgx)), detail: join(x.litres && x.amountUgx ? ugx(x.amountUgx) : "", x.full ? "filled to the top" : "", x.station, odoText) })];
    if (x.kind === "start") return [one({ ...base, icon: "go", title: "Started the day" + (x.safe === "no" ? ": truck NOT safe" : ""), detail: join(odoText, x.note) })];
    if (x.kind === "end") return [one({ ...base, icon: "done", title: "Ended the day", detail: join(odoText, x.note) })];
    return [one({ ...base, icon: "note", title: x.note || "Other", detail: "" })];
  }
  // ---------- fuel in litres, from the km driven ----------
  // km on one litre, from the owner's own experience with these trucks; the office can change it for each truck
  const KM_L = { empty: 2.5, loaded: 1.5 };
  // idling, loading and slow roads: a 120 km round trip really burns about UGX 500,000 (69 L at 7,200), not the 64 L the km alone give
  const IDLE = 1.085;
  function rates(t) { const e = Number(t && t.kmLEmpty) || KM_L.empty, l = Number(t && t.kmLLoaded) || KM_L.loaded; return { empty: (100 / e) * IDLE, loaded: (100 / l) * IDLE, kmEmpty: e, kmLoaded: l }; }
  const litres = (n) => Math.round(n).toLocaleString("en-UG") + " L";
  // walks everything this truck did in order: litres burned on each stretch, litres bought, and litres left
  // carry = where the tank stood when the first record here begins (the driver's phone only holds today)
  function fuelBook(db, truck, now = Date.now(), carry = null) {
    const logs = (db.dayLogs || []).filter((x) => x.truckId === truck.id), r = rates(truck), by = {}, days = {}, items = [];
    logs.forEach((x) => events(x, now).forEach((e, i) => items.push({ t: e.t, km: e.km || 0, key: x.id + ":" + (e.step || "a"), add: x.kind === "fuel" ? x.litres || 0 : 0, read: x.full ? Number(truck.tankL) || 0 : 0 })));
    // the office can set the litres itself, for example after a check with a stick
    if (truck.fuelSet && truck.fuelSet.litres >= 0) items.push({ t: truck.fuelSet.t, km: 0, key: "set", add: 0, read: truck.fuelSet.litres, set: true });
    // fuel saved on the app's Fuel page counts too, but not when the same litres are already in the daily log
    const seen = logs.filter((x) => x.kind === "fuel").map((x) => x.date + "|" + x.litres);
    (db.fuelLogs || []).filter((f) => f.truckId === truck.id && f.litres > 0).forEach((f) => { const i = seen.indexOf(f.date + "|" + f.litres); if (i >= 0) { seen.splice(i, 1); return; } items.push({ t: Math.min(now, Date.parse(f.date + "T12:00:00+03:00")), km: 0, key: "f:" + f.id, add: f.litres, read: 0 }); });
    const spans = logs.filter(isTrip).map((x) => { const from = x.loadAt || (x.deliverAt && x.pickupAt); return from && [Date.parse(from), x.deliverAt ? Date.parse(x.deliverAt) : Infinity]; }).filter(Boolean);
    let left = carry ? carry.left : null, last = carry ? carry.km || 0 : 0, since = 0;
    items.filter((i) => !carry || i.t >= carry.t).sort((a, b) => a.t - b.t || a.km - b.km).forEach((i) => {
      const o = by[i.key] = { used: 0, seg: 0, left: null, gap: null, since: 0, loaded: false }, d = days[day(i.t)] || (days[day(i.t)] = { used: 0, added: 0 });
      if (i.km > last) {
        if (last) { o.seg = i.km - last; o.loaded = spans.some(([a, z]) => i.t > a && i.t <= z); o.used = (i.km - last) * (o.loaded ? r.loaded : r.empty) / 100; since += o.used; d.used += o.used; if (left !== null) left = Math.max(0, left - o.used); }
        last = i.km;
      }
      if (i.add) { d.added += i.add; if (left !== null) left += i.add; }
      if (i.read || i.set) { o.gap = left === null ? null : i.read - left; o.since = since; since = 0; left = i.read; }
      if (left !== null && Number(truck.tankL) && !i.read) left = Math.min(left, Number(truck.tankL));
      o.left = left;
    });
    return { by, days, left, km: last, rates: r };
  }
  // one short line about a trip: what it carried and how far
  const tripLine = (x) => { const L = legs(x), n = L.pickup + L.loaded; return join(x.cargo, x.tonnes ? x.tonnes + " t" : "", x.deliverAt && n ? km(n) : "", x.deliverAt && x.rollAt ? span(Date.parse(x.deliverAt) - Date.parse(x.rollAt)) : ""); };
  // everything the driver entered for one step, as label and value, for the tap-to-open panels
  function stepInfo(x, k, tank) {
    if (!isTrip(x) || !x[AT[k]]) return null;
    const L = legs(x), f = tank && tank.by[x.id + ":" + k], gap = (a, b) => (x[a] && x[b] ? span(Date.parse(x[b]) - Date.parse(x[a])) : ""), rows = [["Time", dayName(day(x[AT[k]])) + ", " + clock(x[AT[k]])]], put = (l, v) => { if (v) rows.push([l, String(v)]); };
    if (k === "rolling") { put("Going to", x.goTo || x.pickup); put("Leaving from", x.from); }
    if (k === "pickup") { put("Pickup place", x.pickup); put("Km to the pickup", L.pickup ? km(L.pickup) : ""); put("Driving time", gap("rollAt", "pickupAt")); }
    if (k === "loaded") { put("Material", x.cargo); put("Tonnes", x.tonnes ? x.tonnes + " t" : ""); put("Spare tyre", x.spare === "yes" ? "On the truck" : x.spare === "no" ? "NOT on the truck" : ""); put("Client", x.client); put("Loading time", gap("pickupAt", "loadAt")); }
    if (k === "delivered") { put("Place", x.to); put("Received by", x.received); put("Km loaded", L.loaded ? km(L.loaded) : ""); put("Km for the whole trip", L.loaded && L.pickup ? km(L.loaded + L.pickup) : ""); put("Time from start", gap("rollAt", "deliverAt")); }
    put("Fuel level", x[FUEL_AT[k]]); // older entries
    if (f) { put("Fuel used since the last entry", f.used >= 1 ? "about " + litres(f.used) : ""); put("Fuel left", f.left !== null ? "about " + litres(f.left) : ""); }
    put("Note", (x.notes || {})[k] || (k === "rolling" ? x.note : ""));
    return { rows, photo: (x.photos || {})[k] || "", photos: [(x.photos || {})[k], (x.photos || {})[k + "2"]].filter(Boolean), voice: (x.voice || {})[k] || "", clip: (x.clip || {})[k] || "", gps: (x.gps || {})[k] || (done(x)[0] === k ? (x.gps || {}).a : null) || null };
  }
  // one truck (or one driver) on one Uganda day
  function dayOf(logs, d, now = Date.now(), tank = null) {
    const a = Date.parse(d + "T00:00:00+03:00"), z = a + 864e5, today = day(now), carry = (x) => ["stop", "fault"].includes(x.kind) || isTrip(x);
    const end = (x) => (isTrip(x) ? x.deliverAt : x.closedAt), start = (x) => Date.parse((isTrip(x) && firstAt(x)) || x.startAt || x.at);
    const list = (logs || []).filter((x) => x.date === d || (carry(x) && start(x) < a && d <= today && (!end(x) || Date.parse(end(x)) >= a)));
    const ev = list.flatMap((x) => events(x, now)).filter((e) => e.t >= a && e.t < z).sort((p, q) => p.t - q.t);
    let leftL = null;
    if (tank) ev.forEach((e) => { const f = tank.by[e.rec.id + ":" + (e.step || "a")]; if (!f) return; if (f.left !== null) leftL = f.left; const show = f.used >= 1 || e.rec.kind === "fuel" || e.step; e.detail = join(e.detail, f.seg >= 1 && !["pickup", "delivered"].includes(e.step) ? km(f.seg) + " since the last entry" : "", f.used >= 1 ? "about " + litres(f.used) + " used" : "", show && f.left !== null ? "about " + litres(f.left) + " left" : ""); });
    const isOpen = (x, k) => (k ? x.kind === k : isTrip(x)) && !end(x);
    const trips = list.filter((x) => (isTrip(x) ? x.deliverAt && day(x.deliverAt) === d : x.kind === "trip"));
    // time the truck could not move: stops and breakdowns, counted once where they overlap
    const halts = list.filter((x) => x.kind === "stop" || (x.kind === "fault" && x.drive === "no")).map((x) => [Math.max(a, start(x)), Math.min(z, end(x) ? Date.parse(end(x)) : now)]).filter(([s, e]) => e > s).sort((p, q) => p[0] - q[0]);
    let stopMs = 0, upto = 0; halts.forEach(([s, e]) => { s = Math.max(s, upto); if (e > s) { stopMs += e - s; upto = e; } });
    const kms = ev.map((e) => e.km).filter((n) => n > 0), sum = (k) => trips.reduce((s, x) => s + (isTrip(x) ? legs(x)[k] : 0), 0);
    const n = d === today ? { stop: list.find((x) => isOpen(x, "stop")), trip: list.find((x) => isOpen(x)), faults: list.filter((x) => isOpen(x, "fault")) } : { faults: [] };
    const st = list.find((x) => x.kind === "start" && x.date === d), en = list.find((x) => x.kind === "end" && x.date === d);
    const down = n.faults.find((x) => x.drive === "no");
    const state = down ? ["bad", "Broken down"] : n.stop ? ["bad", "Stopped: " + n.stop.reason] : n.trip ? ["good", { rolling: "Rolling to pickup", pickup: "At pickup", loaded: "Loaded, on the way" }[n.trip.status]] : en ? ["", "Day ended"] : st && st.safe === "no" ? ["bad", "Not safe"] : ev.length ? ["good", d === today ? "Working" : trips.length ? "Worked" : "No trips"] : ["", "No entry"];
    return { usedL: tank && tank.days[d] ? tank.days[d].used : 0, leftL: tank ? (d === today ? tank.left : leftL) : null, list, events: ev, start: st, end: en, trips: trips.reduce((s, x) => s + (x.trips || 1), 0), tonnes: Math.round(trips.reduce((s, x) => s + (x.tonnes || 0) * (x.trips || 1), 0) * 10) / 10,
      km: kms.length > 1 ? Math.max(...kms) - Math.min(...kms) : 0, loadedKm: sum("loaded"), pickupKm: sum("pickup"),
      stopMs, stops: list.filter((x) => x.kind === "stop").length, open: n.stop, trip: n.trip, faults: n.faults, state, alerts: list.filter((x) => x.alert && !x.alertOk) };
  }
  const dayName = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  function report(plate, name, d, s, link) {
    return ["*" + plate + (name ? " · " + name : "") + "*", dayName(d), "", "Trips: " + s.trips + (s.tonnes ? " (" + s.tonnes + " t)" : ""), "Distance: " + (s.km ? km(s.km) + (s.loadedKm ? ", " + km(s.loadedKm) + " loaded" : "") : "not filled in"), "Fuel: " + (s.usedL >= 1 ? "about " + litres(s.usedL) + " used" : "not known yet") + (s.leftL !== null && s.leftL !== undefined ? ", about " + litres(s.leftL) + " left" : ""), "Stopped: " + (s.stopMs ? span(s.stopMs) : "none"),
      ...s.faults.map((x) => "Problem: " + x.part + " (" + x.status.toLowerCase() + ")"), "", ...s.events.map((e) => "• " + clock(e.t) + " " + e.title + (e.detail ? " (" + e.detail + ")" : "")), ...(link ? ["", "Daily log: " + link] : [])].join("\n");
  }
  globalThis.DayLog = { day, clock, span, km, num, dayName, REASONS, FUEL, FAULTS, FAULT_STATUS, TYRE_WHY, STEPS, POS, SPARE, norm, slot, tyreKm, showSerial, goodSerial, isTrip, AT, saveTyre, swapTyres, apply, addUpdate, events, count, tripLine, stepInfo, dayOf, report, rates, fuelBook, litres, crow };
})();
