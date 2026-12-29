// The driver's own daily log page. Opened from a personal link: no sign-in, no app needed.
// Entries wait on this phone when there is no signal and go to the office as soon as the page has signal.
(() => {
  const BOX = "conacrew.log.v1", API = "/.netlify/functions/log", root = document.getElementById("log");
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const day = (t) => new Date((t || Date.now()) + 3 * 3600e3).toISOString().slice(0, 10);
  const clock = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(11, 16);
  const span = (ms) => { const m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60); return h ? h + "h " + (m % 60) + "m" : m + "m"; };
  let box = {};
  try { box = JSON.parse(localStorage.getItem(BOX) || "{}") || {}; } catch (e) {}
  const save = () => { try { localStorage.setItem(BOX, JSON.stringify(box)); return true; } catch (e) { return false; } };
  const useKey = () => { const k = decodeURIComponent(location.hash.slice(1)); if (k && k !== box.k) box = { k, queue: [] }; box.queue = box.queue || []; save(); };
  useKey();
  let kind = null, msg = "", gone = "", busy = false;

  const names = { start: "Start day", trip: "Trip", stop: "Truck stopped", tyre: "Tyre", repair: "Repair", fuel: "Fuel", other: "Other", end: "End day" };
  const reasons = ["Breakdown", "Waiting on tyre", "No job", "Waiting to load or offload", "Waiting for payment", "Weighbridge or police", "Rain or bad road", "Rest", "Other"];
  const side = (n) => [n + " left", n + " right"], dual = (n) => [n + " left outer", n + " left inner", n + " right inner", n + " right outer"];
  const tyres = [...side("Front 1"), ...side("Front 2"), ...dual("Rear 1"), ...dual("Rear 2"), "Spare"];

  function title(x) {
    if (x.kind === "trip") return (x.trips > 1 ? x.trips + " trips: " : "Trip: ") + x.from + " → " + x.to;
    if (x.kind === "stop") return "Stopped: " + x.reason;
    if (x.kind === "tyre") return (x.job === "new" ? "New tyre: " : "Puncture fixed: ") + x.position;
    if (x.kind === "repair") return "Repair: " + x.part;
    if (x.kind === "fuel") return "Fuel: " + x.litres + " L";
    if (x.kind === "start") return "Started the day" + (x.safe === "no" ? " (truck NOT safe)" : "");
    if (x.kind === "end") return "Ended the day";
    return x.note || "Other";
  }
  function detail(x) {
    const b = [];
    if (x.kind === "trip") { if (x.cargo) b.push(x.cargo); if (Number(x.tonnes)) b.push(x.tonnes + " t" + (x.trips > 1 ? " a trip" : "")); if (x.client) b.push(x.client); }
    if (x.kind === "stop") b.push(x.closedAt ? "for " + span(Date.parse(x.closedAt) - Date.parse(x.startAt)) : "still stopped, " + span(Date.now() - Date.parse(x.startAt)));
    if (x.kind === "tyre" && (x.oldSerial || x.newSerial)) b.push("old " + x.oldSerial + ", new " + x.newSerial);
    if (x.kind === "repair" && x.place) b.push("at " + x.place);
    if (x.kind === "fuel") { if (Number(x.amountUgx)) b.push("UGX " + Number(x.amountUgx).toLocaleString("en-UG")); if (x.station) b.push(x.station); }
    if (Number(x.odometerKm)) b.push(Number(x.odometerKm).toLocaleString("en-UG") + " km");
    if (x.note && x.kind !== "other") b.push(x.note);
    return b.join(" · ");
  }
  // what the office has, plus what is still waiting on this phone
  function rows() {
    const list = ((box.state || {}).entries || []).filter((x) => x.date === day() || (x.kind === "stop" && !x.closedAt)).map((x) => ({ ...x }));
    for (const q of box.queue) {
      if (q.op === "add" && !list.some((x) => x.id === "dl-" + q.entry.cid)) { const e = q.entry; list.push({ ...e, id: "dl-" + e.cid, date: day(Date.parse(e.at)), waiting: true, failed: q.error, startAt: day(Date.parse(e.at)) + "T" + e.time + ":00+03:00" }); }
      if (q.op === "move") { const x = list.find((r) => r.id === q.id); if (x) x.closedAt = q.at; }
      if (q.op === "remove") { const i = list.findIndex((r) => r.id === q.id); if (i >= 0) list.splice(i, 1); }
    }
    return list.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || String(a.at).localeCompare(String(b.at)));
  }
  function form(k, list) {
    const st = box.state || {}, last = list.filter((x) => x.kind === "trip").pop() || st.last || {};
    const inp = (l, n, a, v) => `<label class="lbl">${l}<input class="field" name="${n}" ${a || ""} value="${esc(v || "")}" /></label>`;
    const time = inp("Time", "time", 'type="time" required', clock()), num = 'inputmode="numeric"';
    const shot = (n, l) => `<label class="lbl">${l}<input class="field js-shot" type="file" accept="image/*" data-shot="${n}" /></label>`;
    const pick = (l, n, o) => `<label class="lbl">${l}<select class="field" name="${n}" required><option value="">Choose</option>${o.map((x) => `<option>${esc(x)}</option>`).join("")}</select></label>`;
    const f = {
      start: inp("Odometer (km)", "odometerKm", num + " required", st.odometerKm) + `<label class="lbl">Checked tyres, brakes, lights, oil and water. Is the truck safe?<select class="field" name="safe" required><option value="">Choose</option><option value="yes">Yes, safe to drive</option><option value="no">No, there is a problem</option></select></label>` + inp("Problem or note", "note") + shot("truck", "Photo (optional)"),
      trip: `<div class="grid g2">${inp("From", "from", "required", last.from)}${inp("To", "to", "required", last.to)}</div><div class="grid g2">${inp("Material", "cargo", "", last.cargo)}${inp("Tonnes a trip", "tonnes", 'inputmode="decimal"')}</div><div class="grid g2">${inp("How many trips", "trips", num, "1")}${time}</div>${inp("Client", "client", "", last.client)}${inp("Note", "note")}${shot("trip", "Weighbridge or delivery slip (optional)")}`,
      stop: pick("Why did the truck stop?", "reason", reasons) + inp("Stopped at", "time", 'type="time" required', clock()) + inp("Where, and what is needed", "note") + shot("stop", "Photo (optional)"),
      tyre: `<label class="lbl">What was done<select class="field js-tyre" name="job"><option value="puncture">Puncture fixed</option><option value="new">New tyre fitted</option></select></label>${pick("Tyre position", "position", tyres)}<div class="js-new" hidden>${inp("Old tyre serial number", "oldSerial", 'autocapitalize="characters"')}${inp("New tyre serial number", "newSerial", 'autocapitalize="characters"')}${shot("old", "Photo of the old tyre")}${shot("new", "Photo of the new tyre")}</div>${time}${inp("Note", "note")}`,
      repair: inp("What was repaired", "part", "required") + inp("Garage or place", "place") + time + inp("Note", "note") + shot("repair", "Photo (optional)"),
      fuel: `<div class="grid g2">${inp("Litres", "litres", 'inputmode="decimal" required')}${inp("Amount (UGX)", "amountUgx", num)}</div>${inp("Station", "station")}${inp("Odometer (km)", "odometerKm", num)}${time}${shot("receipt", "Photo of the receipt")}`,
      other: inp("What are you doing?", "note", "required") + time + shot("other", "Photo (optional)"),
      end: inp("Odometer (km)", "odometerKm", num + " required") + inp("Any problem to fix before tomorrow?", "note"),
    }[k];
    return `<form class="card item dy-form"><h2>${names[k]}</h2>${f}<p class="lg-err" role="alert" hidden></p><button class="btn btn-primary wide" style="margin-top:14px">Save</button></form>`;
  }
  function draw() {
    if (gone || !box.k) { root.innerHTML = `<h1>Daily log</h1><div class="card item" style="margin-top:14px"><p>${esc(gone || "Open this page from the link the office sent you on WhatsApp.")}</p></div>`; return; }
    const st = box.state;
    if (!st) { root.innerHTML = `<h1>Daily log</h1><p class="lg-note wait">No signal yet. Your log opens when the phone is connected.</p>`; return; }
    const list = rows(), has = (k) => list.some((x) => x.kind === k && x.date === day()), open = list.find((x) => x.kind === "stop" && !x.closedAt);
    if (kind === null) kind = list.length ? "" : "start";
    if ((has(kind) && (kind === "start" || kind === "end")) || (kind === "stop" && open)) kind = "";
    const off = { start: has("start"), end: has("end"), stop: !!open };
    const waiting = box.queue.filter((q) => !q.error).length;
    const trips = list.filter((x) => x.kind === "trip").reduce((s, x) => s + (Number(x.trips) || 1), 0);
    const report = ["*" + st.plate + " · " + st.name + "*", new Date(day() + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), "", "Trips: " + trips, ...list.map((x) => "• " + x.time + " " + title(x) + (detail(x) ? " (" + detail(x) + ")" : "")), "", "Daily log: https://conacrewlogs.com/daily"].join("\n");
    root.innerHTML = `<h1>Daily log</h1><p class="muted">${esc(st.name)} · ${esc(st.plate || "No truck linked. Ask the office.")}</p>
      ${msg ? `<p class="lg-note ok" role="status">${esc(msg)}</p>` : ""}${waiting ? `<p class="lg-note wait" role="status">${waiting} waiting for signal. Keep this page open, or open it again when you have signal.</p>` : ""}
      ${open ? `<div class="card item dy-stop"><b>${esc(title(open))}</b><p class="muted">${esc(detail(open))}</p><button type="button" class="btn btn-primary wide js-move" data-id="${esc(open.id)}" style="margin-top:10px">Moving again</button></div>` : ""}
      <div class="dy-tiles">${Object.keys(names).map((k) => `<button type="button" class="dy-tile ${k === "stop" ? "stop" : ""} ${kind === k ? "on" : ""}" data-kind="${k}" ${off[k] ? "disabled" : ""}>${names[k]}</button>`).join("")}</div>
      ${kind ? form(kind, list) : ""}
      <div class="card item" style="margin-top:14px"><b>Filled in today</b><div style="margin-top:6px">${list.length ? list.map((x) => `<div class="dy-line"><time>${esc(x.time)}</time><div><b>${esc(title(x))}</b>${detail(x) ? `<small>${esc(detail(x))}</small>` : ""}${x.failed ? `<small style="color:#ff9aa9">Not saved: ${esc(x.failed)}</small>` : x.waiting ? "<small>Waiting for signal</small>" : ""}${Object.keys(x.photos || {}).length ? `<div class="dy-ph">${Object.values(x.photos).map((p) => `<img src="${esc(p)}" alt="Photo" />`).join("")}</div>` : ""}</div><div class="dy-acts">${x.date === day() || x.failed ? `<button type="button" class="js-del" data-id="${esc(x.id)}" aria-label="Remove this entry">✕</button>` : ""}</div></div>`).join("") : `<p class="muted">Nothing filled in yet.</p>`}</div></div>
      ${list.length ? `<a class="btn btn-whatsapp wide" style="margin-top:12px;display:flex;align-items:center;justify-content:center;min-height:48px" href="https://wa.me/?text=${encodeURIComponent(report)}" target="_blank" rel="noopener">Send today's report on WhatsApp</a>` : ""}`;
    root.querySelectorAll("[data-kind]").forEach((b) => { b.onclick = () => { kind = kind === b.dataset.kind ? "" : b.dataset.kind; msg = ""; draw(); const f = root.querySelector("form"); if (f) f.scrollIntoView({ block: "start", behavior: "smooth" }); }; });
    const ty = root.querySelector(".js-tyre"); if (ty) ty.onchange = () => { root.querySelector(".js-new").hidden = ty.value !== "new"; };
    const mv = root.querySelector(".js-move"); if (mv) mv.onclick = () => { box.queue.push({ op: "move", id: mv.dataset.id, at: new Date().toISOString() }); save(); msg = ""; draw(); flush(); };
    root.querySelectorAll(".js-del").forEach((b) => { b.onclick = () => {
      if (b.textContent !== "Remove?") { b.textContent = "Remove?"; setTimeout(() => { b.textContent = "✕"; }, 4000); return; }
      const id = b.dataset.id, i = box.queue.findIndex((q) => q.op === "add" && "dl-" + q.entry.cid === id);
      const known = ((box.state || {}).entries || []).some((x) => x.id === id);
      if (i >= 0) box.queue = box.queue.filter((q, n) => n !== i && !(q.op === "move" && q.id === id));
      // it may already have reached the office on a weak signal, so ask for it to be removed there too
      if (known || i >= 0) box.queue.push({ op: "remove", id });
      save(); msg = ""; draw(); flush();
    }; });
    const f = root.querySelector("form"); if (f) f.onsubmit = (ev) => { ev.preventDefault(); submit(f); };
  }
  function shrink(file) {
    return new Promise((ok) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const s = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.62)); };
      img.onerror = () => ok(""); img.src = url;
    });
  }
  async function submit(f) {
    const btn = f.querySelector("button.btn-primary"), err = f.querySelector(".lg-err");
    const fail = (m) => { err.textContent = m; err.hidden = false; btn.disabled = false; btn.textContent = "Save"; };
    btn.disabled = true; btn.textContent = "Saving…"; err.hidden = true;
    const e = Object.fromEntries([...new FormData(f)].filter(([, v]) => typeof v === "string"));
    e.kind = kind; e.time = e.time || clock(); e.at = new Date().toISOString(); e.photos = {};
    e.cid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
    const fresh = kind === "tyre" && e.job === "new";
    for (const i of f.querySelectorAll(".js-shot")) if (i.files[0] && (kind !== "tyre" || fresh)) { const p = await shrink(i.files[0]); if (!p) return fail("That photo could not be used. Take it again."); e.photos[i.dataset.shot] = p; }
    if (fresh && (!e.oldSerial.trim() || !e.newSerial.trim())) return fail("Enter both tyre serial numbers");
    if (fresh && (!e.photos.old || !e.photos.new)) return fail("Add a photo of the old tyre and the new tyre");
    if (kind === "start" && e.safe === "no" && !e.note.trim()) return fail("Write what is wrong with the truck");
    const q = { op: "add", entry: e };
    box.queue.push(q);
    if (!save()) { box.queue.pop(); save(); return fail("This phone is full. Get signal so waiting entries can send, then try again."); }
    await flush(true);
    if (q.error) { box.queue = box.queue.filter((x) => x !== q); save(); return fail(q.error); }
    kind = ""; msg = box.queue.includes(q) ? "" : "Saved. The office can see it."; draw(); window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function call(b) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 45000);
    try { const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ k: box.k, ...b }), signal: ctl.signal }); return { status: r.status, body: await r.json() }; }
    finally { clearTimeout(t); }
  }
  let running = null;
  // send what is waiting, oldest first, then read the office copy
  async function flush(quiet) {
    if (running) await running;
    running = (async () => {
      if (!box.k || gone) return;
      const mine = box;
      let read = false;
      try {
        for (const q of mine.queue.slice()) {
          if (q.error) continue;
          const r = await call(q);
          if (mine !== box) return;
          if (r.status === 403 && r.body.gone) { gone = r.body.error; break; }
          if (r.status === 400) { if (q.op === "add") q.error = r.body.error; else box.queue = box.queue.filter((x) => x !== q); save(); continue; }
          if (r.status !== 200) return;
          box.queue = box.queue.filter((x) => x !== q); box.state = r.body; read = true; save();
        }
        if (!read && !gone) { const r = await call({ op: "open" }); if (mine !== box) return; if (r.status === 200) { box.state = r.body; save(); } else if (r.status === 403 && r.body.gone) gone = r.body.error; }
      } catch (e) { /* no signal: everything stays on the phone */ }
    })();
    await running; running = null;
    // never wipe a form someone is typing in
    if (!quiet && !(root.querySelector("form") && busyForm())) draw();
  }
  const busyForm = () => { const f = root.querySelector("form"); return f && ([...f.elements].some((x) => x === document.activeElement || (x.type === "file" && x.files.length) || (x.tagName === "INPUT" && x.type !== "file" && x.value !== x.defaultValue) || (x.tagName === "SELECT" && x.selectedIndex > 0))); };
  addEventListener("hashchange", () => { useKey(); gone = ""; kind = null; msg = ""; draw(); flush(); });
  addEventListener("online", () => flush());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
  setInterval(() => { if (!document.hidden) flush(); }, 20000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  if (box.state) draw();
  flush();
})();
