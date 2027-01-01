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
  let peek = "", form = null, msg = "", gone = "", here = null, tab = "trip", wheel = "", noPlace = false;
  // a voice note and a short video for the form that is open
  let rec = { voice: "", clip: "" }, recording = null;
  // the phone asks for location when he taps Start rolling (or any other entry); only a blocked location is mentioned here
  let place = "";
  const askPlace = async () => { try { const p = await navigator.permissions.query({ name: "geolocation" }), set = () => { const was = place; place = p.state === "denied" ? "off" : ""; if (was !== place && !form && !busyForm()) draw(); }; p.onchange = set; set(); } catch (e) {} };
  const away = new Date().getTimezoneOffset() !== -180; // this phone is not on Uganda time

  // what the office has, plus what is still waiting on this phone
  function view() {
    const st = box.state, db = { dayLogs: JSON.parse(JSON.stringify(st.logs)), trucks: [st.truck], fuelLogs: st.fuel || [], tank: st.tank || null, tyres: JSON.parse(JSON.stringify(st.tyres || [])) }, who = { drv: st.drv, truck: st.truck ? { ...st.truck } : null }, waiting = new Set();
    for (const q of box.queue) { if (q.error) continue; try { L.apply(db, who, JSON.parse(JSON.stringify(q.body)), Date.parse(q.body.at)); waiting.add(q.body.id || (q.body.kind === "serial" ? "dl-ser-" + who.truck.id + "-" + L.day(q.body.at) + "-" + who.drv.id : "dl-" + q.body.cid)); } catch (e) {} }
    const tank = who.truck ? L.fuelBook(db, who.truck, Date.now(), db.tank) : null;
    return { db, who, waiting, tank, s: L.dayOf(db.dayLogs, L.day(), Date.now(), tank) };
  }
  const svg = (p) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ICON = {
    trip: svg('<path d="M2 6h11v10H2zM13 10h4.5L21 13.5V16h-8"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17" cy="17.5" r="2"/>'),
    report: svg('<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.3v.1"/>'),
    tyres: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3v5.5M12 15.5V21M3 12h5.5M15.500 12H21"/>'),
    today: svg('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.500 6h.1M4.500 12h.1M4.500 18h.1"/>'),
    stop: svg('<circle cx="12" cy="12" r="9"/><path d="M9.500 8.500v7M14.500 8.500v7"/>'),
    fault: svg('<path d="M14.700 6.300a4 4 0 0 0-5.300 5.200L3.500 17.400l3.100 3.100 5.900-5.900a4 4 0 0 0 5.200-5.300l-2.600 2.600-2.900-.7-.7-2.900z"/>'),
    fuel: svg('<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6.500 7h5v4h-5zM14 11h2a2 2 0 0 1 2 2v3.500a1.500 1.500 0 0 0 3 0V9l-3-3"/>'),
    other: svg('<path d="M4 20l1-4L16.500 4.500l3 3L8 19z"/>'),
    pin: svg('<path d="M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>'),
    go: svg('<path d="M9 5l7 7-7 7"/>'), back: svg('<path d="M15 5l-7 7 7 7"/>'), done: svg('<path d="M5 12.500l4.500 4.500L19 7.500"/>'),
  };
  const TABS = [["trip", "Trip"], ["report", "Report"], ["tyres", "Tyres"], ["today", "Today"]];
  const STEP = { rolling: "Rolling", pickup: "At pickup", loaded: "Loaded", delivered: "Delivered" };
  const top = (h) => `<div class="lg-top"><button type="button" class="js-close" aria-label="Back">${ICON.back}</button><h2>${esc(h)}</h2></div>`;
  function formHtml(v) {
    const st = box.state, last = st.last || {}, s = v.s, t = s.trip || {};
    const inp = (l, n, a, val) => `<label class="lbl">${l}<input class="field" name="${n}" ${a || ""} value="${esc(val || "")}" /></label>`;
    const area = (l, n, a) => `<label class="lbl">${l}<textarea class="field" name="${n}" rows="3" ${a || ""}></textarea></label>`;
    const num = 'inputmode="numeric"', time = (l) => inp((l || "Time") + (away ? " (Uganda time)" : ""), "time", 'type="time" required', L.clock());
    const shot = (n, l, a) => `<label class="lbl">${l}<input class="field js-shot" type="file" accept="image/*" capture="environment" data-shot="${n}" ${a || ""} /></label>`;
    const pick = (l, n, o, val) => `<label class="lbl">${l}<select class="field" name="${n}" required><option value="">Choose</option>${o.map((x) => { const [a, b] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(a)}" ${a === val ? "selected" : ""}>${esc(b)}</option>`; }).join("")}</select></label>`;
    const yn = (y, n) => [["yes", y], ["no", n]];
    const spare = t.spare ? "" : pick("Is the spare tyre on the truck?", "spare", yn("Yes, the spare is on", "No spare"));
    if (STEP[form.k] && t[L.AT[form.k]]) return `<div class="card item dy-form">${top(STEP[form.k] + ": submitted " + L.clock(t[L.AT[form.k]]))}${L.day(t[L.AT[form.k]]) === L.day() ? `<p class="muted">Made a mistake? Take it back and fill it in again.</p><button type="button" class="btn btn-ghost wide js-redo" data-step="${form.k}" style="margin-top:12px">Take it back</button>` : `<p class="muted">Ask the office if this needs changing.</p>`}</div>`;
    const F = {
      start: ["Start day", () => pick("Checked tyres, brakes, lights, oil and water. Is the truck safe?", "safe", yn("Yes, safe to drive", "No, there is a problem")) + inp("Problem or note", "note") + shot("truck", "Photo (optional)")],
      rolling: ["Start rolling", () => time("Time you started rolling") + inp("Going to", "goTo", "required", t.pickup || last.pickup)],
      pickup: ["At pickup", () => time("Time you arrived") + inp("Pickup place", "pickup", "required", t.goTo || last.pickup)],
      loaded: ["Loaded", () => time("Time you finished loading") + inp("Material", "cargo", "required", last.cargo) + spare + shot("load1", "📷 Photo of the loaded truck", "required") + shot("load2", "📷 Another photo (optional)")],
      delivered: ["Delivered", () => inp("Place of delivery", "to", "required", t.to || last.to) + time("Time you delivered") + shot("s", "Photo of the delivery slip (optional)")],
      stop: ["Truck stopped", () => pick("Why did you stop?", "reason", L.REASONS) + time("Time you stopped") + inp("Time you moved again (leave empty if still stopped)", "until", 'type="time"') + inp("Where", "place") + area("More about it", "note") + `<small class="lg-hint">For a breakdown, use Mechanical problem.</small>` + shot("stop", "Photo (optional)")],
      fault: ["Mechanical problem", () => `<div class="lbl">What is wrong?<div class="lg-pick">${L.FAULTS.map((x) => `<label><input type="radio" name="part" value="${esc(x)}" required />${esc(x)}</label>`).join("")}</div></div>` + pick("Can the truck still drive?", "drive", yn("Yes, it can drive", "No, it cannot drive")) + time("Time it started") + inp("Where is the truck?", "place") + pick("What is happening now?", "status", L.FAULT_STATUS.slice(0, 4)) + area("More about it", "note") + shot("fault", "Photo (optional)")],
      update: ["Repair update", () => pick("How is the repair going?", "status", L.FAULT_STATUS) + area("What has been done, or what is needed?", "note") + inp("Money spent (UGX), if any", "costUgx", num) + time() + shot("u", "Photo (optional)")],
      tyre: ["Change or fix a tyre", () => `<label class="lbl">What was done<select class="field js-tyre" name="job"><option value="puncture">Puncture fixed</option><option value="new">Tyre changed</option></select></label>` + pick("Tyre position", "position", L.POS) + `<div class="js-new" hidden><div class="js-old"></div><label class="lbl">New tyre: serial number (must be filled in)<input class="field ty-in js-newno" name="newSerial" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="30" /></label><p class="ty-big js-newbig" aria-live="polite">&nbsp;</p><small class="lg-hint">Copy it exactly. Not the size (such as 12.00R20). It locks after you submit.</small><label class="lbl">Why was it changed?<select class="field" name="why">${L.TYRE_WHY.map((w) => `<option>${w}</option>`).join("")}</select></label><label class="lbl">Where is the old tyre?<select class="field" name="keptSpare"><option value="no">Taken away</option><option value="yes">Kept on the truck as the spare</option></select></label>${shot("old", "Photo of the old tyre's serial number")}${shot("new", "Photo of the new tyre's serial number")}</div>` + time() + inp("Note", "note")],
      fuel: ["Fuel", () => inp("Litres", "litres", 'inputmode="decimal" required') + inp("Amount (UGX)", "amountUgx", num) + pick("Did you fill the tank to the top?", "full", yn("Yes, full tank", "No, only some")) + inp("Station", "station") + time() + shot("receipt", "Photo of the receipt")],
      other: ["Anything else", () => area("What happened?", "note", "required") + time() + shot("other", "Photo (optional)")],
      end: ["End day", () => area("Any problem to fix before tomorrow?", "note")],
    }[form.k];
    return `<form class="card item dy-form">${top(F[0])}${F[1]()}${mediaHtml(["start", "stop", "fault", "update", "other"].includes(form.k))}<p class="lg-err" role="alert" hidden></p><p class="lg-auto">${ICON.pin}<span>${noPlace ? "Location is off. Turn it on for this page, so the km are recorded for you." : "The km are recorded for you, from this phone's location."}</span></p><button class="btn btn-primary wide" style="margin-top:14px">Submit</button></form>`;
  }
  // voice note and video: recorded on the page, small enough to send on weak signal
  function mediaHtml(video) {
    const live = recording ? `<div class="lg-live2">${recording.kind === "clip" ? `<video class="js-prev" muted playsinline autoplay></video>` : ""}<div class="lg-recbar"><span class="lg-dot"></span><b class="js-secs">0:00</b><button type="button" class="btn btn-primary js-stop">Stop</button></div></div>` : "";
    const v = rec.voice ? `<div class="lg-clip"><audio controls src="${esc(rec.voice)}"></audio><button type="button" class="js-mdel" data-m="voice" aria-label="Delete voice note">✕</button></div>` : recording ? "" : `<button type="button" class="lg-mbtn js-rec" data-m="voice"><span>🎤</span><b>Voice note</b></button>`;
    const c = !video ? "" : rec.clip ? `<div class="lg-clip"><video controls playsinline src="${esc(rec.clip)}"></video><button type="button" class="js-mdel" data-m="clip" aria-label="Delete video">✕</button></div>` : recording ? "" : `<button type="button" class="lg-mbtn js-rec" data-m="clip"><span>🎥</span><b>Video</b></button>`;
    return `<div class="lg-media ${video ? "" : "one"} js-media">${live}${v}${c}</div>`;
  }
  const MAX = { voice: 120, clip: 20 }, CAP = { voice: 1.5e6, clip: 3.2e6 };
  const toData = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result || "")); r.onerror = () => ok(""); r.readAsDataURL(blob); });
  // the office only takes plain types: codecs dropped, Chrome's matroska is webm
  const plainType = (d, kind) => d.replace(/^data:([^;,]+)[^,]*?;base64,/, (m, t) => "data:" + (/matroska|webm/.test(t) ? (kind === "voice" ? "audio/webm" : "video/webm") : t.startsWith(kind === "voice" ? "audio/" : "video/") ? t : kind === "voice" ? "audio/webm" : "video/webm") + ";base64,");
  function mediaErr(f, m) { const e = f.querySelector(".lg-err"); if (e) { e.textContent = m; e.hidden = false; } }
  function redrawMedia(f) { const box = f.querySelector(".js-media"); if (!box) return; box.outerHTML = mediaHtml(!box.classList.contains("one")); bindMedia(f); }
  function bindMedia(f) {
    f.querySelectorAll(".js-rec").forEach((b) => { b.onclick = () => startRec(b.dataset.m, f); });
    f.querySelectorAll(".js-mdel").forEach((b) => { b.onclick = () => { rec[b.dataset.m] = ""; redrawMedia(f); }; });
    const st = f.querySelector(".js-stop"); if (st && recording) st.onclick = () => recording && recording.mr.state !== "inactive" && recording.mr.stop();
    const pv = f.querySelector(".js-prev"); if (pv && recording && recording.stream) { pv.srcObject = recording.stream; pv.play().catch(() => {}); }
  }
  async function keep(f, kind, blob) {
    if (!blob || !blob.size) return mediaErr(f, "Nothing was recorded. Try again.");
    if (blob.size > CAP[kind]) return mediaErr(f, kind === "voice" ? "That voice note is too long. Keep it under 2 minutes." : "That video is too long. Record 15 seconds or less.");
    const d = await toData(blob); if (!d) return mediaErr(f, "That could not be used. Try again.");
    rec[kind] = plainType(d, kind); redrawMedia(f);
  }
  // no recorder on this phone: use the phone's own camera or voice recorder
  function pickFile(kind, f) {
    const i = document.createElement("input"); i.type = "file"; i.accept = kind === "voice" ? "audio/*" : "video/*"; i.setAttribute("capture", kind === "voice" ? "user" : "environment");
    i.onchange = () => { if (i.files[0]) keep(f, kind, i.files[0]); }; i.click();
  }
  async function startRec(kind, f) {
    const err = f.querySelector(".lg-err"); if (err) err.hidden = true;
    if (recording) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return pickFile(kind, f);
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia(kind === "voice" ? { audio: true } : { audio: true, video: { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } }); }
    catch (e) { return mediaErr(f, kind === "voice" ? "Allow the microphone to record a voice note." : "Allow the camera to record a video."); }
    const types = kind === "voice" ? ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"] : ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"];
    const type = types.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
    let mr;
    try { mr = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32000, ...(kind === "clip" ? { videoBitsPerSecond: 650000 } : {}) }); }
    catch (e) { stream.getTracks().forEach((t) => t.stop()); return pickFile(kind, f); }
    const parts = [], t0 = Date.now();
    recording = { kind, mr, stream };
    mr.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
    const tick = setInterval(() => { const n = Math.floor((Date.now() - t0) / 1000), el = f.querySelector(".js-secs"); if (el) el.textContent = Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0") + " / " + Math.floor(MAX[kind] / 60) + ":" + String(MAX[kind] % 60).padStart(2, "0"); if (n >= MAX[kind] && mr.state !== "inactive") mr.stop(); }, 250);
    mr.onstop = async () => { clearInterval(tick); stream.getTracks().forEach((t) => t.stop()); recording = null; await keep(f, kind, new Blob(parts, { type: mr.mimeType || type || (kind === "voice" ? "audio/webm" : "video/webm") })); redrawMedia(f); };
    mr.start(1000);
    redrawMedia(f);
  }
  // the truck from above: tap a wheel, copy its number, submit. After that it is locked.
  function tyresHtml(v) {
    const shot = (n, l) => `<label class="lbl">${l}<input class="field js-shot" type="file" accept="image/*" data-shot="${n}" /></label>`;
    const P = L.POS, truck = v.who.truck, get = (p) => (L.slot(v.db, truck.id, p) || {}).serial, left = P.filter((p) => !get(p)).length, pos = wheel && !get(wheel) ? wheel : "";
    const w = (p) => `<button type="button" class="ty-w ${get(p) ? "lock" : "none"} ${pos === p ? "pick" : ""}" data-wheel="${p}" aria-label="${p}, ${get(p) ? "recorded and locked" : "not recorded"}"><b>${get(p) ? esc(L.norm(get(p)).slice(-4)) : "Add"}</b><span>${get(p) ? "Locked" : "&nbsp;"}</span></button>`;
    return `<form class="card item dy-form js-tyres"><h2>Serial numbers</h2>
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
    f.querySelectorAll("[data-wheel]").forEach((b) => { b.onclick = () => { if (b.classList.contains("lock")) return locked(b.dataset.wheel); wheel = b.dataset.wheel; msg = ""; draw(); const i = root.querySelector(".ty-in"); if (i) { i.focus({ preventScroll: true }); root.querySelector(".lg-enter").scrollIntoView({ block: "center", behavior: "smooth" }); } }; });
    const inp = q(".ty-in"); if (!inp) { f.onsubmit = (e) => e.preventDefault(); return; }
    const err = q(".lg-err"), next = q(".js-next"), fail = (m) => { err.textContent = m; err.hidden = false; next.disabled = false; };
    const stage = (sure) => { q(".js-type").hidden = sure; q(".js-sure").hidden = !sure; q(".js-edit").hidden = !sure; next.textContent = sure ? "Submit and lock" : "Check the number"; f.dataset.sure = sure ? "1" : ""; err.hidden = true; };
    inp.oninput = () => { q(".js-big").textContent = L.showSerial(inp.value) || "\u00a0"; };
    q(".js-edit").onclick = () => stage(false);
    f.onsubmit = async (e) => {
      e.preventDefault(); err.hidden = true;
      if (!f.dataset.sure) { try { L.goodSerial(inp.value); } catch (x) { return fail(x.message); } stage(true); q(".js-final").textContent = L.showSerial(inp.value); return; }
      next.disabled = true;
      const pos = wheel, b = { op: "add", kind: "serial", position: pos, serial: inp.value, at: new Date().toISOString(), cid: newId(), photos: {} }, file = q(".js-shot").files[0];
      if (file) { const p = await shrink(file); if (!p) { stage(false); return fail("That photo could not be used. Take it again."); } b.photos.s = p; }
      const m = await sendOne(b); if (m) { stage(false); return fail(m); }
      wheel = ""; msg = ""; draw();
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
  // a green step opens to show what he entered; tapped again, it closes
  function peekHtml(t, k, v) {
    const info = L.stepInfo(t, k, v.tank); if (!info) return "";
    return `<div class="lg-peek"><dl>${info.rows.map(([l, x]) => `<div><dt>${esc(l)}</dt><dd>${esc(x)}</dd></div>`).join("")}</dl>${(info.photos || (info.photo ? [info.photo] : [])).map((p) => `<img src="${esc(p)}" alt="Photo" />`).join(" ")}${info.voice ? `<audio controls preload="none" src="${esc(info.voice)}"></audio>` : ""}${info.clip ? `<video controls playsinline preload="metadata" src="${esc(info.clip)}"></video>` : ""}${L.day(t[L.AT[k]]) === L.day() ? `<button type="button" class="js-redo" data-step="${k}" data-id="${esc(t.id)}">Made a mistake? Fill it in again</button>` : ""}</div>`;
  }
  // every step is a button: the driver picks the one he needs
  function tripTab(v) {
    const s = v.s, t = s.trip || {}, on = L.STEPS.filter((k) => t[L.AT[k]]), next = L.STEPS.find((k, i) => !t[L.AT[k]] && i > L.STEPS.indexOf(on[on.length - 1]));
    const name = t.pickup || t.goTo || "the pickup", now = { rolling: "Rolling to " + name, pickup: "At " + name, loaded: "Loaded" + (t.cargo ? " with " + t.cargo : "") + ", on the way" }[t.status];
    const left = v.tank && v.tank.left, tk = Number(v.who.truck.tankL) || 0;
    return `<section class="card item"><p class="lg-cap">${s.trip ? "Current trip" : "Next trip"}</p><h2>${s.trip ? esc(now) : "Not started"}</h2>${s.trip ? `<p class="muted">Since ${L.clock(t[L.AT[t.status]])}</p>` : ""}
      <div class="lg-steps">${L.STEPS.map((k, i) => { const d = t[L.AT[k]], open = d && peek === t.id + ":" + k; return `<button type="button" class="${d ? "on" : k === next ? "next" : ""} ${open ? "open" : ""}" ${d ? `data-peek="${esc(t.id)}:${k}" aria-expanded="${!!open}"` : `data-form="${k}"`} ${s.trip ? `data-id="${esc(t.id)}"` : ""}><i>${d ? ICON.done : i + 1}</i><span><b>${k === "rolling" && !d ? "Start rolling" : STEP[k]}</b>${d ? `<small>Submitted ${L.clock(d)}</small>` : ""}</span>${k === next ? `<em>Fill in</em>` : ICON.go}</button>${open ? peekHtml(t, k, v) : ""}`; }).join("")}</div></section>
      <section class="card item lg-fuel"><p class="lg-cap">Fuel, by distance</p><div class="lg-two"><div><small>Left in the tank</small><b>${left !== null && left !== undefined ? "about " + L.litres(left) : "After a full tank"}</b></div><div><small>Used today</small><b>${s.usedL >= 1 ? "about " + L.litres(s.usedL) : "0 L"}</b></div></div>${tk && left !== null && left !== undefined ? `<div class="lg-bar"><i style="width:${Math.max(2, Math.min(100, Math.round((left / tk) * 100)))}%"></i></div>` : ""}</section>
`;
  }
  const rows = (list) => `<section class="card item lg-rows">${list.map(([k, l, d, off]) => `<button type="button" data-form="${k}" ${off ? "disabled" : ""}><i class="${k}">${ICON[k] || ICON.tyres}</i><span><b>${l}</b>${d ? `<small>${d}</small>` : ""}</span>${ICON.go}</button>`).join("")}</section>`;
  const reportTab = (s) => `<p class="lg-cap out">What happened?</p>` + rows([["stop", "Truck stopped", s.open ? "Already marked as stopped" : "", s.open], ["fault", "Mechanical problem", ""], ["fuel", "Fuel bought", ""], ["other", "Anything else", ""]]);
  function todayTab(v) {
    const s = v.s, lastOf = {}; s.events.forEach((e) => { lastOf[e.rec.id] = e; });
    return `<section class="card item"><p class="lg-cap">Today so far</p><div class="lg-two three"><div><small>Trips</small><b>${s.trips}</b></div><div><small>Distance</small><b>${s.km ? L.km(s.km) : "–"}</b></div><div><small>Stopped</small><b>${s.stopMs ? L.span(s.stopMs) : "–"}</b></div></div>
      <div style="margin-top:10px">${s.events.map((e) => line(e, v, lastOf[e.rec.id])).join("") || `<p class="muted">Nothing filled in yet.</p>`}</div></section>
      ${s.events.length ? `<a class="btn btn-whatsapp wide lg-wa" href="https://wa.me/?text=${encodeURIComponent(L.report(v.who.truck.plate, v.who.drv.name, L.day(), s))}" target="_blank" rel="noopener">Send today's report on WhatsApp</a>` : ""}`;
  }
  function line(e, v, lastOf) {
    const x = e.rec, mine = (e.step || lastOf === e) && L.day(e.t) === L.day() && x.kind !== "check" && !(x.kind === "tyre" && x.job === "new");
    return `<div class="dy-line"><time>${L.clock(e.t)}</time><div class="dy-ev ${e.icon}"><b>${esc(e.title)}</b>${e.detail ? `<small>${esc(e.detail)}</small>` : ""}${v.waiting.has(x.id) ? `<small class="lg-wait">Waiting for signal</small>` : ""}${e.photos.length ? `<div class="dy-ph">${e.photos.map((p) => `<img src="${esc(p)}" alt="Photo" />`).join("")}</div>` : ""}${(e.voice || []).map((a) => `<audio controls preload="none" src="${esc(a)}"></audio>`).join("")}${(e.clips || []).map((c) => `<video controls playsinline preload="metadata" src="${esc(c)}"></video>`).join("")}</div><div class="dy-acts">${mine ? `<button type="button" class="js-del" data-id="${esc(x.id)}" data-n="${L.count(x)}" ${e.step ? `data-step="${e.step}" data-was="${esc(x[L.AT[e.step]])}"` : ""} aria-label="Remove this entry">✕</button>` : ""}</div></div>`;
  }
  // the one thing to do next, just above the menu on every tab: start the day, the next trip step, or a new trip / end the day
  function actBar(s) {
    if (s.end) return "";
    const t = s.trip || {}, on = L.STEPS.filter((k) => t[L.AT[k]]), next = s.trip ? L.STEPS.find((k, i) => !t[L.AT[k]] && i > L.STEPS.indexOf(on[on.length - 1])) : "";
    const b = (k, label, cap, cls, id) => `<button type="button" class="${cls || ""}" data-form="${k}" ${id ? `data-id="${esc(id)}"` : ""}><span>${cap ? `<small>${cap}</small>` : ""}<b>${label}</b></span>${ICON.go}</button>`;
    if (!s.start) return `<div class="lg-act">${b("start", "Start day", "", "pulse")}</div>`;
    if (next) return `<div class="lg-act">${b(next, next === "rolling" ? "Start rolling" : STEP[next], "Next · tap when done", "pulse", t.id)}</div>`;
    return `<div class="lg-act">${b("rolling", "New trip", "", "")}${b("end", "End day", "", "end")}</div>`;
  }
  // a page that cannot be drawn from what is saved on the phone must still fetch the office copy
  function draw() { try { paint(); } catch (e) { console.error(e); root.innerHTML = `<h1>Daily log</h1><p class="lg-note wait">Opening your daily log…</p>`; } }
  function paint() {
    if (gone || !box.k) { root.innerHTML = `<h1>Daily log</h1><div class="card item" style="margin-top:14px"><p>${esc(gone || "Open this page from the link the office sent you on WhatsApp.")}</p></div>`; return; }
    if (!box.state) { root.innerHTML = `<h1>Daily log</h1><p class="lg-note wait">No signal yet. Your log opens when the phone is connected.</p>`; return; }
    const st = box.state, v0 = st.truck ? view() : null, s0 = v0 && v0.s;
    const head = `<header class="lg-head"><div><h1>${st.truck ? esc(st.truck.plate) : "Daily log"}</h1><p>${esc(st.drv.name)} · ${L.dayName(L.day())}</p></div>${s0 ? `<span class="dy-state ${s0.state[0]}">${esc(s0.state[1] === "No entry" ? "Not started" : s0.state[1])}</span>` : ""}</header>`;
    if (!st.truck) { root.innerHTML = head + `<div class="card item" style="margin-top:14px"><p>No truck is linked to you. Ask the office.</p></div>`; return; }
    const v = v0, s = v.s, waiting = box.queue.filter((q) => !q.error).length, failed = box.queue.filter((q) => q.error);
    if (form && ((form.k === "start" && s.start) || (form.k === "end" && s.end) || (form.k === "stop" && s.open) || (form.k === "update" && !s.faults.some((x) => x.id === form.id)))) form = null;
    const left = L.POS.filter((p) => !(L.slot(v.db, v.who.truck.id, p) || {}).serial).length;
    const notes = `${msg ? `<p class="lg-note ok" role="status">${esc(msg)}</p>` : ""}${waiting ? `<p class="lg-note wait" role="status">${waiting} waiting for signal. Keep this page open, or open it again when you have signal.</p>` : ""}
      ${failed.map((q) => `<p class="lg-note wait">Not saved: ${esc(q.error)} <button type="button" class="js-drop" data-at="${esc(q.body.at)}">OK</button></p>`).join("")}`;
    const live = `${s.open ? `<div class="lg-live"><div><b>Stopped: ${esc(s.open.reason)}</b><small>Since ${L.clock(s.open.startAt)}, ${L.span(Date.now() - Date.parse(s.open.startAt))}</small></div><button type="button" class="js-move" data-id="${esc(s.open.id)}">Moving again</button></div>` : ""}
      ${s.faults.map((x) => `<div class="lg-live"><div><b>${esc(x.part)}</b><small>${esc(x.status)}, since ${esc(L.dayName(L.day(x.startAt)))} ${L.clock(x.startAt)}</small></div><button type="button" data-form="update" data-id="${esc(x.id)}">Update</button></div>`).join("")}`;
    const act = actBar(s);
    const body = tab === "report" ? reportTab(s) : tab === "tyres" ? rows([["tyre", "Change or fix a tyre", ""]]) + tyresHtml(v) : tab === "today" ? todayTab(v) : tripTab(v);
    root.innerHTML = form ? `${head}${notes}${formHtml(v)}` : `${head}${notes}${live}${body}
      <p class="lg-foot">The office sees what you submit, and where you submitted it.</p>${place === "off" ? `<p class="lg-foot">Location is off for this page. Turn it on in the phone settings, so the km are recorded.</p>` : ""}
      ${act}<nav class="lg-nav" aria-label="Daily log">${TABS.map(([k, l]) => `<button type="button" data-tab="${k}" ${tab === k ? 'aria-current="page"' : ""}>${ICON[k]}<span>${l}</span>${k === "tyres" && left ? `<u aria-label="${left} not recorded">${left}</u>` : k === "report" && (s.open || s.faults.length) ? `<u class="dot"></u>` : ""}</button>`).join("")}</nav>`;
    root.classList.toggle("with-act", !form && !!act);
    root.querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => { tab = b.dataset.tab; msg = ""; wheel = ""; draw(); window.scrollTo(0, 0); }; });
    root.querySelectorAll("[data-form]").forEach((b) => { b.onclick = () => { form = { k: b.dataset.form, id: b.dataset.id }; rec = { voice: "", clip: "" }; msg = ""; here = locate(); draw(); window.scrollTo(0, 0); }; });
    const on = (q, fn) => root.querySelectorAll(q).forEach((b) => { b.onclick = () => fn(b); });
    on(".js-close", () => { if (recording) { try { recording.mr.onstop = null; recording.mr.stop(); recording.stream.getTracks().forEach((t) => t.stop()); } catch (e) {} recording = null; } rec = { voice: "", clip: "" }; form = null; draw(); window.scrollTo(0, 0); });
    on(".js-drop", (b) => { box.queue = box.queue.filter((q) => q.body.at !== b.dataset.at); save(); draw(); });
    on("[data-peek]", (b) => { peek = peek === b.dataset.peek ? "" : b.dataset.peek; msg = ""; draw(); });
    on(".js-redo", (b) => { const t = view().s.trip, k = b.dataset.step; if (!t) return; const was = t[L.AT[k]], more = L.STEPS.filter((x) => t[L.AT[x]]).length > 1; peek = ""; form = { k, id: more ? t.id : undefined }; here = locate(); push({ op: "remove", id: t.id, step: k, was }); });
    on(".js-move", (b) => push({ op: "move", id: b.dataset.id }));
    on(".js-del", (b) => { if (b.textContent !== "Remove?") { b.textContent = "Remove?"; setTimeout(() => { b.textContent = "✕"; }, 4000); return; } push({ op: "remove", id: b.dataset.id, n: Number(b.dataset.n), step: b.dataset.step, was: b.dataset.was }); });
    const ty = root.querySelector(".js-tyre"); if (ty) bindChange(ty.closest("form"), v);
    const f = root.querySelector("form"); if (f && f.matches(".js-tyres")) bindTyres(f); else if (f) { f.onsubmit = (ev) => { ev.preventDefault(); submit(f); }; bindMedia(f); }
  }
  function push(b) { box.queue.push({ body: { ...b, at: new Date().toISOString() } }); save(); msg = ""; draw(); flush(); }
  // the phone's place, if the driver allows it; never holds up a save for long
  function locate() {
    return new Promise((ok) => {
      if (!navigator.geolocation) return ok(null);
      navigator.geolocation.getCurrentPosition((p) => { noPlace = false; ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); }, (e) => { noPlace = e.code === 1; ok(null); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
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
    if (recording) return fail("Tap Stop to finish the recording first.");
    btn.disabled = true; btn.textContent = "Submitting…"; err.hidden = true;
    const b = Object.fromEntries([...new FormData(f)].filter(([, v]) => typeof v === "string"));
    b.at = new Date().toISOString(); b.photos = {};
    if (rec.voice || rec.clip) b.media = { ...(rec.voice ? { voice: rec.voice } : {}), ...(rec.clip ? { clip: rec.clip } : {}) };
    b.cid = newId();
    if (STEP[k]) Object.assign(b, { op: "step", step: k, id: form.id });
    else if (k === "update") Object.assign(b, { op: "update", id: form.id });
    else Object.assign(b, { op: "add", kind: k });
    for (const i of f.querySelectorAll(".js-shot")) if (i.files[0] && (k !== "tyre" || b.job === "new")) { const p = await shrink(i.files[0]); if (!p) return fail("That photo could not be used. Take it again."); b.photos[i.dataset.shot] = p; }
    b.gps = await Promise.race([here || locate(), new Promise((ok) => setTimeout(() => ok(null), 10000))]);
    const m = await sendOne(b); if (m) return fail(m);
    // the button shows what happened before the form closes
    const sent = !box.queue.some((q) => q.body === b);
    btn.textContent = sent ? "✓ Submitted" : "Saved, waiting for signal"; btn.classList.add(sent ? "lg-sent" : "lg-held");
    await new Promise((ok) => setTimeout(ok, 900));
    form = null; rec = { voice: "", clip: "" }; msg = sent ? (b.gps ? "Submitted. The office can see it." : "Submitted, but without the km. Turn on location for this page.") : ""; draw(); window.scrollTo({ top: 0, behavior: "smooth" });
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
  const busyForm = () => { const f = root.querySelector("form"); return !!f && (!!recording || !!rec.voice || !!rec.clip || [...f.elements].some((x) => x === document.activeElement || (x.type === "file" ? x.files.length : x.type === "radio" ? x.checked : /INPUT|TEXTAREA/.test(x.tagName) ? x.value !== x.defaultValue : x.tagName === "SELECT" ? x.selectedIndex > 0 : false))); };
  addEventListener("hashchange", () => { useKey(); gone = ""; form = null; tab = "trip"; wheel = ""; msg = ""; draw(); flush(); });
  addEventListener("online", () => flush());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
  setInterval(() => { if (!document.hidden) flush(); }, 20000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  if (box.state) draw();
  askPlace();
  flush();
})();
