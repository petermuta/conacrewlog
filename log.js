// The driver's own daily log page. Opened from a personal link: no sign-in, no app needed.
// Entries wait on this phone when there is no signal and go to the office as soon as the page has signal.
(() => {
  const L = globalThis.DayLog, BOX = "conacrew.log.v2", API = "/.netlify/functions/log", root = document.getElementById("log");
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let box = {};
  try { box = JSON.parse(localStorage.getItem(BOX) || "{}") || {}; } catch (e) {}
  const save = () => { try { localStorage.setItem(BOX, JSON.stringify(box)); return true; } catch (e) { return false; } };
  const useKey = () => { let k = ""; try { k = decodeURIComponent(location.hash.slice(1)); } catch (e) {} if (k && k !== box.k) box = { k, queue: [] }; box.queue = box.queue || []; save(); };
  useKey();
  let form = null, msg = "", gone = "", here = null, first = true;
  const inApp = () => { try { return !!localStorage.getItem("conacrew.user.v2"); } catch (e) { return false; } };

  // what the office has, plus what is still waiting on this phone
  function view() {
    const st = box.state, db = { dayLogs: JSON.parse(JSON.stringify(st.logs)), trucks: [st.truck], tyres: JSON.parse(JSON.stringify(st.tyres || [])) }, who = { drv: st.drv, truck: st.truck ? { ...st.truck } : null }, waiting = new Set();
    for (const q of box.queue) { if (q.error) continue; try { L.apply(db, who, JSON.parse(JSON.stringify(q.body)), Date.parse(q.body.at)); waiting.add(q.body.id || (q.body.kind === "serial" ? "dl-ser-" + who.truck.id + "-" + L.day(q.body.at) + "-" + who.drv.id : "dl-" + q.body.cid)); } catch (e) {} }
    return { db, who, waiting, s: L.dayOf(db.dayLogs, L.day()) };
  }
  const TILES = [["start", "Start day"], ["stop", "Truck stopped"], ["fault", "Mechanical problem"], ["tyre", "Tyre"], ["fuel", "Fuel"], ["other", "Anything else"], ["check", "Tyre serials"], ["end", "End day"]];
  const STEP = { rolling: "Rolling", pickup: "At pickup", loaded: "Loaded", delivered: "Delivered" };
  function formHtml(v) {
    const st = box.state, last = st.last || {}, s = v.s, t = s.trip || {}, odo = Math.max(v.who.truck.odometerKm || 0, 0) || "";
    const inp = (l, n, a, val) => `<label class="lbl">${l}<input class="field" name="${n}" ${a || ""} value="${esc(val || "")}" /></label>`;
    const area = (l, n, a) => `<label class="lbl">${l}<textarea class="field" name="${n}" rows="3" ${a || ""}></textarea></label>`;
    const num = 'inputmode="numeric"', time = (l) => inp(l || "Time", "time", 'type="time" required', L.clock()), km = (req) => inp("Odometer now (km)" + (req ? "" : ", if you can"), "odometerKm", num + (req ? " required" : ""), "") + (odo ? `<small class="lg-hint">Last reading: ${esc(L.km(odo))}</small>` : "");
    const shot = (n, l) => `<label class="lbl">${l}<input class="field js-shot" type="file" accept="image/*" data-shot="${n}" /></label>`;
    const pick = (l, n, o, val) => `<label class="lbl">${l}<select class="field" name="${n}" required><option value="">Choose</option>${o.map((x) => { const [a, b] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(a)}" ${a === val ? "selected" : ""}>${esc(b)}</option>`; }).join("")}</select></label>`;
    const yn = (y, n) => [["yes", y], ["no", n]];
    const fuel = pick("Fuel level", "fuel", L.FUEL);
    const spare = t.spare ? "" : pick("Is the spare tyre on the truck?", "spare", yn("Yes, the spare is on", "No spare"));
    if (form.k === "check") return tyresHtml(v, inp, shot);
    if (STEP[form.k] && t[L.AT[form.k]]) return `<div class="card item dy-form"><div class="lg-top"><h2>${STEP[form.k]}: filled in at ${L.clock(t[L.AT[form.k]])}</h2><button type="button" class="js-close" aria-label="Close">✕</button></div>${L.day(t[L.AT[form.k]]) === L.day() ? `<p class="muted">Made a mistake? Take it back and fill it in again.</p><button type="button" class="btn btn-ghost wide js-redo" data-step="${form.k}" style="margin-top:12px">Take it back</button>` : `<p class="muted">Ask the office if this needs changing.</p>`}</div>`;
    const F = {
      start: ["Start day", () => km(true) + pick("Checked tyres, brakes, lights, oil and water. Is the truck safe?", "safe", yn("Yes, safe to drive", "No, there is a problem")) + inp("Problem or note", "note") + shot("truck", "Photo (optional)")],
      rolling: ["Rolling", () => time("Time you started rolling") + inp("Going to", "goTo", "required", t.pickup || last.pickup) + fuel],
      pickup: ["At pickup", () => time("Time you arrived") + inp("Pickup place", "pickup", "required", t.goTo || last.pickup) + km(true)],
      loaded: ["Loaded", () => time("Time you finished loading") + inp("Material", "cargo", "required", last.cargo) + inp("Tonnes", "tonnes", 'inputmode="decimal" required') + fuel + spare + shot("s", "Photo of the weighbridge slip (optional)")],
      delivered: ["Delivered", () => inp("Place of delivery", "to", "required", t.to || last.to) + time("Time you delivered") + fuel + km(true) + shot("s", "Photo of the delivery slip (optional)")],
      stop: ["Truck stopped", () => pick("Why did you stop?", "reason", L.REASONS) + time("Time you stopped") + inp("Time you moved again (leave empty if still stopped)", "until", 'type="time"') + inp("Where", "place") + area("More about it", "note") + `<small class="lg-hint">For a breakdown, use Mechanical problem.</small>` + shot("stop", "Photo (optional)")],
      fault: ["Mechanical problem", () => inp("What is wrong?", "part", "required") + pick("Can the truck still drive?", "drive", yn("Yes, it can drive", "No, it cannot drive")) + time("Time it started") + inp("Where is the truck?", "place") + pick("What is happening now?", "status", L.FAULT_STATUS.slice(0, 4)) + area("More about it", "note") + shot("fault", "Photo (optional)")],
      update: ["Repair update", () => pick("How is the repair going?", "status", L.FAULT_STATUS) + area("What has been done, or what is needed?", "note") + inp("Money spent (UGX), if any", "costUgx", num) + time() + shot("u", "Photo (optional)")],
      tyre: ["Tyre", () => `<label class="lbl">What was done<select class="field js-tyre" name="job"><option value="puncture">Puncture fixed</option><option value="new">Tyre changed</option></select></label>` + pick("Tyre position", "position", L.POS) + `<div class="js-new" hidden><div class="js-old"></div><label class="lbl">New tyre: serial number (must be filled in)<input class="field ty-in js-newno" name="newSerial" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="30" /></label><p class="ty-big js-newbig" aria-live="polite">&nbsp;</p><small class="lg-hint">Copy it exactly. Not the size (such as 12.00R20). It locks after you submit.</small><label class="lbl">Why was it changed?<select class="field" name="why">${L.TYRE_WHY.map((w) => `<option>${w}</option>`).join("")}</select></label><label class="lbl">Where is the old tyre?<select class="field" name="keptSpare"><option value="no">Taken away</option><option value="yes">Kept on the truck as the spare</option></select></label>${shot("old", "Photo of the old tyre's serial number")}${shot("new", "Photo of the new tyre's serial number")}</div>` + time() + km(false) + inp("Note", "note")],
      fuel: ["Fuel", () => inp("Litres", "litres", 'inputmode="decimal" required') + inp("Amount (UGX)", "amountUgx", num) + inp("Station", "station") + km(false) + time() + shot("receipt", "Photo of the receipt")],
      other: ["Anything else", () => area("What happened?", "note", "required") + time() + shot("other", "Photo (optional)")],
      end: ["End day", () => km(true) + area("Any problem to fix before tomorrow?", "note")],
    }[form.k];
    return `<form class="card item dy-form"><div class="lg-top"><h2>${esc(F[0])}</h2><button type="button" class="js-close" aria-label="Close">✕</button></div>${F[1]()}<p class="lg-err" role="alert" hidden></p><button class="btn btn-primary wide" style="margin-top:14px">Submit</button></form>`;
  }
  // the truck from above: tap a wheel, copy its number, submit. After that it is locked.
  function tyresHtml(v, inp, shot) {
    const P = L.POS, truck = v.who.truck, get = (p) => (L.slot(v.db, truck.id, p) || {}).serial, left = P.filter((p) => !get(p)).length, pos = form.pos && !get(form.pos) ? form.pos : "";
    const w = (p) => `<button type="button" class="ty-w ${get(p) ? "lock" : "none"} ${pos === p ? "pick" : ""}" data-wheel="${p}" aria-label="${p}, ${get(p) ? "recorded and locked" : "not recorded"}"><b>${get(p) ? esc(L.norm(get(p)).slice(-4)) : "Add"}</b><span>${get(p) ? "Locked" : "&nbsp;"}</span></button>`;
    return `<form class="card item dy-form js-tyres"><div class="lg-top"><h2>Tyre serials</h2><button type="button" class="js-close" aria-label="Close">✕</button></div>
      <p class="muted">${left ? `Tap a wheel, then write the number on that tyre. ${left} of 13 left.` : "All 13 tyres are recorded."}</p>
      <p class="muted" style="text-align:center;margin-top:12px">Front of the truck</p>
      <div class="ty-truck">${[0, 2].map((i) => `${w(P[i])}<i class="ty-axle front">Front ${i / 2 + 1}</i>${w(P[i + 1])}`).join("")}${[4, 8].map((i) => `${w(P[i])}${w(P[i + 1])}<i class="ty-axle">Rear ${i / 4}</i>${w(P[i + 2])}${w(P[i + 3])}`).join("")}</div>
      <div class="ty-sides"><span>Left side</span><span>Right side</span></div>
      <div class="ty-spare"><span>Spare</span>${w(L.SPARE)}</div>
      ${pos ? `<div class="lg-enter"><h3>${pos}</h3><div class="js-type"><label class="lbl">Serial number, exactly as it is on the tyre<input class="field ty-in" name="serial" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="30" /></label><p class="ty-big js-big" aria-live="polite">&nbsp;</p><small class="lg-hint">Not the size (such as 12.00R20). Look closely at 0 and O, 1 and I.</small>${shot("s", "Photo of the number (helps the office check it)")}</div>
        <div class="js-sure" hidden><p>Is this the number on the tyre?</p><p class="ty-big js-final"></p><p class="muted">After you submit, you cannot change it.</p></div>
        <p class="lg-err" role="alert" hidden></p><div class="dy-btns"><button type="button" class="btn btn-ghost js-edit" hidden>Go back</button><button class="btn btn-primary js-next" style="flex:1">Check the number</button></div></div>` : ""}</form>`;
  }
  function bindTyres(f) {
    const q = (s) => f.querySelector(s), locked = (p) => { msg = p + " is locked. Ask the office if it needs changing."; draw(); window.scrollTo({ top: 0, behavior: "smooth" }); };
    f.querySelectorAll("[data-wheel]").forEach((b) => { b.onclick = () => { if (b.classList.contains("lock")) return locked(b.dataset.wheel); form.pos = b.dataset.wheel; msg = ""; draw(); const i = root.querySelector(".ty-in"); if (i) { i.focus({ preventScroll: true }); root.querySelector(".lg-enter").scrollIntoView({ block: "center", behavior: "smooth" }); } }; });
    const inp = q(".ty-in"); if (!inp) { f.onsubmit = (e) => e.preventDefault(); return; }
    const err = q(".lg-err"), next = q(".js-next"), fail = (m) => { err.textContent = m; err.hidden = false; next.disabled = false; };
    const stage = (sure) => { q(".js-type").hidden = sure; q(".js-sure").hidden = !sure; q(".js-edit").hidden = !sure; next.textContent = sure ? "Submit and lock" : "Check the number"; f.dataset.sure = sure ? "1" : ""; err.hidden = true; };
    inp.oninput = () => { q(".js-big").textContent = L.showSerial(inp.value) || "\u00a0"; };
    q(".js-edit").onclick = () => stage(false);
    f.onsubmit = async (e) => {
      e.preventDefault(); err.hidden = true;
      if (!f.dataset.sure) { try { L.goodSerial(inp.value); } catch (x) { return fail(x.message); } stage(true); q(".js-final").textContent = L.showSerial(inp.value); return; }
      next.disabled = true;
      const pos = form.pos, b = { op: "add", kind: "serial", position: pos, serial: inp.value, at: new Date().toISOString(), cid: newId(), photos: {} }, file = q(".js-shot").files[0];
      if (file) { const p = await shrink(file); if (!p) { stage(false); return fail("That photo could not be used. Take it again."); } b.photos.s = p; }
      const m = await sendOne(b); if (m) { stage(false); return fail(m); }
      form = { k: "check" }; msg = ""; draw();
      const h = root.querySelector(".js-tyres"); if (h) h.scrollIntoView({ block: "start", behavior: "smooth" });
    };
  }
  // changing a tyre: a number already on record is only confirmed; a missing or different one is written down
  function bindChange(f, v) {
    const E = f.elements, box = f.querySelector(".js-old"), big = f.querySelector(".js-newbig");
    const write = (l) => `<label class="lbl">${l}<input class="field ty-in" name="oldSerial" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="30" /></label>`;
    const old = () => {
      const p = E.position.value, on = p && (L.slot(v.db, v.who.truck.id, p) || {}).serial;
      if (!p) { box.innerHTML = `<p class="lg-hint">Choose the tyre position first.</p>`; return; }
      if (!on) { box.innerHTML = write(p === L.SPARE ? "Old spare: serial number, if there was one" : "Old tyre: serial number (not recorded yet)"); return; }
      box.innerHTML = `<div class="ty-rec"><span>Old tyre on record</span><p class="ty-big">•••• ${esc(L.norm(on).slice(-4))}</p><label class="lbl">Does the tyre you took off end with ${esc(L.norm(on).slice(-4))}?<select class="field" name="oldOk"><option value="">Choose</option><option value="yes">Yes, it is the same tyre</option><option value="no">No, the number is different</option></select></label><div class="js-diff"></div></div>`;
      E.oldOk.onchange = () => { box.querySelector(".js-diff").innerHTML = E.oldOk.value === "no" ? write("Write the number on the tyre you took off") : ""; };
    };
    E.job.onchange = () => { f.querySelector(".js-new").hidden = E.job.value !== "new"; };
    E.position.onchange = old; old();
    f.querySelector(".js-newno").oninput = (e) => { big.textContent = L.showSerial(e.target.value) || "\u00a0"; };
  }
  // every step is a button: the driver picks the one he needs
  function tripCard(s) {
    const t = s.trip || {}, on = L.STEPS.filter((k) => t[L.AT[k]]), next = L.STEPS.find((k, i) => !t[L.AT[k]] && i > L.STEPS.indexOf(on[on.length - 1]));
    const name = t.pickup || t.goTo || "pickup", now = { rolling: "Rolling to " + name, pickup: "At " + name, loaded: "Loaded" + (t.cargo ? " with " + t.cargo : "") + ", on the way" }[t.status];
    return `<div class="card item lg-trip"><b>${s.trip ? "Now: " + esc(now) : "Next trip"}</b><p class="muted">${s.trip ? "Since " + L.clock(t[L.AT[t.status]]) + ". Tap the next step when you get there." : "Tap the step you are at."}</p>
      <div class="lg-steps">${L.STEPS.map((k) => `<button type="button" class="${t[L.AT[k]] ? "on" : k === next ? "next" : ""} ${form && form.k === k ? "sel" : ""}" data-form="${k}" ${s.trip ? `data-id="${esc(t.id)}"` : ""}><b>${STEP[k]}</b><span>${t[L.AT[k]] ? "✓ Submitted " + L.clock(t[L.AT[k]]) : "Tap to fill in"}</span></button>`).join("")}</div></div>`;
  }
  function line(e, v, lastOf) {
    const x = e.rec, mine = (e.step || lastOf === e) && L.day(e.t) === L.day() && x.kind !== "check" && !(x.kind === "tyre" && x.job === "new");
    return `<div class="dy-line"><time>${L.clock(e.t)}</time><div class="dy-ev ${e.icon}"><b>${esc(e.title)}</b>${e.detail ? `<small>${esc(e.detail)}</small>` : ""}${v.waiting.has(x.id) ? `<small class="lg-wait">Waiting for signal</small>` : ""}${e.photos.length ? `<div class="dy-ph">${e.photos.map((p) => `<img src="${esc(p)}" alt="Photo" />`).join("")}</div>` : ""}</div><div class="dy-acts">${mine ? `<button type="button" class="js-del" data-id="${esc(x.id)}" data-n="${L.count(x)}" ${e.step ? `data-step="${e.step}" data-was="${esc(x[L.AT[e.step]])}"` : ""} aria-label="Remove this entry">✕</button>` : ""}</div></div>`;
  }
  function draw() {
    if (gone || !box.k) { root.innerHTML = `<h1>Daily log</h1><div class="card item" style="margin-top:14px"><p>${esc(gone || "Open this page from the link the office sent you on WhatsApp.")}</p></div>`; return; }
    if (!box.state) { root.innerHTML = `<h1>Daily log</h1><p class="lg-note wait">No signal yet. Your log opens when the phone is connected.</p>`; return; }
    const st = box.state, head = `<h1>Daily log</h1><p class="muted">${esc(st.drv.name)}${st.truck ? " · " + esc(st.truck.plate) : ""} · ${L.dayName(L.day())}${inApp() ? ` · <a href="./app.html" style="color:inherit">Open the app</a>` : ""}</p>`;
    if (!st.truck) { root.innerHTML = head + `<div class="card item" style="margin-top:14px"><p>No truck is linked to you. Ask the office.</p></div>`; return; }
    const v = view(), s = v.s, waiting = box.queue.filter((q) => !q.error).length, failed = box.queue.filter((q) => q.error);
    if (first) { first = false; if (!s.events.length && !s.trip) form = { k: "start" }; }
    if (form && ((form.k === "start" && s.start) || (form.k === "end" && s.end) || (form.k === "stop" && s.open) || (form.k === "update" && !s.faults.some((x) => x.id === form.id)))) form = null;
    const lastOf = {}; s.events.forEach((e) => { lastOf[e.rec.id] = e; });
    const off = { start: s.start, end: s.end, stop: s.open };
    root.innerHTML = `${head}
      ${msg ? `<p class="lg-note ok" role="status">${esc(msg)}</p>` : ""}${waiting ? `<p class="lg-note wait" role="status">${waiting} waiting for signal. Keep this page open, or open it again when you have signal.</p>` : ""}
      ${failed.map((q) => `<p class="lg-note wait">Not saved: ${esc(q.error)} <button type="button" class="js-drop" data-at="${esc(q.body.at)}">OK</button></p>`).join("")}
      ${s.open ? `<div class="card item dy-stop"><b>Stopped: ${esc(s.open.reason)}</b><p class="muted">Since ${L.clock(s.open.startAt)}, ${L.span(Date.now() - Date.parse(s.open.startAt))}</p><button type="button" class="btn btn-primary wide js-move" data-id="${esc(s.open.id)}" style="margin-top:10px">Moving again</button></div>` : ""}
      ${s.faults.map((x) => `<div class="card item dy-stop"><b>${esc(x.part)}</b><p class="muted">${esc(x.status)}, since ${esc(L.dayName(L.day(x.startAt)))} ${L.clock(x.startAt)}</p><button type="button" class="btn btn-primary wide" data-form="update" data-id="${esc(x.id)}" style="margin-top:10px">Give a repair update</button></div>`).join("")}
      ${tripCard(s)}
      <div class="dy-tiles lg-tiles">${TILES.map(([k, l]) => `<button type="button" class="dy-tile ${k === "stop" || k === "fault" ? "stop" : ""} ${form && form.k === k ? "on" : ""}" data-form="${k}" ${off[k] ? "disabled" : ""}>${l}</button>`).join("")}</div>
      ${form ? formHtml(v) : ""}
      <div class="card item" style="margin-top:14px"><b>Today so far</b>${s.events.length ? `<p class="muted">${s.trips} ${s.trips === 1 ? "trip" : "trips"} delivered${s.km ? " · " + L.km(s.km) : ""}${s.stopMs ? " · stopped " + L.span(s.stopMs) : ""}</p>` : ""}<div style="margin-top:6px">${s.events.map((e) => line(e, v, lastOf[e.rec.id])).join("") || `<p class="muted">Nothing filled in yet.</p>`}</div></div>
      ${s.events.length ? `<a class="btn btn-whatsapp wide lg-wa" href="https://wa.me/?text=${encodeURIComponent(L.report(st.truck.plate, st.drv.name, L.day(), s, "https://conacrewlogs.com/daily"))}" target="_blank" rel="noopener">Send today's report on WhatsApp</a>` : ""}
      <p class="lg-hint" style="margin-top:14px">The office sees what you save, and your location if you allow it.</p>`;
    root.querySelectorAll("[data-form]").forEach((b) => { b.onclick = () => { const k = b.dataset.form, same = form && form.k === k && form.id === b.dataset.id; form = same ? null : { k, id: b.dataset.id }; msg = ""; if (form && form.k !== "check") here = locate(); draw(); const f = root.querySelector(".dy-form"); if (f) f.scrollIntoView({ block: "start", behavior: "smooth" }); }; });
    const on = (q, fn) => root.querySelectorAll(q).forEach((b) => { b.onclick = () => fn(b); });
    on(".js-close", () => { form = null; draw(); });
    on(".js-drop", (b) => { box.queue = box.queue.filter((q) => q.body.at !== b.dataset.at); save(); draw(); });
    on(".js-redo", (b) => { const t = view().s.trip; if (t) push({ op: "remove", id: t.id, step: b.dataset.step, was: t[L.AT[b.dataset.step]] }); here = locate(); });
    on(".js-move", (b) => push({ op: "move", id: b.dataset.id }));
    on(".js-del", (b) => { if (b.textContent !== "Remove?") { b.textContent = "Remove?"; setTimeout(() => { b.textContent = "✕"; }, 4000); return; } push({ op: "remove", id: b.dataset.id, n: Number(b.dataset.n), step: b.dataset.step, was: b.dataset.was }); });
    const ty = root.querySelector(".js-tyre"); if (ty) bindChange(ty.closest("form"), v);
    const f = root.querySelector("form"); if (f && f.matches(".js-tyres")) bindTyres(f); else if (f) f.onsubmit = (ev) => { ev.preventDefault(); submit(f); };
  }
  function push(b) { box.queue.push({ body: { ...b, at: new Date().toISOString() } }); save(); msg = ""; draw(); flush(); }
  // the phone's place, if the driver allows it; never holds up a save for long
  function locate() {
    return new Promise((ok) => {
      if (!navigator.geolocation) return ok(null);
      navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => ok(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
  }
  function shrink(file) {
    return new Promise((ok) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const s = Math.min(1, 1000 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.62)); };
      img.onerror = () => ok(""); img.src = url;
    });
  }
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, "0")).join("");
  async function submit(f) {
    const btn = f.querySelector("button.btn-primary"), err = f.querySelector(".lg-err"), k = form.k;
    const fail = (m) => { err.textContent = m; err.hidden = false; btn.disabled = false; btn.textContent = "Submit"; };
    btn.disabled = true; btn.textContent = "Submitting…"; err.hidden = true;
    const b = Object.fromEntries([...new FormData(f)].filter(([, v]) => typeof v === "string"));
    b.at = new Date().toISOString(); b.photos = {};
    b.cid = newId();
    if (STEP[k]) Object.assign(b, { op: "step", step: k, id: form.id });
    else if (k === "update") Object.assign(b, { op: "update", id: form.id });
    else Object.assign(b, { op: "add", kind: k });
    for (const i of f.querySelectorAll(".js-shot")) if (i.files[0] && (k !== "tyre" || b.job === "new")) { const p = await shrink(i.files[0]); if (!p) return fail("That photo could not be used. Take it again."); b.photos[i.dataset.shot] = p; }
    b.gps = await Promise.race([here || locate(), new Promise((ok) => setTimeout(() => ok(null), 4000))]);
    const m = await sendOne(b); if (m) return fail(m);
    // the button shows what happened before the form closes
    const sent = !box.queue.some((q) => q.body === b);
    btn.textContent = sent ? "✓ Submitted" : "Saved, waiting for signal"; btn.classList.add(sent ? "lg-sent" : "lg-held");
    await new Promise((ok) => setTimeout(ok, 900));
    form = null; msg = sent ? "Submitted. The office can see it." : ""; draw(); window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // put one entry on the phone and send it; returns what is wrong, or nothing
  async function sendOne(b) {
    // the same rules as the office, checked here so mistakes show even without signal
    try { const v = view(); L.apply(v.db, v.who, JSON.parse(JSON.stringify(b)), Date.parse(b.at)); } catch (e) { return e.message; }
    const q = { body: b };
    box.queue.push(q);
    if (!save()) { box.queue.pop(); save(); return "This phone is full. Get signal so waiting entries can send, then try again."; }
    await flush(true);
    if (q.error) { box.queue = box.queue.filter((x) => x !== q); save(); return q.error; }
    return "";
  }
  async function call(b) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 45000);
    try { const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ k: box.k, ...b }), signal: ctl.signal }); return { status: r.status, body: await r.json() }; }
    finally { clearTimeout(t); }
  }
  let running = null;
  // send what is waiting, oldest first, then read the office copy
  async function flush(quiet) {
    while (running) await running;
    running = (async () => {
      if (!box.k || gone) return;
      const mine = box;
      let read = false;
      const over = (r) => { if (r.status === 403 && r.body.gone) { gone = r.body.error; return true; } return false; };
      try {
        for (const q of mine.queue.slice()) {
          if (q.error) continue;
          const r = await call(q.body);
          if (mine !== box || over(r)) return;
          if (r.status === 400) { q.error = r.body.error; save(); continue; }
          if (r.status !== 200) return;
          box.queue = box.queue.filter((x) => x !== q); box.state = r.body; read = true; save();
        }
        if (!read) { const r = await call({ op: "open" }); if (mine !== box || over(r)) return; if (r.status === 200) { box.state = r.body; save(); } }
      } catch (e) { /* no signal: everything stays on the phone */ }
    })();
    await running; running = null;
    // never wipe a form someone is filling in
    if (!quiet && !busyForm()) draw();
  }
  const busyForm = () => { const f = root.querySelector("form"); return !!f && [...f.elements].some((x) => x === document.activeElement || (x.type === "file" ? x.files.length : /INPUT|TEXTAREA/.test(x.tagName) ? x.value !== x.defaultValue : x.tagName === "SELECT" ? x.selectedIndex > 0 : false)); };
  addEventListener("hashchange", () => { useKey(); gone = ""; form = null; first = true; msg = ""; draw(); flush(); });
  addEventListener("online", () => flush());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
  setInterval(() => { if (!document.hidden) flush(); }, 20000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  if (box.state) draw();
  flush();
})();
