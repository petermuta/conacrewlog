const $ = (s, el = document) => el.querySelector(s);

function ugx(n) {
  return "UGX " + Math.round(n || 0).toLocaleString("en-UG");
}
function tonnes(n) {
  return (n || 0).toLocaleString("en-UG", { maximumFractionDigits: 1 }) + " t";
}
const BADGE_TEXT = { fixed: "Repaired", pass: "OK", ok: "OK", warn: "Needs attention", warning: "Needs attention", fail: "Not OK", idle: "Ready", on_trip: "On a trip", workshop: "In workshop", parked: "Parked", "not paid": "Not paid", seller_paid: "Seller paid" };
function label(s) {
  return String(s || "").replace(/_/g, " ");
}
const CARGO_BASE = ["Plaster Sand", "Lake Sand", "Stone dust", "Coal", "Murram (dirt)", "Bumba", "Rocks", "Sugarcane"];
function cargoOptions() {
  const extra = DATA.cargoTypes || [];
  const all = [...CARGO_BASE];
  extra.forEach((x) => { if (x && !all.includes(x)) all.push(x); });
  return all;
}

const INSPECT = [
  ["Walk around", [["mirrors","Mirrors / glass"],["lights_f","Front lights"],["lights_r","Rear lights / indicators"],["horn","Horn"],["wipers","Wipers"],["body","Body / dump / tailgate"],["plates","Plates"]]],
  ["Engine", [["oil","Engine oil"],["coolant","Coolant"],["belt","Fan belt"],["leaks_e","Leaks under engine"],["battery","Battery"],["air_filter","Air filter"]]],
  ["Cab", [["seatbelt","Seat belt"],["gauges","Gauges"],["pedal","Brake pedal"],["handbrake","Handbrake"],["steer","Steering"],["clutch","Clutch / gears"]]],
  ["Tyres", [["tyre_fl","Front left"],["tyre_fr","Front right"],["tyre_rl","Rear left"],["tyre_rr","Rear right"],["nuts","Wheel nuts"],["spare","Spare"]]],
  ["Air / brakes", [["tanks","Drain air tanks"],["air_leak","Air leaks"],["lines","Brake lines"]]],
  ["Chassis", [["springs","Springs / suspension"],["shaft","Propeller shaft"],["exhaust","Exhaust"],["fuel_tank","Fuel tank / cap"]]],
  ["Dump", [["pto","PTO / pump"],["ram","Hoist ram"],["hoses","Hyd hoses"]]],
  ["Papers", [["licence","Driving licence"],["insurance","Insurance"],["road","Road licence"]]],
];
function inspectForm() {
  return `<div class="inspect-top"><span class="muted js-insp-count">0 of ${INSPECT.reduce((n, [, p]) => n + p.length, 0)} checked</span><span class="insp-btns"><button type="button" class="btn btn-ghost btn-sm js-clear-all" hidden>Clear all</button><button type="button" class="btn btn-ghost btn-sm js-all-ok">Mark all OK</button></span></div>` + INSPECT.map(([g, parts]) => `
    <section class="insp-group">
    <div class="insp-head"><b>${g}</b><span class="insp-n js-group-n">0/${parts.length}</span></div>
    <div class="insp-body">
    ${parts.map(([id, name]) => `
      <div class="inspect-part" data-part="${id}">
        <div class="row">
          <span>${name}</span>
          <span style="display:flex;gap:6px">
            <label class="mark pass"><input type="radio" name="p_${id}" value="pass" hidden />OK</label>
            <label class="mark warn"><input type="radio" name="p_${id}" value="warn" hidden />NEEDS ATTENTION</label>
            <label class="mark fail"><input type="radio" name="p_${id}" value="fail" hidden />NOT OK</label>
          </span>
        </div>
        <input class="field js-shot" type="file" accept="image/*" capture="environment" data-part="${id}" aria-label="Photo of the problem: ${name}" style="display:none;margin-top:8px" />
      </div>`).join("")}
    </div></section>
  `).join("");
}
function cargoSelect(val) {
  const v = val || "";
  const known = cargoOptions();
  const same = known.find((c) => c.toLowerCase() === v.toLowerCase());
  const pick = same || (v ? "Other" : "");
  return `<select class="field js-cargo" name="cargo" required>
    ${known.map((c) => `<option value="${c}" ${pick===c?"selected":""}>${c}</option>`).join("")}
    <option value="Other" ${pick==="Other"?"selected":""}>Other</option>
  </select>
  <input class="field js-cargo-other" name="cargoOther" placeholder="Other cargo" style="margin-top:8px;${pick==="Other"?"":"display:none"}" value="${pick==="Other"?v:""}" />`;
}
function isPaid(j) {
  return !!(j && (j.paid || j.status === "paid"));
}
// ---- where a load came from: a client booking (CR-...), the office or a driver ----
function jobSource(j) {
  const bk = j.bookingId ? (DATA.bookings || []).find((x) => x.id === j.bookingId) : null;
  const ref = j.bookingRef || (bk && bk.ref) || "";
  if (ref) return { kind: "client", ref, text: "Client booking " + ref };
  if (j.source === "driver") return { kind: "driver", text: "Added by driver" + (j.loggedBy ? " · " + j.loggedBy : "") };
  return { kind: "office", text: "Created by office" + (j.loggedBy ? " · " + j.loggedBy : "") };
}
function sourceChip(j) {
  const s = jobSource(j);
  if (s.kind === "client") return `<button type="button" class="src-chip client js-openbk" data-ref="${esc(s.ref)}" title="Open the booking">Client · ${esc(s.ref)}</button>`;
  return `<span class="src-chip ${s.kind}">${s.kind === "driver" ? "Driver" : "Office"}</span>`;
}
// ---- trip steps: one distinct word for each moment ----
const TRIP = [
  ["booked", "Truck assigned", ""],
  ["to_pickup", "Heading to pickup", "Start trip"],
  ["loading", "Loading", "Arrived at pickup"],
  ["en_route", "In transit", "Loaded, leaving"],
  ["delivered", "Delivered", "Delivered"],
];
const TRIP_NAME = Object.fromEntries(TRIP.map(([k, n]) => [k, n]));
const tripIdx = (st) => { const i = TRIP.findIndex(([k]) => k === st); return i >= 0 ? i : ["invoiced", "paid"].includes(st) ? 4 : 0; };
const tripNext = (j) => TRIP[tripIdx(j.status) + 1] || null;
function tripTime(j, k) { const s = (j.steps || {})[k]; return s && s.at ? new Date(s.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""; }
// office: next step button plus a picker to fix a step the driver forgot
function tripControls(j) {
  if (tripIdx(j.status) >= 4) return "";
  const n = tripNext(j);
  return `<div class="trip-ctl">
    <button type="button" class="btn btn-steel btn-sm" data-act="update_job" data-id="${esc(j.id)}" data-status="${n[0]}">${esc(n[1])}</button>
    <select class="field js-tripset" data-id="${esc(j.id)}" aria-label="Set step">${TRIP.map(([k, name], i) => `<option value="${k}" ${k === j.status ? "selected" : ""} ${i < tripIdx(j.status) ? "disabled" : ""}>${name}</option>`).join("")}</select>
  </div>`;
}
function badge(status) {
  const map = {
    idle: "green",
    paid: "green",
    due: "gold",
    pending: "gold",
    ok: "green",
    fail: "red",
    pass: "green",
    warning: "gold",
    warn: "gold",
    invoiced: "blue",
    settled: "green",
    seller_paid: "green",
    on_trip: "blue",
    parked: "",
    en_route: "blue",
    in_transit: "blue",
    booked: "",
    to_pickup: "blue",
    loading: "gold",
    cutting: "gold",
    delivered: "gold",
    workshop: "red",
    weighed: "purple",
    producing: "purple",
    open: "gold",
    seen: "blue",
    doing: "blue",
    done: "green",
    unread: "gold",
    urgent: "red",
  };
  const txt = BADGE_TEXT[status] || (TRIP_NAME[status] && status !== "delivered" ? TRIP_NAME[status] : label(status));
  return `<span class="badge ${map[status] || ""}">${esc(txt.charAt(0).toUpperCase() + txt.slice(1))}</span>`;
}
function landed(b) {
  const costs = (b.buyPriceUgx || 0) + (b.cuttingCostUgx || 0) + (b.loadingCostUgx || 0) + (b.fuelUgx || 0);
  const t = b.millTonnes || 0;
  return { totalCost: costs, perTonne: t ? Math.round(costs / t) : 0 };
}
function fuelOf(km, kpl, price) {
  const litres = kpl > 0 ? km / kpl : 0;
  return { litres: Math.round(litres * 10) / 10, fuelUgx: Math.round(litres * price) };
}

const NAV = {
  admin: [
    ["#home", "Home"],
    ["#trucks", "Fleet"],
    ["#cane", "Cane"],
    ["#passion", "Passion"],
    ["#money", "Money"],
  ],
  driver: [
    ["#drive", "Desk"],
    ["#drive-day", "Today"],
    ["#drive-jobs", "Loads"],
    ["#drive-paid", "Paid loads"],
    ["#drive-pay", "My pay"],
    ["#drive-tasks", "Tasks"],
    ["#drive-report", "Inspect"],
    ["#drive-fuel", "Fuel"],
    ["#drive-money", "Float"],
    ["#drive-docs", "Docs"],
  ],
  cane_manager: [
    ["#cane-cal", "Calendar"],
    ["#cane", "Board"],
    ["#cane-new", "New buy"],
    ["#cane-sell", "Sell"],
    ["#cane-spend", "Float"],
    ["#cane-pay", "Pay"],
  ],
  passion_manager: [
    ["#passion-cal", "Calendar"],
    ["#passion", "Blocks"],
    ["#field", "Work"],
    ["#passion-sell", "Sell"],
    ["#passion-spend", "Float"],
    ["#passion-pay", "Pay"],
  ],
};
const PAGES = {
  fleet: [["#trucks", "Trucks"], ["#trucks-jobs", "Loads"], ["#trucks-work", "Tasks"], ["#trucks-inspect", "Inspections"], ["#trucks-paid", "Paid loads"], ["#trucks-trash", "Trash"], ["#trucks-drivers", "Drivers"], ["#trucks-new", "New load"]],
  cane: [["#cane", "Board"], ["#cane-new", "New buy"], ["#cane-sell", "Sell"], ["#cane-spend", "Float"]],
  passion: [["#passion", "Blocks"], ["#field", "Work"], ["#passion-sell", "Sell"]],
  money: [["#money", "Overview"], ["#money-tx", "Entries"], ["#money-owed", "Owed"], ["#money-adv", "Float"], ["#money-pay", "Pay"], ["#money-profit", "Profit"], ["#money-capital", "Capital"], ["#money-tax", "Tax"]],
};
function setupNav() {}
const ALLOWED = {
  admin: ["home", "today", "trucks", "trucks-daily", "trucks-tyres", "trucks-todo", "trucks-book", "trucks-jobs", "trucks-paid", "trucks-work", "trucks-inspect", "trucks-new", "trucks-trash", "trucks-issues", "trucks-profit", "trucks-loadprofit", "cane-profit", "passion-profit", "trucks-drivers", "truck-id", "cane", "cane-new", "cane-id", "cane-sell", "cane-spend", "passion", "field", "passion-sell", "money", "money-fleet", "money-cane", "money-passion", "money-spend", "money-tx", "money-adv", "money-pay", "money-tax", "money-capital", "money-owed", "money-profit", "team", "trucks-spend", "passion-spend", "trucks-docs", "cane-docs", "passion-docs", "team-live"],
  driver: ["drive", "drive-day", "drive-money", "drive-tasks", "drive-task", "drive-report", "drive-jobs", "drive-paid", "drive-pay", "drive-fuel", "drive-docs"],
  cane_manager: ["cane-cal", "cane", "cane-new", "cane-id", "cane-sell", "cane-spend", "cane-docs", "cane-pay"],
  passion_manager: ["passion-cal", "passion", "field", "passion-sell", "passion-spend", "passion-docs", "passion-pay"],
};

let DATA = null;
const ROLE = { admin: "Admin", driver: "Driver", cane_manager: "Cane manager", passion_manager: "Passion manager" };

async function boot() {
  // signed in: open from this phone's copy at once; the office sync follows and refreshes the page if anything changed
  await Conacrew.init({ background: !!Conacrew.session() });
  try {
    DATA = Conacrew.bootstrap();
  } catch (err) {
    // Signed in but the page could not load: show the problem instead of bouncing back to sign-in forever.
    if (err.status !== 401 && Conacrew.session()) {
      $("#app").innerHTML = `<div class="card item"><h1>Could not open</h1><p>${String(err.message || err)}</p><p><a href="./index.html" onclick="Conacrew.logout()">Back to sign in</a></p></div>`;
      return;
    }
    Conacrew.logout(); // not signed in after all: clear it so the sign-in page shows the form
    location.replace("./index.html");
    return;
  }
  try { sessionStorage.removeItem("conacrew.bounce"); } catch (e) {}
  $("#who").textContent = DATA.viewingAs ? DATA.viewingAs.by + " → " + DATA.me.name : DATA.me.name;
  $("#role").textContent = DATA.viewingAs ? "Look only" : DATA.me.assistant ? "Admin II" : ROLE[DATA.me.role] || DATA.me.role;
  document.body.classList.toggle("is-driver", DATA.me.role === "driver");
  setupNav();
  $("#out").onclick = () => {
    Conacrew.logout();
    location.href = "./index.html";
  };
  $("#refresh").onclick = () => location.reload();
  if (sessionStorage.getItem("land")) sessionStorage.removeItem("land");
  // came from the /daily link (WhatsApp): open the log after signing in
  try { if (localStorage.getItem("conacrew.next") === "daily") { localStorage.removeItem("conacrew.next"); if (DATA.me.role === "driver") location.hash = "drive-day"; if (DATA.me.role === "admin") location.hash = "trucks-daily"; } } catch (e) {}
  try { if (localStorage.getItem("conacrew.next") === "roadmap") { localStorage.removeItem("conacrew.next"); if (DATA.me.role === "admin" && Conacrew.token()) { sessionStorage.setItem("conacrew.fromapp", "1"); location.replace("./roadmap"); return; } } } catch (e) {}
  if (DATA.me.role !== "admin" && !hash().startsWith(defaultHash())) location.hash = defaultHash();
  route();
  if (DATA.me.role === "driver" && !DATA.viewingAs) startLiveWatch(); // never send the admin's location as a truck's
  if (!DATA.viewingAs && (["cane_manager", "passion_manager"].includes(DATA.me.role) || (DATA.me.role === "admin" && DATA.me.assistant) || (DATA.me.role === "driver" && !(DATA.truck && native() && plugin("BackgroundGeolocation"))))) startPersonWatch();
}
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[href^='#']");
  if (!a || !DATA) return;
  const next = a.getAttribute("href").replace("#", "");
  if (location.hash.replace("#", "") === next) route();
});
window.addEventListener("error", (e) => {
  const app = document.getElementById("app");
  if (app && !app.innerHTML.trim()) app.innerHTML = `<div class="card item"><h1>Home</h1><p>${e.message}</p></div>`;
});

function hash() {
  return location.hash.replace(/^#/, "") || defaultHash();
}
function defaultHash() {
  return { admin: "home", driver: "drive", cane_manager: "cane-cal", passion_manager: "passion-cal" }[DATA?.me?.role] || "home";
}
function parseRoute() {
  const h = hash();
  if (h.startsWith("cane/") && h !== "cane-new") return { name: "cane-id", id: h.slice(5) };
  if (h.startsWith("truck/")) return { name: "truck-id", id: h.slice(6) };
  if (h.startsWith("drive-task/")) return { name: "drive-task", id: h.slice(11) };
  if (h.startsWith("field")) return { name: "field", work: h.split("/")[1] || "harvest" };
  return { name: h };
}
function gate(name) {
  return (ALLOWED[DATA.me.role] || []).includes(name);
}

async function act(action, payload) {
  try {
    DATA = Conacrew.act(action, payload || {});
    route();
  } catch (err) {
    notice(err.message || "Could not save");
    throw err;
  }
}

const OLD_PAGES = { reports: "trucks-issues", requests: "money-spend", "cane-ask": "cane-spend", "money-pl": "money", "money-pl-q": "money" };
// pages visited in this session, so Back returns to the one before
function navTrack() {
  const h = location.hash || "#" + defaultHash();
  let st = []; try { st = JSON.parse(sessionStorage.getItem("navStack") || "[]"); } catch (e) {}
  if (st[st.length - 1] !== h) st.push(h);
  sessionStorage.setItem("navStack", JSON.stringify(st.slice(-40)));
}
function goBack() {
  let st = []; try { st = JSON.parse(sessionStorage.getItem("navStack") || "[]"); } catch (e) {}
  st.pop();
  // skip pages that only forward somewhere else, so Back never bounces in place
  const fwd = (x) => { const n = x.replace(/^#/, ""); return !!OLD_PAGES[n] || (DATA && DATA.me.role === "admin" && ["trucks-spend", "cane-spend", "passion-spend", "money-spend", "trucks-work", "trucks-issues", "trucks-profit", "trucks-loadprofit", "cane-profit", "passion-profit", "trucks-paid", "pay"].includes(n)); };
  while (st.length && fwd(st[st.length - 1])) st.pop();
  const prev = st[st.length - 1] || "#" + defaultHash();
  sessionStorage.setItem("navStack", JSON.stringify(st));
  location.hash = prev.replace(/^#/, "");
}
function backBar() {
  const h = (location.hash || "").replace(/^#/, "") || defaultHash();
  if (h === defaultHash()) return ""; // the landing page needs no Back
  return `<button type="button" class="back-btn" id="backBtn" aria-label="Back to the previous page">‹ Back</button>`;
}
function route() {
  navTrack();
  let r = parseRoute();
  if (OLD_PAGES[r.name]) { location.replace("#" + OLD_PAGES[r.name]); return; }
  if ((r.name === "team" || r.name === "team-live") && DATA.me.assistant) { location.hash = "home"; return; }
  if (r.name !== "money-tx") sessionStorage.removeItem("openSpend");
  if (DATA.me.role === "admin") {
    const advOf = { "trucks-spend": "trucking", "cane-spend": "sugarcane", "passion-spend": "passion" }[r.name];
    if (advOf) { sessionStorage.setItem("advBiz", advOf); location.replace("#money-adv"); return; }
    if (DATA.me.role === "admin" && (r.name === "trucks-work" || r.name === "trucks-issues")) { sessionStorage.setItem("todoTab", r.name === "trucks-work" ? "tasks" : "fix"); location.replace("#trucks-todo"); return; }
    if (r.name === "money-spend") { sessionStorage.setItem("openExpense", "1"); location.replace("#money"); return; }
    const prof = { "trucks-profit": ["fleet", "truck"], "trucks-loadprofit": ["fleet", "load"], "cane-profit": ["cane"], "passion-profit": ["passion"] }[r.name];
    if (prof) { sessionStorage.setItem("mprofBiz", prof[0]); if (prof[1]) sessionStorage.setItem("mprofFleet", prof[1]); location.replace("#money-profit"); return; }
    if (r.name === "trucks-paid") { sessionStorage.setItem("owedTab", "paid"); location.replace("#money-owed"); return; }
  }
  if (DATA.me.role === "driver" && !String(r.name).startsWith("drive")) r = { name: "drive" };
  if (DATA.me.role === "cane_manager" && !String(r.name).startsWith("cane")) r = { name: "cane" };
  if (DATA.me.role === "passion_manager" && r.name !== "passion" && r.name !== "field" && !String(r.name).startsWith("passion")) r = { name: "passion" };
  const jump = $("#navJump");
  if (jump) {
    const hit = (NAV[DATA.me.role] || []).find(([href]) => {
      const key = href.slice(1);
      return key === r.name || (key === "cane" && r.name.startsWith("cane")) || (key === "trucks" && r.name.startsWith("truck")) || (key === "passion" && (r.name === "field" || r.name.startsWith("passion"))) || (key === "money" && r.name.startsWith("money")) || (key === "drive" && r.name.startsWith("drive"));
    });
    if (hit) jump.value = hit[0];
  }
  if (!gate(r.name) && r.name !== "pay") {
    $("#app").innerHTML = `${bizBar()}<div class="card item"><h1>No access</h1></div>`;
    return;
  }
  if (r.name === "pay") { location.hash = "money-pay"; return; }
  const view = {
    home: viewCal,
    today: viewHome,
    "cane-cal": viewCal,
    "passion-cal": viewCal,
    trucks: viewTrucks,
    "trucks-jobs": viewTruckJobs,
    "trucks-daily": viewDaily,
    "trucks-tyres": viewTyres,
    "trucks-paid": viewPaidJobs,
    "trucks-work": viewTruckWork,
    "trucks-inspect": viewInspectReport,
    "trucks-new": viewNewJob,
    "trucks-book": viewBookings,
    "trucks-trash": viewJobTrash,
    "trucks-profit": viewTruckProfit,
    "trucks-loadprofit": viewLoadProfit,
    "cane-profit": () => viewBizProfit("sugarcane"),
    "passion-profit": () => viewBizProfit("passion"),
    "trucks-drivers": viewDrivers,
    "truck-id": () => viewTruck(r.id),
    "trucks-issues": viewReports,
    "trucks-todo": viewTodo,
    drive: () => viewDrive("drive"),
    "drive-money": () => viewDrive("drive-money"),
    "drive-tasks": () => viewDrive("drive-tasks"),
    "drive-report": () => viewDrive("drive-report"),
    "drive-day": () => viewDrive("drive-day"),
    "drive-jobs": () => viewDrive("drive-jobs"),
    "drive-paid": () => viewDrive("drive-paid"),
    "drive-pay": () => viewDrive("drive-pay"),
    "drive-task": () => viewDrive("drive-task", r.id),
    "drive-fuel": () => viewDrive("drive-fuel"),
    "drive-docs": () => viewDrive("drive-docs"),
    cane: viewCane,
    "cane-new": viewNewCane,
    "cane-id": () => viewCaneId(r.id),
    "cane-sell": viewCaneSell,
    "cane-spend": viewCaneSpend,
    "cane-pay": viewCanePay,
    passion: viewPassion,
    field: viewField,
    "passion-sell": viewPassionSell,
    "passion-pay": viewPassionPay,
    money: () => { sessionStorage.removeItem("entriesBase"); ["mDir", "mClass", "mGroup", "mWho", "mNew"].forEach((k) => sessionStorage.removeItem(k)); return viewMoneyHome(); },
    "money-tx": viewEntries,
    "money-capital": viewCapital,
    "money-adv": viewAllAdvances,
    "money-tax": viewTax,
    "money-owed": viewOwed,
    "money-profit": viewProfitHub,
    "money-fleet": () => viewMoneyHome("trucking"),
    "money-cane": () => viewMoneyHome("sugarcane"),
    "money-passion": () => viewMoneyHome("passion"),
    "money-spend": viewSpend,
    "money-pay": viewPayAdmin,
    "trucks-spend": viewFleetSpend,
    "trucks-docs": () => viewDocs("trucking"),
    "cane-docs": () => viewDocs("sugarcane"),
    "passion-docs": () => viewDocs("passion"),
    "passion-spend": viewPassionSpend,
    team: viewTeam,
    "team-live": viewTeamLive,
  }[r.name];
  const theme = {
    home: "home",
    today: "home",
    "cane-cal": "cane",
    "passion-cal": "passion",
    trucks: "trucks",
    "trucks-jobs": "trucks",
    "trucks-daily": "trucks",
    "trucks-tyres": "trucks",
    "drive-day": "drive",
    "trucks-paid": "trucks",
    "trucks-work": "trucks",
    "trucks-inspect": "trucks",
    "trucks-new": "trucks",
    "trucks-book": "trucks",
    "trucks-trash": "trucks",
    "trucks-issues": "trucks",
    "trucks-todo": "trucks",
    "trucks-profit": "trucks",
    "trucks-loadprofit": "trucks",
    "cane-profit": "cane",
    "passion-profit": "passion",
    "trucks-drivers": "trucks",
    "trucks-spend": "trucks",
    "trucks-docs": "trucks",
    "cane-docs": "cane",
    "passion-docs": "passion",
    "passion-spend": "passion",
    "truck-id": "trucks",
    reports: "money",
    drive: "drive",
    "drive-money": "drive",
    "drive-task": "drive",
    "drive-tasks": "drive",
    "drive-report": "drive",
    "drive-jobs": "drive",
    "drive-paid": "drive",
    "drive-pay": "drive",
    "drive-fuel": "drive",
    "drive-docs": "drive",
    cane: "cane",
    "cane-new": "cane",
    "cane-id": "cane",
    "cane-sell": "cane",
    "cane-spend": "cane",
    "cane-ask": "cane",
    "cane-pay": "cane",
    requests: "money",
    passion: "passion",
    field: "passion",
    "passion-sell": "passion",
    "passion-pay": "passion",
    money: "money",
    "money-fleet": "money",
    "money-cane": "money",
    "money-passion": "money",
    "money-spend": "money",
    "money-pl": "money",
    "money-pl-q": "money",
    "money-tx": "money",
    "money-adv": "money",
    "money-tax": "money",
    "money-capital": "money",
    "money-owed": "money",
    "money-profit": "money",
    "money-pay": "money",
    team: "home",
    "team-live": "home",
  }[r.name] || "home";
  document.body.dataset.page = theme;
  const app = $("#app");
  let html = "<p>Not found</p>";
  try { html = view ? view() : html; }
  catch (err) { html = `<div class="card item"><h1>Page failed</h1><p>${err.message}</p></div>`; }
  app.classList.remove("slide-up", "slide-down");
  app.innerHTML = viewingBanner() + backBar() + bizBar() + html;
  window.scrollTo(0, 0);
  bind();
  enhanceFields();
  fixPageTitle();
  lockForViewing();
  updateLiveStatus();
  startLiveMap();
  checkArrivals(window.__fromOthers); window.__fromOthers = false;
  if (["home", "drive", "cane", "passion"].includes(parseRoute().name)) { const b = pushBanner(); if (b) { const at = document.querySelector("#app .attn-card-list, #app .notice-bar, #app h1"); if (at && !document.querySelector(".push-card")) at.insertAdjacentHTML(at.tagName === "H1" ? "afterend" : "beforebegin", b); } }
  bindPush();
  bellIcon();
}
function bellIcon() { const b = document.getElementById("bell"); if (b) { b.textContent = soundOn() ? "🔔" : "🔕"; b.title = soundOn() ? "Sound on for new items" : "Sound off"; b.setAttribute("aria-pressed", soundOn() ? "true" : "false"); } }
function toggleSound() {
  try { localStorage.setItem("conacrew.sound", soundOn() ? "off" : "on"); } catch (e) {}
  bellIcon();
  if (soundOn()) { unlockAudio(); ring(); toast("Sound on. You'll hear this when something new comes in."); } else toast("Sound off on this phone.");
}

function bizBar() {
  if (!DATA || DATA.me.role !== "admin") return "";
  const h = location.hash || "#home";
  if (h === "#home" || h === "#") return "";
  const req = { trucking: openRequests("trucking").length, sugarcane: openRequests("sugarcane").length, passion: openRequests("passion").length };
  const dot = (n) => n ? ` <span class="attn-dot"></span>` : "";
  const reqAll = req.trucking + req.sugarcane + req.passion;
  const work = (DATA.fleetTasks || []).filter((t) => t.status === "done").length, iss = issuesWaiting(), pay = payWaiting(), phones = DATA.me.assistant ? 0 : phonesWaiting();
  const biz = h.startsWith("#truck") ? "fleet" : h.startsWith("#cane") ? "cane" : h.startsWith("#passion") || h.startsWith("#field") ? "passion" : h.startsWith("#money") ? "money" : "home";
  const subs = {
    fleet: [["#trucks-daily", "Daily"], ["#trucks-jobs", "Loads", bookingsWaiting().length], ["#trucks", "Trucks", (DATA.inspections || []).filter(inspNeedsAction).length], ["#trucks-todo", "To do", work + iss], ["#trucks-docs", "Docs", docsWaiting("trucking")]],
    cane: [["#cane", "Board"], ["#cane-new", "New buy"], ["#cane-sell", "Sell"], ["#cane-docs", "Docs", docsWaiting("sugarcane")]],
    passion: [["#passion", "Blocks"], ["#field", "Work"], ["#passion-sell", "Sell"], ["#passion-docs", "Docs", docsWaiting("passion")]],
    money: [],
    home: [["#home", "Calendar"], ["#today", "Today list"], ...(DATA.me.assistant ? [] : [["#team", "Team & logins", phones], ["#team-live", "Team live"]])],
  }[biz] || [];
  return `<nav class="admin-nav">
    <div class="biz">
      <a class="${biz === "home" ? "on" : ""}" href="#home">Home${dot(phones)}</a>
      <a class="${biz === "fleet" ? "on" : ""}" href="#trucks-jobs">Fleet${dot(bookingsWaiting().length + work + iss + docsWaiting("trucking"))}</a>
      <a class="${biz === "cane" ? "on" : ""}" href="#cane">Cane${dot(docsWaiting("sugarcane"))}</a>
      <a class="${biz === "passion" ? "on" : ""}" href="#passion">Passion${dot(docsWaiting("passion"))}</a>
      <a class="${biz === "money" ? "on" : ""}" href="#money">Money${dot(pay + reqAll)}</a>
    </div>
    ${subs.length ? (() => { const row = ["fleet", "money", "cane", "passion"].includes(biz), on = row ? tabOn(biz, h, subs) : h;
      return `<div class="sub${row ? " fleet4 n" + subs.length : ""}">${subs.map(([href, label, n, g], i) => `${i && g && g !== subs[i - 1][3] ? `<span class="sub-gap" aria-hidden="true"></span>` : ""}<a class="${on === href ? "on" : ""} ${n ? "attn" : ""}" href="${href}">${label}${n ? ` <span class="attn-n">${n}</span>` : ""}</a>`).join("")}</div>${row ? "" : pagePick(subs, h)}`; })() : ""}
  </nav>`;
}
function advUnconfirmed() { return (DATA.disbursements || []).filter((f) => f.status === "sent").length; }
// Business pages: one line of this month's money, opening Money for that business
function bizMoneyStrip(tag) {
  if (!tag) return "";
  const r = flowRows(tag, "", "month", "").filter(countsInTotals);
  const i = r.filter((c) => c.direction === "in").reduce((s, c) => s + (c.amountUgx || 0), 0), o = r.filter((c) => c.direction === "out").reduce((s, c) => s + (c.amountUgx || 0), 0);
  const held = (DATA.disbursements || []).filter((f) => f.status !== "closed" && f.tag === tag).reduce((s, f) => s + advLeft(f).left, 0);
  const n = openRequests(tag).length;
  return `<a class="biz-money js-bizmoney" data-biz="${tag}" href="#money"><span><i>In this month</i><b class="pos">${ugx(i)}</b></span><span><i>Out this month</i><b class="neg">${ugx(o)}</b></span><span><i>With the team</i><b>${ugx(held)}</b></span><span class="chev">›</span>${n ? `<span class="badge gold bm-req">${n} money request${n > 1 ? "s" : ""}</span>` : ""}</a>`;
}
// Sections shown as a row of tabs: the pages behind each tab light it up
function tabOn(biz, h, subs) {
  if (biz === "fleet") return fleetOn(h);
  const n = h.replace(/^#/, "").split("/")[0];
  if (biz === "money" && ["money-profit", "money-capital", "money-tax", "money-spend"].includes(n)) return "#money";
  if (biz === "cane" && (n === "cane-id" || h.startsWith("#cane/"))) return "#cane";
  const hit = subs.find(([href]) => href === h); return hit ? h : (subs[0] || [""])[0];
}
function fleetOn(h) {
  const n = h.replace(/^#/, "").split("/")[0];
  if (["trucks-jobs", "trucks-book", "trucks-trash", "trucks-new", "trucks-paid", "trucks-bookload"].includes(n)) return "#trucks-jobs";
  if (["trucks-todo", "trucks-work", "trucks-issues"].includes(n)) return "#trucks-todo";
  if (n === "trucks-docs") return "#trucks-docs";
  if (n === "trucks-daily" || n === "trucks-tyres") return "#trucks-daily";
  return "#trucks";
}
// Phones: the pages of a section in one drop-down instead of a row of buttons
function pagePick(items, current) {
  const cur = items.find(([href]) => href === current) || items.find(([href]) => current.startsWith(href + "/")) || null;
  const waiting = items.filter(([href, , n]) => n && href !== (cur && cur[0])).reduce((s, [, , n]) => s + Number(n), 0);
  // group name (4th item) only matters for the admin menu
  return `<div class="page-pick">
    <select class="field js-pagepick" aria-label="Page">
      ${cur ? "" : `<option value="" selected>Choose a page</option>`}
      ${(() => { const opt = ([href, label, n]) => `<option value="${href}" ${cur && cur[0] === href ? "selected" : ""}>${esc(label)}${n ? ` (${n})` : ""}</option>`; if (!items.some((x) => x[3])) return items.map(opt).join(""); const gs = [...new Set(items.map((x) => x[3]))]; return gs.map((g) => `<optgroup label="${esc(g)}">${items.filter((x) => x[3] === g).map(opt).join("")}</optgroup>`).join(""); })()}
    </select>
    ${waiting ? `<span class="pick-attn">${(() => { const w = items.filter(([href, , n]) => n && href !== (cur && cur[0])); return w.length === 1 ? esc(w[0][1]) + " · " + w[0][2] : waiting + " waiting"; })()}</span>` : ""}
  </div>`;
}
function tabMenu(items, on) {
  if (DATA && DATA.me.role === "admin") return "";
  const home = DATA.me.role === "driver" ? "#drive" : DATA.me.role === "cane_manager" ? "#cane-cal" : DATA.me.role === "passion_manager" ? "#passion-cal" : "";
  const homeLink = home ? `<a class="btn btn-ghost" href="${home}">${DATA.me.role === "driver" ? "Home" : "Calendar"}</a>` : "";
  const cur = (items.find(([h]) => on === h.slice(1)) || [])[0] || "#" + on;
  return `<div class="tab-wrap">${homeLink}<div class="page-links">${items.map(([h, l, k, n]) => `<a class="${on === h.slice(1) ? "on" : ""} ${n ? "attn" : ""}" href="${h}">${l}${n ? ` <span class="attn-n">${n}</span>` : ""}</a>`).join("")}</div>${pagePick(items.map(([h, l, k, n]) => [h, l, n]), cur)}</div>`;
}
function fleetTabs(on) {
  const items = [
    ["#trucks", "Trucks", "trucks"],
    ["#trucks-jobs", "Loads", "trucks-jobs"],
    ["#trucks-work", "Tasks", "trucks-work"],
    ["#trucks-inspect", "Inspections", "trucks-inspect"],
    ["#trucks-paid", "Paid loads", "trucks-paid"],
    ["#trucks-trash", "Trash", "trucks-trash"],
    ["#trucks-drivers", "Drivers", "trucks-drivers"],
    ["#trucks-new", "New load", "trucks-new"],
  ];
  return tabMenu(items, on);
}

// drivers still working here (removed drivers stay in the records for their loads and pay)
function liveDrivers() { return (DATA.drivers || []).filter((d) => !d.archived); }
function truckForm(t) {
  const drivers = liveDrivers();
  const v = t || {};
  return `<form data-form="save-truck" class="truck-form">
    ${t ? `<input type="hidden" name="id" value="${esc(t.id)}" />` : ""}
    <div class="grid g2">
      <label class="lbl">Number plate<input class="field" name="plate" required value="${esc(v.plate || "")}" placeholder="UA 000AA" autocapitalize="characters" /></label>
      <label class="lbl">Model<input class="field" name="model" value="${esc(v.model || "Sinotruk HOWO 8×4")}" /></label>
    </div>
    <div class="grid g2" style="margin-top:10px">
      <label class="lbl">Engine<select class="field" name="hp"><option value="420" ${Number(v.hp) >= 400 ? "selected" : ""}>420 hp</option><option value="370" ${t && Number(v.hp) < 400 ? "selected" : ""}>370 hp</option></select></label>
      <label class="lbl">Driver<select class="field" name="assignedDriverId"><option value="">— No driver —</option>${drivers.map((d) => `<option value="${d.id}" ${d.id === v.assignedDriverId ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select></label>
    </div>
    <div class="grid g2" style="margin-top:10px">
      <label class="lbl">Odometer (km)<input class="field" name="odometerKm" inputmode="numeric" value="${v.odometerKm || ""}" /></label>
      <label class="lbl">Next service at (km)<input class="field" name="nextServiceKm" inputmode="numeric" value="${v.nextServiceKm || ""}" /></label>
    </div>
    <div class="grid g2" style="margin-top:10px">
      <label class="lbl">Insurance expires<input class="field" type="date" name="insuranceExpiry" value="${esc(v.insuranceExpiry || "")}" /></label>
      <label class="lbl">Road licence expires<input class="field" type="date" name="roadLicenceExpiry" value="${esc(v.roadLicenceExpiry || "")}" /></label>
    </div>
    <div class="grid g2" style="margin-top:10px">
      <label class="lbl">Km on 1 litre, empty<input class="field" name="kmLEmpty" inputmode="decimal" value="${v.kmLEmpty || 2.5}" /></label>
      <label class="lbl">Km on 1 litre, loaded<input class="field" name="kmLLoaded" inputmode="decimal" value="${v.kmLLoaded || 1.5}" /></label>
    </div>
    <label class="lbl" style="margin-top:10px">Fuel tank size (litres)<input class="field" name="tankL" inputmode="numeric" value="${v.tankL || ""}" placeholder="Written on the tank, or in the truck papers" /></label>
    ${t ? `<label class="lbl" style="margin-top:10px">Status<select class="field" name="status">${[["idle", "Ready"], ["workshop", "In the workshop"], ["parked", "Parked"]].map(([k, l]) => `<option value="${k}" ${v.status === k ? "selected" : ""}>${l}</option>`).join("")}${["on_trip", "loading"].includes(v.status) ? `<option value="" selected>On a trip (set by the load)</option>` : ""}</select></label>` : ""}
    <button class="btn btn-primary wide" style="margin-top:12px">${t ? "Save truck" : "Add truck"}</button>
  </form>`;
}
function viewTrucks() {
  const open = (DATA.fleetTasks || []).filter((t) => !["done", "cancelled", "closed"].includes(t.status));
  const issues = (DATA.issues || []).filter((i) => i.status === "open");
  const today = todayYmd(), soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const when = (d) => !d ? "Not set" : `${fmtDay(d)}${d < today ? ` <span class="badge red">Expired</span>` : d <= soon ? ` <span class="badge gold">Due soon</span>` : ""}`;
  const card = (t) => {
    const d = DATA.drivers.find((x) => x.id === t.assignedDriverId);
    const n = open.filter((x) => x.truckId === t.id).length;
    const left = t.nextServiceKm ? t.nextServiceKm - (t.odometerKm || 0) : null;
    const warn = (t.insuranceExpiry && t.insuranceExpiry <= soon) || (t.roadLicenceExpiry && t.roadLicenceExpiry <= soon) || (left !== null && left <= 1000);
    const fixN = (DATA.issues || []).filter((x) => x.truckId === t.id && !["fixed", "closed"].includes(x.status)).length;
    const todo = [fixN ? fixN + " repair" + (fixN > 1 ? "s" : "") : "", n ? n + " task" + (n > 1 ? "s" : "") : ""].filter(Boolean).join(" · ");
    const head = `<span class="lf-id">${esc(t.plate)}</span><span class="lf-mat">${esc(d ? d.name : "No driver")}</span>${fixN + n ? `<span class="badge gold" title="${esc(todo)}">${fixN + n} to do</span>` : ""}${badge(t.status)}${warn ? ` <span class="badge gold">Check</span>` : ""}`;
    const body = facts([
      ["Model", esc(t.model || "Sinotruk HOWO 8×4")],
      ["Odometer", (t.odometerKm || 0).toLocaleString() + " km"],
      ["Next service", t.nextServiceKm ? t.nextServiceKm.toLocaleString() + " km" + (left !== null ? (left < 0 ? ` <span class="badge red">${Math.abs(left).toLocaleString()} km over</span>` : ` · in ${left.toLocaleString()} km`) : "") : "Not set"],
      ["Insurance", when(t.insuranceExpiry)],
      ["Road licence", when(t.roadLicenceExpiry)],
      todo ? ["To do", `<a href="#trucks-todo">${todo}</a>`] : null,
    ]) + `<div class="truck-live" data-truck="${t.id}"><div class="row keep" style="align-items:center"><b>Live location</b><span class="badge js-live-badge">…</span></div><p class="muted js-live-state">Loading…</p><div class="truck-map"></div></div><a class="btn btn-ghost btn-sm" href="#truck/${t.id}" style="margin-top:10px">Service history</a><details class="settings" style="margin-top:10px"><summary>Edit truck</summary>${truckForm(t)}</details>`;
    return foldCard(head, body);
  };
  return `
    <div class="row"><h1>Fleet</h1></div>
    ${fleetTabs("trucks")}
    <div class="tk-links"><a class="btn btn-ghost btn-sm" href="#trucks-drivers">Drivers</a><a class="btn btn-ghost btn-sm ${(DATA.inspections || []).filter(inspNeedsAction).length ? "attn" : ""}" href="#trucks-inspect">Inspections${(DATA.inspections || []).filter(inspNeedsAction).length ? ` <span class="attn-n">${(DATA.inspections || []).filter(inspNeedsAction).length}</span>` : ""}</a></div>
    <div class="list" style="margin-top:12px">${DATA.trucks.map(card).join("")}</div>
    ${DATA.viewingAs ? "" : `<details class="card team-row" style="margin-top:10px"><summary><div class="avatar">＋</div><div style="flex:1"><b>Add a truck</b></div></summary><div style="margin-top:12px">${truckForm(null)}</div></details>`}
`;
}

// ---- truck profit and fuel check ----
const COST_GROUP = { diesel: "Fuel", fuel: "Fuel", parts: "Repairs & tyres", workshop: "Repairs & tyres", tyres: "Repairs & tyres", service: "Repairs & tyres", papers: "Papers & road fees", road: "Papers & road fees", labour: "Trip costs", trip: "Trip costs", employee_pay: "Driver pay" };
const COST_ORDER = ["Fuel", "Repairs & tyres", "Driver pay", "Trip costs", "Papers & road fees", "Other"];
function fleetReport(from, to) {
  const inP = (d) => { d = String(d || "").slice(0, 10); return d >= from && d <= to; };
  const jobs = DATA.jobs || [], trucks = DATA.trucks || [];
  const jobT = Object.fromEntries(jobs.map((j) => [j.id, j.truckId]));
  const drvT = Object.fromEntries((DATA.drivers || []).map((d) => [d.id, d.assignedTruckId]));
  const blank = (t) => ({ t, income: 0, owed: 0, costs: {}, loads: 0, km: 0, litres: 0, expected: 0, fuelKnown: true });
  const rep = Object.fromEntries(trucks.map((t) => [t.id, blank(t)])); rep._none = blank(null);
  const floatIds = new Set((DATA.disbursements || []).map((f) => f.id));
  const at = (id) => rep[id] || rep._none;
  const countedIn = new Set(flowRows("trucking", "", "all", "").filter((c) => countsInTotals(c) && c.direction === "in").map((c) => c.id));
  const cost = (r, cat, amt) => { const g = COST_GROUP[cat] || "Other"; r.costs[g] = (r.costs[g] || 0) + (Number(amt) || 0); };
  (DATA.cash || []).forEach((c) => {
    if ((c.tag || "") !== "trucking" || !inP(c.date)) return;
    const tid = c.truckId || jobT[c.jobId] || drvT[c.driverId] || "";
    // every money in that the Money page counts (loads, truck hire, refunds…); float money coming back is not income
    if (c.direction === "in") { if (countedIn.has(c.id)) at(tid).income += Number(c.amountUgx) || 0; return; }
    if (["to_driver", "advance_return"].includes(c.category) || floatIds.has(c.refId)) return; // floats count when they're spent
    cost(at(tid), c.category, c.amountUgx);
  });
  (DATA.disbursements || []).filter((f) => (f.tag || "trucking") === "trucking").forEach((f) => (f.usages || []).forEach((u) => {
    if (inP(u.date)) cost(at(f.truckId || drvT[f.toDriverId] || ""), u.category, u.amountUgx);
  }));
  (DATA.fuelLogs || []).forEach((l) => {
    if (!inP(l.date)) return;
    const r = at(l.truckId || drvT[l.driverId] || "");
    r.litres += Number(l.litres) || 0;
    if (l.notFromAdvance) cost(r, "diesel", l.amountUgx); // driver's own money, no cash line yet
  });
  jobs.forEach((j) => {
    const done = isPaid(j) || ["delivered", "invoiced"].includes(j.status);
    if (!done || !inP(deliveredOn(j))) return;
    const r = at(j.truckId); const haul = Number(j.kmHaul || j.km) || 0;
    r.loads += 1; r.km += haul * 2 + (Number(j.kmToPickup) || 0);
    if (r.t) r.expected += loadFuelExpected(j, r.t);
    if (!isPaid(j)) r.owed += Math.max(0, (j.incomeUgx || j.rateUgx || 0) - jobReceived(j));
  });
  Object.values(rep).forEach((r) => { r.costTotal = Object.values(r.costs).reduce((s, x) => s + x, 0); r.profit = r.income - r.costTotal; });
  return rep;
}
function fuelVerdict(r) {
  if (!r.expected || !r.litres) return null;
  const pct = Math.round((r.litres / r.expected) * 100);
  return { pct, tone: pct > 130 ? "red" : pct > 115 ? "gold" : "green", word: pct > 130 ? "High" : pct > 115 ? "Watch" : "OK" };
}
// last 30 days, trucks burning clearly more than their loads need (for Home)
function fuelAlerts() {
  if (!DATA || DATA.me.role !== "admin") return [];
  const to = todayYmd(), from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const quiet = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  return Object.values(fleetReport(from, to)).filter((r) => r.t && r.expected >= 150 && !(r.t.fuelCheckedAt && r.t.fuelCheckedAt >= quiet)).map((r) => ({ r, v: fuelVerdict(r) })).filter((x) => x.v && x.v.pct > 130);
}
function viewTruckProfit() {
  const per = sessionStorage.getItem("profitPer") || "month";
  const [from, to, title] = periodRange(per);
  const rep = fleetReport(from, to);
  const rows = Object.values(rep).filter((r) => r.t);
  const none = rep._none;
  const tot = rows.concat([none]).reduce((s, r) => ({ income: s.income + r.income, cost: s.cost + r.costTotal, owed: s.owed + r.owed, km: s.km + r.km, loads: s.loads + r.loads }), { income: 0, cost: 0, owed: 0, km: 0, loads: 0 });
  const profit = tot.income - tot.cost;
  const money = (n) => `<b class="${n < 0 ? "neg" : "pos"}">${ugx(Math.abs(n))}${n < 0 ? " loss" : ""}</b>`;
  const perKm = (p, km) => km ? `${p < 0 ? "−" : ""}UGX ${Math.round(Math.abs(p) / km).toLocaleString()} / km` : "—";
  const card = (r) => {
    const d = (DATA.drivers || []).find((x) => x.id === r.t.assignedDriverId);
    const v = fuelVerdict(r);
    const head = `<span class="lf-id">${esc(r.t.plate)}</span><span class="lf-mat">${esc(d ? d.name : "No driver")} · ${r.loads} load${r.loads === 1 ? "" : "s"}</span>${money(r.profit)}${v && v.word !== "OK" ? ` <span class="badge ${v.tone}">Fuel ${v.word.toLowerCase()}</span>` : ""}`;
    const body = facts([
      ["Money in", ugx(r.income)],
      r.owed ? ["Clients still owe", ugx(r.owed)] : null,
      ...COST_ORDER.filter((g) => r.costs[g]).map((g) => [g, "− " + ugx(r.costs[g])]),
      [r.profit < 0 ? "Loss" : "Profit", money(r.profit) + (r.income ? ` <span class="muted">· ${Math.abs(Math.round((r.profit / r.income) * 100))}% of income</span>` : "")],
      ["Distance", r.km ? Math.round(r.km).toLocaleString() + " km · " + perKm(r.profit, r.km) : "No loads delivered"],
    ]) + `<div class="fuel-check ${v ? v.tone : ""}">
      <b>Fuel check</b>
      ${v ? `<p>Bought <b>${Math.round(r.litres).toLocaleString()} L</b> · the loads needed about <b>${Math.round(r.expected).toLocaleString()} L</b> · <span class="badge ${v.tone}">${v.pct}% · ${v.word}</span></p>
      ${v.word !== "OK" ? `${v.word === "High" ? (r.t.fuelCheckedAt && r.t.fuelCheckedAt >= new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10) ? `<p class="muted">Checked ${fmtDay(r.t.fuelCheckedAt)}</p>` : `<button type="button" class="btn btn-ghost btn-sm js-fuelok" data-id="${r.t.id}" style="margin-top:8px">I've checked this</button>`) : ""}` : ""}`
      : `<p class="muted">${r.litres ? `Bought ${Math.round(r.litres).toLocaleString()} L · no loads to compare` : r.expected ? "No fuel logged" : "Nothing yet"}</p>`}
    </div>`;
    return foldCard(head, body, v && v.word === "High" && !(r.t.fuelCheckedAt && r.t.fuelCheckedAt >= new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)) ? "flash" : "");
  };
  return `
    <div class="row"><h1>Fleet</h1></div>
    ${fleetTabs("trucks-profit")}
    <div class="seg seg-sm" style="margin-top:14px">${[["month", "This month"], ["lastmonth", "Last month"], ["quarter", "Quarter"], ["year", "Year"], ["all", "All"]].map(([k, l]) => `<button type="button" class="seg-btn ${per === k ? "on" : ""}" data-profitper="${k}">${l}</button>`).join("")}</div>
    <div class="card item profit-total" style="margin-top:12px">
      <div class="profit-head"><span class="eyebrow">Fleet ${profit < 0 ? "loss" : "profit"} · ${esc(title)}</span>${money(profit)}</div>
      <div class="grid ${tot.km ? "g3" : "g2"} profit-grid">
        <div><span class="eyebrow">Money in</span><b>${ugx(tot.income)}</b></div>
        <div><span class="eyebrow">Costs</span><b>${ugx(tot.cost)}</b></div>
        ${tot.km ? `<div><span class="eyebrow">Per km</span><b>${perKm(profit, tot.km)}</b></div>` : ""}
      </div>
      <p class="muted" style="margin:8px 0 0">${tot.loads} load${tot.loads === 1 ? "" : "s"} delivered${tot.km ? " · " + Math.round(tot.km).toLocaleString() + " km" : ""}${tot.owed ? ` · clients still owe ${ugx(tot.owed)}` : ""}</p>
    </div>
    <div class="list" style="margin-top:12px">${rows.map(card).join("")}</div>
    ${none.income || none.costTotal ? `<div class="card item" style="margin-top:10px"><b>Not linked to a truck</b>${facts([["Money in", ugx(none.income)], ...COST_ORDER.filter((g) => none.costs[g]).map((g) => [g, "− " + ugx(none.costs[g])])])}</div>` : ""}
`;
}

// ---- Cane and Passion profit: earned minus spent (floats count when they're spent) ----
function viewBizProfit(tag) {
  const key = "profitPer." + tag, per = sessionStorage.getItem(key) || "month";
  const [from, to, title] = periodRange(per);
  const rows = flowRows(tag, "", per, "").filter(countsInTotals);
  const group = (dir) => { const g = {}; rows.filter((c) => c.direction === dir).forEach((c) => { const k = c._type === "payroll" ? "Pay" : dir === "in" ? (c.category === "load_income" ? "Loads" : c.category ? catLabel(tag, c.category) : tag === "sugarcane" ? "Mill sales" : "Fruit sales") : catLabel(tag, c.category) || "Other"; g[k] = (g[k] || 0) + (Number(c.amountUgx) || 0); }); return Object.entries(g).sort((x, y) => y[1] - x[1]); };
  const ins = group("in"), outs = group("out");
  const tin = ins.reduce((s, [, v]) => s + v, 0), tout = outs.reduce((s, [, v]) => s + v, 0), profit = tin - tout;
  const held = (DATA.disbursements || []).filter((f) => f.tag === tag && f.status !== "closed").reduce((s, f) => s + advLeft(f).left, 0);
  const money = (n) => `<b class="${n < 0 ? "neg" : "pos"}">${ugx(Math.abs(n))}${n < 0 ? " loss" : ""}</b>`;
  let extra = [];
  if (tag === "sugarcane") {
    const sold = (DATA.caneSales || []).filter((s) => s.date >= from && s.date <= to).reduce((s, x) => s + (Number(x.tonnes) || 0), 0);
    const owe = (DATA.caneBuys || []).filter((b) => !b.sellerPaid).reduce((s, b) => s + (b.buyPriceUgx || 0), 0);
    extra = [["Tonnes sold", sold ? sold.toLocaleString() + " t" + (sold && profit ? ` · ${profit < 0 ? "−" : ""}${ugx(Math.round(Math.abs(profit) / sold))} a tonne` : "") : "None"], owe ? ["Still owed to sellers", ugx(owe)] : null];
  } else {
    const kg = (DATA.fruitSales || []).filter((s) => s.date >= from && s.date <= to).reduce((s, x) => s + (Number(x.kg) || 0), 0);
    const owed = (DATA.fruitSales || []).filter((s) => (s.amountUgx || 0) > (s.paidUgx || 0)).reduce((s, x) => s + (x.amountUgx - (x.paidUgx || 0)), 0);
    extra = [["Kg sold", kg ? kg.toLocaleString() + " kg" + (profit ? ` · ${profit < 0 ? "−" : ""}${ugx(Math.round(Math.abs(profit) / kg))} a kg` : "") : "None"], owed ? ["Buyers still owe", ugx(owed)] : null];
  }
  const head = tag === "sugarcane" ? caneTabs("cane-profit") : farmTabs("passion-profit");
  return `<h1>${tag === "sugarcane" ? "Cane" : "Passion"}</h1>${head}
    <div class="seg seg-sm" style="margin-top:14px">${[["month", "This month"], ["lastmonth", "Last month"], ["quarter", "Quarter"], ["year", "Year"], ["all", "All"]].map(([k, l]) => `<button type="button" class="seg-btn ${per === k ? "on" : ""}" data-bizper="${k}" data-key="${key}">${l}</button>`).join("")}</div>
    <div class="card item profit-total" style="margin-top:12px">
      <div class="profit-head"><span class="eyebrow">${profit < 0 ? "Loss" : "Profit"} · ${esc(title)}</span>${money(profit)}</div>
      <div class="grid g3 profit-grid"><div><span class="eyebrow">Earned</span><b>${ugx(tin)}</b></div><div><span class="eyebrow">Spent</span><b>${ugx(tout)}</b></div><div><span class="eyebrow">With the team</span><b>${ugx(held)}</b></div></div>
    </div>
    <div class="card item" style="margin-top:10px">${facts([...ins.map(([k, v]) => [k, ugx(v)]), ...outs.map(([k, v]) => [k, "− " + ugx(v)]), [profit < 0 ? "Loss" : "Profit", money(profit) + (tin ? ` <span class="muted">· ${Math.abs(Math.round((profit / tin) * 100))}% of earnings</span>` : tout && !tin ? ` <span class="muted">· nothing earned yet</span>` : "")], ...extra.filter(Boolean)])}</div>`;
}

function saleCosts(x) { return (x.cuttingCostUgx || 0) + (x.loadingCostUgx || 0) + (x.transportUgx || 0) + (x.fuelUgx || 0); }
function openEditSale(id) {
  const x = (DATA.caneSales || []).find((s) => s.id === id); if (!x) return;
  const f = (name, label, v, extra) => `<label class="lbl">${label}<input class="field" name="${name}" inputmode="${name === "tonnes" ? "decimal" : "numeric"}" value="${v || ""}" ${extra || ""} /></label>`;
  openSheet({ title: "Edit sale", sub: esc(((DATA.mills || []).find((m) => m.id === x.millId) || {}).name || "Mill") + " · " + fmtDay(x.date),
    body: `<div class="grid g2">${f("tonnes", "Tonnes", x.tonnes, "required")}${f("pricePerTonne", "Price per tonne (UGX)", x.pricePerTonne, "required")}</div>
      <div class="grid g2" style="margin-top:10px"><label class="lbl">Sale date<input class="field" type="date" name="date" value="${esc(x.date)}" /></label><label class="lbl">Mill paid by<select class="field" name="method">${methodOptions(x.method || "bank")}</select></label></div>
      <p class="form-step">Costs</p>
      <div class="grid g2">${f("cuttingCostUgx", "Cutting (UGX)", x.cuttingCostUgx)}${f("loadingCostUgx", "Loading (UGX)", x.loadingCostUgx)}${f("transportUgx", "Transport (UGX)", x.transportUgx)}${f("fuelUgx", "Fuel (UGX)", x.fuelUgx)}</div>
      <label class="lbl" style="margin-top:10px">Note<input class="field" name="note" value="${esc(x.note || "")}" /></label>`,
    submit: "Save changes",
    onSubmit: (fd) => act("update_cane_sale", { ...fd, id: x.id }) });
  // cutting follows the tonnes while it is still the standard 12,000 a tonne
  const sh = document.getElementById("sheet"), t = sh && sh.querySelector("[name=tonnes]"), c = sh && sh.querySelector("[name=cuttingCostUgx]");
  if (t && c) { let auto = !x.cuttingCostUgx || Math.round(x.tonnes * CANE_CUT_T) === Number(x.cuttingCostUgx); c.addEventListener("input", () => { auto = false; }); t.addEventListener("input", () => { if (auto) c.value = Math.round((Number(t.value) || 0) * CANE_CUT_T) || ""; }); }
}
// Cane standard rates: mill price and cutting cost per tonne (both can be changed on a sale)
const CANE_PRICE_T = 115000, CANE_CUT_T = 12000;
function viewDrivers() {
  const today = todayYmd();
  const card = (d) => {
    const t = DATA.trucks.find((x) => x.id === d.assignedTruckId);
    const head = `<span class="lf-id">${esc(d.name)}</span><span class="lf-mat">${esc(t ? t.plate : "No truck")}</span>${d.licenceExpiry && d.licenceExpiry < today ? `<span class="badge red">Licence expired</span>` : ""}`;
    const body = `${facts([["Phone", d.phone ? `<a href="tel:${esc(d.phone)}">${esc(d.phone)}</a>` : "—"], ["Licence", esc(d.licenseId || "—") + (d.licenceExpiry ? " · expires " + fmtDay(d.licenceExpiry) : "")], ["Truck", esc(t ? t.plate : "None")]])}
      ${d.licensePhoto ? `<img src="${d.licensePhoto}" alt="Licence" class="lic-img" />` : ""}
      <details class="settings" style="margin-top:10px"><summary>Edit driver</summary>
      <form data-form="save-driver" style="margin-top:10px">
        <input type="hidden" name="id" value="${esc(d.id)}" />
        <div class="grid g2">
          <label class="lbl">Name<input class="field" name="name" required value="${esc(d.name)}" /></label>
          <label class="lbl">Phone<input class="field" name="phone" inputmode="tel" value="${esc(d.phone || "")}" /></label>
        </div>
        <div class="grid g2" style="margin-top:10px">
          <label class="lbl">Driving licence number<input class="field" name="licenseId" value="${esc(d.licenseId || "")}" /></label>
          <label class="lbl">Licence expires<input class="field" type="date" name="licenceExpiry" value="${esc(d.licenceExpiry || "")}" /></label>
        </div>
        <div class="grid g2" style="margin-top:10px">
          <label class="lbl">Truck<select class="field" name="assignedTruckId"><option value="">— No truck —</option>${DATA.trucks.map((x) => `<option value="${x.id}" ${x.id === d.assignedTruckId ? "selected" : ""}>${esc(x.plate)}</option>`).join("")}</select></label>
          <label class="lbl">Licence photo<input class="field" name="licensePhoto" type="file" accept="image/*" capture="environment" /></label>
        </div>
        <button class="btn btn-primary wide" style="margin-top:12px">Save driver</button>
      </form></details>
      ${DATA.me.assistant ? "" : `<button type="button" class="btn btn-ghost btn-sm btn-remove" style="margin-top:12px" data-act="remove_driver" data-id="${esc(d.id)}">Remove ${esc(String(d.name || "").split(" ")[0])} from the team</button>`}`;
    return foldCard(head, body);
  };
  const gone = (DATA.drivers || []).filter((d) => d.archived);
  return `
    <div class="row"><h1>Fleet</h1></div>
    ${fleetTabs("trucks-drivers")}
    <div class="list" style="margin-top:14px">${liveDrivers().map(card).join("") || `<div class="card item muted">No drivers yet.</div>`}</div>
    ${DATA.me.assistant ? "" : `<details class="card team-row add" style="margin-top:12px" ${liveDrivers().length ? "" : "open"}>
      <summary><div class="avatar">＋</div><div style="flex:1"><b>Add a driver</b></div></summary>
      <form data-form="login" style="margin-top:12px">
        <input type="hidden" name="role" value="driver" />
        <div class="grid g2">
          <label class="lbl">Full name<input class="field" name="name" required placeholder="e.g. John Okello" autocomplete="off" /></label>
          <label class="lbl">Sign-in phone<input class="field" name="phone" required inputmode="tel" placeholder="07XX XXX XXX" autocomplete="off" /></label>
          <label class="lbl">6-digit PIN<input class="field" name="pin" required inputmode="numeric" maxlength="6" pattern="\\d{6}" placeholder="6 digits" autocomplete="off" /></label>
          <label class="lbl">Truck<select class="field" name="truckId"><option value="">No truck yet</option>${(DATA.trucks || []).map((t) => `<option value="${esc(t.id)}">${esc(t.plate)}${t.assignedDriverId ? " · has a driver" : ""}</option>`).join("")}</select></label>
        </div>
        <button class="btn btn-primary wide" style="margin-top:12px">Add driver</button>
      </form>
    </details>`}
    ${gone.length ? `<details class="settings" style="margin-top:16px"><summary>Removed drivers · ${gone.length}</summary>${gone.map((d) => `<div class="pay-line"><div><b>${esc(d.name)}</b><div class="muted">Removed ${fmtDay(d.removedAt)} · loads and pay kept</div></div></div>`).join("")}</details>` : ""}`;
}
function foldCard(head, body, cls) {
  return `<div class="card load-fold js-fold ${cls || ""}">
    <button type="button" class="lf-head js-fold-btn" aria-expanded="false">${head}<span class="lf-chev" aria-hidden="true">›</span></button>
    <div class="lf-body" hidden>${body}</div>
  </div>`;
}
function facts(rows) { return `<dl class="bk-facts">${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`; }
function jobCard(j, paidView) {
  const c = DATA.contractors.find((x) => x.id === j.contractorId);
  const t = DATA.trucks.find((x) => x.id === j.truckId);
  const d = DATA.drivers.find((x) => x.id === j.driverId);
  const bk = j.bookingId && (DATA.bookings || []).find((x) => x.id === j.bookingId);
  const due = bk && bk.payment && bk.payment.balance && !bk.payment.balancePaidAt;
  const got = jobReceived(j), price = j.incomeUgx || j.rateUgx || 0;
  const map = j.pickupPin && j.dropPin ? `https://www.google.com/maps/dir/?api=1&origin=${j.pickupPin.lat},${j.pickupPin.lng}&destination=${j.dropPin.lat},${j.dropPin.lng}&travelmode=driving` : "";
  const head = `<span class="lf-id">${esc(j.code || "Load")}</span><span class="lf-mat">${esc(j.cargo || "")}${c ? ` · ${esc(c.name)}` : ""}</span>${paidView ? `<b class="amt">${ugx(j.paidUgx || price)}</b>` : `<span class="badge ${tripTone(j)}">${esc(paidView ? "Paid" : TRIP_NAME[j.status] || label(j.status))}</span>`}`;
  const body = `
    <div class="lf-src">${sourceChip(j)}</div>
    ${facts([
      ["Route", esc((j.origin || "") + " → " + (j.destination || "")) + (map ? ` · <a href="${map}" target="_blank" rel="noopener">Map</a>` : "")],
      j.pickupAt ? ["Pickup", esc(String(j.pickupAt).replace("T", " "))] : null,
      j.dropAt ? ["Drop-off", esc(String(j.dropAt).replace("T", " "))] : null,
      ["Truck", esc((t ? t.plate : "—") + (d ? " · " + d.name : ""))],
      ["Distance", (j.km || 0) + " km" + (j.fuelLitres ? ` · ${j.fuelLitres} L · ${ugx(j.fuelCostUgx || 0)}` : "")],
      j.tonnesDelivered ? ["Tonnes", j.tonnesDelivered + " t"] : null,
      ["Price", ugx(price)],
      DATA.me.role === "admin" && !paidView ? ["Payment", isPaid(j) ? `<span class="badge green">Paid</span>` : got ? `<span class="badge gold">Part paid · ${ugx(got)}</span>` : `<span class="badge red">Not paid</span>`] : null,
      got ? ["Received", ugx(got) + (paidView && j.paidAt ? " · " + fmtDay(j.paidAt) : "") + (j.paidMethod ? " · " + esc(METHOD_LABEL[j.paidMethod] || j.paidMethod) : "")] : null,
      ...(bk ? clientSeenRows(bk) : []),
      !paidView && tripTime(j, j.status) ? ["Trip", esc(TRIP_NAME[j.status] || label(j.status)) + " · " + tripTime(j, j.status) + ((j.steps || {})[j.status] && j.steps[j.status].office ? " · office" : "")] : null,
    ])}
    ${j.scaleTicket || j.invoice ? `<div class="thumbs">${j.scaleTicket ? `<img src="${j.scaleTicket}" alt="Scale ticket" />` : ""}${j.invoice ? `<img src="${j.invoice}" alt="Invoice" />` : ""}</div>` : ""}
    ${paidView ? "" : `<div class="lf-trip">${tripControls(j)}</div>`}
    ${bk && !paidView ? `<div class="bk-actions"><a class="btn btn-whatsapp btn-sm" href="${bookingWhatsApp(bk)}" target="_blank" rel="noopener">WhatsApp client</a>${due ? `<button type="button" class="btn btn-primary btn-sm js-bkpay flash" data-id="${esc(bk.id)}" data-kind="balance">Balance ${ugx(bk.payment.balance)} received</button>` : ""}</div>` : ""}
    ${j.payBasis === "count" ? tripPanel(j, "office") : DATA.me.role === "admin" && !paidView && !isPaid(j) ? `<button type="button" class="btn btn-ghost btn-sm js-pertrip" data-id="${esc(j.id)}" style="margin-top:8px">Change to paid per trip</button>` : ""}
    ${paidView ? "" : `<div class="lf-actions">${isPaid(j) ? "" : `<button type="button" class="btn btn-primary js-paid" data-id="${j.id}">${got ? "Record more payment" : "Client paid"}</button>`}<button type="button" class="btn btn-ghost" data-act="trash_job" data-id="${j.id}">Trash</button></div>`}`;
  return foldCard(head, body, due ? "flash" : "");
}
// ───────────── Load profit (admin + Admin II) ─────────────
// Trip counter: the driver taps +1 per trip; trips he adds later wait for the office to confirm
function tripPanel(j, who) {
  const t = tripsOf(j), rate = Number(j.ratePerTrip) || 0, dRate = Number(j.driverPerTrip) || 0, closed = ["delivered", "invoiced", "paid"].includes(j.status) || isPaid(j);
  const today = todayYmd(), todayN = t.list.filter((x) => x.ok && String(x.at).slice(0, 10) === today).length;
  const paidT = (DATA.payStubs || []).filter((x) => x.kind === "pertrip" && x.jobId === j.id && x.status === "paid").reduce((a, x) => a + (x.trips || 0), 0);
  const waitList = t.list.filter((x) => !x.ok);
  const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `<div class="trip-box">
    <div class="trip-top"><div><span class="eyebrow">Trips${closed ? "" : " · live"}</span><b class="trip-n">${t.ok}</b><small>${todayN !== t.ok ? todayN + " today" : "today"}${t.wait ? ` · <span class="pf-owe">${t.wait} waiting OK</span>` : ""}</small></div>
      <div class="trip-money">${who === "office" ? `<span>Client · ${ugx(rate)}/trip</span><b>${ugx(t.ok * rate)}</b><span>Driver · ${ugx(dRate)}/trip</span><b>${ugx(t.ok * dRate)}</b>` : `<span>My pay · ${ugx(dRate)}/trip</span><b>${ugx((t.ok - paidT) * dRate)}</b><span>${paidT ? paidT + " trips paid" : "waiting to be paid"}</span>`}</div></div>
    ${who === "driver" && !closed ? `<button type="button" class="btn btn-primary trip-plus js-addtrip" data-id="${esc(j.id)}">＋1 trip</button>
      <div class="trip-row"><button type="button" class="btn btn-ghost btn-sm js-undotrip" data-id="${esc(j.id)}">Undo last</button><button type="button" class="btn btn-ghost btn-sm js-misstrip" data-id="${esc(j.id)}">Forgot one?</button><button type="button" class="btn btn-ghost btn-sm js-endtrips" data-id="${esc(j.id)}">End day</button></div>` : ""}
    ${who === "office" && !isPaid(j) ? `<div class="trip-row"><button type="button" class="btn btn-primary btn-sm js-addtrips" data-id="${esc(j.id)}">＋ Add trips</button>${closed ? "" : `<button type="button" class="btn btn-ghost btn-sm js-endtrips" data-id="${esc(j.id)}">Close the day</button>`}</div>` : ""}
    ${waitList.length ? `<div class="trip-wait">${waitList.map((x) => `<div class="owe-line"><div class="owe-l"><b>Added later · ${time(x.at)}</b><span class="muted">${esc(x.by || "")} forgot to tap · ${fmtDay(x.at)}</span></div>${who === "office" ? `<div class="owe-r" style="flex-direction:row"><button type="button" class="btn btn-primary btn-sm js-oktrip" data-id="${esc(j.id)}" data-trip="${esc(x.id)}">Confirm</button><button type="button" class="btn btn-ghost btn-sm btn-remove js-rmtrip" data-id="${esc(j.id)}" data-trip="${esc(x.id)}">Remove</button></div>` : `<span class="badge gold">Waiting OK</span>`}</div>`).join("")}</div>` : ""}
    ${t.ok ? `<details class="settings" style="margin-top:8px"><summary>Trip times · ${t.ok}</summary><div class="trip-times">${t.list.filter((x) => x.ok).map((x, i) => `<span>${i + 1}. ${time(x.at)}${x.late ? "*" : ""}${who === "office" && !closed ? ` <a href="#" class="js-rmtrip" data-id="${esc(j.id)}" data-trip="${esc(x.id)}" aria-label="Remove">✕</a>` : ""}</span>`).join("")}</div></details>` : ""}
    ${j.clientFuel ? `<p class="muted" style="margin:6px 0 0">Client gives the fuel${j.clientFuelUgx ? " · " + ugx(j.clientFuelUgx) : ""}${who === "office" ? ` · <a href="#" class="js-cfuel" data-id="${esc(j.id)}" data-v="${j.clientFuelUgx || ""}">${j.clientFuelUgx ? "Edit" : "Add amount"}</a>` : ""}</p>` : ""}
  </div>`;
}
function tripsOf(j) { const t = j.trips || []; return { all: t.length, ok: t.filter((x) => x.ok).length, wait: t.filter((x) => !x.ok).length, list: t }; }
function loadPrice(j) { if (j.payBasis === "count") return tripsOf(j).ok * (Number(j.ratePerTrip) || 0); return Number(j.incomeUgx || j.rateUgx || 0) || (j.payBasis === "tonne" ? Math.round((Number(j.payPerTonne) || 0) * (Number(j.tonnesDelivered) || 0)) : 0); }
function loadDriverPay(j) {
  if (j.payBasis === "count") { const n = tripsOf(j).ok; return { amt: n * (Number(j.driverPerTrip) || 0), how: n + " trips × " + ugx(j.driverPerTrip || 0) }; }
  if (j.driverPayUgx !== undefined && j.driverPayUgx !== null && j.driverPayUgx !== "") return { amt: Number(j.driverPayUgx) || 0, how: "Set on this load" };
  const d = (DATA.drivers || []).find((x) => x.id === j.driverId);
  if (d) {
    const plan = driverPlan(d); let amt = 0; const how = [];
    if (plan !== "month" && Number(d.tripAllowanceUgx)) { amt += Number(d.tripAllowanceUgx); how.push("per-load allowance"); }
    if (plan !== "trip" && Number(d.monthRateUgx)) {
      amt += Math.round(Number(d.monthRateUgx) / 26); how.push("one day of monthly pay (÷ 26)");
    }
    if (how.length) return { amt, how: "From " + d.name.split(" ")[0] + "'s pay · " + how.join(" + ") };
  }
  return { amt: pricing().driverPerTrip, how: "Estimate · price settings", est: true };
}
function loadFuel(j) {
  if (j.payBasis === "count" && j.clientFuel) return { amt: 0, how: "Client gives the fuel" };
  if (Number(j.fuelCostUgx)) return { amt: Number(j.fuelCostUgx), how: (j.fuelLitres ? j.fuelLitres + " L · " : "") + (j.fuelEdited ? "set on this load" : "worked out from km and truck") };
  const km = Number(j.kmHaul || j.km) || 0; if (!km) return { amt: 0, how: "No distance yet", est: true };
  const t = (DATA.trucks || []).find((x) => x.id === j.truckId);
  const e = estimateTripFuel((Number(j.kmToPickup) || 0) + km, km, t || 370, j.dieselUgxPerLitre || DATA.dieselDefaultUgx || 7200);
  return { amt: e.fuelUgx, how: e.litres + " L · estimate", est: true };
}
function loadProfit(j) {
  const price = loadPrice(j), ours = j.materialBy === "us", material = ours ? Number(j.materialCostUgx) || 0 : 0;
  const fuel = loadFuel(j), driver = loadDriverPay(j);
  const equipment = price - material; // what the truck earned for the haul
  const profit = equipment - fuel.amt - driver.amt;
  return { price, ours, material, equipment, fuel, driver, profit, pct: price ? Math.round((profit / price) * 100) : 0, matPct: ours && material ? Math.round((profit / material) * 100) : null, missing: !price || (ours && !material) };
}
function profitTone(lp) { return lp.missing ? "gold" : lp.profit < 0 ? "red" : lp.pct < 15 ? "gold" : "green"; }
function profitBreakdown(lp) {
  const line = (k, v, sub, cls) => `<div class="pb-line ${cls || ""}"><span>${k}${sub ? `<i>${esc(sub)}</i>` : ""}</span><b>${v}</b></div>`;
  return `<div class="pb">
    ${line("Price to client", ugx(lp.price), lp.price ? "" : "Not set yet")}
    ${lp.ours ? line("Material cost", "−" + ugx(lp.material), lp.material ? "Conacrew bought it" : "Not set yet", "neg") : line("Material", "Client's", "Client paid for the material", "muted-line")}
    ${line("Equipment earned", ugx(lp.equipment), "Price less material", "sub")}
    ${line("Fuel", "−" + ugx(lp.fuel.amt), lp.fuel.how, "neg")}
    ${line("Driver pay", "−" + ugx(lp.driver.amt), lp.driver.how, "neg")}
    <div class="pb-total ${lp.profit < 0 ? "neg" : "pos"}"><span>Load ${lp.profit < 0 ? "loss" : "profit"}</span><b>${lp.profit < 0 ? "−" : ""}${ugx(Math.abs(lp.profit))}</b></div>
    <div class="pb-pct"><span>Margin on price <b>${lp.pct}%</b></span>${lp.matPct !== null ? `<span>Return on material <b>${lp.matPct}%</b></span>` : ""}</div>
  </div>`;
}
function loadCostForm(j, lp) {
  const ours = lp.ours;
  return `<form data-form="load-costs" data-id="${esc(j.id)}" class="lc-form">
    <div class="seg seg-sm js-matby" role="group" aria-label="Material paid by"><button type="button" class="seg-btn ${ours ? "" : "on"}" data-v="client">Client's material</button><button type="button" class="seg-btn ${ours ? "on" : ""}" data-v="us">Conacrew bought it</button></div>
    <input type="hidden" name="materialBy" value="${ours ? "us" : "client"}" />
    <div class="grid g2" style="margin-top:10px">
      <label class="lbl js-matcost" ${ours ? "" : "hidden"}>Material cost (UGX)<input class="field" name="materialCostUgx" inputmode="numeric" value="${lp.material || ""}" placeholder="0" /></label>
      ${j.bookingId ? "" : `<label class="lbl">Price to client (UGX)<input class="field" name="rateUgx" inputmode="numeric" value="${lp.price || ""}" /></label>`}
      <label class="lbl">Fuel (UGX)<input class="field" name="fuelCostUgx" inputmode="numeric" value="${lp.fuel.amt || ""}" /></label>
      <label class="lbl">Driver pay (UGX)<input class="field" name="driverPayUgx" inputmode="numeric" value="${j.driverPayUgx !== undefined ? j.driverPayUgx : ""}" placeholder="${lp.driver.amt}" /></label>
    </div>
    <button class="btn btn-primary wide" style="margin-top:10px">Save</button>
  </form>`;
}
function viewLoadProfit() {
  const per = sessionStorage.getItem("lpPer") || "month", tk = sessionStorage.getItem("lpTruck") || "", st = sessionStorage.getItem("lpSt") || "";
  const [from, to, plabel] = periodRange(per);
  const day = (j) => String(deliveredOn(j) || j.startDate || "").slice(0, 10);
  const jobs = (DATA.jobs || []).filter((j) => !j.trashed && (per === "all" || (day(j) >= from && day(j) <= to)) && (!tk || j.truckId === tk));
  const rows = jobs.map((j) => ({ j, lp: loadProfit(j) })).filter(({ lp }) => !st || (st === "loss" ? lp.profit < 0 : st === "missing" ? lp.missing : true))
    .sort((a, b) => day(b.j).localeCompare(day(a.j)));
  const sum = (k) => rows.reduce((s, r) => s + (typeof r.lp[k] === "object" ? r.lp[k].amt : r.lp[k]), 0);
  const price = sum("price"), profit = sum("profit"), costs = price - profit;
  const missing = jobs.filter((j) => loadProfit(j).missing).length;
  const card = ({ j, lp }) => {
    const c = (DATA.contractors || []).find((x) => x.id === j.contractorId), t = (DATA.trucks || []).find((x) => x.id === j.truckId);
    const head = `<span class="lp-h" data-jid="${esc(j.id)}"><b>${esc(j.code || "Load")} · ${esc(j.cargo || "")}</b><span class="muted">${esc(c ? c.name : "")}${t ? " · " + esc(t.plate) : ""} · ${fmtDay(day(j))}</span><span class="lp-bar"><i class="${lp.profit < 0 ? "neg" : ""}" style="width:${Math.max(3, Math.min(100, Math.abs(lp.pct)))}%"></i></span></span><span class="adv-r"><b class="${lp.profit < 0 ? "neg" : "pos"}">${lp.profit < 0 ? "−" : ""}${ugx(Math.abs(lp.profit))}</b><span class="badge ${profitTone(lp)}">${lp.missing ? "Needs cost" : lp.pct + "%"}</span></span>`;
    return foldCard(head, `${profitBreakdown(lp)}<details class="settings" style="margin-top:10px" ${lp.missing ? "open" : ""}><summary>Edit costs</summary>${loadCostForm(j, lp)}</details>`, "lp-fold" + (lp.missing ? " waiting" : ""));
  };
  return `
    <h1>Fleet · Load profit</h1>
    <div class="flow-filters">
      <select class="field js-lpf" data-k="lpPer" aria-label="Period">${[["week", "This week"], ["month", "This month"], ["lastmonth", "Last month"], ["quarter", "This quarter"], ["year", "This year"], ["all", "All time"]].map(([k, l]) => `<option value="${k}" ${per === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select class="field js-lpf" data-k="lpTruck" aria-label="Truck"><option value="">All trucks</option>${(DATA.trucks || []).map((t) => `<option value="${esc(t.id)}" ${tk === t.id ? "selected" : ""}>${esc(t.plate)}</option>`).join("")}</select>
    </div>
    <div class="grid g4 kpi4" style="margin-top:12px">
      <div class="card kpi"><span class="eyebrow">Loads</span><b>${rows.length}</b></div>
      <div class="card kpi in-kpi"><span class="eyebrow">Charged</span><b>${ugx(price)}</b></div>
      <div class="card kpi out-kpi"><span class="eyebrow">Costs</span><b>${ugx(costs)}</b></div>
      <div class="card kpi gold"><span class="eyebrow">${profit < 0 ? "Loss" : "Profit"} · ${price ? Math.abs(Math.round((profit / price) * 100)) : 0}%</span><b class="${profit < 0 ? "neg" : "pos"}">${profit < 0 ? "−" : ""}${ugx(Math.abs(profit))}</b></div>
    </div>
    ${rows.length ? `<div class="card item lp-split">${[["Material", sum("material")], ["Fuel", sum("fuel")], ["Driver pay", sum("driver")], ["Profit", Math.max(0, profit)]].map(([k, v]) => `<div class="bar-line"><span>${k}</span><span class="bar"><i class="${k === "Profit" ? "pos-bar" : ""}" style="width:${price ? Math.round((v / price) * 100) : 0}%"></i></span><b>${price ? Math.round((v / price) * 100) : 0}%</b></div>`).join("")}<p class="muted" style="margin:6px 0 0">Share of every shilling charged</p></div>` : ""}
    <div class="row keep" style="margin-top:16px;align-items:center"><h2 style="margin:0">Loads</h2>
      <div class="seg seg-sm">${[["", "All"], ["loss", "Losing"], ["missing", "Needs cost" + (missing ? " " + missing : "")]].map(([k, l]) => `<button type="button" class="seg-btn ${st === k ? "on" : ""}" data-lpset="${k}">${l}</button>`).join("")}</div></div>
    <div class="list" style="margin-top:10px">${rows.length ? rows.map(card).join("") : `<div class="card item muted">No loads for ${esc(plabel.toLowerCase())}.</div>`}</div>`;
}
// ───────────── Money › Owed (to collect, to pay, paid) ─────────────
function owedDue() { return (DATA.jobs || []).filter((j) => !j.trashed && !isPaid(j) && ["delivered", "invoiced"].includes(j.status)).length; }
function openBuyerPaid(id) {
  const x = (DATA.fruitSales || []).find((s) => s.id === id); if (!x) return;
  const left = Math.max(0, (x.amountUgx || 0) - (x.paidUgx || 0));
  openSheet({ title: "Buyer paid", sub: esc((x.buyer || "") + " · " + (x.kg || 0) + " kg"), body: payFields(left), submit: "Save payment",
    onSubmit: (fd) => { const amt = Number(String(fd.amountUgx).replace(/[^\d]/g, "")); if (!amt) throw new Error("Enter the amount received"); return act("record_sale_pay", { id: x.id, paidUgx: amt, method: fd.method, reference: fd.reference }); } });
}
function viewOwed() {
  const tab = sessionStorage.getItem("owedTab") || "collect";
  const jobs = (DATA.jobs || []).filter((j) => !j.trashed && !isPaid(j) && loadPrice(j) > 0);
  const due = jobs.filter((j) => ["delivered", "invoiced"].includes(j.status)), coming = jobs.filter((j) => !["delivered", "invoiced"].includes(j.status));
  const fruit = (DATA.fruitSales || []).filter((x) => (x.amountUgx || 0) > (x.paidUgx || 0));
  const sellers = (DATA.caneBuys || []).filter((b) => !b.sellerPaid && b.buyPriceUgx);
  const left = (j) => Math.max(0, loadPrice(j) - jobReceived(j));
  const collect = due.reduce((s, j) => s + left(j), 0) + fruit.reduce((s, x) => s + (x.amountUgx - (x.paidUgx || 0)), 0);
  const toPay = sellers.reduce((s, b) => s + (b.buyPriceUgx || 0), 0);
  const paidJobs = (DATA.jobs || []).filter(isPaid);
  const jobLine = (j, btn) => { const c = (DATA.contractors || []).find((x) => x.id === j.contractorId), got = jobReceived(j); return `<div class="owe-line"><div class="owe-l"><b>${esc(j.code || "Load")} · ${esc(j.cargo || "")}</b><span class="muted">${esc(c ? c.name : "")} · ${esc(TRIP_NAME[j.status] || label(j.status))}${got ? " · " + ugx(got) + " in" : ""}</span></div><div class="owe-r"><b>${ugx(left(j))}</b>${btn ? `<button type="button" class="btn btn-primary btn-sm js-paid" data-id="${esc(j.id)}">Client paid</button>` : ""}</div></div>`; };
  const tabs = [["collect", "To collect", due.length + fruit.length], ["pay", "To pay", sellers.length], ["paid", "Paid", 0]];
  let body = "";
  if (tab === "collect") body = `
    <div class="grid g2" style="margin-top:12px"><div class="card kpi in-kpi"><span class="eyebrow">Due now</span><b>${ugx(collect)}</b></div><div class="card kpi"><span class="eyebrow">Loads on the way</span><b>${ugx(coming.reduce((s, j) => s + left(j), 0))}</b></div></div>
    <h2 style="margin:16px 0 0">Delivered, not paid</h2>
    <div class="card item owe-list">${due.length ? due.map((j) => jobLine(j, true)).join("") : `<p class="muted">Nothing due.</p>`}</div>
    ${fruit.length ? `<h2 style="margin:16px 0 0">Fruit buyers</h2><div class="card item owe-list">${fruit.map((x) => `<div class="owe-line"><div class="owe-l"><b>${esc(x.buyer || "Buyer")}</b><span class="muted">${x.kg || 0} kg · ${fmtDay(x.date)}</span></div><div class="owe-r"><b>${ugx(x.amountUgx - (x.paidUgx || 0))}</b><button type="button" class="btn btn-primary btn-sm js-buyerpaid" data-id="${esc(x.id)}">Buyer paid</button></div></div>`).join("")}</div>` : ""}
    ${coming.length ? `<h2 style="margin:16px 0 0">Loads not delivered yet</h2><div class="card item owe-list">${coming.map((j) => jobLine(j, true)).join("")}</div>` : ""}`;
  else if (tab === "pay") body = `
    <div class="grid g2" style="margin-top:12px"><div class="card kpi out-kpi"><span class="eyebrow">To pay</span><b>${ugx(toPay)}</b></div><a class="card kpi link-kpi" href="#money-pay"><span class="eyebrow">Staff pay</span><b>${payWaiting()} waiting ›</b></a></div>
    <h2 style="margin:16px 0 0">Cane sellers</h2>
    <div class="card item owe-list">${sellers.length ? sellers.map((b) => { const se = (DATA.sellers || []).find((x) => x.id === b.sellerId); return `<div class="owe-line"><div class="owe-l"><b>${esc(se ? se.name : "Seller")}</b><span class="muted">${esc(b.location || "")}${b.date ? " · " + fmtDay(b.date) : ""}</span></div><div class="owe-r"><b>${ugx(b.buyPriceUgx)}</b><button type="button" class="btn btn-primary btn-sm" data-act-sheet="seller" data-id="${esc(b.id)}">Seller paid</button></div></div>`; }).join("") : `<p class="muted">Nothing to pay.</p>`}</div>`;
  else body = `
    <div class="grid g2" style="margin-top:12px"><div class="card kpi"><span class="eyebrow">Paid loads</span><b>${paidJobs.length}</b></div><div class="card kpi steel"><span class="eyebrow">Received</span><b>${ugx(paidJobs.reduce((s, j) => s + (j.paidUgx || j.rateUgx || 0), 0))}</b></div></div>
    <div class="list" style="margin-top:12px">${paidJobs.length ? paidJobs.map((j) => jobCard(j, true)).join("") : `<div class="card item muted">No paid loads yet.</div>`}</div>`;
  return `<h1>Money · Owed</h1>
    <div class="seg seg-sm" style="margin-top:6px">${tabs.map(([k, l, n]) => `<button type="button" class="seg-btn ${tab === k ? "on" : ""}" data-owedtab="${k}">${l}${n ? ` · ${n}` : ""}</button>`).join("")}</div>
    ${body}`;
}
// ───────────── Money › Profit (Fleet by truck / by load, Cane, Passion) ─────────────
function viewProfitHub() {
  const biz = sessionStorage.getItem("mprofBiz") || "fleet", sub = sessionStorage.getItem("mprofFleet") || "truck";
  const inner = biz === "cane" ? viewBizProfit("sugarcane") : biz === "passion" ? viewBizProfit("passion") : sub === "load" ? viewLoadProfit() : viewTruckProfit();
  const body = inner.replace(/^\s*(<div class="row">)?\s*<h1>[\s\S]*?<\/h1>\s*(<\/div>)?/, "");
  return `<h1>Money · Profit</h1>
    <div class="seg seg-sm" style="margin-top:6px">${[["fleet", "truck", "Fleet · trucks"], ["fleet", "load", "Fleet · loads"], ["cane", "", "Cane"], ["passion", "", "Passion"]].map(([k, sb, l]) => `<button type="button" class="seg-btn ${biz === k && (!sb || sub === sb) ? "on" : ""}" data-mprof="${k}" ${sb ? `data-mproffleet="${sb}"` : ""}>${l}</button>`).join("")}</div>
    ${body}`;
}
function tripTone(j) { return { booked: "gold", to_pickup: "blue", loading: "blue", en_route: "blue", delivered: "green", invoiced: "green" }[j.status] || "blue"; }
// top of Loads and Client bookings: switch between them, and add a load
function loadsBar(on) {
  const bk = bookingsWaiting().length;
  return `<div class="ld-bar"><div class="seg seg-sm"><a class="seg-btn ${on === "loads" ? "on" : ""}" href="#trucks-jobs">Loads</a><a class="seg-btn ${on === "book" ? "on" : ""}" href="#trucks-book">Client bookings${bk ? ` <span class="attn-n">${bk}</span>` : ""}</a></div><a class="btn btn-primary ld-new" href="#trucks-new">＋ New load</a></div>`;
}
function viewTruckJobs() {
  const src = sessionStorage.getItem("jobSrc") || "";
  const all = (DATA.jobs || []).filter((j) => !isPaid(j));
  const open = all.filter((j) => !src || jobSource(j).kind === src);
  const cnt = (k) => all.filter((j) => jobSource(j).kind === k).length;
  return `
    <div class="row"><h1>Fleet</h1></div>
    ${fleetTabs("trucks-jobs")}
    ${loadsBar("loads")}
    <div class="seg src-seg" style="margin-top:10px">
      ${[["", "All", all.length], ["client", "Client loads", cnt("client")], ["office", "Office", cnt("office")], ["driver", "Driver", cnt("driver")]].map(([k, t, n]) => `<button type="button" class="seg-btn ${src === k ? "on" : ""}" data-jobsrc="${k}">${t}${n ? ` <span class="count">${n}</span>` : ""}</button>`).join("")}
    </div>
    <div class="list" style="margin-top:12px">${open.length ? open.map((j) => jobCard(j)).join("") : `<div class="card item muted">No open loads.</div>`}</div>
    <p class="ld-foot"><a href="#trucks-trash">Loads in the trash ›</a></p>`;
}

function viewPaidJobs() {
  const paid = (DATA.jobs || []).filter(isPaid);
  const total = paid.reduce((s, j) => s + (j.paidUgx || j.rateUgx || 0), 0);
  return `
    <div class="row"><h1>Fleet</h1></div>
    ${fleetTabs("trucks-paid")}
    <div class="grid g2" style="margin-top:14px"><div class="card kpi"><span class="eyebrow">Paid loads</span><b>${paid.length}</b></div><div class="card kpi steel"><span class="eyebrow">Received</span><b>${ugx(total)}</b></div></div>
    <div class="list" style="margin-top:12px">${paid.length ? paid.map((j) => jobCard(j, true)).join("") : `<div class="card item muted">No paid loads yet.</div>`}</div>`;
}
function viewInspectReport() {
  const list = DATA.inspections || [];
  const waiting = list.filter(inspNeedsAction);
  const tab = sessionStorage.getItem("inspTab") || "act";
  const shown = tab === "act" ? waiting : list;
  const card = (r) => {
    const t = DATA.trucks.find((x) => x.id === r.truckId), d = DATA.drivers.find((x) => x.id === r.driverId);
    const bad = Object.keys(r.items || {}).filter((k) => r.items[k] === "fail" || r.items[k] === "warn").sort((a, b) => (r.items[b] === "fail") - (r.items[a] === "fail"));
    const need = inspNeedsAction(r);
    return `<div class="card item insp-card ${need ? "flash" : ""}">
      <div class="row"><div><b>${fmtDay(r.date)} · ${esc(t?.plate || "")}</b><p class="muted">${esc(d?.name || r.by || "")} · ${(r.odometerKm || 0).toLocaleString()} km</p></div>${need ? `<span class="badge gold">Needs action</span>` : `<span class="badge green">Done</span>`}</div>
      ${bad.length ? bad.map((k) => { const i = issueFor(r, k), fixed = i && i.status === "fixed", closed = i && i.status === "closed";
        return `<div class="insp-bad">
          <div class="row"><div>${partArea(k) ? `<span class="area-tag">${esc(partArea(k))}</span> ` : ""}<b>${esc(partName(k))}</b> · ${badge(r.items[k])}</div>${fixed ? `<span class="badge green">Repaired</span>` : closed ? `<span class="badge">No repair</span>` : i ? `<span class="badge red">In Shop</span>` : `<span class="badge gold">Needs a decision</span>`}</div>
          ${r.photos && r.photos[k] ? `<img src="${r.photos[k]}" alt="" class="insp-shot" />` : ""}
          ${fixed ? repairCost(i) : closed ? "" : i ? `${repairForm(i, "Mark repaired")}<div class="insp-acts"><button type="button" class="btn btn-ghost btn-sm js-norepair" data-id="${esc(i.id)}">No repair needed</button><a class="btn btn-ghost btn-sm" href="#trucks-issues">Open in Shop</a></div>` : `<button type="button" class="btn btn-primary btn-sm js-torepair" data-insp="${esc(r.id)}" data-part="${esc(k)}" data-truck="${esc(r.truckId)}" data-title="${esc(partName(k) + (r.items[k] === "fail" ? " · Not OK" : " · Needs attention"))}" data-sev="${r.items[k] === "fail" ? "urgent" : "normal"}" style="margin-top:8px">Add to Shop</button>`}
        </div>`; }).join("") : `<p class="muted" style="margin-top:8px">All parts OK</p>`}
      ${r.note ? `<p class="muted" style="margin-top:8px">${esc(r.note)}</p>` : ""}${r.voice ? `<audio class="voice-play" controls src="${r.voice}" style="width:100%;margin-top:8px"></audio>` : ""}
      ${!bad.length && need ? `<button type="button" class="btn btn-primary wide js-reviewed" data-id="${esc(r.id)}" style="margin-top:10px">Reviewed</button>` : ""}
    </div>`;
  };
  return `
    <div class="row"><h1>Fleet</h1></div>
    ${fleetTabs("trucks-inspect")}
    <div class="seg seg-sm" style="margin-top:12px"><button type="button" class="seg-btn ${tab === "act" ? "on" : ""}" data-insptab="act">Needs action${waiting.length ? " · " + waiting.length : ""}</button><button type="button" class="seg-btn ${tab === "all" ? "on" : ""}" data-insptab="all">All</button></div>
    <div class="list" style="margin-top:12px">${shown.map(card).join("") || `<div class="card item muted">${tab === "act" ? "Nothing waiting. Every inspection is dealt with." : "No inspections yet."}</div>`}</div>`;
}

// ───────────── Fleet tasks: clear instructions → focused check → photo + voice reply → review ─────────────
const TASK_KINDS = [["inspect", "Inspect / check parts"], ["repair", "Repair"], ["service", "Service"], ["tyres", "Tyres"], ["fuel", "Fuel"], ["wash", "Wash"], ["papers", "Papers / licence"], ["other", "Other"]];
const RESULT = { pass: ["green", "OK"], warn: ["gold", "Needs attention"], fail: ["red", "Not OK"] };
function partArea(id) {
  for (const [g, parts] of INSPECT) for (const [pid] of parts) if (pid === id) return g;
  return "";
}
function partName(id) {
  for (const [, parts] of INSPECT) for (const [pid, n] of parts) if (pid === id) return n;
  return id;
}
function taskTitle(t) {
  if (t.title) return t.title;
  const k = (TASK_KINDS.find(([v]) => v === t.kind) || [, "Task"])[1];
  return t.part ? k + ": " + partName(t.part) : k;
}
function taskParts(t) { return (t.parts && t.parts.length) ? t.parts : t.part ? [t.part] : []; }
function taskStatus(t) {
  if (t.status === "closed") return ["green", "Accepted"];
  if (t.status === "done") return ["blue", "Replied · check it"];
  if (t.status === "seen") return ["gold", "Seen by driver"];
  if (t.sentBack) return ["red", "Sent back"];
  return ["gold", "Sent"];
}
function fmtSec(s) { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }

// ---- voice note recorder (max 3 minutes, small file, plays on iPhone and Android) ----
function voiceBox(label) {
  return `<div class="voice-box js-voice">
    <input type="hidden" name="voice" value="" /><input type="hidden" name="voiceSec" value="0" />
    <p class="lbl" style="margin:0">${label || "🎙 Voice note"}</p>
    <div class="voice-row">
      <button type="button" class="btn btn-rec js-rec">● Record</button>
      <button type="button" class="btn btn-ghost js-stop" disabled>■ Stop</button>
      <span class="voice-time js-time">0:00 / 3:00</span>
    </div>
    <div class="voice-bar"><span class="js-bar"></span></div>
    <audio class="js-play voice-play" controls style="width:100%;margin-top:8px;display:none"></audio>
    <button type="button" class="linkbtn js-redo" style="display:none">Record again</button>
  </div>`;
}
function bindVoice(root) {
  (root || document).querySelectorAll(".js-voice").forEach((box) => {
    if (box.dataset.bound) return; box.dataset.bound = "1";
    const recB = box.querySelector(".js-rec"), stopB = box.querySelector(".js-stop"), time = box.querySelector(".js-time"), bar = box.querySelector(".js-bar");
    const play = box.querySelector(".js-play"), redo = box.querySelector(".js-redo"), out = box.querySelector("[name=voice]"), outSec = box.querySelector("[name=voiceSec]");
    const CAP = 180;
    let rec = null, chunks = [], sec = 0, tick = null;
    const show = () => { time.textContent = fmtSec(sec) + " / 3:00"; bar.style.width = Math.min(100, sec / CAP * 100) + "%"; };
    const pickType = () => { if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return ""; return ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t)) || ""; };
    recB.onclick = async () => {
      if (!navigator.mediaDevices || !window.MediaRecorder) { notice("This phone's browser can't record audio. Add a written note instead."); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const type = pickType();
        chunks = [];
        rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 24000 });
        rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: rec.mimeType || type || "audio/webm" });
          const r = new FileReader();
          r.onload = () => { out.value = r.result; outSec.value = sec; play.src = r.result; play.style.display = "block"; redo.style.display = ""; recB.style.display = "none"; stopB.style.display = "none"; };
          r.readAsDataURL(blob);
        };
        rec.start(1000);
        sec = 0; show();
        recB.disabled = true; stopB.disabled = false; box.classList.add("on"); recB.textContent = "● Recording";
        tick = setInterval(() => { sec += 1; show(); if (sec >= CAP) stopB.click(); }, 1000);
      } catch (e) { notice("Microphone not allowed. Allow the microphone for this site, or add a written note."); }
    };
    stopB.onclick = () => { if (tick) clearInterval(tick); tick = null; if (rec && rec.state !== "inactive") rec.stop(); recB.disabled = false; stopB.disabled = true; box.classList.remove("on"); recB.textContent = "● Record"; };
    redo.onclick = () => { out.value = ""; outSec.value = 0; play.removeAttribute("src"); play.style.display = "none"; redo.style.display = "none"; recB.style.display = ""; stopB.style.display = ""; sec = 0; show(); };
  });
}
function partPicker() {
  // pick an area first, then tick its parts; ticks are kept when switching areas
  return `<label class="lbl" style="margin-top:6px">Area<select class="field" id="partArea">${INSPECT.map(([g], i) => `<option value="${i}">${g}</option>`).join("")}</select></label>
    ${INSPECT.map(([g, parts], i) => `<div class="part-group js-area" data-area="${i}" ${i ? 'style="display:none"' : ""}><div class="part-chips">${parts.map(([id, n]) => `<label class="pchip"><input type="checkbox" name="parts" value="${id}" data-name="${esc(n)}" /> ${n}</label>`).join("")}</div></div>`).join("")}
    <p class="muted js-picked" style="margin-top:8px"></p>`;
}
function replyView(t, reply) {
  const r = reply || t.reply;
  if (!r) return "";
  const parts = taskParts(t);
  return `<div class="reply-box">
    <p class="eyebrow">Driver's reply · ${whenShort(r.at)}${r.odometerKm ? " · " + Number(r.odometerKm).toLocaleString() + " km" : ""}</p>
    ${parts.map((p) => { const res = RESULT[(r.items || {})[p]] || ["blue", "—"]; return `<div class="reply-part"><div><b>${esc((t.partNames || {})[p] || partName(p))}</b> <span class="badge ${res[0]}">${res[1]}</span></div>${(r.photos || {})[p] ? `<img class="reply-photo js-zoom" src="${r.photos[p]}" alt="Photo of ${esc(partName(p))}" />` : `<span class="muted">No photo</span>`}</div>`; }).join("")}
    ${!parts.length && (r.photos || {}).work ? `<img class="reply-photo js-zoom" src="${r.photos.work}" alt="Photo of the work" />` : ""}
    ${r.voice ? `<div style="margin-top:8px"><p class="muted">Voice note · ${fmtSec(r.voiceSec)}</p><audio class="voice-play" controls preload="metadata" src="${r.voice}" style="width:100%"></audio></div>` : ""}
    ${r.note ? `<p style="margin-top:8px">“${esc(r.note)}”</p>` : ""}
    ${t.mediaRemoved || (r && r.mediaRemoved) ? `<p class="muted">Old photos/voice removed to save phone space.</p>` : ""}
  </div>`;
}
// Admin: Fleet › Work
// To do: repairs to fix and tasks with drivers, one page with two tabs
function viewTodo() {
  const fixN = (DATA.issues || []).filter((i) => !["fixed", "closed"].includes(i.status)).length;
  const revN = (DATA.fleetTasks || []).filter((t) => t.status === "done").length;
  const withN = (DATA.fleetTasks || []).filter((t) => t.status === "open" || t.status === "seen").length;
  const tab = sessionStorage.getItem("todoTab") || (fixN || !revN ? "fix" : "tasks");
  const body = (tab === "tasks" ? viewTruckWork() : viewReports()).replace(/^\s*(<div class="row"><h1>Fleet<\/h1><\/div>|<h1>Fleet<\/h1>)\s*/, "");
  return `<h1>Fleet</h1>
    <div class="seg td-tabs" style="margin-top:12px">
      <button type="button" class="seg-btn ${tab === "fix" ? "on" : ""}" data-todotab="fix">Repairs${fixN ? ` <span class="attn-n">${fixN}</span>` : ""}</button>
      <button type="button" class="seg-btn ${tab === "tasks" ? "on" : ""}" data-todotab="tasks">Tasks${revN ? ` <span class="attn-n">${revN}</span>` : withN ? ` <small>· ${withN} out</small>` : ""}</button>
    </div>
    ${body}`;
}
function viewTruckWork() {
  const tasks = DATA.fleetTasks || [];
  const review = tasks.filter((t) => t.status === "done");
  const open = tasks.filter((t) => t.status === "open" || t.status === "seen");
  const closed = tasks.filter((t) => t.status === "closed" || t.status === "cancelled").slice(0, 12);
  const trucks = DATA.trucks || [];
  const dname = (id) => ((DATA.drivers || []).find((d) => d.id === id) || {}).name || "No driver";
  const card = (t, withReview) => {
    const truck = trucks.find((x) => x.id === t.truckId);
    const [tone, st] = taskStatus(t);
    const parts = taskParts(t);
    return `<details class="card task-card ${t.status === "done" ? "flash" : ""}" ${withReview ? "open" : ""}>
      <summary>
        <div style="min-width:0"><b>${esc(taskTitle(t))}</b>${t.priority === "urgent" ? ` <span class="badge red">Urgent</span>` : ""}
          <div class="muted">${esc(truck ? truck.plate : "")} · ${esc(dname(t.driverId))} · sent ${fmtDay(t.createdAt)}${t.dueDate ? " · due " + fmtDay(t.dueDate) : ""}</div></div>
        <span class="badge ${tone}">${st}</span>
      </summary>
      <div class="task-body">
        ${t.instructions || t.note ? `<p class="instr">${esc(t.instructions || t.note)}</p>` : ""}
        ${parts.length ? `<p class="muted">Parts: ${parts.map((p) => esc((t.partNames || {})[p] || partName(p))).join(", ")}</p>` : ""}
        <p class="muted">Reply needs: ${[t.needPhoto ? "photo" : "", t.needVoice ? "voice note" : ""].filter(Boolean).join(" + ") || "nothing required"}</p>
        ${t.sentBack && t.status !== "closed" ? `<p class="muted">Last sent back: “${esc(t.sentBack)}”</p>` : ""}
        ${replyView(t)}
        ${withReview ? `<div class="review-row">
          <button type="button" class="btn btn-primary" data-act="review_fleet_task" data-id="${esc(t.id)}" data-status="accept">✓ Accept</button>
          <details class="settings" style="flex:1"><summary>Send back</summary>
            <form data-form="task-back" data-id="${esc(t.id)}" style="margin-top:8px"><input class="field" name="reason" required placeholder="What still needs doing?" /><button class="btn btn-ghost wide" style="margin-top:8px">Send back to driver</button></form>
          </details>
        </div>` : ""}
        ${(t.history || []).filter((h) => h.what === "sent back").map((h) => `<details class="settings" style="margin-top:8px"><summary>Earlier reply (sent back ${whenShort(h.at)}: ${esc(h.reason)})</summary>${replyView(t, h.reply)}</details>`).join("")}
      </div>
    </details>`;
  };
  return `
    <div class="row"><h1>Fleet</h1></div>
    ${fleetTabs("trucks-work")}
    <details class="card team-row td-new" style="margin-top:12px"><summary><div class="avatar">＋</div><div style="flex:1"><b>New task</b></div></summary>
    <form data-form="fleet-task" style="margin-top:12px">
      <div class="grid g2">
        <label class="lbl">Truck<select class="field" name="truckId" required>${trucks.map((t) => `<option value="${esc(t.id)}">${esc(t.plate)} · ${esc(dname(t.assignedDriverId))}</option>`).join("")}</select></label>
        <label class="lbl">What to do<select class="field" name="kind" id="taskKind">${TASK_KINDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
      </div>
      <div id="taskParts" style="margin-top:12px"><p class="lbl" style="margin:0">Parts to check</p>${partPicker()}</div>
      <label class="lbl" style="margin-top:12px">Instructions for the driver<textarea class="field" name="instructions" rows="3" placeholder="e.g. Check rear brake lines"></textarea></label>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Priority<select class="field" name="priority"><option value="normal">Normal</option><option value="urgent">Urgent</option></select></label>
        <label class="lbl">Due (optional)<input class="field" name="dueDate" type="date" /></label>
      </div>
      <p class="lbl" style="margin:12px 0 4px">Driver must reply with</p>
      <label class="check" style="margin-top:0"><input type="checkbox" name="needPhoto" value="1" checked /> A photo ${"(one for each part)"}</label>
      <label class="check"><input type="checkbox" name="needVoice" value="1" /> A voice note</label>
      <button class="btn btn-primary wide" style="margin-top:12px">Send to driver</button>
    </form></details>
    <h2 style="margin:22px 0 0">Waiting for your check ${review.length ? `<span class="attn-n big">${review.length}</span>` : ""}</h2>
    <div class="list" style="margin-top:10px">${review.length ? review.map((t) => card(t, true)).join("") : `<div class="card item muted">No replies waiting.</div>`}</div>
    <h2 style="margin:22px 0 0">With drivers</h2>
    <div class="list" style="margin-top:10px">${open.length ? open.map((t) => card(t, false)).join("") : `<div class="card item muted">No open tasks.</div>`}</div>
    ${closed.length ? `<details class="settings" style="margin-top:14px"><summary>Accepted tasks (${closed.length})</summary><div class="list" style="margin-top:10px">${closed.map((t) => card(t, false)).join("")}</div></details>` : ""}`;
}
// Driver: Tasks list
function driverTasksView() {
  const myId = DATA.me.driverId;
  const all = (DATA.fleetTasks || []).filter((t) => t.driverId === myId);
  const todo = all.filter((t) => t.status === "open" || t.status === "seen");
  const sent = all.filter((t) => t.status === "done");
  const done = all.filter((t) => t.status === "closed").slice(0, 6);
  const tcard = (t, action) => {
    const parts = taskParts(t);
    return `<div class="card task-card driver ${t.priority === "urgent" ? "urgent" : ""} ${action && t.status === "open" ? "flash" : ""}">
      <div class="row"><div style="min-width:0">
        ${t.priority === "urgent" ? `<span class="badge red">Urgent</span> ` : ""}${t.sentBack && action ? `<span class="badge red">Sent back</span>` : ""}
        <h2 class="task-title">${esc(taskTitle(t))}</h2>
        <p class="muted">${DATA.truck ? esc(DATA.truck.plate) + " · " : ""}from ${esc(t.createdBy || "office")} · ${fmtDay(t.createdAt)}${t.dueDate ? " · <b>due " + fmtDay(t.dueDate) + "</b>" : ""}</p>
      </div></div>
      ${t.sentBack && action ? `<p class="instr back">Office says: ${esc(t.sentBack)}</p>` : ""}
      ${t.instructions || t.note ? `<p class="instr">${esc(t.instructions || t.note)}</p>` : ""}
      ${parts.length ? `<ul class="todo-parts">${parts.map((p) => `<li>${esc((t.partNames || {})[p] || partName(p))}</li>`).join("")}</ul>` : ""}
      <p class="muted">Send back: ${[t.needPhoto ? "📷 photo" + (parts.length > 1 ? "s" : "") : "", t.needVoice ? "🎙 voice note" : ""].filter(Boolean).join(" + ") || "a short note"}</p>
      ${action ? `<a class="btn btn-primary wide" style="margin-top:10px;text-align:center" href="#drive-task/${esc(t.id)}">${parts.length ? "Start check" : "Reply"}</a>` : ""}
      ${!action && t.status === "done" ? `<p class="muted" style="margin-top:8px">Sent ${whenShort(t.reply && t.reply.at)}</p>` : ""}
      ${!action && t.status === "closed" ? `<p class="muted" style="margin-top:8px">✓ Accepted</p>` : ""}
    </div>`;
  };
  return `
    <h1>Tasks</h1>
    <h2 style="margin:12px 0 0">To do ${todo.length ? `<span class="attn-n big">${todo.length}</span>` : ""}</h2>
    <div class="list" style="margin-top:8px">${todo.length ? todo.map((t) => tcard(t, true)).join("") : `<div class="card item muted">Nothing to do right now.</div>`}</div>
    ${sent.length ? `<h2 style="margin:18px 0 0">Sent to the office</h2><div class="list" style="margin-top:8px">${sent.map((t) => tcard(t, false)).join("")}</div>` : ""}
    ${done.length ? `<details class="settings" style="margin-top:14px"><summary>Accepted (${done.length})</summary><div class="list" style="margin-top:8px">${done.map((t) => tcard(t, false)).join("")}</div></details>` : ""}`;
}
// Driver: the focused check for one task
function driverTaskReply(id) {
  const t = (DATA.fleetTasks || []).find((x) => x.id === id && x.driverId === DATA.me.driverId);
  if (!t) return `<h1>Task</h1><div class="card item">This task isn't available. <a href="#drive-tasks">Back to tasks</a></div>`;
  if (t.status === "done" || t.status === "closed") return `<h1>${esc(taskTitle(t))}</h1><div class="card item">Already sent to the office. <a href="#drive-tasks">Back to tasks</a></div>${replyView(t)}`;
  const parts = taskParts(t);
  return `
    <a class="linkbtn" href="#drive-tasks" style="padding:0">← Tasks</a>
    <h1 style="margin-top:6px">${esc(taskTitle(t))}</h1>
    ${t.sentBack ? `<p class="instr back">Office says: ${esc(t.sentBack)}</p>` : ""}
    ${t.instructions || t.note ? `<p class="instr">${esc(t.instructions || t.note)}</p>` : ""}
    <form class="card item" data-form="task-reply" data-id="${esc(t.id)}" data-needphoto="${t.needPhoto ? 1 : 0}" style="margin-top:12px">
      <p class="eyebrow">${DATA.truck ? esc(DATA.truck.plate) : "Truck"} · ${parts.length ? "check " + (parts.length === 1 ? "this part" : "these " + parts.length + " parts") + " only" : "show the work"}</p>
      ${parts.map((p) => `<div class="inspect-part task-part" data-part="${esc(p)}">
        ${partArea(p) ? `<span class="area-tag">${esc(partArea(p))}</span>` : ""}<b class="tp-name">${esc((t.partNames || {})[p] || partName(p))}</b>
        <div class="tp-marks">
          <label class="mark pass"><input type="radio" name="r_${esc(p)}" value="pass" hidden />OK</label>
          <label class="mark warn"><input type="radio" name="r_${esc(p)}" value="warn" hidden />NEEDS ATTENTION</label>
          <label class="mark fail"><input type="radio" name="r_${esc(p)}" value="fail" hidden />NOT OK</label>
        </div>
        <div class="js-if-bad" hidden><label class="lbl" style="margin-top:8px">📷 Photo${t.needPhoto ? "" : " (optional)"}<input class="field js-part-photo" type="file" accept="image/*" capture="environment" data-part="${esc(p)}" /></label>
        <div class="thumbs js-part-prev"></div></div>
      </div>`).join("")}
      ${!parts.length ? `<label class="lbl">📷 Photo of the work${t.needPhoto ? "" : " (optional)"}<input class="field js-part-photo" type="file" accept="image/*" capture="environment" data-part="work" /></label><div class="thumbs js-part-prev"></div>` : ""}
      ${parts.length ? `<label class="lbl" style="margin-top:12px">Odometer (optional)<input class="field" name="odometerKm" inputmode="numeric" value="${DATA.truck ? DATA.truck.odometerKm || "" : ""}" /></label>` : ""}
      <div style="margin-top:12px" class="${parts.length ? "js-voice-if-bad" : ""}" ${parts.length ? "hidden" : ""}>${voiceBox(t.needVoice ? "🎙 Voice note (required)" : "🎙 Voice note")}</div>
      <label class="lbl" style="margin-top:12px">Written note (optional)<input class="field" name="driverNote" placeholder="Optional" /></label>
      <button class="btn btn-primary wide" style="margin-top:14px">Send to office</button>
    </form>`;
}
// photos and the voice note are only asked for when something needs attention or is not OK
function inspCount(form) {
  const el = form && form.querySelector(".js-insp-count"); if (!el) return;
  const all = form.querySelectorAll(".inspect-part").length, done = [...form.querySelectorAll(".inspect-part")].filter((b) => b.querySelector("input[type=radio]:checked")).length;
  el.textContent = done + " of " + all + " checked"; el.classList.toggle("ok-t", done === all);
  const clr = form.querySelector(".js-clear-all"); if (clr) clr.hidden = !done;
  // each area shows its own count, green when done, red when something is not OK
  form.querySelectorAll(".insp-group").forEach((g) => {
    const parts = [...g.querySelectorAll(".inspect-part")], vals = parts.map((b) => (b.querySelector("input[type=radio]:checked") || {}).value).filter(Boolean);
    const n = g.querySelector(".js-group-n"); if (n) n.textContent = vals.length + "/" + parts.length;
    g.classList.toggle("done", vals.length === parts.length);
    g.classList.toggle("has-fail", vals.includes("fail"));
    g.classList.toggle("has-warn", !vals.includes("fail") && vals.includes("warn"));
  });
}
function showVoiceIfBad(form) {
  const v = form && form.querySelector(".js-voice-if-bad");
  if (!v) return;
  v.hidden = ![...form.querySelectorAll("input[type=radio]:checked")].some((i) => i.value !== "pass");
}
function bindTasks() {
  const kind = document.getElementById("taskKind"), parts = document.getElementById("taskParts");
  if (kind && parts) {
    const area = parts.querySelector("#partArea"), picked = parts.querySelector(".js-picked");
    const showPicked = () => { const n = [...parts.querySelectorAll("input[name=parts]:checked")].map((i) => i.dataset.name); picked.innerHTML = n.length ? "Selected: <b>" + n.map(esc).join(", ") + "</b>" : ""; };
    const showArea = () => { parts.querySelectorAll(".js-area").forEach((g) => { g.style.display = g.dataset.area === area.value ? "" : "none"; }); };
    area.onchange = showArea; showArea();
    parts.querySelectorAll("input[name=parts]").forEach((i) => { i.onchange = showPicked; });
    const sync = () => { parts.style.display = ["inspect", "repair", "service", "tyres"].includes(kind.value) ? "" : "none"; if (parts.style.display === "none") { parts.querySelectorAll("input").forEach((i) => { i.checked = false; }); showPicked(); } if (kind.value === "tyres") { area.value = String(INSPECT.findIndex(([g]) => g === "Tyres")); showArea(); } };
    kind.onchange = sync; sync();
  }
  document.querySelectorAll("form[data-form=task-reply] .mark").forEach((lab) => {
    lab.onclick = (e) => {
      e.preventDefault();
      const box = lab.closest(".task-part"), again = lab.classList.contains("on");
      box.querySelectorAll(".mark").forEach((c) => { c.classList.remove("on"); c.querySelector("input").checked = false; });
      if (!again) { lab.classList.add("on"); lab.querySelector("input").checked = true; }
      const bad = !again && lab.querySelector("input").value !== "pass";
      const extra = box.querySelector(".js-if-bad"); if (extra) extra.hidden = !bad;
      showVoiceIfBad(lab.closest("form"));
    };
  });
  document.querySelectorAll(".js-part-photo").forEach((inp) => {
    inp.onchange = async () => {
      const prev = (inp.closest(".task-part") || inp.closest("form")).querySelector(".js-part-prev");
      if (!inp.files[0] || !prev) return;
      const src = await compressPhoto(inp.files[0]);
      inp.dataset.src = src || "";
      prev.innerHTML = src ? `<img src="${src}" alt="" />` : "";
    };
  });
  document.querySelectorAll(".js-zoom").forEach((img) => { img.onclick = () => img.classList.toggle("big"); });
  bindVoice(document);
  // opening a task tells the office the driver has seen it
  const rf = document.querySelector("form[data-form=task-reply]");
  if (rf && !DATA.viewingAs) {
    const t = (DATA.fleetTasks || []).find((x) => x.id === rf.dataset.id);
    if (t && t.status === "open") { try { DATA = Conacrew.act("ack_fleet_task", { id: t.id }); } catch (e) {} }
  }
}

function viewTruck(id) {
  const t = DATA.trucks.find((x) => x.id === id);
  if (!t) return "<p>Not found.</p>";
  const d = DATA.drivers.find((x) => x.id === t.assignedDriverId);
  const tasks = (DATA.fleetTasks || []).filter((x) => x.truckId === t.id && !["done","cancelled"].includes(x.status));
  const issues = (DATA.issues || []).filter((x) => x.truckId === t.id);
  const services = (DATA.services || []).filter((x) => x.truckId === t.id).slice(0, 5);
  return `
    ${fleetTabs("trucks")}
    <div class="row" style="margin-top:8px"><h1>${t.plate}</h1>${badge(t.status)}</div>
    <p class="muted">${t.model} · ${(d && d.name) || "—"} · ${t.odometerKm.toLocaleString()} km</p>
    <div class="grid g2" style="margin-top:14px">
      <form class="card item" data-form="fleet-task">
        <input type="hidden" name="truckId" value="${t.id}" />
        <input type="hidden" name="driverId" value="${t.assignedDriverId || ""}" />
        <div class="grid g2">
          <select class="field" name="kind" required>
              <option value="inspect">Inspect the truck</option>
            <option value="service">Service</option>
            <option value="repair">Repair</option>
            <option value="tyres">Check tyres</option>
            <option value="fuel">Fuel</option>
            <option value="wash">Wash</option>
            <option value="papers">Papers / licence</option>
            <option value="other">Other</option>
          </select>
          <select class="field" name="priority"><option value="normal">Normal</option><option value="urgent">Urgent</option></select>
        </div>
        <input class="field" name="title" required placeholder="Task" style="margin-top:8px" />
        <button class="btn btn-primary wide" style="margin-top:8px">Send</button>
      </form>
      <form class="card item" data-form="service">
        <input type="hidden" name="truckId" value="${t.id}" />
        <div class="grid g2">
          <input class="field" name="odometerKm" value="${t.odometerKm}" />
          <input class="field" name="costUgx" placeholder="UGX" />
        </div>
        <input class="field" name="garage" placeholder="Garage" style="margin-top:8px" />
        <button class="btn btn-steel wide" style="margin-top:8px">Save service</button>
      </form>
    </div>
    <div class="card" style="margin-top:14px;overflow:auto">
      <table>
        <thead><tr><th>Open work</th><th></th></tr></thead>
        <tbody>
          ${tasks.map((x) => `<tr><td>${x.title}</td><td>${badge(x.status)}</td></tr>`).join("") || `<tr><td class="muted" colspan="2">None</td></tr>`}
        </tbody>
      </table>
    </div>`;
}

function viewJobTrash() {
  const trash = DATA.jobsTrash || [];
  const bks = (DATA.bookings || []).filter((b) => b.trashed);
  const row = (title, sub, when, btns) => `<div class="card trash-row"><div style="min-width:0"><b>${title}</b><div class="muted">${sub}</div><div class="muted">Removed ${when}</div></div><div class="trash-btns">${btns}</div></div>`;
  return `
    <div class="row"><h1>Fleet</h1></div>
    ${fleetTabs("trucks-trash")}
    <h2 style="margin:14px 0 0">Loads</h2>
    <div class="list" style="margin-top:8px">${trash.length ? trash.map((j) => row(esc((j.code || "") + " · " + (j.cargo || "")), esc((j.origin || "") + " → " + (j.destination || "")), esc((j.deletedAt || "") + (j.deletedBy ? " by " + j.deletedBy : "")), `<button class="btn btn-ghost btn-sm" data-act="restore_job" data-id="${j.id}">Restore</button><button class="btn btn-danger btn-sm" data-act="purge_job" data-id="${j.id}">Delete</button>`)).join("") : `<div class="card item muted">No loads in the trash.</div>`}</div>
    ${bks.length ? `<h2 style="margin:18px 0 0">Closed bookings</h2>
    <div class="list" style="margin-top:8px">${bks.map((b) => row(esc(b.ref + " · " + (b.cargo || "")), esc(((b.client || {}).company || (b.client || {}).name || "") + " · " + (BK_STATUS[b.status] ? BK_STATUS[b.status][1] : b.status)), esc((b.trashed.at || "") + (b.trashed.by ? " by " + b.trashed.by : "")), `<button class="btn btn-ghost btn-sm" data-act="restore_booking" data-id="${esc(b.id)}">Restore</button><button class="btn btn-danger btn-sm" data-act="purge_booking" data-id="${esc(b.id)}">Delete</button>`)).join("")}</div>` : ""}`;
}

// A load from a client booking: everything the client gave stays as it is; the office picks driver, truck and fuel
function viewLoadFromBooking(bk) {
  const c = bk.client || {};
  const price = bk.payment && bk.payment.total ? bk.payment.total : bk.quote ? bk.quote.amountUgx : 0;
  const p = bk.payment || {};
  const paid = p.status === "received" ? p.due : 0;
  const trips = Math.max(1, Number(bk.trips) || 1);
  const diesel = DATA.dieselDefaultUgx || 7200;
  const t0 = (DATA.trucks || [])[0];
  const est = estimateTripFuel(bk.km || 0, bk.km || 0, t0 || 370, diesel); // loaded there, empty back; refreshed for the truck picked
  const litres = Math.round(est.litres * trips * 10) / 10, fuel = Math.round(est.fuelUgx * trips);
  const at = bk.date ? bk.date + "T" + ({ Morning: "08:00", Afternoon: "13:00", Evening: "17:00" }[bk.time] || "08:00") : "";
  const free = (DATA.trucks || []).map((t) => { const d = (DATA.drivers || []).find((x) => x.id === t.assignedDriverId); return { t, d }; });
  const gmap = `https://www.google.com/maps/dir/?api=1&origin=${bk.pickup.lat},${bk.pickup.lng}&destination=${bk.drop.lat},${bk.drop.lng}&travelmode=driving`;
  return `
    <h1>New load</h1>
    ${fleetTabs("trucks-new")}
    <form class="card item" data-form="job" style="margin-top:16px;max-width:560px">
      <input type="hidden" name="bookingId" value="${esc(bk.id)}" />
      <div class="row keep" style="align-items:center"><div><b>Booking ${esc(bk.ref)}</b></div><button type="button" class="btn btn-ghost btn-sm" id="dropBooking">Cancel</button></div>
      <dl class="bk-facts">
        <dt>Client</dt><dd>${esc(c.company || c.name)}${c.company ? `<div class="muted">${esc(c.name)}</div>` : ""}<div class="muted">${esc(c.phone)}</div></dd>
        <dt>Load</dt><dd>${esc(bk.cargo)}${trips > 1 ? ", " + trips + " trips" : ""}${bk.tonnes ? ", " + bk.tonnes + " t per trip" : ""}</dd>
        <dt>When</dt><dd>${fmtDay(bk.date)}${bk.time ? ", " + esc(bk.time.toLowerCase()) : ""}</dd>
        <dt>From</dt><dd>${esc(bk.pickup.name || "Pinned pickup")}</dd>
        <dt>To</dt><dd>${esc(bk.drop.name || "Pinned drop-off")} · <a href="${gmap}" target="_blank" rel="noopener">route</a></dd>
        <dt>Distance</dt><dd>${bk.km || 0} km</dd>
        ${bk.notes ? `<dt>Notes</dt><dd>${esc(bk.notes)}</dd>` : ""}
        <dt>Price</dt><dd><b>${ugx(price)}</b>${p.plan === "full" ? " (5% off for paying in full)" : ""}</dd>
        <dt>Paid</dt><dd>${paid ? ugx(paid) : "Nothing yet"}${p.balance ? ` · ${ugx(p.balance)} due on delivery` : ""}</dd>
      </dl>
      <div class="grid g2" style="margin-top:14px">
        <label class="lbl">Truck<select class="field js-bk-truck" name="truckId">${free.map(({ t, d }) => `<option value="${t.id}" data-driver="${d ? d.id : ""}" data-hp="${t.hp || 370}">${esc(t.plate)}${d ? " · " + esc(d.name) : ""}</option>`).join("")}</select></label>
        <label class="lbl">Driver<select class="field js-bk-driver" name="driverId">${liveDrivers().map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join("")}</select></label>
      </div>
      <label class="lbl" style="margin-top:10px">Pickup time<input class="field" type="datetime-local" name="pickupAt" value="${at}" /></label>
      <p class="eyebrow" style="margin-top:14px">Fuel</p>
      <div class="grid g3">
        <label class="lbl">Diesel UGX / litre<input class="field js-bk-diesel" name="dieselUgxPerLitre" inputmode="numeric" value="${diesel}" /></label>
        <label class="lbl">Litres<input class="field js-bk-litres" name="fuelLitres" inputmode="decimal" value="${litres}" data-km="${bk.km || 0}" data-trips="${trips}" /></label>
        <label class="lbl">Fuel cost (UGX)<input class="field js-bk-fuel" name="fuelCostUgx" inputmode="numeric" value="${fuel}" /></label>
      </div>
      <p class="muted js-bk-fuelnote" style="margin-top:6px">${bk.km || 0} km there and back${trips > 1 ? " × " + trips + " trips" : ""}</p>
      <button class="btn btn-steel wide" style="margin-top:14px">Create load</button>
    </form>`;
}
function bindLoadFromBooking() {
  const f = document.querySelector("form[data-form=job] [name=bookingId]");
  if (!f) return;
  const form = f.form;
  const truck = form.querySelector(".js-bk-truck"), driver = form.querySelector(".js-bk-driver");
  const pickDriver = () => { const o = truck.selectedOptions[0]; if (o && o.dataset.driver) driver.value = o.dataset.driver; };
  const dz = form.querySelector(".js-bk-diesel"), lt = form.querySelector(".js-bk-litres"), fc = form.querySelector(".js-bk-fuel");
  const cost = () => { fc.value = Math.round((Number(lt.value) || 0) * (Number(dz.value) || 0)); };
  // litres follow the truck picked (420 hp and 370 hp burn differently) until someone types their own
  const refuel = () => { if (lt.dataset.typed) return; const o = truck.selectedOptions[0], km = Number(lt.dataset.km) || 0, trips = Number(lt.dataset.trips) || 1; const tk = (DATA.trucks || []).find((x) => x.id === truck.value); const e = estimateTripFuel(km, km, tk || Number(o && o.dataset.hp) || 370, Number(dz.value) || 0); lt.value = Math.round(e.litres * trips * 10) / 10; cost(); };
  truck.onchange = () => { pickDriver(); refuel(); }; pickDriver(); refuel();
  dz.oninput = cost; lt.oninput = () => { lt.dataset.typed = "1"; cost(); };
}
function viewNewJob() {
  const bk = (DATA.bookings || []).find((x) => x.id === sessionStorage.getItem("jobFromBooking") && !x.jobId) || null;
  if (bk) return viewLoadFromBooking(bk);
  const cl = bk ? bk.client || {} : {};
  const known = bk ? (DATA.contractors || []).find((c) => phoneDigits(c.phone) && phoneDigits(c.phone) === phoneDigits(cl.phone)) : null;
  const newC = bk && !known;
  return `
    <h1>New load</h1>
    ${fleetTabs("trucks-new")}
    <form class="card item form-card wz" data-form="job" style="margin-top:16px;max-width:620px">
      <div class="wz-top"><span class="js-wzn">Step 1 of 4</span><b class="js-wzt">Client and material</b><div class="wz-bar"><i style="width:25%"></i></div></div>
      <section class="wz-step" data-title="Client and material">
      <div class="grid g2">
        <label class="lbl">Client<select class="field js-contractor" name="contractorId">${DATA.contractors.map((c) => `<option value="${c.id}">${esc(c.name)}${c.phone ? " · " + esc(c.phone) : ""}</option>`).join("")}<option value="new">＋ New client</option></select></label>
      </div>
      <div class="grid g2 js-new-contractor new-client" style="display:none">
        <label class="lbl">Client name<input class="field" name="contractorName" placeholder="Company or person" autocomplete="off" /></label>
        <label class="lbl">Client phone<input class="field" name="contractorPhone" inputmode="tel" placeholder="07XX XXX XXX" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Material${cargoSelect("")}</label>
      </div>
      </section>
      <section class="wz-step" data-title="Route and time" hidden>
      <div class="grid g2">
        <label class="lbl">Pickup place<input class="field js-pv" required placeholder="e.g. Kigo quarry" /></label>
        <label class="lbl">Drop-off place<input class="field js-dv" required placeholder="e.g. Mukono site" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Pickup time<input class="field" type="datetime-local" name="pickupAt" /></label>
        <label class="lbl">Drop-off time <span class="muted">(optional)</span><input class="field" type="datetime-local" name="dropAt" /></label>
      </div>
      <input type="hidden" name="origin" class="js-origin" />
      <input type="hidden" name="destination" class="js-dest" />
      <p class="muted js-route" style="margin-top:8px"></p>
      <button type="button" class="btn btn-ghost btn-sm" id="useGps" style="margin-top:4px">Use the truck's GPS for distance</button>
      <input type="hidden" name="kmToPickup" class="js-dead" />
      <input type="hidden" name="kmHaul" class="js-haul" />
      <div class="pin-pick" role="group" aria-label="Map pin"><button type="button" class="pin-btn on js-pinmode" data-pin="pick"><span class="pdot a"></span>Pickup</button><button type="button" class="pin-btn js-pinmode" data-pin="drop"><span class="pdot b"></span>Drop-off</button></div>
      <div id="routeMap" style="height:240px;margin-top:8px;border-radius:14px"></div>
      </section>
      <section class="wz-step" data-title="Truck and driver" hidden>
      <div class="grid g2">
        <label class="lbl">Truck<select class="field js-nl-truck" name="truckId">${DATA.trucks.map((t) => { const d = DATA.drivers.find((x) => x.id === t.assignedDriverId); return `<option value="${t.id}" data-driver="${d ? d.id : ""}">${esc(t.plate)}${t.hp ? " · " + t.hp + " hp" : ""}</option>`; }).join("")}</select></label>
        <label class="lbl">Driver<select class="field js-nl-driver" name="driverId">${liveDrivers().map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join("")}</select></label>
      </div>
      </section>
      <section class="wz-step" data-title="Price, material and fuel" hidden>
      <div class="seg seg-sm js-basis" role="group" aria-label="Client pays"><button type="button" class="seg-btn on" data-v="trip">One load · one price</button><button type="button" class="seg-btn" data-v="count">Paid per trip</button></div>
      <input type="hidden" name="payBasis" value="trip" />
      <div class="grid g2 js-one" style="margin-top:10px">
        <label class="lbl">Distance (km)<input class="field js-km" name="km" inputmode="decimal" placeholder="One way" /></label>
        <label class="lbl">Price to client (UGX)<input class="field js-nl-price" name="rateUgx" required inputmode="numeric" placeholder="0" /></label>
      </div>
      <div class="grid g2 js-count" hidden style="margin-top:10px">
        <label class="lbl">Client pays per trip (UGX)<input class="field" name="ratePerTrip" inputmode="numeric" placeholder="e.g. 60000" /></label>
        <label class="lbl">Driver gets per trip (UGX)<input class="field" name="driverPerTrip" inputmode="numeric" placeholder="e.g. 10000" /></label>
        <label class="lbl" style="grid-column:1/-1">Trips already done<input class="field" name="tripsDone" inputmode="numeric" placeholder="0 · leave empty if the driver will tap" /></label>
        <label class="check" style="grid-column:1/-1"><input type="checkbox" name="clientFuel" value="1" checked /> Client gives the fuel</label>
        <label class="lbl" style="grid-column:1/-1">Fuel the client gave (UGX)<input class="field" name="clientFuelUgx" inputmode="numeric" placeholder="Optional · for the record" /></label>
      </div>
      <p class="ns-h">Material</p>
      <div class="seg seg-sm js-matby" role="group" aria-label="Material paid by"><button type="button" class="seg-btn on" data-v="client">Client's material</button><button type="button" class="seg-btn" data-v="us">Conacrew buys it</button></div>
      <input type="hidden" name="materialBy" value="client" />
      <label class="lbl js-matcost" hidden style="margin-top:10px">Material cost (UGX)<input class="field js-nl-mat" name="materialCostUgx" inputmode="numeric" placeholder="What we pay at the quarry" /></label>
      <div class="grid g3" style="margin-top:10px">
        <label class="lbl">Diesel UGX / litre<input class="field js-diesel" name="dieselUgxPerLitre" inputmode="numeric" value="${DATA.dieselDefaultUgx || 7200}" /></label>
        <label class="lbl">Litres needed<input class="field js-litres" name="fuelLitres" readonly placeholder="Worked out" /></label>
        <label class="lbl">Fuel cost (UGX)<input class="field js-fuel" name="fuelCostUgx" readonly placeholder="Worked out" /></label>
      </div>
      <div class="pb-preview js-nl-profit"></div>
      </section>
      <div class="wz-nav"><button type="button" class="btn btn-ghost js-wzback" hidden>‹ Back</button><button type="button" class="btn btn-primary js-wznext">Next ›</button><button class="btn btn-primary js-wzsave" hidden>Save load</button></div>
    </form>`;
}

// ───────────── Daily log: drivers write it on their own page (log.html); the office watches it live ─────────────
const dlLink = "https://conacrewlogs.com/daily";
function dlWaUrl(text, phone) { return "https://wa.me/" + (phone ? waNumber(phone) : "") + "?text=" + encodeURIComponent(text); }
// one truck (or one driver) on one day; fuel saved on the app's Fuel page joins in so nobody types it twice
function dlDay(truckId, driverId, day, tank) {
  const same = (x) => (truckId ? x.truckId === truckId : x.driverId === driverId);
  const s = DayLog.dayOf((DATA.dayLogs || []).filter(same), day, Date.now(), tank);
  (DATA.fuelLogs || []).filter((f) => same(f) && f.date === day).forEach((f) => s.events.push({ rec: { id: "", auto: true }, t: null, icon: "fuel", title: "Fuel: " + (f.litres ? f.litres + " L" : ugx(f.amountUgx)), detail: [f.litres && f.amountUgx ? ugx(f.amountUgx) : "", f.station].filter(Boolean).join(" · "), photos: f.photo ? [f.photo] : [] }));
  return s;
}
function dayLogHint() {
  const s = dlDay("", DATA.me.driverId, ugandaDay());
  return s.events.length ? s.state[1] + " · " + s.trips + (s.trips === 1 ? " trip" : " trips") + " today" : "Not started yet";
}
function dlLines(events) {
  const seen = new Set();
  return events.map((e) => {
    const x = e.rec, top = !!x.id && !seen.has(x.id); seen.add(x.id);
    return `<div class="dy-line"><time>${e.t ? DayLog.clock(e.t) : "Fuel"}</time><div class="dy-ev ${e.icon}"><b>${esc(e.title)}</b>${e.detail ? `<small>${esc(e.detail)}</small>` : ""}${e.gps ? `<a class="dy-map" href="https://www.google.com/maps?q=${e.gps.lat},${e.gps.lng}" target="_blank" rel="noopener">Where it was saved</a>` : ""}${e.photos.length ? `<div class="dy-ph">${e.photos.map((p) => `<a href="${esc(p)}" target="_blank" rel="noopener"><img src="${esc(p)}" alt="Photo" /></a>`).join("")}</div>` : ""}${(e.voice || []).map((a) => `<audio class="dy-au" controls preload="none" src="${esc(a)}"></audio>`).join("")}${(e.clips || []).map((c) => `<video class="dy-vi" controls playsinline preload="metadata" src="${esc(c)}"></video>`).join("")}</div>
      <div class="dy-acts">${top && !DATA.viewingAs ? `<button type="button" class="js-dldel" data-id="${esc(x.id)}" aria-label="Remove this entry">✕</button>` : ""}</div></div>`;
  }).join("");
}
// stops, fuel, tyres, repairs and notes: one line that opens. The trip steps are not repeated here, they open from the green statuses.
function dlOthers(s, truckId) {
  const list = s.events.filter((e) => !DayLog.isTrip(e.rec)); if (!list.length) return "";
  const n = {}, seen = new Set(), word = { stop: ["stop", "stops"], fault: ["breakdown", "breakdowns"], repair: ["repair", "repairs"], tyre: ["tyre job", "tyre jobs"], check: ["tyre check", "tyre checks"], fuel: ["fuel", "fuel"], start: ["day start", "day start"], end: ["day end", "day end"], trip: ["older trip entry", "older trip entries"], other: ["note", "notes"] };
  list.forEach((e) => { const k = e.rec.id ? e.rec.kind : "fuel"; if (e.rec.id && seen.has(e.rec.id)) return; seen.add(e.rec.id); const w = word[k] ? k : "other"; n[w] = (n[w] || 0) + 1; });
  const busy = Object.entries(n).filter(([k]) => !["start", "end"].includes(k)), say = (busy.length ? busy : Object.entries(n)).map(([k, c]) => (["start", "end"].includes(k) ? word[k][0] : c + " " + word[k][c === 1 ? 0 : 1])).join(", "), id = "o:" + truckId;
  return `<details class="dy-menu dy-more" data-dlmenu="${esc(id)}" ${DL_MENU.has(id) ? "open" : ""}><summary><span>Other entries</span><small>${esc(say)}</small></summary><div class="dy-list">${dlLines(list)}</div></details>`;
}
// the driver's page in the app is the same page his WhatsApp link opens
function viewDriveDay() {
  return `<h1>Daily log</h1><div class="card item" style="margin-top:14px"><p>${DATA.viewingAs ? "Open the driver's page from Fleet, Daily." : "Opening your daily log…"}</p>${DATA.viewingAs ? "" : `<a class="btn btn-primary wide js-mylog" style="margin-top:12px" href="./log.html">Open my daily log</a>`}</div>`;
}
async function openMyLog() {
  if (window.__myLog) return; window.__myLog = true;
  try { const r = await pushCall("my_log_link"); if (r.k) { location.replace("./log.html#" + r.k); return; } } catch (e) {}
  // no signal: the page still opens with what this phone already has
  window.__myLog = false;
}
// each driver's own link: opens the fill-in page with no sign-in
let DL_KEYS = null, DL_ASKED = 0, DL_ERR = "";
const DL_MENU = new Set(); // which "link" menus are open, kept while the page refreshes
const dlDriverUrl = (id) => (DL_KEYS && DL_KEYS[id] ? "https://conacrewlogs.com/log#" + DL_KEYS[id] : "");
async function loadLogLinks(reset) {
  if (!reset && (DL_KEYS || Date.now() - DL_ASKED < 20000)) return;
  DL_ASKED = Date.now();
  try { DL_KEYS = (await pushCall("log_links", reset ? { reset } : {})).links || {}; DL_ERR = ""; }
  catch (e) { if (reset) throw e; DL_ERR = navigator.onLine === false ? "No signal" : "Could not reach the office"; }
  if (/^#trucks-daily/.test(location.hash)) { const y = window.scrollY; route(); window.scrollTo(0, y); }
}
// the driver's own link, under every truck on every day; when it cannot be shown, it says why
function dlLinkBox(t, drv, url, name, ask, s) {
  if (!drv) return `<div class="dy-link"><p class="muted">No driver on this truck. Choose one under Trucks to get his link.</p></div>`;
  if (!url) return `<div class="dy-link"><p class="muted">${DL_ERR ? esc(DL_ERR) + ". " : DL_KEYS ? "No link for " + esc(name) + " yet. " : "Getting " + esc(name) + "'s link…"}</p>${DL_ERR || DL_KEYS ? `<button type="button" class="btn btn-ghost btn-sm js-dlretry">Try again</button>` : ""}</div>`;
  return `<div class="dy-link"><a class="btn btn-whatsapp wide" href="${esc(dlWaUrl(ask, drv.phone))}" target="_blank" rel="noopener">Send ${esc(name)} his link</a>
    <details class="dy-menu" data-dlmenu="${esc(t.id)}" ${DL_MENU.has(t.id) ? "open" : ""}><summary>More for ${esc(name)}'s link</summary>
      <button type="button" class="js-dlcopy" data-id="${esc(drv.id)}"><b>Copy the link</b></button>
      <a href="${esc(url)}" target="_blank" rel="noopener"><b>Open his page</b></a>
      <button type="button" class="js-dlreset" data-id="${esc(drv.id)}" data-name="${esc(drv.name)}"><b>Make a new link</b></button></details></div>`;
}
const dlSeg = (on) => `<div class="seg" style="margin-top:14px"><a class="seg-btn ${on === "log" ? "on" : ""}" href="#trucks-daily">Daily log</a><a class="seg-btn ${on === "tyres" ? "on" : ""}" href="#trucks-tyres">Tyres</a></div>`;
const dlAlerts = (list) => list.map((x) => `<div class="dy-alert"><div><b>Check this</b><p>${esc(x.alert)}</p><small>${esc(x.driverName)}, ${DayLog.dayName(x.date)} ${esc(x.time)}</small></div><button type="button" class="btn btn-ghost btn-sm js-dlok" data-id="${esc(x.id)}">Checked</button></div>`).join("");
function dlDriver(t) { const live = liveDrivers(); return live.find((x) => x.id === t.assignedDriverId) || live.find((x) => x.assignedTruckId === t.id); }
function dlStepPanel(t, truckId, tank) {
  const open = String(DL_STEP[truckId] || ""), k = open.split(":").pop(), info = t.id && open === t.id + ":" + k ? DayLog.stepInfo(t, k, tank) : null;
  if (!info) return "";
  return `<div class="dy-info"><b>${{ rolling: "Rolling to pickup", pickup: "At pickup", loaded: "Loaded", delivered: "Delivered" }[k]}</b><dl>${info.rows.map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>${info.photo ? `<a href="${esc(info.photo)}" target="_blank" rel="noopener"><img src="${esc(info.photo)}" alt="Photo" /></a>` : ""}${info.gps ? `<a class="dy-map" href="https://www.google.com/maps?q=${info.gps.lat},${info.gps.lng}" target="_blank" rel="noopener">Where it was saved</a>` : ""}<div class="dy-foot">${DATA.viewingAs ? "" : `<button type="button" class="js-dldel" data-id="${esc(t.id)}">Remove trip</button>`}</div></div>`;
}
// the four statuses of the trip, always on the office page, filled in or not
const DL_STEP = {}; // which status is open under each truck, kept while the page refreshes
const DL_TRIP = {}; // which trip is shown under each truck when there is more than one; empty = the newest
function dlSteps(s, isToday, truckId, tank) {
  const begun = (x) => String(x[DayLog.AT[DayLog.STEPS.find((k) => x[DayLog.AT[k]])]] || x.at);
  const trips = s.list.filter(DayLog.isTrip).sort((a, b) => begun(a).localeCompare(begun(b))), newest = s.trip || trips[trips.length - 1] || {}, t = trips.find((x) => x.id === DL_TRIP[truckId]) || newest, live = !!s.trip && t.id === s.trip.id, name = t.pickup || t.goTo || "pickup";
  const head = live ? { rolling: "Rolling to " + name, pickup: "At " + name, loaded: "Loaded" + (t.cargo ? " with " + t.cargo : "") + ", on the way" }[t.status] : t.id ? (t.deliverAt ? "Delivered at " + t.to : "Trip not finished") : isToday ? "No trip started yet" : "No trip on this day";
  const last = DayLog.STEPS.filter((k) => t[DayLog.AT[k]]).pop();
  const tabs = trips.length > 1 ? `<div class="dy-tabs" role="group" aria-label="Trips on this day">${trips.map((x, i) => { const now = s.trip && x.id === s.trip.id; return `<button type="button" class="js-dltrip ${x.id === t.id ? "on" : ""}" data-truck="${esc(truckId)}" data-trip="${x.id === newest.id ? "" : esc(x.id)}" aria-pressed="${x.id === t.id}"><b>Trip ${i + 1}</b><small>${now ? "Now" : x.deliverAt ? DayLog.clock(x.deliverAt) + " ✓" : "Open"}</small></button>`; }).join("")}</div>` : "";
  const info = t.id ? DayLog.tripLine(t) : "";
  return `<div class="dy-trip">${tabs}<p class="muted">${live ? "Current trip" : trips.length > 1 ? "Trip " + (trips.indexOf(t) + 1) + " of " + trips.length : t.id ? "Last trip" : "Trip"}</p><b>${esc(head)}</b>${info ? `<p class="muted">${esc(info)}</p>` : ""}
    <ol class="dy-steps">${[["rolling", "Rolling to pickup"], ["pickup", "At pickup"], ["loaded", "Loaded"], ["delivered", "Delivered"]].map(([k, l], i) => { const at = t[DayLog.AT[k]]; const me = t.id + ":" + k, inner = `<i>${at ? "✓" : i + 1}</i><span>${l}</span><b>${at ? DayLog.clock(at) : "–"}</b>`; return `<li class="${at ? "on" : ""} ${live && k === last ? "now" : ""} ${at && DL_STEP[truckId] === me ? "open" : ""}">${at ? `<button type="button" class="js-dlstep" data-truck="${esc(truckId)}" data-step="${esc(me)}" aria-expanded="${DL_STEP[truckId] === me}">${inner}</button>` : inner}</li>`; }).join("")}</ol>${dlStepPanel(t, truckId, tank)}</div>`;
}
// the office: every truck, live
let DL_DAY = ""; // the day being looked at; opening the app again starts at today
// when today is still empty: the driver's newest entry on an earlier day, one tap away
function dlLatest(truckId, today) {
  const e = (DATA.dayLogs || []).filter((x) => x.truckId === truckId).flatMap((x) => DayLog.events(x)).filter((v) => v.t && DayLog.day(v.t) < today).sort((p, q) => q.t - p.t)[0];
  return e ? `<button type="button" class="btn btn-ghost wide dy-latest" data-dldate="${DayLog.day(e.t)}">Last entry: ${esc(DayLog.dayName(DayLog.day(e.t)))}, ${DayLog.clock(e.t)}. ${esc(e.title)}</button>` : "";
}
function viewDaily() {
  const today = ugandaDay(), pick = DL_DAY || today, day = pick > today ? today : pick;
  const shift = (n) => { const x = new Date(day + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const week = Array.from({ length: 7 }, (_, i) => shift(i - 6));
  const cards = (DATA.trucks || []).map((t) => {
    const tank = DayLog.fuelBook(DATA, t), s = dlDay(t.id, "", day, tank), now = dlDriver(t), did = (s.list.find((x) => x.driverId) || {}).driverId, drv = (did && (DATA.drivers || []).find((x) => x.id === did)) || now;
    const url = now && dlDriverUrl(now.id), name = (now && now.name || "").split(" ")[0], isToday = day === today;
    const ask = `Hello ${name}, this is your daily log link for ${t.plate}. Open it every day and tap each thing as you do it: start rolling, arrived, loaded, delivered, stops and problems. No sign-in needed. Keep it to yourself: ${url || dlLink}`;
    const legs = [s.pickupKm ? DayLog.km(s.pickupKm) + " to pickups" : "", s.loadedKm ? DayLog.km(s.loadedKm) + " loaded" : ""].filter(Boolean).join(" · ");
    return `<div class="card item" style="margin-top:12px"><div class="row keep" style="align-items:center"><div><b>${esc(t.plate)}</b><p class="muted">${esc(drv ? drv.name : "No driver")}</p></div><span class="dy-state ${s.state[0]}">${esc(s.state[1])}</span></div>
      ${dlSteps(s, isToday, t.id, tank)}
      ${isToday && !s.trip && !s.trips ? dlLatest(t.id, today) : ""}
      ${dlLinkBox(t, now, url, name, ask, s)}
      <div class="dy-nums"><div><span>Trips</span><b>${s.trips}</b></div><div><span>Km</span><b>${s.km || "–"}</b></div><div><span>Tonnes</span><b>${s.tonnes || "–"}</b></div><div><span>Fuel used</span><b>${s.usedL >= 1 ? DayLog.litres(s.usedL) : "–"}</b></div><div><span>Fuel left</span><b>${s.leftL !== null ? DayLog.litres(s.leftL) : "–"}</b></div><div><span>Stopped</span><b>${s.stopMs ? DayLog.span(s.stopMs) : "–"}</b></div></div>
      ${legs ? `<p class="muted dy-legs">${legs}</p>` : ""}${isToday ? `<button type="button" class="btn btn-ghost btn-sm js-dlfuel" data-id="${esc(t.id)}" style="margin-top:8px">Set fuel</button>` : ""}
      ${dlAlerts(s.alerts)}
      ${s.open ? `<div class="dy-alert"><div><b>Stopped: ${esc(s.open.reason)}</b><p>${DayLog.span(Date.now() - Date.parse(s.open.startAt))} so far</p></div><button type="button" class="btn btn-ghost btn-sm js-dlmove" data-id="${esc(s.open.id)}">Mark as moving</button></div>` : ""}
      ${s.faults.map((x) => `<div class="dy-alert"><div><b>${esc(x.part)}</b><p>${esc(x.status)}, ${DayLog.span(Date.now() - Date.parse(x.startAt))} so far</p></div><button type="button" class="btn btn-ghost btn-sm js-dlfix" data-id="${esc(x.id)}">Update</button></div>`).join("")}
      ${isToday ? `<div class="dy-mech"><div><b>Mechanical</b><p class="muted">${s.faults.length ? s.faults.length + (s.faults.length === 1 ? " problem open" : " problems open") : "No problem reported"}</p></div><button type="button" class="btn btn-ghost btn-sm js-dlfault" data-id="${esc(t.id)}">Report a problem</button></div>` : ""}
      ${dlOthers(s, t.id)}
      <div class="dy-week" role="group" aria-label="Last 7 days">${week.map((w) => { const x = dlDay(t.id, "", w); return `<button type="button" class="dy-day ${x.trips ? "good" : x.events.length ? "bad" : ""} ${w === day ? "on" : ""}" data-dldate="${w}"><span>${DayLog.dayName(w).slice(0, 3)}</span><b>${x.trips || (x.events.length ? "0" : "–")}</b></button>`; }).join("")}</div>
      ${s.events.length ? `<a class="btn btn-whatsapp wide dy-share" href="${esc(dlWaUrl(DayLog.report(t.plate, drv ? drv.name : "", day, { ...s, events: s.events.filter((e) => e.t) }, dlLink)))}" target="_blank" rel="noopener">Share this day on WhatsApp</a>` : ""}</div>`;
  }).join("");
  return `<h1>Daily log</h1>${dlSeg("log")}<div class="dy-pick"><button type="button" class="btn btn-ghost" data-dldate="${shift(-1)}" aria-label="Day before">‹</button><b>${day === today ? "Today, " : ""}${DayLog.dayName(day)}</b><button type="button" class="btn btn-ghost" data-dldate="${shift(1)}" aria-label="Next day" ${day >= today ? "disabled" : ""}>›</button></div>
    <p class="muted" style="margin-top:8px">Uganda time</p>${cards || `<div class="card item" style="margin-top:12px">No trucks yet</div>`}`;
}

// ───────────── Tyres: every serial number on every truck, 12 wheels and 1 spare ─────────────
const tyKm = (t, s) => DayLog.tyreKm(s, t.odometerKm || 0);
function viewTyres() {
  const trucks = DATA.trucks || [], pick = sessionStorage.getItem("tyTruck"), t = trucks.find((x) => x.id === pick) || trucks[0];
  if (!t) return `<h1>Tyres</h1>${dlSeg("tyres")}<div class="card item" style="margin-top:12px">No trucks yet</div>`;
  const P = DayLog.POS, get = (p) => DayLog.slot(DATA, t.id, p), has = (p) => !!(get(p) || {}).serial;
  const wheels = P.slice(0, 12).filter(has).length, spare = has(DayLog.SPARE);
  const alerts = (DATA.dayLogs || []).filter((x) => x.truckId === t.id && ["tyre", "check"].includes(x.kind) && x.alert && !x.alertOk);
  const bad = new Set(alerts.flatMap((x) => (x.kind === "tyre" ? [x.position] : P.filter((p) => x.alert.includes(p + ":")))));
  const w = (p) => { const s = get(p), n = tyKm(t, s); return `<button type="button" class="ty-w ${has(p) ? "" : "none"} ${bad.has(p) ? "bad" : ""}" data-typos="${p}" aria-label="${p}: ${has(p) ? esc(s.serial) : "not recorded"}"><b>${has(p) ? esc(s.serial.slice(-4)) : "Add"}</b><span>${has(p) ? (n ? n.toLocaleString("en-UG") + " km" : "&nbsp;") : "&nbsp;"}</span></button>`; };
  const gone = P.flatMap((p) => ((get(p) || {}).history || []).map((h) => ({ ...h, pos: p }))).sort((a, b) => String(b.offOn).localeCompare(String(a.offOn)));
  const row = (a, b, c) => `<div class="dy-line ty-row"><div><b>${a}</b><small>${b}</small></div>${c || ""}</div>`;
  return `<h1>Tyres</h1>${dlSeg("tyres")}
    <div class="seg" style="margin-top:10px">${trucks.map((x) => `<button type="button" class="seg-btn ${x.id === t.id ? "on" : ""}" data-tytruck="${esc(x.id)}">${esc(x.plate)}</button>`).join("")}</div>
    <div class="dy-nums ty-nums"><div><span>Wheels recorded</span><b>${wheels} of 12</b></div><div><span>Spare</span><b style="color:${spare ? "#5fe0a4" : "#ff9aa9"}">${spare ? "On the truck" : "None recorded"}</b></div></div>
    ${dlAlerts(alerts)}
    <div class="card item" style="margin-top:12px"><p class="muted" style="text-align:center">Front of the truck</p>
      <div class="ty-truck">${[0, 2].map((i) => `${w(P[i])}<i class="ty-axle front">Front ${i / 2 + 1}</i>${w(P[i + 1])}`).join("")}${[4, 8].map((i) => `${w(P[i])}${w(P[i + 1])}<i class="ty-axle">Rear ${i / 4}</i>${w(P[i + 2])}${w(P[i + 3])}`).join("")}</div>
      <div class="ty-spare"><span>Spare</span>${w(DayLog.SPARE)}</div>
      </div>
    <div class="card item" style="margin-top:12px"><b>On the truck now</b><div style="margin-top:6px">${P.filter(has).map((p) => { const s = get(p), n = tyKm(t, s); return row(`<span class="ty-no">${esc(DayLog.showSerial(s.serial))}</span>`, [p, s.brand, s.fittedOn ? "fitted " + DayLog.dayName(s.fittedOn) + " " + s.fittedOn.slice(0, 4) : "", n ? n.toLocaleString("en-UG") + " km run" : "", s.seenOn ? "last seen " + DayLog.dayName(s.seenOn) : ""].filter(Boolean).map(esc).join(" · ")); }).join("") || `<p class="muted">No serial numbers yet</p>`}</div></div>
    ${gone.length ? `<div class="card item" style="margin-top:12px"><b>Taken off</b><div style="margin-top:6px">${gone.map((h) => row(`<span class="ty-no">${esc(DayLog.showSerial(h.serial))}</span>`, [h.pos, h.why, "off " + DayLog.dayName(h.offOn), h.ran ? "lasted " + h.ran.toLocaleString("en-UG") + " km" : ""].filter(Boolean).map(esc).join(" · "))).join("")}</div></div>` : ""}`;
}
function openTyre(truckId, pos) {
  const t = (DATA.trucks || []).find((x) => x.id === truckId), s = DayLog.slot(DATA, truckId, pos) || {}, has = !!s.serial;
  const inp = (l, n, a, v) => `<label class="lbl">${l}<input class="field" name="${n}" ${a || ""} value="${esc(v || "")}" /></label>`;
  openSheet({ title: pos, sub: esc(t.plate) + (has ? " · now " + esc(DayLog.showSerial(s.serial)) : " · not recorded"), submit: "Save",
    body: `${has ? `<label class="lbl">What do you want to do?<select class="field js-tydo" name="change"><option value="fix">Correct the details</option><option value="new">Record a different tyre</option><option value="swap">Swap with another wheel</option><option value="off">Tyre taken off, nothing fitted</option></select></label>` : ""}
      <div class="js-tyform">${inp("Serial number", "serial", 'autocapitalize="characters" autocomplete="off"', s.serial)}${inp("Brand", "brand", "", s.brand)}${inp("Date fitted", "fittedOn", `type="date" max="${ugandaDay()}"`, s.fittedOn)}${inp("Odometer when fitted (km)", "fittedKm", 'inputmode="numeric"', s.fittedKm)}</div>
      <div class="js-tyswap" hidden><label class="lbl">Swap with<select class="field" name="other">${DayLog.POS.filter((p) => p !== pos).map((p) => `<option>${p}</option>`).join("")}</select></label></div>
      <div class="js-tywhy" hidden><label class="lbl">Why was the old tyre taken off?<select class="field" name="why">${DayLog.TYRE_WHY.map((x) => `<option>${x}</option>`).join("")}</select></label></div>`,
    onSubmit: (fd) => { const b = { truckId, pos, ...fd }; if (fd.change === "swap") return act("swap_tyre", b); if (fd.change === "off") return act("clear_tyre", b); return act("save_tyre", b); } });
  const f = document.querySelector("#sheet form"), d = f.querySelector(".js-tydo");
  if (d) d.onchange = () => {
    f.querySelector(".js-tyform").hidden = !["fix", "new"].includes(d.value); f.querySelector(".js-tyswap").hidden = d.value !== "swap"; f.querySelector(".js-tywhy").hidden = !["new", "off"].includes(d.value);
    const fresh = d.value === "new"; f.elements.serial.value = fresh ? "" : s.serial; f.elements.brand.value = fresh ? "" : s.brand || ""; f.elements.fittedOn.value = fresh ? ugandaDay() : s.fittedOn || ""; f.elements.fittedKm.value = fresh ? t.odometerKm || "" : s.fittedKm || "";
  };
}
function bindDaily() {
  const on = (q, fn) => document.querySelectorAll(q).forEach((b) => { b.onclick = () => fn(b); });
  const stay = () => { const y = window.scrollY; route(); window.scrollTo(0, y); };
  if (/^#drive-day/.test(location.hash) && !DATA.viewingAs) openMyLog();
  on("[data-dldate]", (b) => { Object.keys(DL_TRIP).forEach((k) => delete DL_TRIP[k]); DL_DAY = b.dataset.dldate >= ugandaDay() ? "" : b.dataset.dldate; stay(); });
  on(".js-dlmove", (b) => act("close_day_log", { id: b.dataset.id }).catch(() => {}));
  on(".js-dlok", (b) => act("ok_day_alert", { id: b.dataset.id }).catch(() => {}));
  on(".js-dldel", async (b) => { const x = (DATA.dayLogs || []).find((r) => r.id === b.dataset.id) || {}; if (await askYes(DayLog.isTrip(x) ? "Remove this whole trip from the daily log?" : "Remove this entry from the daily log?")) act("delete_day_log", { id: b.dataset.id }).catch(() => {}); });
  on(".js-dlfix", (b) => {
    const x = (DATA.dayLogs || []).find((r) => r.id === b.dataset.id); if (!x) return;
    openSheet({ title: "Repair update", sub: esc(x.plate + " · " + x.part), body: `<label class="lbl">How is the repair going?<select class="field" name="status">${DayLog.FAULT_STATUS.map((v) => `<option ${v === x.status ? "selected" : ""}>${v}</option>`).join("")}</select></label><label class="lbl">Note<textarea class="field" name="note" rows="3"></textarea></label><label class="lbl">Cost (UGX), if any<input class="field" name="costUgx" inputmode="numeric" /></label><p class="muted">The cost shows in the log only. Add it under Money too.</p>`, onSubmit: (fd) => act("update_fault", { id: x.id, ...fd }) });
  });
  on(".js-dlfault", (b) => {
    const t = (DATA.trucks || []).find((x) => x.id === b.dataset.id); if (!t) return;
    const pick = (l, n, o) => `<label class="lbl">${l}<select class="field" name="${n}">${o.map(([v, x]) => `<option value="${esc(v)}">${esc(x)}</option>`).join("")}</select></label>`;
    openSheet({ title: "Mechanical problem", sub: esc(t.plate), submit: "Report", body: `${pick("What is wrong?", "part", DayLog.FAULTS.map((v) => [v, v]))}${pick("Can the truck still drive?", "drive", [["yes", "Yes, it can drive"], ["no", "No, it cannot drive"]])}<label class="lbl">Where is the truck?<input class="field" name="place" /></label>${pick("What is happening now?", "status", DayLog.FAULT_STATUS.slice(0, 4).map((v) => [v, v]))}<label class="lbl">Note<textarea class="field" name="note" rows="3"></textarea></label><p class="muted">The driver sees it on his page too, and you can both add updates until it is fixed.</p>`, onSubmit: (fd) => act("add_fault", { truckId: t.id, ...fd }) });
  });
  on(".js-dlfuel", (b) => {
    const t = (DATA.trucks || []).find((x) => x.id === b.dataset.id); if (!t) return;
    openSheet({ title: "Fuel", sub: esc(t.plate), submit: "Save", body: `<p class="muted">Fuel is worked out from the km: 1 litre covers ${DayLog.rates(t).kmEmpty} km empty and ${DayLog.rates(t).kmLoaded} km loaded, plus 8% for idling and slow roads. The fuel left shows once the driver fills to the top, or when you set it here.</p><label class="lbl">Tank size (litres)<input class="field" name="tankL" inputmode="numeric" value="${esc(t.tankL || "")}" /></label><label class="lbl">Litres in the tank now, if you know<input class="field" name="litres" inputmode="numeric" /></label><div class="grid g2"><label class="lbl">Km on 1 litre, empty<input class="field" name="kmLEmpty" inputmode="decimal" value="${DayLog.rates(t).kmEmpty}" /></label><label class="lbl">Km on 1 litre, loaded<input class="field" name="kmLLoaded" inputmode="decimal" value="${DayLog.rates(t).kmLoaded}" /></label></div><p class="muted">The tank size is written on the tank or in the truck papers. After that, the litres are worked out from the km and the fuel bought.</p>`, onSubmit: (fd) => act("set_fuel", { truckId: t.id, ...fd }) });
  });
  on("[data-tytruck]", (b) => { sessionStorage.setItem("tyTruck", b.dataset.tytruck); stay(); });
  on("[data-typos]", (b) => { const t = (DATA.trucks || []).find((x) => x.id === sessionStorage.getItem("tyTruck")) || DATA.trucks[0]; openTyre(t.id, b.dataset.typos); });
  if (/^#trucks-daily/.test(location.hash) && DATA.me.role === "admin") loadLogLinks().catch(() => {});
  on(".js-dlstep", (b) => { const t = b.dataset.truck; DL_STEP[t] = DL_STEP[t] === b.dataset.step ? "" : b.dataset.step; stay(); });
  on(".js-dltrip", (b) => { DL_TRIP[b.dataset.truck] = b.dataset.trip; DL_STEP[b.dataset.truck] = ""; stay(); });
  on(".js-dlretry", () => { DL_ASKED = 0; DL_ERR = ""; DL_KEYS = null; stay(); });
  document.querySelectorAll("[data-dlmenu]").forEach((d) => { d.ontoggle = () => (d.open ? DL_MENU.add(d.dataset.dlmenu) : DL_MENU.delete(d.dataset.dlmenu)); });
  on(".js-dlcopy", (b) => navigator.clipboard.writeText(dlDriverUrl(b.dataset.id)).then(() => toast("Link copied"), () => toast("Could not copy. Use the WhatsApp button.")));
  on(".js-dlreset", async (b) => { if (await askYes(`Make a new link for ${b.dataset.name}? The old link stops working.`)) loadLogLinks(b.dataset.id).then(() => toast("New link ready. Send it to the driver."), (e) => toast(e.message || "Could not make a new link")); });
  // faster office updates while someone is watching these pages
  if (!window.__dlPoll) window.__dlPoll = setInterval(() => { if (!document.hidden && /^#trucks-(daily|tyres)/.test(location.hash) && Conacrew.session()) Conacrew.syncNow(); }, 12000);
}

// ───────────── Client bookings (from the public booking page) ─────────────
// full international digits: "+44 7700 900123" -> 447700900123, a local "0772..." -> 256772...
const phoneDigits = (p) => { const raw = String(p || "").trim(); let d = raw.replace(/\D/g, ""); if (!d) return ""; if (raw.startsWith("+")) return d; if (d.startsWith("00")) return d.slice(2); if (d.startsWith("256") && d.length === 12) return d; if (d.length === 9) d = "0" + d; return /^0\d{9}$/.test(d) ? "256" + d.slice(1) : d; };
const waNumber = (p) => phoneDigits(p);
function bookingsWaiting() { return (DATA && DATA.bookings || []).filter((b) => !b.trashed && ["new", "seen", "payment_check", "accepted"].includes(b.status)); }
const BK_STATUS = { new: ["gold", "New"], seen: ["gold", "To quote"], quoted: ["blue", "Quote sent"], payment_check: ["gold", "Payment to check"], accepted: ["green", "Confirmed · needs a load"], confirmed: ["green", "Load created"], declined: ["red", "Declined"], client_declined: ["red", "Client said no"] };
const PLAN_TEXT = { full: "100% (5% off)", deposit: "75% now, 25% on delivery", account: "Pays on delivery (trusted client)" };
// one WhatsApp message for where the booking is now
function bookingStage(b) {
  const job = b.jobId ? (DATA.jobs || []).find((j) => j.id === b.jobId) : null;
  if (job) return ["delivered", "invoiced", "paid"].includes(job.status) ? "delivered" : job.status === "en_route" ? "on_the_way" : job.status === "loading" ? "loading" : job.status === "to_pickup" ? "heading" : "assigned";
  return b.status;
}
function bookingLink(b) { return location.origin + "/track?r=" + encodeURIComponent(b.ref) + "&k=" + encodeURIComponent(b.key || ""); }
function bookingWhatsApp(b) {
  const c = b.client || {};
  const first = String(c.name || "").split(" ")[0];
  const route = (b.pickup && b.pickup.name || "pickup") + " to " + (b.drop && b.drop.name || "drop-off");
  const job = b.jobId ? (DATA.jobs || []).find((j) => j.id === b.jobId) : null;
  const truck = job ? (DATA.trucks || []).find((t) => t.id === job.truckId) : null;
  const p = b.payment || {};
  const link = bookingLink(b);
  const stage = bookingStage(b);
  const hi = `Hello ${first}, this is Conacrew Logistics about booking ${b.ref}.`;
  const lines = {
    quoted: [`Hello ${first}, this is Conacrew Logistics.`, `Quote for booking ${b.ref}: ${b.cargo}${b.trips > 1 ? ", " + b.trips + " trips" : ""}, ${route}${b.km ? " (" + b.km + " km)" : ""}, ${fmtDay(b.date)}.`, `Price: ${ugx(b.quote && b.quote.amountUgx)}${b.quote && b.quote.note ? ". " + b.quote.note : ""}`, `Pay 100% and get 5% off, or pay 75% now and the rest on delivery. Confirm here: ${link}`],
    new: [hi, `We've received your request and will send your quote shortly.`, `Your booking: ${link}`],
    seen: [hi, `We've received your request and will send your quote shortly.`, `Your booking: ${link}`],
    payment_check: [hi, `We're checking your payment of ${ugx(p.due)}. We'll confirm shortly.`, link],
    accepted: [hi, p.plan === "account" ? `Your booking is confirmed. Payment of ${ugx(p.total)} is due on delivery.` : `Payment of ${ugx(p.due)} received, thank you. Your booking is confirmed.`, `We're assigning a truck. Follow your load here: ${link}`],
    assigned: [hi, `Truck ${truck ? truck.plate : ""} is assigned for ${fmtDay(b.date)}${job && job.pickupAt ? " at " + String(job.pickupAt).slice(11, 16) : ""}.`, `Follow your load: ${link}`],
    heading: [hi, `Truck ${truck ? truck.plate : ""} is heading to the pickup.`, `Follow your load: ${link}`],
    loading: [hi, `The truck is at the pickup and loading now.`, `Follow your load: ${link}`],
    on_the_way: [hi, `Your load is in transit${truck ? " in truck " + truck.plate : ""}.`, `Follow it here: ${link}`],
    delivered: [hi, `Your load has been delivered. Thank you for choosing Conacrew.`].concat(p.balance && !p.balancePaidAt ? [`Balance due: ${ugx(p.balance)}.`] : []).concat([link]),
    declined: [hi, `Sorry, we can't take this load${b.declineNote ? ": " + b.declineNote : "."}`],
  }[stage] || [hi, link];
  return "https://wa.me/" + waNumber(c.phone) + "?text=" + encodeURIComponent(lines.join("\n"));
}
const STAGE_BTN = { new: "Tell client: request received", seen: "Tell client: request received", quoted: "Send quote on WhatsApp", payment_check: "Tell client: checking payment", accepted: "Tell client: booking confirmed", assigned: "Tell client: truck assigned", heading: "Tell client: heading to pickup", loading: "Tell client: loading", on_the_way: "Tell client: in transit", delivered: "Tell client: delivered" };
// where the client was: when they booked, and each time they opened their link
function clientSeenRows(b) {
  const rows = [];
  const f = b.from;
  if (f && (f.place || f.dev)) rows.push(["Booked from", `📍 ${esc(f.place || "Unknown area")}${f.dev ? ` <span class="muted">· ${esc(f.dev)}</span>` : ""}`]);
  const v = b.views || [];
  if (!v.length) rows.push(["Link opened", `<span class="muted">Not opened yet</span>`]);
  else rows.push(["Link opened", `<b>${b.viewCount || v.length} time${(b.viewCount || v.length) > 1 ? "s" : ""}</b> · last ${whenShort(v[0].at)}${v[0].place ? " from " + esc(v[0].place) : ""}${v[0].dev ? ` <span class="muted">· ${esc(v[0].dev)}</span>` : ""}
    ${v.length > 1 ? `<details class="views"><summary>Recent opens</summary>${v.map((x) => `<div class="view-line"><span>${whenShort(x.at)}</span><span>${esc(x.place ? x.place.split(",")[0] : "Unknown area")}</span><span class="muted">${esc(x.dev || "")}</span></div>`).join("")}</details>` : ""}`]);
  return rows;
}
// ---- price suggestion for a client quote ----
const PRICING_START = { marginPct: 30, wearPerKm: 600, driverPerTrip: 50000, extraPerTrip: 0, minTrip: 250000 };
function pricing() { return { ...PRICING_START, ...(DATA.pricing || {}) }; }
function suggestPrice(b) {
  const p = pricing(), km = Number(b.km) || 0, trips = Math.max(1, Number(b.trips) || 1);
  const diesel = DATA.dieselDefaultUgx || 7200;
  const trucks = DATA.trucks || [];
  // the hungrier truck, so the price covers whichever one goes
  const litres = Math.max(0, ...trucks.map((t) => estimateTripFuel(km, km, t, 0).litres), estimateTripFuel(km, km, 420, 0).litres);
  const fuel = Math.round(litres * diesel), wear = Math.round(km * 2 * p.wearPerKm);
  const cost = fuel + wear + p.driverPerTrip + p.extraPerTrip;
  const raw = Math.max(p.minTrip, cost * (1 + p.marginPct / 100));
  const perTrip = Math.ceil(raw / 10000) * 10000;
  return { km, trips, litres, diesel, fuel, wear, driver: p.driverPerTrip, extra: p.extraPerTrip, cost, perTrip, total: perTrip * trips, margin: p.marginPct, minUsed: raw === p.minTrip && cost * (1 + p.marginPct / 100) < p.minTrip };
}
function pastPerKm() {
  const done = (DATA.jobs || []).filter((j) => (isPaid(j) || ["delivered", "invoiced"].includes(j.status)) && (j.kmHaul || j.km) > 0 && (j.rateUgx || j.incomeUgx));
  if (done.length < 3) return null;
  const sum = done.reduce((s, j) => s + (j.paidUgx || j.incomeUgx || j.rateUgx) / (j.kmHaul || j.km), 0);
  return { n: done.length, perKm: Math.round(sum / done.length) };
}
function priceBox(b) {
  if (!b.km) return `<div class="price-box"><b>Suggested price</b><p class="muted">No distance yet</p></div>`;
  const s = suggestPrice(b), past = pastPerKm();
  return `<div class="price-box">
    <div class="row keep" style="align-items:center"><div><span class="eyebrow">Suggested price</span><b class="price-big">${ugx(s.total)}</b><div class="muted">${s.trips > 1 ? `${ugx(s.perTrip)} a trip × ${s.trips}` : "One trip"} · ${s.km} km each way</div></div>
      <button type="button" class="btn btn-primary btn-sm js-useprice" data-price="${s.total}">Use this price</button></div>
    <details class="settings" style="margin-top:8px"><summary>How it's worked out</summary>
      ${facts([["Diesel", `${Math.round(s.litres)} L × ${ugx(s.diesel)} = ${ugx(s.fuel)}`], ["Repairs & tyres", `${s.km * 2} km × ${ugx(pricing().wearPerKm)} = ${ugx(s.wear)}`], ["Driver pay", ugx(s.driver)], s.extra ? ["Other trip costs", ugx(s.extra)] : null, ["Cost a trip", `<b>${ugx(s.cost)}</b>`], ["Your margin", s.margin + "%" + (s.minUsed ? ` · raised to your minimum ${ugx(pricing().minTrip)}` : "")]])}
      ${past ? `<p class="muted" style="margin:8px 0 0">Past loads ${ugx(past.perKm)}/km · this ${ugx(Math.round(s.perTrip / s.km))}/km</p>` : ""}
    </details>
  </div>`;
}
function pricingCard() {
  const p = pricing();
  return `<details class="card item settings pricing-card" style="margin-top:10px"><summary><b>Pricing for quotes</b><div class="muted">${DATA.pricing ? `Margin ${p.marginPct}% · diesel ${ugx(DATA.dieselDefaultUgx || 7200)}/L` : "Not set yet"}</div></summary>
    <form data-form="pricing" style="margin-top:10px">
      <div class="grid g2">
        <label class="lbl">Diesel today (UGX / litre)<input class="field" name="dieselUgx" inputmode="numeric" value="${DATA.dieselDefaultUgx || 7200}" /></label>
        <label class="lbl">Your margin (%)<input class="field" name="marginPct" inputmode="numeric" value="${p.marginPct}" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Repairs & tyres (UGX per km)<input class="field" name="wearPerKm" inputmode="numeric" value="${p.wearPerKm}" /></label>
        <label class="lbl">Driver pay a trip (UGX)<input class="field" name="driverPerTrip" inputmode="numeric" value="${p.driverPerTrip}" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Other costs a trip (UGX)<input class="field" name="extraPerTrip" inputmode="numeric" value="${p.extraPerTrip}" /></label>
        <label class="lbl">Lowest price a trip (UGX)<input class="field" name="minTrip" inputmode="numeric" value="${p.minTrip}" /></label>
      </div>
      <button class="btn btn-primary wide" style="margin-top:12px">Save pricing</button>
    </form></details>`;
}
function payInfoCard() {
  return DATA.me.role === "admin" && !DATA.me.assistant ? (() => { const pi = DATA.payInfo || { airtel: { number: "0705139060", name: "Restatuta" }, bank: { bank: "Stanbic Bank Uganda", name: "Conacrew Logistics Ltd", account: "9030025603272", code: "042641" } }; return `<details class="card item settings" style="margin-top:10px"><summary>Where clients pay</summary>
      <form data-form="payinfo" style="margin-top:10px">
        <div class="grid g2"><label class="lbl">Airtel Money number<input class="field" name="airtelNumber" value="${esc(pi.airtel.number)}" /></label><label class="lbl">Name on Airtel<input class="field" name="airtelName" value="${esc(pi.airtel.name)}" /></label></div>
        <div class="grid g2" style="margin-top:10px"><label class="lbl">Bank<input class="field" name="bankName" value="${esc(pi.bank.bank)}" /></label><label class="lbl">Account name<input class="field" name="bankAccountName" value="${esc(pi.bank.name)}" /></label></div>
        <div class="grid g2" style="margin-top:10px"><label class="lbl">Account number<input class="field" name="bankAccount" value="${esc(pi.bank.account)}" /></label><label class="lbl">Bank code<input class="field" name="bankCode" value="${esc(pi.bank.code)}" /></label></div>
        <button class="btn btn-steel wide" style="margin-top:10px">Save payment details</button>
      </form></details>`; })() : "";
}
function viewBookings() {
  const all = DATA.bookings || [];
  const only = sessionStorage.getItem("bkOnly");
  const one = only ? all.find((b) => b.ref === only) : null;
  const tab = sessionStorage.getItem("bkTab") === "closed" ? "closed" : "open";
  const groups = { open: ["new", "seen", "quoted", "payment_check", "accepted"], closed: ["declined", "client_declined"] };
  const list = one ? [one] : all.filter((b) => !b.trashed && groups[tab].includes(b.status));
  const pageUrl = location.origin + "/book";
  const card = (b) => {
    const c = b.client || {};
    const [tone, st] = BK_STATUS[b.status] || ["blue", b.status];
    const job = b.jobId ? (DATA.jobs || []).find((j) => j.id === b.jobId) : null;
    const gmap = `https://www.google.com/maps/dir/?api=1&origin=${b.pickup.lat},${b.pickup.lng}&destination=${b.drop.lat},${b.drop.lng}&travelmode=driving`;
    const canQuote = ["new", "seen", "quoted", "payment_check"].includes(b.status);
    return `<details class="card bk-card ${["new", "seen", "payment_check", "accepted"].includes(b.status) ? "flash" : ""}" ${list.length === 1 || sessionStorage.getItem("bkOpen") === b.ref ? "open" : ""} id="bk-${esc(b.ref)}">
      <summary>
        <div style="flex:1;min-width:0"><b>${esc(c.company || c.name)}</b> <span class="muted">${esc(b.ref)}</span>
          <div class="muted">${esc(b.cargo)}${b.trips > 1 ? ", " + b.trips + " trips" : ""} · ${fmtDay(b.date)}${b.km ? " · " + b.km + " km" : ""}</div></div>
        <span class="badge ${tone}">${st}</span>
      </summary>
      <div class="bk-body">
        <div class="bk-route"><div><span class="pin-dot a"></span>${esc(b.pickup.name || "Pinned pickup")}</div><div><span class="pin-dot b"></span>${esc(b.drop.name || "Pinned drop-off")}</div>
          <a class="btn btn-ghost btn-sm" href="${gmap}" target="_blank" rel="noopener">Open route in Google Maps</a></div>
        <dl class="bk-facts">
          <dt>Client</dt><dd>${esc(c.name)}${c.company ? ", " + esc(c.company) : ""}</dd>
          <dt>Phone</dt><dd><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>${c.whatsapp ? " · prefers WhatsApp" : ""}</dd>
          ${c.email ? `<dt>Email</dt><dd>${esc(c.email)}</dd>` : ""}
          ${b.tonnes ? `<dt>Tonnes</dt><dd>${b.tonnes}</dd>` : ""}
          ${b.time ? `<dt>Time</dt><dd>${esc(b.time)}</dd>` : ""}
          ${b.notes ? `<dt>Notes</dt><dd>${esc(b.notes)}</dd>` : ""}
          ${b.quote ? `<dt>Quote</dt><dd><b>${ugx(b.quote.amountUgx)}</b> · valid to ${fmtDay(b.quote.validUntil)}${b.quote.note ? " · " + esc(b.quote.note) : ""}</dd>` : ""}
          ${b.payment ? `<dt>Payment</dt><dd>${esc(PLAN_TEXT[b.payment.plan] || "")}${b.payment.due ? ` · <b>${ugx(b.payment.due)}</b> by ${b.payment.method === "bank" ? "bank" : "Airtel Money"}${b.payment.txn ? " · ID " + esc(b.payment.txn) : ""}` : ""} · ${{ checking: "to check", received: "received", rejected: "not found", account: "on delivery" }[b.payment.status] || ""}${b.payment.balance ? ` · balance ${ugx(b.payment.balance)}${b.payment.balancePaidAt ? " paid" : " due on delivery"}` : ""}</dd>` : ""}
          ${b.clientAnswer && b.clientAnswer.note ? `<dt>Client said</dt><dd>${esc(b.clientAnswer.note)}</dd>` : ""}
          ${clientSeenRows(b).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}
          ${job ? `<dt>Load</dt><dd><a href="#trucks-jobs">${esc(job.code)}</a> · ${esc(TRIP_NAME[job.status] || label(job.status))}${tripTime(job, job.status) ? " · " + tripTime(job, job.status) : ""}${tripControls(job)}</dd>` : ""}
        </dl>
        ${b.payment && b.payment.status === "checking" ? `<div class="bk-pay">
          <b>Check ${b.payment.method === "bank" ? "the Stanbic account" : "Airtel Money"} for ${ugx(b.payment.due)}</b><div class="muted">Transaction ID ${esc(b.payment.txn)}${b.payment.payer ? " · from " + esc(b.payment.payer) : ""}</div>
          <div class="bk-actions"><button type="button" class="btn btn-primary btn-sm js-bkpay" data-id="${esc(b.id)}" data-kind="confirm">Payment received</button><button type="button" class="btn btn-ghost btn-sm js-bkpay" data-id="${esc(b.id)}" data-kind="reject">Not received</button></div>
        </div>` : ""}
        ${b.payment && b.payment.balance && !b.payment.balancePaidAt && b.jobId ? `<div class="bk-pay"><b>Balance on delivery: ${ugx(b.payment.balance)}</b>
          <div class="bk-actions"><button type="button" class="btn btn-primary btn-sm js-bkpay" data-id="${esc(b.id)}" data-kind="balance">Balance received</button></div></div>` : ""}
        <div class="bk-actions">
          <a class="btn btn-whatsapp btn-sm" href="${bookingWhatsApp(b)}" target="_blank" rel="noopener">${STAGE_BTN[bookingStage(b)] || "Message on WhatsApp"}</a>
          <button type="button" class="btn btn-ghost btn-sm js-copylink" data-link="${esc(bookingLink(b))}">Copy client link</button>
        </div>
        ${b.quote && ["quoted", "payment_check"].includes(b.status) ? `<button type="button" class="btn btn-ghost wide js-bkpay" data-id="${esc(b.id)}" data-kind="account" style="margin-top:10px">Book without payment (trusted client)</button>` : ""}
        ${canQuote && b.status !== "payment_check" ? `<details class="bk-quote"><summary class="btn btn-primary wide">${b.quote ? "Change the quote" : "Quote a price"}</summary><form data-form="book-quote" class="bk-form">
          <input type="hidden" name="id" value="${esc(b.id)}" />
          ${priceBox(b)}
          <div class="grid g2" style="margin-top:10px"><label class="lbl">${b.quote ? "New price" : "Price"} (UGX)<input class="field" name="amountUgx" required inputmode="numeric" value="${b.quote ? b.quote.amountUgx : ""}" /></label>
          <label class="lbl">Valid for<select class="field" name="validDays"><option value="1">1 day</option><option value="3" selected>3 days</option><option value="7">7 days</option></select></label></div>
          <label class="lbl" style="margin-top:10px">Note to client <span class="muted">(optional)</span><input class="field" name="note" maxlength="300" value="${b.quote ? esc(b.quote.note) : ""}" /></label>
          <button class="btn btn-primary wide" style="margin-top:10px">${b.quote ? "Update quote" : "Save quote"}</button>
        </form></details>` : ""}
        ${b.status === "accepted" ? `<button type="button" class="btn btn-steel wide js-bk-load" data-id="${esc(b.id)}" style="margin-top:10px">Create load and assign a driver</button>` : ""}
        ${canQuote ? `<details class="settings" style="margin-top:10px"><summary>Decline this booking</summary><form data-form="book-decline" style="margin-top:8px"><input type="hidden" name="id" value="${esc(b.id)}" /><label class="lbl">Reason the client will see <span class="muted">(optional)</span><input class="field" name="note" maxlength="300" placeholder="e.g. No truck free that day" /></label><button class="btn btn-ghost wide" style="margin-top:8px">Decline</button></form></details>` : ""}
        ${["declined", "client_declined"].includes(b.status) && !b.jobId ? `<button type="button" class="btn btn-ghost wide" data-act="trash_booking" data-id="${esc(b.id)}" style="margin-top:10px">Move to trash</button>` : ""}
        <p class="eyebrow" style="margin-top:14px">History</p>
        ${(b.history || []).slice().reverse().map((h) => `<div class="pay-line"><div><b>${esc(h.what)}</b><div class="muted">${whenShort(h.at)}${h.by ? " · " + esc(h.by) : ""}</div></div></div>`).join("")}
      </div>
    </details>`;
  };
  const n = (g) => all.filter((b) => !b.trashed && groups[g].includes(b.status)).length;
  if (one) return `
    <h1>Fleet</h1>
    ${fleetTabs("trucks-jobs")}
    <button type="button" class="btn btn-ghost btn-sm" id="bkBack" style="margin-top:14px">‹ Client loads</button>
    <div class="list" style="margin-top:12px">${card(one)}</div>`;
  return `
    <h1>Fleet</h1>
    ${fleetTabs("trucks-book")}
    ${loadsBar("book")}
    <div class="seg" style="margin-top:14px">
      ${[["open", "Open"], ["closed", "Closed"]].map(([k, t]) => `<button type="button" class="seg-btn ${tab === k ? "on" : ""}" data-bktab="${k}">${t}${n(k) ? ` <span class="count">${n(k)}</span>` : ""}</button>`).join("")}
    </div>
    <div class="list" style="margin-top:12px">${list.length ? list.map(card).join("") : `<div class="card item muted">${tab === "open" ? "No client requests waiting." : "Nothing here yet."}</div>`}</div>
    <details class="settings bk-setup" style="margin-top:16px"><summary>Your booking page &amp; pricing</summary>
    <div class="card item share-card" style="margin-top:10px">
      <div class="row keep" style="align-items:center"><div style="min-width:0"><b>Your booking page</b><div class="muted">${esc(pageUrl)}</div></div>
      <div style="display:flex;gap:6px"><button type="button" class="btn btn-ghost btn-sm js-copylink" data-link="${esc(pageUrl)}">Copy</button><a class="btn btn-whatsapp btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent("Hire a Sinotruk 8×4 dump truck with a driver from Conacrew Logistics. Pin your pickup and drop-off and get a quote: " + pageUrl)}">Share</a></div></div>
    </div>

    ${pricingCard()}
    </details>`;
}
function bindBookings() {
  document.querySelectorAll('a[href="#trucks-book"]').forEach((l) => { l.addEventListener("click", () => { if (sessionStorage.getItem("bkOnly")) { sessionStorage.removeItem("bkOnly"); if (location.hash === "#trucks-book") setTimeout(route, 0); } }); });
  const bkBack = document.getElementById("bkBack");
  if (bkBack) bkBack.onclick = () => { sessionStorage.removeItem("bkOnly"); sessionStorage.setItem("jobSrc", "client"); location.hash = "#trucks-jobs"; };
  document.querySelectorAll(".js-useprice").forEach((b) => { b.onclick = () => { const f = b.closest("form").querySelector("[name=amountUgx]"); f.value = b.dataset.price; f.focus(); }; });
  document.querySelectorAll("[data-bktab]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("bkTab", b.dataset.bktab); route(); }; });
  document.querySelectorAll(".js-copylink").forEach((b) => { b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.link); b.textContent = "Copied"; } catch (e) { prompt("Copy this link", b.dataset.link); } }; });
  document.querySelectorAll(".js-bkpay").forEach((b) => { b.onclick = async () => {
    const k = b.dataset.kind; const extra = {};
    if (k === "reject") { const why = prompt("What should the client see?", "We couldn't find this payment. Check the transaction ID and send it again."); if (why === null) return; extra.note = why; }
    if (k === "account" && !(await askYes("Book this client without payment? They pay the full price on delivery."))) return;
    if (k === "balance") { const ref = prompt("Paid how? Type a reference or leave blank for cash.", ""); if (ref === null) return; extra.reference = ref; extra.method = ref ? "airtel_money" : "cash"; }
    act("booking_payment", { id: b.dataset.id, kind: k, ...extra });
  }; });
  document.querySelectorAll(".js-bk-load").forEach((b) => { b.onclick = () => { sessionStorage.setItem("jobFromBooking", b.dataset.id); location.hash = "#trucks-new"; }; });
  const drop = document.getElementById("dropBooking");
  if (drop) drop.onclick = () => { sessionStorage.removeItem("jobFromBooking"); route(); };
}

function mediaBlock(issue) {
  const photos = issue.photos || [];
  const voice = issue.voice;
  return `
    ${photos.length ? `<div class="thumbs">${photos.map((src) => `<img src="${src}" alt="" />`).join("")}</div>` : ""}
    ${voice ? `<audio class="voice-play" controls src="${voice}" style="width:100%;margin-top:8px"></audio>${issue.voiceSec ? `<p class="muted">${issue.voiceSec}s</p>` : ""}` : ""}
  `;
}

const faultKey = (t) => String(t || "").replace(/ · (Not OK|Needs attention)$/, "").replace(/^tyre /i, "").trim().toLowerCase();
// earlier parts bought for the same fault or a part with the same name
function pastParts(i) {
  const k = faultKey(i.title); if (!k) return [];
  return (DATA.parts || []).filter((p) => p.issueId !== i.id && (faultKey(p.fault) === k || String(p.name).toLowerCase().includes(k) || k.includes(String(p.name).toLowerCase())));
}
const PART_USE = [
  ["brake chamber", "Turns air pressure into the push that applies the brakes."], ["slack adjuster", "Keeps the brake shoes the right distance from the drum."], ["brake pad", "Grips to slow and stop the wheel."], ["brake lining", "Grips the drum to slow and stop the wheel."], ["brake shoe", "Presses on the drum to slow and stop the wheel."], ["brake drum", "Turns with the wheel; the shoes press on it to stop."], ["brake valve", "Controls air going to the brakes when the pedal is pressed."], ["brake line", "Carries compressed air to the brakes."], ["air hose", "Carries compressed air to brakes and controls."], ["air compressor", "Makes the compressed air for brakes."], ["air dryer", "Takes water out of the brake air so valves don't rust or freeze."], ["air tank", "Stores compressed air for the brakes."],
  ["clutch plate", "Connects the engine to the gearbox to move off and change gears."], ["clutch disc", "Connects the engine to the gearbox to move off and change gears."], ["pressure plate", "Clamps the clutch plate so engine power reaches the gearbox."], ["release bearing", "Lets the clutch disengage when the pedal is pressed."], ["clutch booster", "Uses air to make the clutch pedal light."], ["clutch master", "Sends fluid pressure from the pedal to work the clutch."], ["gearbox", "Changes gears so the engine can pull at any speed."], ["gear lever", "Selects gears in the gearbox."],
  ["propeller shaft", "Carries power from the gearbox to the rear axles."], ["prop shaft", "Carries power from the gearbox to the rear axles."], ["cardan", "Carries power from the gearbox to the rear axles."], ["universal joint", "Lets the propeller shaft turn while the axle moves up and down."], ["u-joint", "Lets the propeller shaft turn while the axle moves up and down."], ["differential", "Splits power to the wheels and lets them turn at different speeds."], ["half shaft", "Carries power from the differential to the wheel."], ["axle", "Holds the wheels and carries the load."], ["wheel bearing", "Lets the wheel spin smoothly on the axle."], ["hub seal", "Keeps oil in and dirt out of the wheel hub."], ["oil seal", "Stops oil leaking out around a turning shaft."], ["wheel stud", "Holds the wheel onto the hub."],
  ["tyre", "Grips the road and carries the load."], ["tube", "Holds the air inside the tyre."], ["rim", "The wheel the tyre sits on."],
  ["leaf spring", "Carries the load and absorbs road bumps."], ["spring", "Carries the load and absorbs road bumps."], ["shock absorber", "Stops the truck bouncing after bumps."], ["centre bolt", "Holds the leaf spring pack together."], ["u-bolt", "Clamps the springs to the axle."], ["torque rod", "Keeps the rear axles lined up under power and braking."], ["bush", "Rubber cushion that stops metal parts knocking."],
  ["king pin", "Pivot that lets the front wheels turn for steering."], ["tie rod", "Links the two front wheels so they steer together."], ["drag link", "Links the steering box to the front wheels."], ["ball joint", "Flexible joint in the steering linkage."], ["steering box", "Turns the steering wheel into wheel movement."], ["power steering pump", "Pumps oil to make steering light."],
  ["radiator", "Cools the engine coolant."], ["water pump", "Pushes coolant through the engine and radiator."], ["thermostat", "Keeps the engine at the right temperature."], ["fan belt", "Drives the fan, water pump and alternator."], ["belt", "Drives engine accessories like the fan and alternator."], ["fan clutch", "Turns the cooling fan on when the engine gets hot."], ["coolant hose", "Carries coolant between engine and radiator."],
  ["alternator", "Charges the batteries while the engine runs."], ["starter", "Turns the engine over to start it."], ["battery", "Stores power to start the truck and run lights."], ["fuse", "Protects the wiring from overload."], ["relay", "Electric switch for lights, horn and starter."], ["wiring", "Carries power to lights and electrics."], ["headlight", "Lights the road at night."], ["bulb", "Gives light for lamps and indicators."], ["indicator", "Signals turns to other road users."], ["horn", "Warns other road users."], ["wiper", "Clears rain from the windscreen."], ["mirror", "Lets the driver see behind and beside the truck."],
  ["injector", "Sprays fuel into the engine cylinders."], ["injection pump", "Pressurises fuel and times it to the injectors."], ["fuel pump", "Moves diesel from the tank to the engine."], ["fuel filter", "Cleans dirt and water out of the diesel."], ["oil filter", "Cleans the engine oil."], ["air filter", "Stops dust getting into the engine."], ["turbo", "Pushes extra air into the engine for more power."], ["piston", "Moves in the cylinder to turn the crankshaft."], ["gasket", "Seals between engine parts so nothing leaks."], ["head gasket", "Seals the cylinder head to the engine block."], ["engine mount", "Holds the engine in place and absorbs vibration."], ["exhaust", "Carries engine fumes away."], ["silencer", "Quietens the exhaust."], ["engine oil", "Lubricates and cools the engine."], ["gear oil", "Lubricates the gearbox and axles."],
  ["hydraulic pump", "Makes oil pressure to lift the tipper body."], ["tipping cylinder", "Lifts the tipper body to offload."], ["hydraulic cylinder", "Lifts the tipper body to offload."], ["hydraulic hose", "Carries oil to lift the tipper."], ["pto", "Takes power from the gearbox to drive the tipper pump."], ["tailgate", "Back door of the tipper body; holds the load in."], ["body hinge", "Pivot the tipper body lifts on."],
];
function partUse(name) {
  const n = String(name || "").toLowerCase().trim(); if (!n) return "";
  const past = (DATA.parts || []).find((p) => String(p.name).toLowerCase().trim() === n && p.purpose); if (past) return past.purpose;
  let best = ""; PART_USE.forEach(([k, v]) => { if (n.includes(k) && k.length > best.length) best = k; });
  return best ? PART_USE.find((x) => x[0] === best)[1] : "";
}
const partCost = (p) => (p.partUgx != null ? Number(p.partUgx) || 0 : (p.qty || 1) * (p.priceUgx || 0));
function partRow(v) {
  v = v || {};
  // saved parts open as the total paid; "Use" from an old part brings its price each
  const mode = v.priceMode || (v.partUgx != null || v.id ? "total" : (v.qty || 1) > 1 ? "each" : "total");
  const pv = mode === "total" && v.id ? partCost(v) : v.priceUgx;
  return `<div class="part-row" data-pid="${esc(v.id || "")}">
    <div class="grid g2">
      <label class="lbl">Part<input class="field js-pname" data-p="name" list="partNames" placeholder="e.g. Brake chamber" value="${esc(v.name || "")}" /></label>
      <label class="lbl">What it does<input class="field js-puse" data-p="purpose" placeholder="Fills itself for common parts" value="${esc(v.purpose || "")}" /></label>
    </div>
    <p class="part-sub">Bought from</p>
    <div class="grid g2">
      <label class="lbl">Supplier<input class="field" data-p="supplier" list="partSups" placeholder="Shop / dealer" value="${esc(v.supplier || "")}" /></label>
      <label class="lbl">Supplier phone<input class="field" data-p="phone" inputmode="tel" placeholder="Optional" value="${esc(v.phone || "")}" /></label>
      <label class="lbl">Qty<input class="field js-pcalc" data-p="qty" inputmode="numeric" value="${esc(v.qty || 1)}" /></label>
      <label class="lbl">Price (UGX)<div class="price-pair"><input class="field js-pcalc" data-p="priceUgx" inputmode="numeric" placeholder="0" value="${pv ? esc(pv) : ""}" /><select class="field js-pcalc" data-p="priceMode"><option value="total" ${mode === "total" ? "selected" : ""}>Total</option><option value="each" ${mode === "each" ? "selected" : ""}>Each</option></select></div></label>
    </div>
    <p class="part-line js-pline"></p>
    <p class="part-sub">Fixed by</p>
    <div class="grid g2">
      <label class="lbl">Mechanic / garage<input class="field" data-p="fixedBy" list="partFixers" placeholder="Name" value="${esc(v.fixedBy || "")}" /></label>
      <label class="lbl">Mechanic phone<input class="field" data-p="fixerPhone" inputmode="tel" placeholder="Optional" value="${esc(v.fixerPhone || "")}" /></label>
      <label class="lbl">Charged (UGX)<input class="field js-pcalc" data-p="chargeUgx" inputmode="numeric" placeholder="0" value="${v.chargeUgx ? esc(v.chargeUgx) : ""}" /></label>
    </div>
    <div class="part-foot"><label class="part-cam">📷 Photo (optional)<input type="file" accept="image/*" capture="environment" class="js-pphoto" hidden /></label><img class="part-thumb" alt="" hidden /><button type="button" class="btn btn-ghost btn-sm js-delpart">Remove</button></div>
  </div>`;
}
function repairForm(i, label) {
  const past = pastParts(i).slice(0, 3);
  return `<details class="settings" style="margin-top:10px"><summary>${label || "Mark repaired"}</summary>
        <form data-form="repair" data-id="${esc(i.id)}" style="margin-top:10px">
          ${past.length ? `<div class="part-past"><p class="eyebrow">Fixed before</p>${past.map((p) => `<div class="part-past-row"><div><b>${esc(p.name)}</b><span>${fmtDay(p.date)} · ${esc((DATA.trucks.find((t) => t.id === p.truckId) || {}).plate || "")}</span><span>Bought: ${esc(p.supplier || "—")}${p.phone ? " · " + esc(p.phone) : ""} · ${(p.qty || 1) > 1 ? p.qty + " for " + ugx(partCost(p)) : ugx(partCost(p))}</span>${p.fixedBy || p.chargeUgx ? `<span>Fixed by: ${esc(p.fixedBy || "—")}${p.fixerPhone ? " · " + esc(p.fixerPhone) : ""} · ${ugx(p.chargeUgx || 0)}</span>` : ""}</div><button type="button" class="btn btn-ghost btn-sm js-reusepart" data-v="${esc(JSON.stringify({ name: p.name, purpose: p.purpose, supplier: p.supplier, phone: p.phone, priceUgx: Math.round(partCost(p) / (p.qty || 1)), priceMode: "each", fixedBy: p.fixedBy, fixerPhone: p.fixerPhone, chargeUgx: p.chargeUgx }))}">Use</button></div>`).join("")}</div>` : ""}
          <p class="eyebrow" style="margin-top:4px">Parts</p>
          <div class="js-parts"></div>
          <button type="button" class="btn btn-ghost btn-sm js-addpart">＋ Add part</button>
          <div class="grid g2" style="margin-top:10px">
            ${dateField("date", "Date fixed")}
            <label class="lbl">Note<input class="field" name="note" placeholder="What was done" /></label>
          </div>
          <input type="hidden" class="js-src-amt" name="costUgx" value="0" />
          <p class="part-total">Total <b class="js-ptotal">UGX 0</b></p>
          <label class="check" style="margin-top:8px"><input type="checkbox" name="invest" value="1" /> Big job · adds value to the truck (investment)</label>
          ${advSource("trucking", { noPayee: true })}
          <button class="btn btn-primary wide" style="margin-top:10px">Save repair</button>
        </form>
      </details>`;
}
function bindPartForms() {
  document.querySelectorAll('form[data-form="repair"], form[data-form="repair-edit"]').forEach((form) => {
    if (form.dataset.pb) return; form.dataset.pb = "1";
    const box = form.querySelector(".js-parts"), amt = form.querySelector(".js-src-amt"), out = form.querySelector(".js-ptotal");
    const n = (v) => Number(String(v || "").replace(/[^\d.]/g, "")) || 0;
    const calc = () => {
      let t = 0;
      box.querySelectorAll(".part-row").forEach((r) => { const q = Math.max(1, n(r.querySelector('[data-p="qty"]').value) || 1), pr = n(r.querySelector('[data-p="priceUgx"]').value), each = r.querySelector('[data-p="priceMode"]').value === "each", tot = each ? q * pr : pr; t += tot + n(r.querySelector('[data-p="chargeUgx"]').value); r.querySelector(".js-pline").textContent = !pr ? "" : q === 1 ? `Part ${ugx(tot)}` : each ? `${q} × ${ugx(pr)} = ${ugx(tot)}` : `${q} for ${ugx(tot)} · about ${ugx(Math.round(tot / q))} each`; });
      amt.value = t; out.textContent = ugx(t); amt.dispatchEvent(new Event("input"));
    };
    const add = (v) => {
      box.insertAdjacentHTML("beforeend", partRow(v)); const r = box.lastElementChild;
      r.querySelectorAll(".js-pcalc").forEach((x) => x.addEventListener("input", calc));
      r.querySelector(".js-delpart").onclick = () => { r.remove(); calc(); };
      const nm = r.querySelector(".js-pname"), use = r.querySelector(".js-puse");
      nm.addEventListener("change", () => { if (!use.value.trim() || use.dataset.auto) { const u = partUse(nm.value); if (u) { use.value = u; use.dataset.auto = "1"; } } });
      use.addEventListener("input", () => { delete use.dataset.auto; });
      const f = r.querySelector(".js-pphoto"), th = r.querySelector(".part-thumb");
      f.onchange = async () => { const file = f.files[0]; r._photo = file ? await compressPhoto(file) : ""; th.hidden = !r._photo; if (r._photo) th.src = r._photo; };
      if (v && v.photo) { th.src = v.photo; th.hidden = false; }
      calc();
    };
    form.querySelector(".js-addpart").onclick = () => add();
    form.querySelectorAll(".js-reusepart").forEach((b) => { b.onclick = () => { box.querySelectorAll(".part-row").forEach((r) => { if (!r.querySelector('[data-p="name"]').value.trim()) r.remove(); }); try { add(JSON.parse(b.dataset.v)); } catch (e) { add(); } }; });
    const pids = (form.dataset.pids || "").split(",").filter(Boolean), have = (DATA.parts || []).filter((p) => pids.includes(p.id));
    if (have.length) have.forEach((p) => add(p)); else add();
  });
}
function readParts(form) {
  return [...form.querySelectorAll(".part-row")].map((r) => { const o = { photo: r._photo || "", pid: r.dataset.pid || "" }; r.querySelectorAll("[data-p]").forEach((x) => { o[x.dataset.p] = x.value.trim(); }); return o; }).filter((o) => o.name);
}
function repairEditForm(i) {
  const r = i.repair || {}, today = r.date || todayYmd();
  const legacy = !(r.partIds || []).length && (r.costUgx || r.garage);
  return `<details class="settings" style="margin-top:8px"><summary>Edit repair</summary>
    <form data-form="repair-edit" data-id="${esc(i.id)}" data-pids="${esc((r.partIds || []).join(","))}" style="margin-top:10px">
      ${legacy ? `<p class="muted">Saved before parts were added (${ugx(r.costUgx || 0)}). Enter it as parts and fixing.</p>` : ""}
      <div class="js-parts"></div>
      <button type="button" class="btn btn-ghost btn-sm js-addpart">＋ Add part</button>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Date fixed<input class="field" type="date" name="date" value="${esc(today)}" /></label>
        <label class="lbl">Note<input class="field" name="note" value="${esc(r.note || "")}" /></label>
      </div>
      <input type="hidden" class="js-src-amt" value="0" />
      <p class="part-total">Total <b class="js-ptotal">UGX 0</b></p>
      <label class="check" style="margin-top:8px"><input type="checkbox" name="invest" value="1" ${r.invest ? "checked" : ""} /> Big job · adds value to the truck (investment)</label>
      <button class="btn btn-primary wide" style="margin-top:10px">Save changes</button>
    </form></details>`;
}
// what a repair cost: parts + fixing = total, then each part
function repairCost(i) {
  const r = i.repair || {}, ps = (DATA.parts || []).filter((p) => (r.partIds || []).includes(p.id));
  const partsUgx = ps.reduce((t, p) => t + partCost(p), 0), fixUgx = ps.reduce((t, p) => t + (p.chargeUgx || 0), 0) + (r.labourUgx || 0);
  const split = ps.length || r.labourUgx;
  return `<div class="rep-cost">
    <div class="rep-cost-top"><span>Repaired ${fmtDay(r.date)}${r.garage ? " · " + esc(r.garage) : ""}</span></div>
    <div class="rep-cost-sum">${split ? `<div><span>Parts</span><b>${ugx(partsUgx)}</b></div><div><span>Fixing</span><b>${ugx(fixUgx)}</b></div>` : ""}<div class="tot"><span>Total cost</span><b>${ugx(r.costUgx || 0)}</b></div></div>
    ${ps.map((p) => `<div class="rep-cost-part"><b>${esc(p.name)}${(p.qty || 1) > 1 ? " × " + p.qty : ""}</b>
      <div><span>Part${p.supplier ? " · " + esc(p.supplier) : ""}</span><b>${ugx(partCost(p))}</b></div>
      <div><span>Fixing${p.fixedBy ? " · " + esc(p.fixedBy) : ""}</span><b>${ugx(p.chargeUgx || 0)}</b></div></div>`).join("")}
    ${r.labourUgx ? `<div class="rep-cost-part"><div><span>Labour</span><b>${ugx(r.labourUgx)}</b></div></div>` : ""}
    ${r.editedAt ? `<p class="muted" style="margin:6px 0 0;font-size:11px">Edited ${fmtDay(r.editedAt)} · ${esc(r.editedBy || "")}</p>` : ""}
    ${DATA.me.role === "admin" ? repairEditForm(i) : ""}
  </div>`;
}
let partsTidied = false;
function tidyPartsOnce() {
  if (partsTidied || !DATA || DATA.role !== "admin") return; partsTidied = true;
  const keep = new Set(); (DATA.issues || []).forEach((i) => ((i.repair || {}).partIds || []).forEach((x) => keep.add(x)));
  if ((DATA.parts || []).some((p) => !keep.has(p.id))) act("tidy_parts", {}).catch(() => {});
}
function viewParts() {
  const all = DATA.parts || [], q = (sessionStorage.getItem("partQ") || "").toLowerCase();
  const groups = {};
  all.forEach((p) => { const k = String(p.name).trim().toLowerCase(); (groups[k] = groups[k] || []).push(p); });
  const keys = Object.keys(groups).filter((k) => !q || k.includes(q) || groups[k].some((p) => [p.supplier, p.fixedBy, p.purpose].some((x) => String(x || "").toLowerCase().includes(q)) || faultKey(p.fault).includes(q)))
    .sort((a, b) => String(groups[b][0].date).localeCompare(String(groups[a][0].date)));
  const plate = (id) => (DATA.trucks.find((t) => t.id === id) || {}).plate || "";
  const spend = all.reduce((t, p) => t + partCost(p), 0), labour = all.reduce((t, p) => t + (p.chargeUgx || 0), 0);
  return `
    <div class="grid g2" style="margin-top:12px"><div class="card kpi steel"><span class="eyebrow">Parts bought</span><b>${ugx(spend)}</b></div><div class="card kpi steel"><span class="eyebrow">Mechanics paid</span><b>${ugx(labour)}</b></div></div>
    <input class="field js-partq" type="search" placeholder="Search part, supplier, mechanic or fault" value="${esc(sessionStorage.getItem("partQ") || "")}" style="margin-top:12px" />
    <div class="list" style="margin-top:12px">${keys.map((k) => { const l = groups[k], last = l[0], trucks = new Set(l.map((p) => p.truckId)).size, shot = l.find((p) => p.photo);
      return `<details class="card item part-card">
        <summary><div class="row"><div style="display:flex;gap:10px;align-items:center">${shot ? `<img class="part-ico" src="${shot.photo}" alt="" />` : `<div class="part-ico">🔧</div>`}<div><b>${esc(last.name)}</b>${last.purpose || partUse(last.name) ? `<div class="part-use">${esc(last.purpose || partUse(last.name))}</div>` : ""}<div class="muted">${esc(last.supplier || "No supplier")}${last.phone ? ` · <a href="tel:${esc(last.phone)}">${esc(last.phone)}</a>` : ""}</div></div></div><div style="text-align:right"><b>${ugx(Math.round(partCost(last) / (last.qty || 1)))}</b><div class="muted" style="font-size:11px">each</div><div class="muted">${l.length}× · ${trucks} truck${trucks > 1 ? "s" : ""}</div></div></div></summary>
        ${l.map((p) => `<div class="part-hist"><div><b>${fmtDay(p.date)} · ${esc(plate(p.truckId))}</b><span>${esc(p.fault || "")}${p.garage ? " · " + esc(p.garage) : ""}</span><span>Bought: ${esc(p.supplier || "—")}${p.phone ? " · " + esc(p.phone) : ""} · ${(p.qty || 1) > 1 ? (p.qty + " for " + ugx(partCost(p))) : ugx(partCost(p))}</span>${p.fixedBy || p.chargeUgx ? `<span>Fixed by: ${esc(p.fixedBy || "—")}${p.fixerPhone ? ` · <a href="tel:${esc(p.fixerPhone)}">${esc(p.fixerPhone)}</a>` : ""} · ${ugx(p.chargeUgx || 0)}</span>` : ""}<span>Total ${ugx(p.totalUgx || 0)}</span></div>${p.photo ? `<img src="${p.photo}" alt="" />` : ""}</div>`).join("")}
      </details>`; }).join("") || `<div class="card item muted">${q ? "No match." : "Parts appear here when a repair is saved."}</div>`}</div>`;
}
// the repair item that belongs to one part of one inspection (or the open one it was merged into)
function issueFor(r, part) {
  const l = DATA.issues || [];
  return l.find((i) => i.inspectionId === r.id && i.part === part) || l.find((i) => i.truckId === r.truckId && i.part === part && (String(i.date) <= String(r.date)) && (!["fixed", "closed"].includes(i.status) || String((i.repair || {}).date || "") >= String(r.date)));
}
function inspNeedsAction(r) {
  const bad = Object.keys(r.items || {}).filter((k) => r.items[k] === "fail" || r.items[k] === "warn");
  if (!bad.length) return !r.reviewedAt;
  return bad.some((k) => { const i = issueFor(r, k); return !i || !["fixed", "closed"].includes(i.status); });
}
function viewReports() {
  setTimeout(tidyPartsOnce, 0);
  const list = DATA.issues || [];
  const tab = sessionStorage.getItem("repTab") || "fix";
  const toFix = list.filter((i) => !["fixed", "closed"].includes(i.status)).sort((a, b) => (b.severity === "urgent") - (a.severity === "urgent") || String(b.date).localeCompare(String(a.date)));
  const done = list.filter((i) => ["fixed", "closed"].includes(i.status)).sort((a, b) => String((b.repair || {}).date || b.date).localeCompare(String((a.repair || {}).date || a.date)));
  const spent = done.reduce((t, i) => t + ((i.repair || {}).costUgx || 0), 0);
  const card = (i) => {
    const t = DATA.trucks.find((x) => x.id === i.truckId), d = DATA.drivers.find((x) => x.id === i.driverId), r = i.repair;
    return `<div class="card item rep-card ${i.status === "open" ? "flash" : ""}">
      <div class="row"><div><p class="eyebrow">${fmtDay(i.date)} · ${esc(t?.plate || "")} · ${esc(d?.name || i.by || "")}</p><b>${esc(i.title)}</b></div><span>${r ? `<span class="badge green">Repaired</span>` : i.severity === "urgent" ? `<span class="badge red">Urgent</span>` : `<span class="badge gold">To fix</span>`}</span></div>
      ${i.note ? `<p style="margin-top:8px">${esc(i.note)}</p>` : ""}
      ${mediaBlock(i)}
      ${i.seenAgain ? `<p class="muted" style="margin-top:6px">Seen again on ${i.seenAgain} later inspection${i.seenAgain > 1 ? "s" : ""}${i.lastSeen ? " · last " + fmtDay(i.lastSeen) : ""}</p>` : ""}
      ${(i.replies || []).map((x) => `<p class="muted" style="margin-top:6px"><b>Next:</b> ${esc(x.text)}</p>`).join("")}
      ${r ? repairCost(i) + `${r.note ? `<p class="muted" style="margin-top:6px">${esc(r.note)}</p>` : ""}` : `
      ${repairForm(i)}
      ${i.inspectionId ? `<button type="button" class="btn btn-ghost btn-sm js-unshop" data-id="${esc(i.id)}" style="margin-top:8px">↩ Back to inspection</button>` : ""}
      <details class="rep-reply"><summary>Reply to the driver</summary><form data-form="reply-issue" data-id="${i.id}" style="margin-top:8px"><div class="grid g2"><input class="field" name="text" required placeholder="Next step for the driver" /><button class="btn btn-ghost">Send</button></div></form></details>`}
      ${i.source === "inspection" ? `<p class="rep-src">From inspection · ${fmtDay(i.date)}</p>` : i.source === "office" ? `<p class="rep-src">Added by the office</p>` : `<p class="rep-src">Reported by ${esc(i.by || "driver")}</p>`}
    </div>`;
  };
  return `
    <h1>Fleet</h1>
    ${fleetTabs("trucks-issues")}
    <details class="card team-row" style="margin-top:12px">
      <summary><div class="avatar">＋</div><div style="flex:1"><b>Add a repair</b></div></summary>
      <form data-form="add-repair" style="margin-top:12px">
        <div class="grid g2">
          <label class="lbl">Truck<select class="field" name="truckId" required>${(DATA.trucks || []).map((t) => `<option value="${esc(t.id)}">${esc(t.plate)}</option>`).join("")}</select></label>
          <label class="lbl">Problem<input class="field" name="title" required placeholder="e.g. Gearbox noise" /></label>
        </div>
        <label class="lbl" style="margin-top:10px">Note<input class="field" name="note" placeholder="Optional" /></label>
        <label class="check" style="margin-top:10px"><input type="checkbox" name="urgent" value="1" /> Urgent</label>
        <button class="btn btn-primary wide" style="margin-top:10px">Add to To fix</button>
      </form>
    </details>
    <div class="seg seg-sm" style="margin-top:12px"><button type="button" class="seg-btn ${tab === "fix" ? "on" : ""}" data-reptab="fix">To fix${toFix.length ? " · " + toFix.length : ""}</button><button type="button" class="seg-btn ${tab === "done" ? "on" : ""}" data-reptab="done">Repaired${done.length ? " · " + done.length : ""}</button><button type="button" class="seg-btn ${tab === "parts" ? "on" : ""}" data-reptab="parts">Parts${(DATA.parts || []).length ? " · " + DATA.parts.length : ""}</button></div>
    <datalist id="partNames">${[...new Set((DATA.parts || []).map((p) => p.name))].map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    <datalist id="partFixers">${[...new Set((DATA.parts || []).map((p) => p.fixedBy).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    <datalist id="partSups">${[...new Set((DATA.parts || []).map((p) => p.supplier).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    ${tab === "done" && spent ? `<p class="muted" style="margin:10px 0 0">Spent on repairs so far: <b>${ugx(spent)}</b></p>` : ""}
    ${tab === "parts" ? viewParts() : `<div class="list" style="margin-top:12px">${(tab === "fix" ? toFix : done).map(card).join("") || `<div class="card item muted">${tab === "fix" ? "Nothing to fix." : "No repairs yet."}</div>`}</div>`}`;
}

function viewDrive(page, taskId) {
  const next = { booked: "to_pickup", to_pickup: "loading", loading: "en_route", en_route: "delivered" };
  const nextLabel = { to_pickup: "Start trip", loading: "Arrived at pickup", en_route: "Loaded, leaving", delivered: "Delivered" };
  const myId = DATA.me.driverId;
  const jobs = (DATA.jobs || []).filter((j) => j.driverId === myId);
  const tasks = (DATA.fleetTasks || []).filter((t) => t.driverId === myId && !["done", "cancelled"].includes(t.status));
  const notes = (DATA.notifications || []).filter((n) => n.status === "unread");
  const floats = DATA.disbursements || [];
  const pendingMoney = floats.filter((f) => f.status === "sent").length;
  const dw = driverWaiting();
  const side = tabMenu([
    ["#drive", "Desk", "drive", dw.notes],
    ["#drive-day", "Today", "drive-day"],
    ["#drive-jobs", "Loads", "drive-jobs", dw.jobs],
    ["#drive-paid", "Paid loads", "drive-paid"],
    ["#drive-pay", "My pay", "drive-pay"],
    ["#drive-tasks", "Tasks", "drive-tasks", dw.tasks],
    ["#drive-report", "Inspect", "drive-report"],
    ["#drive-fuel", "Fuel", "drive-fuel"],
    ["#drive-docs", "Docs", "drive-docs"],
    ["#drive-money", "Float", "drive-money", toConfirm("trucking").length],
  ], page);

  const desk = `
    <h1>Desk</h1>
    <div class="notice-bar">
      <p class="eyebrow">From the office</p>
      ${notes.length ? notes.map((n) => n.taskId ? `<p>${n.text || n.title || "New notice"}</p>` : `<div class="note-line flash"><p>${esc(n.text || n.title || "New notice")}</p><button type="button" class="btn btn-ghost btn-sm" data-act="read_note" data-id="${esc(n.id)}">Got it</button></div>`).join("") : ""}
      ${tasks.length ? `<a href="#drive-tasks">${tasks.length} task${tasks.length === 1 ? "" : "s"} from the office</a>` : ""}
      ${pendingMoney ? `<a href="#drive-money">${pendingMoney} payment${pendingMoney === 1 ? "" : "s"} to confirm</a>` : ""}
      ${!notes.length && !tasks.length && !pendingMoney ? `<p class="muted">No new notices</p>` : ""}
    </div>
    <div class="card item" style="margin-top:14px">
      <div class="row"><div><b>${DATA.truck ? DATA.truck.plate : "No unit"}</b><p class="muted">${DATA.truck ? DATA.truck.model + " · " + DATA.truck.odometerKm.toLocaleString() + " km" : ""}</p></div>${DATA.truck ? badge(DATA.truck.status) : ""}</div>
    </div>
    <div class="card item" id="liveStatus" style="margin-top:10px"></div>
    <a class="card item dl-open" href="#drive-day"><span><b>Today's log</b><span class="muted">${dayLogHint()}</span></span><span class="dl-go">Fill in ›</span></a>
    <div class="desk-grid">
      <a class="card item" href="#drive-report"><b>Inspect</b></a>
      <a class="card item" href="#drive-jobs"><b>Loads</b><p class="muted">${jobs.filter(j=>!isPaid(j)).length} open</p></a>
      <a class="card item" href="#drive-paid"><b>Paid loads</b><p class="muted">${jobs.filter(isPaid).length} saved</p></a>
      <a class="card item" href="#drive-pay"><b>My pay</b><p class="muted">${ugx(paySums(DATA.payStubs).ytd)} YTD · ${owedTo("driver", { ...(DATA.driver || {}), id: DATA.me.driverId }, DATA.payStubs, DATA).waiting.length} waiting</p></a>
      <a class="card item" href="#drive-tasks"><b>Tasks</b><p class="muted">${tasks.length} open</p></a>
      <a class="card item" href="#drive-money"><b>Float</b><p class="muted">${pendingMoney} to confirm</p></a>
      <a class="card item" href="#drive-docs"><b>Docs</b></a>
    </div>`;

  const money = driverAdvanceView();

  const taskPanel = driverTasksView();

  const report = `
    <h1>Inspect report</h1>
    <form class="card item" data-form="inspect" style="margin-top:14px">
      <p class="eyebrow">${DATA.truck ? DATA.truck.plate : "Unit"}</p>
      <input class="field" name="odometerKm" placeholder="Odometer km" style="margin-top:8px" value="${DATA.truck ? DATA.truck.odometerKm : ""}" />
      ${inspectForm()}
      <input class="field" name="note" placeholder="Note" style="margin-top:12px" />
      <div style="margin-top:12px" class="js-voice-if-bad" hidden>${voiceBox("🎙 Voice note")}</div>
      <button class="btn btn-primary wide" style="margin-top:12px">Send inspect</button>
    </form>
    <div class="list" style="margin-top:14px">
      ${(DATA.inspections || []).map((r) => `<div class="card item"><div class="row"><div><b>${r.date}</b><p class="muted">${r.odometerKm || 0} km</p></div>${badge(r.status === "fail" ? "fail" : r.status === "warn" ? "warning" : "pass")}</div>
        ${r.voice ? `<audio class="voice-play" controls src="${r.voice}" style="width:100%;margin-top:8px"></audio>` : ""}
      </div>`).join("")}
    </div>`;

  const jobPanel = `
    <h1>My loads</h1>
    <details class="card team-row" style="margin-top:14px">
    <summary><div class="avatar">＋</div><div style="flex:1"><b>Add a load</b></div></summary>
    <form data-form="driver-load" class="form-card" style="margin-top:12px">
      <div class="grid g2">
        <label class="lbl">Client<select class="field js-contractor" name="contractorId">${(DATA.contractors || []).map((c) => `<option value="${c.id}">${esc(c.name)}${c.phone ? " · " + esc(c.phone) : ""}</option>`).join("")}<option value="new">＋ New client</option></select></label>
      </div>
      <div class="grid g2 js-new-contractor new-client" style="display:none">
        <label class="lbl">Client name<input class="field" name="contractorName" placeholder="Company or person" autocomplete="off" /></label>
        <label class="lbl">Client phone<input class="field" name="contractorPhone" inputmode="tel" placeholder="07XX XXX XXX" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Material${cargoSelect("")}</label>
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Pickup place<input class="field js-pv" required placeholder="e.g. Kigo quarry" /></label>
        <label class="lbl">Drop-off place<input class="field js-dv" required placeholder="e.g. Mukono site" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Pickup time<input class="field" type="datetime-local" name="pickupAt" /></label>
        <label class="lbl">Drop-off time <span class="muted">(optional)</span><input class="field" type="datetime-local" name="dropAt" /></label>
      </div>
      <input type="hidden" name="origin" class="js-origin" />
      <input type="hidden" name="destination" class="js-dest" />
      <p class="muted js-route" style="margin-top:8px"></p>
      <button type="button" class="btn btn-ghost btn-sm" id="useGps" style="margin-top:4px">Use my truck's GPS for distance</button>
      <input type="hidden" name="kmToPickup" class="js-dead" />
      <input type="hidden" name="kmHaul" class="js-haul" />
      <div class="pin-pick" role="group" aria-label="Map pin"><button type="button" class="pin-btn on js-pinmode" data-pin="pick"><span class="pdot a"></span>Pickup</button><button type="button" class="pin-btn js-pinmode" data-pin="drop"><span class="pdot b"></span>Drop-off</button></div>
      <div id="routeMap" style="height:240px;margin-top:8px;border-radius:14px"></div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Distance (km)<input class="field js-km" name="km" inputmode="decimal" /></label>
        <label class="lbl">Fuel needed (L)<input class="field js-litres" name="fuelLitres" readonly placeholder="Worked out" /></label>
      </div>
      <label class="check" style="margin-top:10px"><input type="checkbox" name="payBasis" value="tonne" /> Weighed in tonnes</label>
      <input type="hidden" class="js-diesel" name="dieselUgxPerLitre" value="${DATA.dieselDefaultUgx || 7200}" />
      <input type="hidden" class="js-fuel" name="fuelCostUgx" />
      <button class="btn btn-primary wide" style="margin-top:14px">Add load</button>
    </form>
    </details>
    <div class="list" style="margin-top:14px">
      ${jobs.filter((j) => !isPaid(j)).length ? jobs.filter((j) => !isPaid(j)).map((j) => {
        const c = DATA.contractors.find((x) => x.id === j.contractorId);
        const n = next[j.status];
        const dir = j.pickupPin && j.dropPin ? `https://www.google.com/maps/dir/?api=1&origin=${j.pickupPin.lat},${j.pickupPin.lng}&destination=${j.dropPin.lat},${j.dropPin.lng}&travelmode=driving` : "";
        const pin = (p) => p && p.lat ? `<a class="dl-map" href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener">Map</a>` : "";
        const when = (v) => v ? new Date(v).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
        const litres = j.payBasis === "count" && j.clientFuel ? "" : Number(j.fuelLitres) || (j.km ? estimateTripFuel((Number(j.kmToPickup) || 0) + Number(j.km), Number(j.km), (DATA.trucks || []).find((t) => t.id === j.truckId) || 370, 5200).litres : 0);
        return `<div class="card item dl-card ${newOfficeLoad(j) ? "flash" : ""}">
          <div class="dl-head"><b>${esc(j.cargo || "Load")}</b><span class="muted">${esc(j.code || "")}</span></div>
          <div class="dl-rows">
            <div class="dl-row"><span>Client</span><b>${esc(c ? c.name : "—")}</b>${c && c.phone ? `<a class="dl-map" href="tel:${esc(c.phone)}">Call</a>` : ""}</div>
            <div class="dl-row"><span><i class="pdot a"></i>Pickup</span><b>${esc(j.origin || "—")}${j.pickupAt ? `<small>${when(j.pickupAt)}</small>` : ""}</b>${pin(j.pickupPin)}</div>
            <div class="dl-row"><span><i class="pdot b"></i>Drop-off</span><b>${esc(j.destination || "—")}${j.dropAt ? `<small>${when(j.dropAt)}</small>` : ""}</b>${pin(j.dropPin)}</div>
            <div class="dl-row dl-two"><div><span>Distance</span><b>${j.km ? j.km + " km" : "—"}</b></div><div><span>Fuel needed</span><b>${j.payBasis === "count" && j.clientFuel ? "Client fuel" : litres ? litres + " L" : "—"}</b></div></div>
          </div>
          ${dir ? `<a class="btn btn-ghost wide" style="margin-top:10px" href="${dir}" target="_blank" rel="noopener">Directions</a>` : ""}
          ${j.notes ? `<p class="muted" style="margin:8px 0 0">${esc(j.notes)}</p>` : ""}
          ${j.payBasis === "tonne" ? (j.scaleTicket ? `<div class="dl-row dl-weigh"><span>Weighed</span><b>${j.tonnesDelivered || 0} t</b><img src="${j.scaleTicket}" alt="Scale ticket" /></div>` : `<form data-form="scale" data-id="${j.id}" style="margin-top:10px"><div class="grid g2"><label class="lbl">Tonnes after weighing<input class="field" name="tonnes" required inputmode="decimal" /></label><label class="lbl">Scale ticket photo<input class="field" name="ticket" type="file" accept="image/*" capture="environment" required /></label></div><button class="btn btn-steel wide" style="margin-top:8px">Save weight</button></form>`) : ""}
        ${j.payBasis === "count" ? tripPanel(j, "driver") : ""}
        ${j.source === "driver" && !j.fromOffice && !j.bookingId ? `<button class="btn btn-ghost wide" style="margin-top:8px" data-act="trash_job" data-id="${j.id}">Remove</button>` : ""}
        ${n && j.payBasis !== "count" ? `<div class="trip-now">${badge(j.status)}${tripTime(j, j.status) ? ` <span class="muted">${tripTime(j, j.status)}</span>` : ""}</div><button class="btn btn-steel wide" style="margin-top:10px" data-act="update_job" data-id="${j.id}" data-status="${n}">${nextLabel[n]}</button>` : ""}
        </div>`;
      }).join("") : `<div class="card item">None</div>`}
    </div>`;

  const paidPanel = `
    <h1>Paid loads</h1>
    <div class="list" style="margin-top:14px">
      ${jobs.filter(isPaid).length ? jobs.filter(isPaid).map((j) => loadFold(j, badge("paid"))).join("") : `<div class="card item">None saved</div>`}
    </div>`;

  const payPanel = `<h1>My pay</h1>${myPayView("driver")}`;

  const fuel = driverFuelView();

  const panel = page === "drive-task" ? driverTaskReply(taskId) : { drive: desk, "drive-day": page === "drive-day" ? viewDriveDay() : "", "drive-money": money, "drive-tasks": taskPanel, "drive-report": report, "drive-jobs": jobPanel, "drive-paid": paidPanel, "drive-pay": payPanel, "drive-fuel": fuel, "drive-docs": page === "drive-docs" ? viewDocs("trucking") : "" }[page] || desk;
  return `<div class="desk">${side}<div class="desk-main">${panel}</div></div>`;
}

function caneTabs(on) {
  return tabMenu([
    ["#cane", "Buys", "cane"],
    ["#cane-new", "New", "cane-new"],
    ["#cane-sell", "Sell", "cane-sell"],
    ["#cane-spend", "Float", "cane-spend", toConfirm("sugarcane").length],
    ["#cane-docs", "Docs", "cane-docs"],
    ["#cane-pay", "Pay", "cane-pay"],
  ], on);
}

function viewCane() {
  const k = DATA.kpis || {};
  return `
    <h1>Cane</h1>
    ${caneTabs("cane")}
    <div class="sum-strip"><span>Bought <b>${tonnes(k.bought)}</b></span><span>Weighed <b>${tonnes(k.sold)}</b></span><span>Owe sellers <b class="${k.oweSellers ? "gold-t" : ""}">${ugx(k.oweSellers)}</b></span><span>Mill owes <b class="${k.millOwes ? "gold-t" : ""}">${ugx(k.millOwes)}</b></span></div>
    <div class="card" style="margin-top:14px;overflow:auto">
      <table>
        <thead><tr><th>Seller</th><th></th><th>t</th><th>Buy</th><th></th></tr></thead>
        <tbody>
          ${DATA.caneBuys.map((b) => {
            const s = DATA.sellers.find((x) => x.id === b.sellerId);
            return `<tr>
              <td><a href="#cane/${b.id}"><b>${s?.name || ""}</b></a><div class="muted">${b.location}</div></td>
              <td>${b.type === "acre" ? b.acres + " ac" : b.tripsAgreed + " trips"}</td>
              <td>${tonnes(b.millTonnes || b.expectedTonnes)}</td>
              <td>${ugx(b.buyPriceUgx)}</td>
              <td>${badge(b.status)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>`;
}

function viewNewCane() {
  return `
    <h1>Cane</h1>
    ${caneTabs("cane-new")}
    <form class="card item" data-form="cane" style="margin-top:14px">
      <input type="hidden" name="type" value="acre" />
      <div class="tabs" style="margin-top:0">
        <button type="button" class="btn btn-primary" id="type-acre">Bought by the acre</button>
        <button type="button" class="btn btn-ghost" id="type-trip">Bought by the trip</button>
      </div>
      <div class="grid g2" style="margin-top:12px">
        <label class="lbl">Seller<select class="field js-seller" name="sellerId">${DATA.sellers.map((s) => `<option value="${s.id}">${esc(s.name)}${s.phone ? " · " + esc(s.phone) : ""}</option>`).join("")}<option value="new" ${DATA.sellers.length ? "" : "selected"}>＋ New seller</option></select></label>
        <label class="lbl">Location<input class="field" name="location" required placeholder="e.g. Kamuli" /></label>
      </div>
      <div class="grid g2 js-new-seller" style="margin-top:10px" ${DATA.sellers.length ? "hidden" : ""}>
        <label class="lbl">New seller name<input class="field" name="sellerName" /></label>
        <label class="lbl">Seller phone<input class="field" name="sellerPhone" inputmode="tel" placeholder="07XX XXX XXX" /></label>
      </div>
      <div class="grid g2 acre-only" style="margin-top:10px">
        <label class="lbl">Acres<input class="field" name="acres" inputmode="decimal" /></label>
      </div>
      <div class="grid g2 trip-only" style="margin-top:10px;display:none">
        <label class="lbl">Trips agreed<input class="field" name="tripsAgreed" inputmode="numeric" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px"><label class="lbl">Buy price (UGX)<input class="field" name="buyPriceUgx" required inputmode="numeric" placeholder="0" /></label>${dateField("date", "Date bought")}</div>
      <button class="btn btn-primary wide" style="margin-top:12px">Save buy</button>
    </form>`;
}

function viewCaneId(id) {
  const b = DATA.caneBuys.find((x) => x.id === id);
  if (!b) return "<p>Not found.</p>";
  const s = DATA.sellers.find((x) => x.id === b.sellerId);
  const m = DATA.mills.find((x) => x.id === b.millId);
  const L = landed(b);
  const sale = b.millSaleUgx || 0;
  const steps = ["booked", "cutting", "loading", "in_transit", "weighed", "seller_paid", "settled"];
  return `
    ${caneTabs("cane")}
    <div class="row" style="margin-top:8px"><h1>${s?.name || ""}</h1>${badge(b.status)}</div>
    <p class="muted">${b.location} · ${b.type === "acre" ? b.acres + " ac" : b.tripsAgreed + " trips"}</p>
    <div class="card" style="margin-top:14px;overflow:auto">
      <table>
        <tbody>
          <tr><td>Tonnes</td><td><b>${tonnes(b.millTonnes || b.expectedTonnes)}</b></td></tr>
          <tr><td>Seller</td><td>${ugx(b.buyPriceUgx)}</td></tr>
          <tr><td>Cut / load</td><td>${ugx(b.cuttingCostUgx)} / ${ugx(b.loadingCostUgx)}</td></tr>
          <tr><td>Diesel</td><td>${b.transportKm} km · ${b.fuelLitres} L · ${ugx(b.fuelUgx)}</td></tr>
          <tr><td>Landed</td><td><b>${ugx(L.totalCost)}</b>${L.perTonne ? " · " + ugx(L.perTonne) + "/t" : ""}</td></tr>
          ${sale ? `<tr><td>Mill</td><td class="ok">${ugx(sale)} · ${ugx(sale - L.totalCost)}</td></tr>` : ""}
        </tbody>
      </table>
    </div>
    <div class="chips" style="margin-top:12px">
      ${steps.map((st) => `<button class="chip ${b.status === st ? "on" : ""}" data-act="update_cane_buy" data-id="${b.id}" data-status="${st}">${label(st)}</button>`).join("")}
    </div>
    ${!b.millTonnes ? `<form class="card item" data-form="mill" data-id="${b.id}" style="margin-top:14px"><div class="grid g2"><input class="field" name="millTonnes" required placeholder="Tonnes" /><input class="field" name="millPriceUgx" placeholder="${m?.priceUgxPerTonne || "UGX/t"}" /></div><button class="btn btn-primary wide" style="margin-top:10px">Save weight</button></form>` : ""}
    ${!b.sellerPaid ? (DATA.me.role === "admin" ? `<p class="muted" style="margin-top:10px"><span class="badge red">Seller not paid</span> · pay on <a href="#money-owed" class="js-owedpay">Money › Owed</a></p>` : `<form class="card item" data-form="pay-seller" data-id="${b.id}" style="margin-top:10px"><b>Pay seller ${ugx(b.buyPriceUgx)}</b>${advSource("sugarcane", { noPayee: true, useSpent: true, need: b.buyPriceUgx })}<button class="btn btn-primary wide" style="margin-top:10px">Pay seller</button></form>`) : ""}`;
}


function viewCaneSell() {
  const sales = DATA.caneSales || [];
  const mills = DATA.mills || [];
  return `
    <h1>Cane</h1>
    ${caneTabs("cane-sell")}
    <details class="card team-row ns-add" style="margin-top:12px"><summary><div class="avatar">＋</div><div style="flex:1"><b>New sale to the mill</b></div></summary>
      <form data-form="cane-sale" style="margin-top:12px">
      <p class="form-step">Sale to the mill</p>
      <div class="grid g2">
        <label class="lbl">Mill<select class="field js-mill" name="millId">${mills.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join("")}<option value="new" ${mills.length ? "" : "selected"}>＋ New mill</option></select></label>
        ${dateField("date", "Sale date")}
      </div>
      <label class="lbl js-new-mill" style="margin-top:10px" ${mills.length ? "hidden" : ""}>New mill name<input class="field" name="millName" placeholder="e.g. Kakira Sugar" /></label>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Tonnes<input class="field" name="tonnes" id="saleT" required inputmode="decimal" placeholder="0" /></label>
        <label class="lbl">Price per tonne (UGX)<input class="field" name="pricePerTonne" id="saleP" required inputmode="numeric" value="${CANE_PRICE_T}" /></label>
      </div>
      <p class="sum-line" id="saleSum">Total UGX 0</p>
      <div class="grid g2">
        <label class="lbl">Mill paid by<select class="field" name="method">${methodOptions("bank")}</select></label>
        <label class="lbl">For cane buy <span class="muted">(optional)</span><select class="field" name="buyId"><option value="">— Not linked —</option>${(DATA.caneBuys || []).map((b) => `<option value="${b.id}">${esc(b.location || b.id)} · ${b.acres ? b.acres + " ac" : (b.tripsAgreed || 0) + " trips"}</option>`).join("")}</select></label>
      </div>
      <p class="form-step">Costs for this sale</p>
      <div class="grid g2">
        <label class="lbl">Cutting cost (UGX) <span class="muted">· ${ugx(CANE_CUT_T)}/t</span><input class="field" name="cuttingCostUgx" id="saleCut" inputmode="numeric" placeholder="Worked out from tonnes" /></label>
        <label class="lbl">Loading cost (UGX)<input class="field" name="loadingCostUgx" inputmode="numeric" placeholder="0" /></label>
        <label class="lbl">Transport cost (UGX)<input class="field" name="transportUgx" inputmode="numeric" placeholder="0" /></label>
        <label class="lbl">Fuel cost (UGX)<input class="field" name="fuelUgx" inputmode="numeric" placeholder="0" /></label>
      </div>
      <label class="lbl" style="margin-top:10px">Note <span class="muted">(optional)</span><input class="field" name="note" /></label>
      <button class="btn btn-primary wide" style="margin-top:14px">Save sale</button>
    </form></details>
    <div class="card" style="margin-top:14px;overflow:auto">
      <table>
        <thead><tr><th>Date</th><th>t</th><th>Total</th><th>Costs</th><th>Net</th></tr></thead>
        <tbody>
          ${sales.map((x)=>{ const c = saleCosts(x); return `<tr class="js-editsale" data-id="${esc(x.id)}" tabindex="0" title="Tap to edit"><td>${fmtDay(x.date)}<div class="muted">${ugx(x.pricePerTonne)}/t${x.note ? " · " + esc(x.note) : ""}</div></td><td>${x.tonnes}</td><td><b>${ugx(x.amountUgx)}</b></td><td>${c ? ugx(c) : "—"}<div class="muted">${x.cuttingCostUgx ? "cut " + ugx(x.cuttingCostUgx) : ""}</div></td><td><b class="${x.amountUgx - c < 0 ? "neg" : "pos"}">${ugx(x.amountUgx - c)}</b><div class="muted">Edit ›</div></td></tr>`; }).join("") || `<tr><td colspan="5" class="muted">None</td></tr>`}
        </tbody>
      </table>
    </div>`;
}

function viewRequests() {
  const list = DATA.moneyRequests || [];
  return `
    <h1>Money</h1>
    ${moneyTabs("requests")}
    <div class="list" style="margin-top:14px">
      ${list.length ? list.map((r) => `<div class="card item">
        <div class="row"><div><p class="eyebrow">${r.date} · ${r.tag} · ${r.by}</p><b>${ugx(r.totalUgx)}</b></div>${badge(r.status)}</div>
        <p class="muted" style="margin-top:6px">${r.note||""}</p>
        ${(r.lines||[]).map((l)=>`<p>${l.activity} · ${ugx(l.amountUgx)}</p>`).join("")}
        ${r.status === "open" ? `<div class="grid g2" style="margin-top:10px"><button class="btn btn-primary" data-act="decide_request" data-id="${r.id}" data-status="approved">Approve</button><button class="btn btn-ghost" data-act="decide_request" data-id="${r.id}" data-status="rejected">Reject</button></div>` : ""}
      </div>`).join("") : `<div class="card item">None</div>`}
    </div>`;
}

function farmTabs(on) {
  return tabMenu([
    ["#passion", "Blocks", "passion"],
    ["#field", "Work", "field"],
    ["#passion-sell", "Sell", "passion-sell"],
    ["#passion-spend", "Float", "passion-spend", toConfirm("passion").length],
    ["#passion-docs", "Docs", "passion-docs"],
    ["#passion-pay", "Pay", "passion-pay"],
  ], on);
}
function works() { return DATA.farmWorks || []; }
function lastWork(blockId, kind) {
  return works().find((w) => w.blockId === blockId && w.kind === kind);
}

function viewPassion() {
  const k = DATA.kpis || {};
  const kinds = ["harvest", "prune", "spray", "fertilize", "weed"];
  return `
    <h1>Passion</h1>
    ${farmTabs("passion")}
    <div class="sum-strip"><span>In stock <b>${k.stockKg ?? DATA.stockKg ?? 0} kg</b></span><span>Picked <b>${k.harvestedKg || 0} kg</b></span><span>Sold <b>${k.soldKg || 0} kg</b></span><span>Work cost <b>${ugx(k.workCost || 0)}</b></span></div>
    <div class="card" style="margin-top:14px;overflow:auto">
      <table>
        <thead><tr><th>Block</th><th>Harvest</th><th>Prune</th><th>Spray</th><th>Fertilize</th><th>Weed</th></tr></thead>
        <tbody>
          ${DATA.blocks.map((b) => `<tr>
            <td><b>${b.id}</b><div class="muted">${b.acres} ac</div></td>
            ${kinds.map((kind) => {
              const w = lastWork(b.id, kind);
              return `<td><a href="#field/${kind}">${w ? w.date : "—"}</a></td>`;
            }).join("")}
          </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
}

function viewField() {
  const kinds = [
    ["harvest", "Harvest", "Kg picked"],
    ["prune", "Prune", "What was pruned"],
    ["spray", "Spray", "Chemical used"],
    ["fertilize", "Fertilize", "Fertilizer used"],
    ["weed", "Weed", "What was weeded"],
  ];
  const kind = (parseRoute().work && kinds.some((k) => k[0] === parseRoute().work)) ? parseRoute().work : "harvest";
  const meta = kinds.find((k) => k[0] === kind);
  const rows = works().filter((w) => w.kind === kind);
  const cost = rows.reduce((s, w) => s + (Number(w.costUgx) || 0), 0);
  const kg = rows.reduce((s, w) => s + (Number(w.kg) || 0), 0);
  const extra = kind === "harvest"
    ? `<input class="field" name="kg" required placeholder="Kg picked" />`
    : `<input class="field" name="note" placeholder="${meta[2]}" />`;
  return `
    <h1>Passion</h1>
    ${farmTabs("field")}
    <label class="menu-box"><span>Activity</span>
      <select class="field" id="workKind">
        ${kinds.map(([v, l]) => `<option value="${v}" ${v === kind ? "selected" : ""}>${l}</option>`).join("")}
      </select>
    </label>
    <div class="sum-strip"><span>${meta[1]} records <b>${rows.length}</b></span><span>Cost <b>${ugx(cost)}</b></span>${kind === "harvest" ? `<span>Picked <b>${kg} kg</b></span>` : ""}</div>
    ${(() => { const free = (DATA.disbursements || []).filter((f) => f.tag === "passion").reduce((a, f) => a + (f.usages || []).reduce((b, u) => b + unassignedOf(u), 0), 0), onHand = (DATA.disbursements || []).filter((f) => f.tag === "passion" && f.status !== "closed" && f.status !== "sent").reduce((a, f) => a + advLeft(f).left, 0);
      return `<p class="muted fl-avail">Float available: <b>${ugx(advAvailable("passion", true))}</b></p>`; })()}
    <details class="card team-row ns-add" style="margin-top:12px"><summary><div class="avatar">＋</div><div style="flex:1"><b>Log ${meta[1].toLowerCase()}</b></div></summary>
      <form data-form="farm-work" style="margin-top:12px">
      <p class="eyebrow">${meta[1]}</p>
      <input type="hidden" name="kind" value="${kind}" />
      <div class="tabs" style="margin-top:8px" id="blockPick">
        ${(() => { const bl = (DATA.blocks || []).length ? DATA.blocks.map((b) => b.id) : ["B1", "B2", "B3", "B4"]; const pre = bl.includes(sessionStorage.getItem("workBlock")) ? sessionStorage.getItem("workBlock") : bl[0]; return bl.map((id) => `<button type="button" class="block-btn ${id === pre ? "on" : ""}" data-block="${esc(id)}">${esc(id)}</button>`).join(""); })()}
      </div>
      <input type="hidden" name="blockId" value="${esc((() => { const bl = (DATA.blocks || []).length ? DATA.blocks.map((b) => b.id) : ["B1", "B2", "B3", "B4"]; return bl.includes(sessionStorage.getItem("workBlock")) ? sessionStorage.getItem("workBlock") : bl[0]; })())}" />
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Date<input class="field" name="date" type="date" value="${todayYmd()}" max="${todayYmd()}" /></label>
        <label class="lbl">Cost (UGX)<input class="field js-src-amt" name="costUgx" inputmode="numeric" placeholder="0" /></label>
      </div>
      ${advSource("passion", { useSpent: true })}
      <div style="margin-top:10px">${extra}</div>
      <button class="btn btn-passion wide" style="margin-top:10px">Save ${meta[1].toLowerCase()}</button>
    </form></details>
    <div class="card" style="margin-top:14px;overflow:auto">
      <table>
        <thead><tr><th>Date</th><th>Block</th><th>${kind === "harvest" ? "Kg" : meta[2]}</th><th>Cost</th></tr></thead>
        <tbody>
          ${rows.map((w) => `<tr class="js-editwork" data-id="${esc(w.id)}" tabindex="0"><td>${fmtDay(w.date)}<div class="muted">Edit ›</div></td><td>${w.blockId}</td><td>${kind === "harvest" ? (w.kg || 0) + " kg" : (w.note || "—")}</td><td>${ugx(w.costUgx)}${w.costUgx ? `<div class="muted">${w.paidFrom === "mixed" ? "float + cash" : w.paidFrom === "spent_advance" || w.paidFrom === "advance" || w.floatId ? "advance" : "cash on hand"}</div>` : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">No ${meta[1].toLowerCase()} yet</td></tr>`}
        </tbody>
      </table>
    </div>`;
}

function viewPassionSell() {
  const stock = DATA.kpis?.stockKg ?? DATA.stockKg ?? 0;
  const sales = DATA.fruitSales || [];
  return `
    <h1>Passion</h1>
    ${farmTabs("passion-sell")}
    <div class="sum-strip"><span>Can sell <b>${stock} kg</b></span><span>Sales this week <b>${ugx(DATA.kpis?.weekSales || 0)}</b></span></div>
    <details class="card team-row ns-add" style="margin-top:12px"><summary><div class="avatar">＋</div><div style="flex:1"><b>New sale</b></div></summary>
      <form data-form="sale" style="margin-top:12px">
      <p class="form-step">New sale</p>
      <div class="grid g2">
        <label class="lbl">Buyer<input class="field" name="buyer" required placeholder="Name or market" /></label>
        ${dateField("date", "Sale date")}
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Kg sold<input class="field" name="kg" required inputmode="decimal" placeholder="0" /></label>
        <label class="lbl">Total sale (UGX)<input class="field" name="amountUgx" required inputmode="numeric" placeholder="0" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Amount received now (UGX)<input class="field" name="paidUgx" inputmode="numeric" placeholder="Leave empty if paid in full" /></label>
        <label class="lbl">Paid by<select class="field" name="payMethod">${methodOptions("cash")}</select></label>
      </div>
      <p class="form-step">Sale costs <span class="muted">(optional)</span></p>
      <div class="grid g2">
        <label class="lbl">Cost (UGX)<input class="field" name="expenseUgx" inputmode="numeric" placeholder="e.g. transport, sacks" /></label>
        <label class="lbl">What was it for<input class="field" name="expenseNote" /></label>
      </div>
      <button class="btn btn-passion wide" style="margin-top:14px">Save sale</button>
    </form></details>
    <div class="card" style="margin-top:14px;overflow:auto">
      <table>
        <thead><tr><th>Buyer</th><th>Kg</th><th>Sale</th><th>Paid</th><th>Expense</th></tr></thead>
        <tbody>
          ${sales.map((x) => `<tr>
            <td>${x.buyer}<div class="muted">${x.date}</div></td>
            <td>${x.kg}</td>
            <td>${ugx(x.amountUgx)}</td>
            <td>${ugx(x.paidUgx || 0)}</td>
            <td>${ugx(x.expenseUgx || 0)}${x.expenseNote ? `<div class="muted">${x.expenseNote}</div>` : ""}</td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
}

// ───────────── Dates ─────────────
function todayYmd() { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function dateField(name, labelText, opts) {
  const o = opts || {};
  return `<label class="lbl">${labelText || "Date"}<input class="field" type="date" name="${name || "date"}" ${o.optional ? "" : `value="${todayYmd()}" required`} ${o.future ? "" : `max="${todayYmd()}"`} ${o.min ? `min="${o.min}"` : ""} /></label>`;
}

// ───────────── Docs (per business) ─────────────
const DOC_TYPES = [["receipt", "Receipt"], ["invoice", "Invoice"], ["quotation", "Quotation"], ["contract", "Contract / agreement"], ["licence", "Licence / permit / insurance"], ["truck_papers", "Truck papers (logbook etc.)"], ["delivery", "Delivery note / weighbridge"], ["statement", "Bank / MoMo statement"], ["payslip", "Payslip / pay record"], ["other", "Other"]];
const DOC_EXPIRES = ["licence", "contract", "truck_papers"];
const DOC_HOME = { trucking: "#trucks-docs", sugarcane: "#cane-docs", passion: "#passion-docs" };
function docTypes(tag) {
  if (DATA && DATA.me && DATA.me.role === "driver") return DOC_TYPES.filter(([k]) => ["receipt", "delivery", "licence", "truck_papers", "other"].includes(k));
  return DOC_TYPES.filter(([k]) => k !== "truck_papers" || tag === "trucking");
}
const DOC_EXAMPLE = { trucking: "e.g. Shell fuel receipt", sugarcane: "e.g. Kakira mill weighbridge slip", passion: "e.g. Fertilizer receipt, Block B2" };
function docTypeName(k) { return (DOC_TYPES.find(([v]) => v === k) || [, "Other"])[1]; }
function autoDocs(tag) {
  // receipts and papers already captured elsewhere in the app
  const out = [];
  (DATA.disbursements || []).filter((f) => (f.tag || "trucking") === tag).forEach((f) => (f.usages || []).forEach((u) => {
    if (u.photo) out.push({ id: "au-" + u.id, auto: true, type: "receipt", title: catLabel(tag, u.category) + (u.payeeName ? " · " + u.payeeName : ""), date: u.date, amountUgx: u.amountUgx, party: u.payeeName, file: u.photo, source: "Float spending" });
  }));
  if (tag === "trucking") {
    (DATA.fuelLogs || []).forEach((l) => { if (l.photo) out.push({ id: "af-" + l.id, auto: true, type: "receipt", title: "Fuel · " + (l.station || "station"), date: l.date, amountUgx: l.amountUgx, party: l.station, file: l.photo, source: "Fuel log" }); });
    (DATA.jobs || []).forEach((j) => {
      if (j.scaleTicket) out.push({ id: "as-" + j.id, auto: true, type: "delivery", title: "Weighbridge · Load " + (j.code || j.id), date: j.deliveredAt || j.startDate || "", file: j.scaleTicket, source: "Load" });
      if (j.invoice) out.push({ id: "ai-" + j.id, auto: true, type: "invoice", title: "Invoice · Load " + (j.code || j.id), date: j.invoicedAt || "", amountUgx: j.incomeUgx || j.rateUgx, file: j.invoice, source: "Load" });
    });
  }
  return out;
}
function docFromTeam(x) { return !x.auto && x.byRole && x.byRole !== "admin"; }
function docsWaiting(tag) { return (DATA.docs || []).filter((x) => (!tag || x.tag === tag) && docFromTeam(x) && !x.seenAt).length; }
function docCard(x) {
  const isPdf = /^data:application\/pdf|[?&]t=application%2Fpdf/.test(String(x.file || ""));
  const today = todayYmd(), in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const exp = x.expiry ? (x.expiry < today ? ["red", "Expired " + fmtDay(x.expiry)] : x.expiry <= in30 ? ["gold", "Expires " + fmtDay(x.expiry)] : ["green", "Valid to " + fmtDay(x.expiry)]) : null;
  const link = linkText(x);
  const canDel = !x.auto && (DATA.me.role === "admin" || x.byId === DATA.me.id) && !DATA.viewingAs;
  const office = DATA.me.role === "admin";
  const fresh = office && docFromTeam(x) && !x.seenAt;
  return `<div class="card doc-card ${fresh ? "flash" : ""}">
    <button type="button" class="doc-thumb js-open-doc" data-doc="${esc(x.id)}">${isPdf ? `<span class="pdf">PDF</span>` : `<img src="${x.file}" alt="" />`}</button>
    <div class="doc-info">
      <b>${esc(x.title)}</b>
      <div class="muted">${esc(docTypeName(x.type))} · ${fmtDay(x.date)}${x.number ? " · No. " + esc(x.number) : ""}</div>
      ${x.party || x.amountUgx ? `<div class="muted">${x.party ? esc(x.party) : ""}${x.party && x.amountUgx ? " · " : ""}${x.amountUgx ? ugx(x.amountUgx) : ""}</div>` : ""}
      ${link ? `<div class="muted">${esc(link)}</div>` : ""}
      ${office && docFromTeam(x) ? `<div class="muted">From ${esc(x.by || "team")} · ${whenShort(x.addedAt)}</div>` : ""}
      <div class="doc-tags">${exp ? `<span class="badge ${exp[0]}">${exp[1]}</span>` : ""}${x.auto ? `<span class="badge blue">${esc(x.source)}</span>` : ""}${fresh && !DATA.viewingAs ? `<button type="button" class="btn btn-primary btn-sm" data-act="seen_doc" data-id="${esc(x.id)}">Seen</button>` : ""}</div>
    </div>
    ${canDel ? `<button type="button" class="linkbtn js-del-doc" data-id="${esc(x.id)}" aria-label="Remove">✕</button>` : ""}
  </div>`;
}
function viewDocs(tag) {
  const typeF = sessionStorage.getItem("docType." + tag) || "";
  const q = (sessionStorage.getItem("docQ." + tag) || "").toLowerCase();
  const mine = (DATA.docs || []).filter((x) => x.tag === tag);
  const all = mine.concat(autoDocs(tag)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const list = all.filter((x) => (!typeF || x.type === typeF) && (!q || [x.title, x.party, x.number, x.note].join(" ").toLowerCase().includes(q)));
  const today = todayYmd(), in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const expiring = mine.filter((x) => x.expiry && x.expiry <= in30);
  const counts = {}; all.forEach((x) => { counts[x.type] = (counts[x.type] || 0) + 1; });
  window.__docs = Object.fromEntries(all.map((x) => [x.id, x]));
  const driver = DATA.me.role === "driver";
  const head = tag === "sugarcane" ? caneTabs("cane-docs") : tag === "passion" ? farmTabs("passion-docs") : "";
  return `${head}
    <h1>${driver ? "My docs" : { trucking: "Fleet", sugarcane: "Cane", passion: "Passion" }[tag] + " · Docs"}</h1>
    ${expiring.length ? `<div class="card item req-box" style="margin-top:10px"><p class="eyebrow">Expiring or expired</p>${expiring.map((x) => `<div class="pay-line"><b>${esc(x.title)}</b><span class="badge ${x.expiry < today ? "red" : "gold"}">${x.expiry < today ? "Expired" : "Expires"} ${fmtDay(x.expiry)}</span></div>`).join("")}</div>` : ""}
    ${DATA.viewingAs ? "" : `<details class="card team-row" style="margin-top:10px">
      <summary><div class="avatar">＋</div><div style="flex:1"><b>Add a document</b></div></summary>
      <form data-form="doc" data-tag="${tag}" style="margin-top:12px">
        <div class="grid g2">
          <label class="lbl">Type<select class="field js-doc-type" name="type">${docTypes(tag).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
          <label class="lbl">Name<input class="field" name="title" required placeholder="${DOC_EXAMPLE[tag] || ""}" /></label>
        </div>
        <div class="grid g3" style="margin-top:10px">
          ${dateField("date", "Document date")}
          <label class="lbl">Amount (UGX)<input class="field" name="amountUgx" inputmode="numeric" placeholder="Optional" /></label>
          <label class="lbl">Doc number<input class="field" name="number" placeholder="Optional" /></label>
        </div>
        <div class="grid g2" style="margin-top:10px">
          <label class="lbl">Supplier / customer<input class="field" name="party" placeholder="Optional" /></label>
          <span class="js-doc-exp">${dateField("expiry", "Expiry date", { optional: true, future: true })}</span>
        </div>
        <div class="grid g2" style="margin-top:10px">
          ${tag === "trucking" && !driver ? `<label class="lbl">Truck<select class="field" name="truckId"><option value="">— None —</option>${(DATA.trucks || []).map((t) => `<option value="${esc(t.id)}">${esc(t.plate)}</option>`).join("")}</select></label>` : ""}
          ${linkSelect(tag)}
        </div>
        <label class="lbl" style="margin-top:10px">Photo or PDF<input class="field js-doc-file" type="file" accept="image/*,application/pdf" capture="environment" required /></label>
        <div class="thumbs js-doc-prev"></div>
        <label class="lbl" style="margin-top:10px">Note<input class="field" name="note" placeholder="Optional" /></label>
        <button class="btn btn-primary wide" style="margin-top:12px">Save document</button>
      </form>
    </details>`}
    <div class="doc-tools">
      <input class="field js-doc-q" placeholder="Search name, supplier, number" value="${esc(sessionStorage.getItem("docQ." + tag) || "")}" data-tag="${tag}" />
      <div class="seg seg-sm doc-seg"><button type="button" class="seg-btn ${!typeF ? "on" : ""}" data-doctype="" data-tag="${tag}">All ${all.length}</button>${docTypes(tag).filter(([k]) => counts[k]).map(([k, l]) => `<button type="button" class="seg-btn ${typeF === k ? "on" : ""}" data-doctype="${k}" data-tag="${tag}">${l.split(" ")[0].replace("/", "")} ${counts[k]}</button>`).join("")}</div>
    </div>
    <div class="list" style="margin-top:10px">${list.length ? list.map(docCard).join("") : `<div class="card item muted">No documents${typeF || q ? " match" : " yet"}.</div>`}</div>`;
}
function openDataUrl(url) {
  if (!String(url).startsWith("data:")) { window.open(url, "_blank", "noopener"); return; }
  try {
    const [head, b64] = String(url).split(",");
    const mime = (head.match(/data:([^;]+)/) || [])[1] || "application/octet-stream";
    const bin = atob(b64); const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const href = URL.createObjectURL(new Blob([arr], { type: mime }));
    const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  } catch (e) { notice("Could not open this file."); }
}
function readDocFile(file) {
  return new Promise((resolve) => {
    if (/^image\//.test(file.type)) {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => { const sc = Math.min(1, 1500 / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.72)); };
      img.onerror = () => resolve(""); img.src = url; return;
    }
    if (file.size > 1100000) { notice("This PDF is too big (over 1 MB). Take a photo of it instead."); resolve(""); return; }
    const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => resolve(""); r.readAsDataURL(file);
  });
}
function bindDocs() {
  document.querySelectorAll(".js-open-doc").forEach((b) => { b.onclick = () => { const x = (window.__docs || {})[b.dataset.doc]; if (x) openDataUrl(x.file); }; });
  document.querySelectorAll("[data-doctype]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("docType." + b.dataset.tag, b.dataset.doctype); route(); }; });
  document.querySelectorAll(".js-doc-q").forEach((i) => { i.onchange = () => { sessionStorage.setItem("docQ." + i.dataset.tag, i.value); route(); }; });
  document.querySelectorAll(".js-del-doc").forEach((b) => { b.onclick = async () => { if ((await askYes("Remove this document?"))) act("delete_doc", { id: b.dataset.id }).catch(() => {}); }; });
  document.querySelectorAll("form[data-form=doc]").forEach((f) => {
    const t = f.querySelector(".js-doc-type"), e = f.querySelector(".js-doc-exp");
    const sync = () => { e.style.display = DOC_EXPIRES.includes(t.value) ? "" : "none"; };
    t.onchange = sync; sync();
    const inp = f.querySelector(".js-doc-file"), prev = f.querySelector(".js-doc-prev");
    inp.onchange = async () => {
      if (!inp.files[0]) return;
      const data = await readDocFile(inp.files[0]);
      inp.dataset.src = data; inp.dataset.name = inp.files[0].name; inp.dataset.mime = inp.files[0].type;
      prev.innerHTML = !data ? "" : data.startsWith("data:application/pdf") ? `<span class="pdf small">PDF · ${esc(inp.files[0].name)}</span>` : `<img src="${data}" alt="" />`;
    };
  });
}

// ───────────── Money › Flow: one ledger for every shilling ─────────────
const FLOW_TYPES = [["", "All"], ["income", "Income"], ["spending", "Spending"], ["advance", "Floats"], ["payroll", "Payroll"], ["return", "Returns"]];
function flowType(c, floats) {
  if (c.direction === "in") return c.category === "advance_return" ? "return" : "income";
  if (c.category === "employee_pay") return "payroll";
  if (c.refId && floats[c.refId]) return "advance";
  return "spending";
}
function periodRange(p) {
  const t = new Date(); t.setHours(12, 0, 0, 0);
  const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const today = ymd(t);
  if (p === "week") { const s = new Date(t); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); return [ymd(s), today, "This week"]; }
  if (p === "month") return [today.slice(0, 8) + "01", today, "This month"];
  if (p === "lastmonth") { const s = new Date(t.getFullYear(), t.getMonth() - 1, 1, 12), e = new Date(t.getFullYear(), t.getMonth(), 0, 12); return [ymd(s), ymd(e), "Last month"]; }
  if (p === "quarter") { const s = new Date(t.getFullYear(), Math.floor(t.getMonth() / 3) * 3, 1, 12); return [ymd(s), today, "This quarter"]; }
  if (p === "year") return [t.getFullYear() + "-01-01", today, "This year"];
  if (p === "custom") { const f = sessionStorage.getItem("flowFrom") || today.slice(0, 8) + "01", to = sessionStorage.getItem("flowTo") || today; return [f, to, fmtDay(f) + " – " + fmtDay(to)]; }
  return ["0000-00-00", "9999-99-99", "All time"];
}
// what counts in Money in / Money out: income, spending (incl. what was spent from floats) and payroll.
// Sending a float, moving it to someone else, or getting leftover back only moves the company's own money.
function countsInTotals(c) { return c._type === "income" || c._type === "spending" || c._type === "payroll"; }
function advanceSpendRows() {
  const out = [];
  (DATA.disbursements || []).forEach((f) => {
    const p = recipientOf(f), who = p ? p.name : "";
    (f.usages || []).forEach((u) => out.push({ id: "use-" + u.id, date: u.date || f.date, direction: "out", amountUgx: Number(u.amountUgx) || 0, tag: f.tag || "trucking", category: u.category, note: u.note || "", payeeName: u.payeeName || "", payeePhone: u.payeePhone || "", bankName: u.bankName || "", bankAccount: u.bankAccount || "", reference: u.reference || "", method: u.method || "cash", truckId: u.truckId || f.truckId || "", jobId: u.jobId || "", blockId: u.blockId || "", caneBuyId: u.caneBuyId || "", invest: !!u.invest, by: u.by || "", byId: u.byId || "", at: u.at || "", driverId: f.toDriverId || "", userId: f.toUserId || "", fromAdvance: who, floatId: f.id, useId: u.id, efrisNo: u.efrisNo || "", supplierTin: u.supplierTin || "", _type: "spending" }));
    if (f.movedFrom) { const src = (DATA.disbursements || []).find((x) => x.id === f.movedFrom); const sp = src ? recipientOf(src) : null; out.push({ id: "mv-" + f.id, date: f.date, direction: "out", amountUgx: Number(f.amountUgx) || 0, tag: f.tag || "trucking", category: "moved", note: "Leftover moved" + (sp ? " from " + sp.name : "") + (who ? " to " + who : ""), payeeName: who, method: "moved", floatId: f.id, _type: "advance" }); }
  });
  return out;
}
function flowRows(biz, type, period, q) {
  const floats = Object.fromEntries((DATA.disbursements || []).map((f) => [f.id, f]));
  const [from, to] = periodRange(period);
  return (DATA.cash || []).map((c) => ({ ...c, _type: flowType(c, floats) })).concat(advanceSpendRows())
    .filter((c) => (!biz || c.tag === biz || (biz === "overhead" && !["trucking", "sugarcane", "passion"].includes(c.tag))) && (!type || c._type === type) && String(c.date || "") >= from && String(c.date || "") <= to)
    .filter((c) => !q || [c.note, c.payeeName, c.reference, catLabel(c.tag, c.category), cashRef(c)].join(" ").toLowerCase().includes(q))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
function moneyOutThere(biz) {
  // money held by people, owed to us, we owe
  const holding = (DATA.disbursements || []).filter((f) => f.status !== "closed" && advLeft(f).left > 0 && (!biz || f.tag === biz)).map((f) => { const p = recipientOf(f); return { who: p ? p.name : "—", tag: f.tag, amt: advLeft(f).left, date: f.date }; });
  const owedUs = [];
  if (!biz || biz === "trucking") (DATA.jobs || []).filter((j) => (["delivered", "invoiced"].includes(j.status) || j.invoice) && !isPaid(j)).forEach((j) => { const c = (DATA.contractors || []).find((x) => x.id === j.contractorId); owedUs.push({ jobId: j.id, what: "Load " + (j.code || j.id), who: c ? c.name : "", amt: j.incomeUgx || j.rateUgx || 0, tag: "trucking", date: j.deliveredAt || j.invoicedAt || "" }); });
  if (!biz || biz === "passion") (DATA.fruitSales || []).filter((s) => (s.amountUgx || 0) > (s.paidUgx || 0)).forEach((s) => owedUs.push({ what: "Fruit " + s.kg + " kg", who: s.buyer, amt: (s.amountUgx || 0) - (s.paidUgx || 0), tag: "passion", date: s.date }));
  (DATA.receivables || []).filter((r) => r.status === "open" && (!biz || r.tag === biz)).forEach((r) => owedUs.push({ what: r.note || "Receivable", who: "", amt: r.amountUgx, tag: r.tag, date: r.date }));
  const weOwe = [];
  (DATA.payables || []).filter((r) => r.status === "open" && (!biz || r.tag === biz)).forEach((r) => weOwe.push({ what: r.note || "Debt", who: r.payeeName || "", amt: r.amountUgx, tag: r.tag, date: r.date }));
  if (!biz || biz === "sugarcane") (DATA.caneBuys || []).filter((b) => !b.sellerPaid && b.buyPriceUgx).forEach((b) => { const s = (DATA.sellers || []).find((x) => x.id === b.sellerId); weOwe.push({ what: "Cane seller · " + (b.location || ""), who: s ? s.name : "", amt: b.buyPriceUgx, tag: "sugarcane", date: b.date || "" }); });
  const payWait = [];
  if (typeof owedTo === "function") {
    const users = (DATA.users || []).filter((u) => u.active !== false);
    [["driver", DATA.drivers || [], "trucking"], ["cane", users.filter((u) => u.role === "cane_manager"), "sugarcane"], ["passion", users.filter((u) => u.role === "passion_manager"), "passion"]].forEach(([k, ppl, t]) => {
      if (biz && biz !== t) return;
      ppl.forEach((p) => { const w = owedTo(k, p, DATA.payStubs, DATA).waiting; if (w.length) payWait.push({ what: "Pay · " + w.length + " waiting", who: p.name, amt: w.reduce((s, x) => s + (x.amount || 0), 0), tag: t }); });
    });
  }
  (DATA.moneyRequests || []).filter((r) => (r.status === "open" || r.status === "partial") && (!biz || r.tag === biz)).forEach((r) => { const p = requesterOf(r); weOwe.push({ what: "Request · " + catLabel(r.tag, r.activity), who: p ? p.name : r.by, amt: reqLeft(r), tag: r.tag, date: r.date }); });
  return { holding, owedUs, weOwe, payWait };
}

// ═════════════ Money: one place, plain words ═════════════
// Every money-out line is one of: a job cost (earns money back directly), a running cost (keeps the business working)
// or an investment (lasts for years). Worked out from what the line is for — nothing extra to type.
const COST_CLASS = { job: ["Job cost", "Earns money back directly"], running: ["Running cost", "Keeps the business working"], invest: ["Investment", "Lasts for years · added to capital"] };
function costClass(c) {
  if (c.direction === "in") return "";
  if (c.invest) return "invest";
  const k = c.category || "";
  if (k === "employee_pay") { const st = (DATA.payStubs || []).find((x) => x.id === c.refId); return st && st.kind === "extra" ? "running" : "job"; }
  if (c.jobId || c.caneBuyId) return "job";
  if (c.tag === "sugarcane" || c.tag === "passion") return "job";
  if ([...FUND_FOR.sugarcane, ...FUND_FOR.passion].some(([x]) => x === k && x !== "other")) return "job";
  if (c.tag === "trucking" && ["diesel", "fuel", "labour", "trip", "road", "toll", "food", "to_driver"].includes(k)) return "job";
  return "running";
}
const OUT_GROUPS = [["fuel", "⛽ Fuel", ["diesel", "fuel"]], ["repairs", "🔧 Repairs & parts", ["workshop", "parts", "tyres"]], ["pay", "👷 Pay", ["employee_pay"]], ["canebuy", "🌾 Cane bought", ["buy"]], ["canework", "🪓 Cutting & loading", ["cut", "load"]], ["transport", "🚚 Transport", ["transport"]], ["passion", "🌱 Farm work & inputs", ["harvest", "prune", "spray", "weed", "fertilize", "inputs"]], ["papers", "📄 Papers, fees & road", ["papers", "road", "toll"]], ["trip", "🍽 Trip & labour", ["trip", "food", "labour"]], ["company", "🏢 General costs", ["accountant", "company_fees", "rent", "staff", "phone", "bank"]]];
function outGroup(c) { const g = OUT_GROUPS.find((x) => x[2].includes(c.category)); return g ? g[0] : "other"; }
function inGroup(c) { return c.category === "other_income" ? "other" : c.tag === "sugarcane" ? "cane" : c.tag === "passion" ? "fruit" : c.tag === "trucking" ? "loads" : "other"; }
const IN_GROUPS = [["loads", "🚚 Loads paid"], ["cane", "🌾 Cane sales"], ["fruit", "🍈 Fruit sales"], ["other", "➕ Other money in"]];
const groupName = (dir, g) => (dir === "in" ? IN_GROUPS : OUT_GROUPS.concat([["other", "Other"]])).find((x) => x[0] === g)?.[1] || "Other";
// what the line was for, in a few words
function entryFor(c) {
  const bits = [];
  const j = c.jobId && (DATA.jobs || []).find((x) => x.id === c.jobId);
  if (j) { const cl = (DATA.contractors || []).find((x) => x.id === j.contractorId); bits.push((cl ? cl.name : "Load " + (j.code || "")) + (j.material ? " · " + j.material : "")); }
  const t = c.truckId && (DATA.trucks || []).find((x) => x.id === c.truckId); if (t) bits.push(t.plate);
  if (c.blockId) bits.push("Block " + c.blockId);
  const b = c.caneBuyId && (DATA.caneBuys || []).find((x) => x.id === c.caneBuyId); if (b) bits.push("Cane · " + (b.location || "buy"));
  if (c.category === "employee_pay" && c.payeeName) bits.push(c.payeeName);
  return bits.join(" · ");
}
function entryTitle(c) {
  if (c.direction === "in") return c.category === "advance_return" ? "Float returned" : c.category === "other_income" ? (c.note || "Money in") : c.tag === "trucking" ? (c.note && /trip/i.test(c.note) ? c.note : "Client paid") : (c.note || "Money in");
  if (c._type === "advance") return c.category === "moved" ? "Leftover moved" : "Float to " + (c.payeeName || "team");
  if (c.category === "employee_pay") return "Pay · " + (c.payeeName || "");
  const what = catLabel(c.tag, c.category) || "Spending";
  const n = String(c.note || "").replace(/^(Repair|Employee pay) · /, "").trim();
  if (!n || n.length > 48 || n.toLowerCase() === what.toLowerCase()) return what;
  return n.toLowerCase().includes(what.toLowerCase().split(" ")[0]) ? n : what + " · " + n;
}
function entrySource(c) {
  if (c.direction === "in") return c.category === "advance_return" ? "Back to company" : "Into: " + (METHOD_LABEL[c.method] || label(c.method || "cash"));
  if (c._type === "advance") return "Company money → float";
  if (c.fromAdvance) return "From " + c.fromAdvance + "'s float";
  return "Company money · " + (METHOD_LABEL[c.method] || label(c.method || "cash"));
}
function moneyRows(period, biz) {
  return flowRows(biz || "", "", period || "all", "");
}
function sumOf(rows, f) { return rows.filter(f).reduce((s, c) => s + (Number(c.amountUgx) || 0), 0); }
function plOf(rows) {
  const t = rows.filter(countsInTotals);
  const inn = sumOf(t, (c) => c.direction === "in"), job = sumOf(t, (c) => c.direction === "out" && costClass(c) === "job"), run = sumOf(t, (c) => c.direction === "out" && costClass(c) === "running"), inv = sumOf(t, (c) => c.direction === "out" && costClass(c) === "invest");
  return { inn, job, run, inv, made: inn - job, profit: inn - job - run, out: job + run + inv };
}
function capitalOf(biz) { return (DATA.capital || []).filter((c) => !biz || c.tag === biz).reduce((s, c) => s + (c.amountUgx || 0), 0); }
const signed = (n) => (n < 0 ? "−" : "") + ugx(Math.abs(n));
function bars(list, tone, dir) {
  const max = Math.max(1, ...list.map((x) => x.amt));
  return list.length ? list.map((x) => `<button type="button" class="mbar js-mgroup" data-dir="${dir}" data-g="${x.k}"><div class="mbar-r"><span>${esc(x.name)}</span><span><b>${ugx(x.amt)}</b> <small>· ${x.n}</small></span></div><div class="mbar-t"><i style="width:${Math.max(3, Math.round((x.amt / max) * 100))}%;background:${tone}"></i></div></button>`).join("") : `<p class="muted" style="margin:10px 0">Nothing yet.</p>`;
}
function moneySeenBase() { try { return localStorage.getItem("moneySeen") || ""; } catch (e) { return ""; } }
// Where the cash is (all time): earned + owner's own money − paid out (split by whose money paid) − money with the team
function cashStory(biz) { return cashCard(cashNumbers(biz)); }
function cashNumbers(biz) {
  const inBiz = (c) => !biz || c.tag === biz || (biz === "overhead" && !["trucking", "sugarcane", "passion"].includes(c.tag));
  const counted = flowRows(biz, "", "all", "").filter(countsInTotals);
  const earned = counted.filter((c) => c.direction === "in").reduce((x, c) => x + (c.amountUgx || 0), 0);
  const outs = counted.filter((c) => c.direction === "out");
  const paid = outs.reduce((x, c) => x + (c.amountUgx || 0), 0);
  const caps = (DATA.capital || []).filter((c) => c.kind !== "asset" && inBiz(c));
  const own = caps.reduce((x, c) => x + (c.amountUgx || 0), 0);
  // expenses paid with own money: marked when saved, or matched to an "own money" capital entry of the same amount near the same day
  const free = caps.filter((k) => /own money/i.test(k.note || ""));
  const ownPaid = [];
  outs.forEach((c) => {
    if (c.ownMoney) { ownPaid.push(c); const i = free.findIndex((k) => k.amountUgx === c.amountUgx && k.tag === c.tag); if (i >= 0) free.splice(i, 1); return; }
  });
  outs.forEach((c) => {
    if (c.ownMoney || !String(c.id).startsWith("k")) return;
    const i = free.findIndex((k) => k.amountUgx === c.amountUgx && k.tag === c.tag && Math.abs((new Date(k.date) - new Date(c.date)) / 864e5) <= 7 && (!c.payeeName || String(k.note).toLowerCase().includes(String(c.payeeName).toLowerCase())));
    if (i >= 0) { ownPaid.push(c); free.splice(i, 1); }
  });
  const fromOwn = ownPaid.reduce((x, c) => x + (c.amountUgx || 0), 0);
  const bal = (DATA.cash || []).filter(inBiz).reduce((x, c) => x + (c.direction === "in" ? 1 : -1) * (c.amountUgx || 0), 0) + own;
  const team = earned + own - paid - bal; // floats sent and not yet spent or returned
  const who = [...new Set(ownPaid.map((c) => c.payeeName).filter(Boolean))].slice(0, 3).join(", ");
  return { bal, team, earned, own, paid, fromOwn, who, ownIds: new Set(ownPaid.map((c) => c.id)) };
}
function cashCard(n) {
  const { bal, team, earned, own, paid, fromOwn, who } = n;
  const line = (l, v, cls, sub) => `<div class="cs-line${sub ? " sub" : ""}"><span>${l}</span><b class="${cls || ""}">${v}</b></div>`;
  return `<div class="card cs-card">
    <span class="mx-lbl">Where the cash is · all time</span>
    <div class="cs-top"><span>Cash in the business</span><b class="${bal < 0 ? "neg" : ""}">${signed(bal)}</b></div>
    ${line("Earned (money in)", "+" + ugx(earned), "pos")}
    ${line("Your own money put in (capital)", "+" + ugx(own), "gold-t")}
    ${line("Paid out", "−" + ugx(paid), "neg")}
    ${fromOwn ? line("from your own money" + (who ? " · " + esc(who) : ""), ugx(fromOwn), "", 1) + line("from business money", ugx(paid - fromOwn), "", 1) : ""}
    ${Math.abs(team) >= 1 ? line(team > 0 ? "With the team (floats not yet spent)" : "Returned or moved", (team > 0 ? "−" : "+") + ugx(Math.abs(team)), "", 0) : ""}
  </div>`;
}
function viewMoneyHome(tag) {
  // One page, four questions: how much do I have, how did this period go, who owes whom, what happened lately
  const period = sessionStorage.getItem("flowPeriod") || "month";
  if (tag) sessionStorage.setItem("flowBiz", tag);
  const biz = sessionStorage.getItem("flowBiz") || "";
  const [, , plabel] = periodRange(period);
  const pl = plOf(flowRows(biz, "", period, ""));
  const admin = DATA.me.role === "admin";
  const cash = admin ? cashNumbers(biz) : null;
  const o = moneyOutThere(biz);
  // who owes whom: to collect, then to pay (salaries due and coming soon, sellers, team requests)
  const rows = [];
  o.owedUs.forEach((x) => rows.push({ who: x.who || x.what, what: x.who ? x.what : "", amt: x.amt, dir: "in", act: x.jobId ? `<button type="button" class="ow-btn in js-paid" data-id="${esc(x.jobId)}">Collect ${shortUgx(x.amt)}</button>` : `<a class="ow-btn in" href="#money-owed">Collect ${shortUgx(x.amt)}</a>` }));
  o.payWait.forEach((x) => rows.push({ who: x.who, what: "Pay due", amt: x.amt, dir: "out", act: `<a class="ow-btn out" href="#money-pay">${x.amt ? "Pay " + shortUgx(x.amt) : "Pay"}</a>` }));
  (DATA.drivers || []).forEach((d) => { if (biz && biz !== "trucking") return; (owedTo("driver", d, DATA.payStubs, DATA).upcoming || []).forEach((w) => rows.push({ who: d.name, what: "Salary · due " + fmtDay(w.dueOn), amt: w.amount, dir: "soon", act: `<a class="ow-btn soon" href="#money-pay">${shortUgx(w.amount)} soon</a>` })); });
  o.weOwe.forEach((x) => rows.push({ who: x.who || x.what, what: x.who ? x.what : "", amt: x.amt, dir: "out", act: `<a class="ow-btn out" href="${/^Request/.test(x.what) ? "#money-adv" : "#money-owed"}">${x.amt ? "Pay " + shortUgx(x.amt) : "Pay"}</a>` }));
  const bizBtn = [["", "All"], ["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"], ["overhead", "General"]];
  return `
    <div class="row keep" style="align-items:center"><h1 class="no-sub" style="margin:0">Money</h1>
      <select class="field js-flow mh-period" data-k="flowPeriod" aria-label="Period">${[["week", "This week"], ["month", "This month"], ["lastmonth", "Last month"], ["quarter", "This quarter"], ["year", "This year"], ["all", "All time"]].map(([k, l]) => `<option value="${k}" ${period === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="mo-chips">${bizBtn.map(([k, l]) => `<button type="button" class="mo-chip ${biz === k ? "on" : ""}" data-flowbiz="${k}">${l}</button>`).join("")}</div>
    ${moneyNeedsYou()}
    ${cash ? `<details class="card mo-card mo-cash"><summary>
        <span class="mo-row"><span>Cash you have</span><b class="${cash.bal < 0 ? "neg" : ""}">${signed(cash.bal)}</b><i class="mo-chev" aria-hidden="true">›</i></span>
        ${cash.team > 0 ? `<span class="mo-sub">+ ${ugx(cash.team)} with the team</span>` : ""}</summary>
        ${cashCard(cash).replace(/^<div class="card cs-card">\s*<span class="mx-lbl">[^<]*<\/span>\s*<div class="cs-top">[\s\S]*?<\/div>/, '<div class="cs-in">')}
      </details>` : ""}
    <a class="card mo-card mo-month" href="#money-tx"><span class="mo-q">${esc(plabel)}<i class="mo-chev" aria-hidden="true">›</i></span>
      <span class="mo-three"><span><small>Came in</small><b class="pos">${ugx(pl.inn).replace("UGX ", "")}</b></span><span><small>Went out</small><b class="neg">${ugx(pl.out).replace("UGX ", "")}</b></span><span><small>${pl.profit < 0 ? "Lost" : "Made"}</small><b class="${pl.profit < 0 ? "neg" : ""}">${ugx(Math.abs(pl.profit)).replace("UGX ", "")}</b></span></span>
      </a>
    <div class="mo-split">
      <div class="mo-col in"><button type="button" class="btn btn-primary" id="moneyIn">＋ Money in</button>
        <a class="mo-tile" href="#money-owed"><span>Owed</span><b>${ugx(o.owedUs.reduce((x, p) => x + p.amt, 0)).replace("UGX ", "")}</b><small>to collect</small></a>
        <a class="mo-tile" href="#money-profit"><span>What trucks made</span><b>${(() => { const t = plOf(flowRows("trucking", "", period, "")).profit; return (t < 0 ? "−" : "") + ugx(Math.abs(t)).replace("UGX ", ""); })()}</b><small>${esc(plabel.toLowerCase())}</small>${fuelAlerts().length ? `<i class="attn-n">${fuelAlerts().length}</i>` : ""}</a>
        ${admin ? `<a class="mo-tile" href="#money-capital"><span>Your capital</span><b>${ugx(capitalOf(biz)).replace("UGX ", "")}</b><small>put in</small></a>` : ""}
      </div>
      <div class="mo-col out"><button type="button" class="btn btn-primary mo-out js-newexpense">− Money out</button>
        <a class="mo-tile" href="#money-adv"><span>Floats</span><b>${ugx(o.holding.reduce((x, h) => x + h.amt, 0)).replace("UGX ", "")}</b><small>with the team</small>${advUnconfirmed() + ["trucking", "sugarcane", "passion"].reduce((n, t) => n + openRequests(t).length, 0) ? `<i class="attn-n">${advUnconfirmed() + ["trucking", "sugarcane", "passion"].reduce((n, t) => n + openRequests(t).length, 0)}</i>` : ""}</a>
        <a class="mo-tile" href="#money-pay"><span>Salaries &amp; pay</span><b>${ugx(o.payWait.reduce((x, p) => x + p.amt, 0)).replace("UGX ", "")}</b><small>due now</small>${payWaiting() ? `<i class="attn-n">${payWaiting()}</i>` : ""}</a>
        ${admin ? `<a class="mo-tile" href="#money-tax"><span>Tax</span><b>VAT</b><small>${taxWaiting() ? taxWaiting() + " to fix" : "up to date"}</small>${taxWaiting() ? `<i class="attn-n">${taxWaiting()}</i>` : ""}</a>` : ""}
      </div>
    </div>
    <div class="card mo-card"><span class="mo-q">Who owes whom</span>
      ${rows.length ? rows.slice(0, 6).map((r) => `<div class="mo-owe"><span><b>${esc(r.who)}</b>${r.what ? `<small>${esc(r.what)}</small>` : ""}</span>${r.act}</div>`).join("") : `<p class="muted" style="margin:8px 0 0">Nobody owes anything and nothing is due.</p>`}
      ${rows.length > 6 ? `<a class="mo-more" href="#money-owed">See all ${rows.length}</a>` : ""}
    </div>
    <a class="card mo-card mo-entries" href="#money-tx"><span><b>Entries</b><small>${(() => { const n = flowRows(biz, "", period, "").filter(countsInTotals).length; return n + " entr" + (n === 1 ? "y" : "ies") + " · " + esc(plabel.toLowerCase()); })()}</small></span><i class="mo-chev" aria-hidden="true">›</i></a>
    ${admin ? `<button type="button" class="btn btn-ghost wide mo-pdf" id="moneyReport">⬇ Money report (PDF)</button>` : ""}
`;
}
// 2,100,000 → 2.1M, 600,000 → 600k (buttons only; lists keep full figures)
function shortUgx(n) { n = Math.round(Number(n) || 0); if (n >= 1e6) return (Math.round(n / 1e5) / 10).toString().replace(/\.0$/, "") + "M"; if (n >= 1e3) return Math.round(n / 1e3) + "k"; return String(n); }
function viewEntries() {
  const period = sessionStorage.getItem("flowPeriod") || "month";
  const biz = sessionStorage.getItem("flowBiz") || "";
  const q = (sessionStorage.getItem("flowQ") || "").toLowerCase();
  const dir = sessionStorage.getItem("mDir") || "", cls = sessionStorage.getItem("mClass") || "", grpK = sessionStorage.getItem("mGroup") || "", whoF = sessionStorage.getItem("mWho") || "", newOnly = sessionStorage.getItem("mNew") === "1";
  // NEW marks: what others entered since you last opened this page
  let base = sessionStorage.getItem("entriesBase");
  if (base == null) { base = moneySeenBase(); sessionStorage.setItem("entriesBase", base); try { localStorage.setItem("moneySeen", new Date().toISOString()); } catch (e) {} }
  const isNew = (c) => c.at && c.byId && c.byId !== DATA.me.id && (!base || c.at > base);
  const [, , plabel] = periodRange(newOnly ? "all" : period);
  let rows = flowRows(biz, "", newOnly ? "all" : period, q);
  const people = [...new Set(rows.map((c) => c.by).filter(Boolean))];
  rows = rows.filter((c) => (!dir || (dir === "move" ? !countsInTotals(c) : countsInTotals(c) && c.direction === dir)) && (!cls || (countsInTotals(c) && costClass(c) === cls)) && (!grpK || (countsInTotals(c) && (c.direction === "in" ? inGroup(c) : outGroup(c)) === grpK.split(":")[1] && c.direction === grpK.split(":")[0])) && (!whoF || c.by === whoF) && (!newOnly || isNew(c)));
  const t = rows.filter(countsInTotals), inn = sumOf(t, (c) => c.direction === "in"), out = sumOf(t, (c) => c.direction === "out");
  const days = []; let cur = null;
  rows.slice(0, Number(sessionStorage.getItem("flowShow") || 150)).forEach((c) => { if (!cur || cur.d !== c.date) { cur = { d: c.date, rows: [], i: 0, o: 0 }; days.push(cur); } cur.rows.push(c); if (!countsInTotals(c)) return; if (c.direction === "in") cur.i += c.amountUgx || 0; else cur.o += c.amountUgx || 0; });
  const chip = (k, v, l) => `<button type="button" class="chip-b ${sessionStorage.getItem(k) === v || (!sessionStorage.getItem(k) && !v) ? "on" : ""}" data-mk="${k}" data-mv="${esc(v)}">${esc(l)}</button>`;
  const active = [grpK && ["mGroup", groupName(grpK.split(":")[0], grpK.split(":")[1])], cls && ["mClass", COST_CLASS[cls][0] + "s"], newOnly && ["mNew", "New since you looked"]].filter(Boolean);
  const card = (c) => {
    const amt = !countsInTotals(c) ? `<b class="ent-m gold-t">⇄ ${ugx(c.amountUgx)}</b>` : `<b class="ent-m ${c.direction === "in" ? "pos" : "neg"}">${c.direction === "in" ? "+" : "−"}${ugx(c.amountUgx)}</b>`;
    const f = entryFor(c), cc = costClass(c), time = c.at ? new Date(c.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
    const tagTone = c.tag === "sugarcane" ? "t-cane" : c.tag === "passion" ? "t-passion" : "t-fleet";
    const links = [c.jobId && `<a href="#trucks-jobs">Open the load ›</a>`, (c.refId && (DATA.issues || []).some((i) => i.id === c.refId)) && `<a href="#trucks-issues">Open the repair ›</a>`, c.floatId && `<a href="#money-adv">Open the float ›</a>`].filter(Boolean).join(" · ");
    return `<details class="ent ${isNew(c) ? "fresh" : ""}">${isNew(c) ? `<span class="ent-new">NEW</span>` : ""}
      <summary><div class="ent-a"><b>${esc(entryTitle(c))}</b>${amt}</div>
        <div class="ent-l">${f ? `<span class="etag ${tagTone}">${esc(f)}</span>` : `<span class="etag ${tagTone}">${esc(BIZ_LABEL[c.tag] || "General")}</span>`}<span class="etag ${c.fromAdvance ? "t-float" : ""}">${esc(entrySource(c))}</span></div>
        <div class="ent-l">${c.payeeName && c.direction === "out" && c.category !== "employee_pay" ? "Paid to: " + esc(c.payeeName) + " · " : c.payeeName && c.direction === "in" && c.category === "other_income" ? "From: " + esc(c.payeeName) + " · " : ""}${c.by ? "By " + esc(c.by) : c.fromAdvance ? "On " + esc(c.fromAdvance) + "'s float" : ""}${time ? " · " + time : ""}</div>
      </summary>
      <div class="ent-d">
        <div class="kv2"><span>What</span><b>${esc(catLabel(c.tag, c.category) || (c.direction === "in" ? "Money in" : "Spending"))}</b>
        ${countsInTotals(c) && c.direction === "out" ? `<span>Type</span><b>${COST_CLASS[cc][0]} <small class="muted">· ${COST_CLASS[cc][1]}</small></b>` : ""}
        ${!countsInTotals(c) ? `<span>Counts?</span><b>No · company money moving to or from the team</b>` : ""}
        <span>Business</span><b>${esc(BIZ_LABEL[c.tag] || "General")}</b>
        ${f ? `<span>For</span><b>${esc(f)}</b>` : ""}
        <span>${c.direction === "in" ? "Into" : "Paid from"}</span><b>${esc(entrySource(c).replace(/^Into: /, ""))}</b>
        ${c.payeeName ? `<span>${c.direction === "in" ? "From" : "Paid to"}</span><b>${esc(c.payeeName)}${c.payeePhone ? " · " + esc(c.payeePhone) : ""}</b>` : ""}
        ${c.reference ? `<span>Reference</span><b>${esc(c.reference)}</b>` : ""}
        ${c.note ? `<span>Note</span><b>${esc(c.note)}</b>` : ""}
        <span>Entered</span><b>${c.by ? esc(c.by) + " · " : ""}${fmtDay(c.date)}${time ? ", " + time : ""}</b></div>
        ${links ? `<p class="ent-links">${links}</p>` : ""}
        ${DATA.me.role === "admin" && String(c.id).startsWith("k") ? (!c.refId && !c.bookingId && !["load_income", "advance_return"].includes(c.category) ? `<button type="button" class="btn btn-sm ent-del js-delcash" data-id="${esc(c.id)}">Delete entry</button>` : `<p class="muted" style="font-size:13px;margin-top:8px">Made from a ${c.category === "load_income" || c.bookingId ? "load or booking" : c.category === "employee_pay" ? "pay record" : c.category === "diesel" ? "fuel log" : c.category === "workshop" ? "repair" : "float or sale"}: to remove it, undo it on that page.</p>`) : ""}
        ${DATA.me.role === "admin" && countsInTotals(c) && c.direction === "out" && String(c.id).startsWith("k") ? `<label class="check" style="margin-top:8px"><input type="checkbox" class="js-invest" data-id="${esc(c.id)}" ${c.invest ? "checked" : ""}/> Investment (lasts for years, not this month's cost)</label>` : ""}
      </div></details>`;
  };
  return `
    <div class="row keep" style="align-items:center"><h1 style="margin:0">Entries</h1><span class="mx-eh"><button type="button" class="btn btn-primary btn-sm js-newexpense">＋ Expense</button><button type="button" class="btn btn-ghost btn-sm" id="flowPdf">⬇ PDF</button></span></div>
    <div class="flow-filters" style="margin-top:10px">
      <select class="field js-flow" data-k="flowPeriod" aria-label="Period">${[["week", "This week"], ["month", "This month"], ["lastmonth", "Last month"], ["quarter", "This quarter"], ["year", "This year"], ["all", "All time"], ["custom", "Custom dates"]].map(([k, l]) => `<option value="${k}" ${period === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      ${period === "custom" ? `<input class="field js-flow" type="date" data-k="flowFrom" value="${sessionStorage.getItem("flowFrom") || ""}" /><input class="field js-flow" type="date" data-k="flowTo" value="${sessionStorage.getItem("flowTo") || ""}" />` : ""}
      <input class="field js-flow" data-k="flowQ" placeholder="Search" value="${esc(sessionStorage.getItem("flowQ") || "")}" />
    </div>
    ${active.length ? `<div class="chips">${active.map(([k, l]) => `<button type="button" class="chip-b on js-mclear" data-mk="${k}">${esc(l)} ✕</button>`).join("")}</div>` : ""}
    <details class="mx-filters" ${sessionStorage.getItem("mxF") === "1" ? "open" : ""}><summary>Filters${[whoF, dir, biz].filter(Boolean).length ? ` <span class="attn-n">${[whoF, dir, biz].filter(Boolean).length}</span>` : ""}</summary>
    <p class="ns-h">Business</p><div class="seg seg-sm">${[["", "All"], ["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"], ["overhead", "General"]].map(([k, l]) => `<button type="button" class="seg-btn ${biz === k ? "on" : ""}" data-flowbiz="${k}">${l}</button>`).join("")}</div>
    <p class="ns-h">In or out</p><div class="chips">${chip("mDir", "", "All")}${chip("mDir", "in", "In")}${chip("mDir", "out", "Out")}${chip("mDir", "move", "Float moves")}</div>
    <p class="ns-h">Entered by</p><div class="chips">${chip("mWho", "", "Everyone")}${people.map((p) => chip("mWho", p, p)).join("")}</div>
    </details>
    <div class="ent-sum"><span>${rows.length} entr${rows.length === 1 ? "y" : "ies"} · ${esc(plabel.toLowerCase())}</span><span>${inn ? `<b class="pos">+${ugx(inn)}</b>` : ""}${inn && out ? " · " : ""}${out ? `<b class="neg">−${ugx(out)}</b>` : ""}</span></div>
    ${days.length ? days.map((d) => `<div class="day-head"><b>${fmtDay(d.d)}</b><span>${d.i ? `<span class="pos">+${ugx(d.i)}</span>` : ""}${d.i && d.o ? " · " : ""}${d.o ? `<span class="neg">−${ugx(d.o)}</span>` : ""}</span></div>${d.rows.map(card).join("")}`).join("") : `<div class="card item muted" style="margin-top:8px">Nothing here${newOnly ? " — you're up to date" : ""}.</div>`}
    ${rows.length > Number(sessionStorage.getItem("flowShow") || 150) ? `<button type="button" class="btn btn-ghost wide" id="flowMore" style="margin-top:10px">Show more</button>` : ""}`;
}
function viewCapital() {
  const list = (DATA.capital || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const rows = [["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"], ["overhead", "General"]].map(([k, n]) => { const all = plOf(flowRows(k, "", "all", "")); const cap = capitalOf(k) + all.inv; return { k, n, cap, profit: all.profit, roi: cap ? Math.round((all.profit / cap) * 100) : null }; }).filter((x) => x.cap || x.profit);
  const tot = rows.reduce((a, x) => ({ cap: a.cap + x.cap, profit: a.profit + x.profit }), { cap: 0, profit: 0 });
  const isAdmin = DATA.me.role === "admin";
  return `
    <h1>Capital</h1>
    <p class="muted" style="margin-top:4px">Return = profit so far ÷ capital</p>
    <div class="grid g2" style="margin-top:12px"><div class="card kpi steel"><span class="eyebrow">Capital put in</span><b>${ugx(tot.cap)}</b></div><div class="card kpi"><span class="eyebrow">Return so far</span><b class="${tot.profit < 0 ? "neg" : "pos"}">${tot.cap ? Math.round((tot.profit / tot.cap) * 100) + "%" : "—"}</b></div></div>
    ${rows.length ? `<div class="card biz-table" style="margin-top:12px"><table><thead><tr><th>Business</th><th style="text-align:right">Put in</th><th style="text-align:right">Profit</th><th style="text-align:right">Return</th></tr></thead><tbody>${rows.map((x) => `<tr><td><b>${x.n}</b></td><td class="num">${Number(x.cap).toLocaleString("en-UG")}</td><td class="num ${x.profit < 0 ? "neg" : "pos"}">${x.profit < 0 ? "−" : ""}${Math.abs(x.profit).toLocaleString("en-UG")}</td><td class="num"><b class="${x.roi < 0 ? "neg" : ""}">${x.roi == null ? "—" : (x.roi < 0 ? "−" + Math.abs(x.roi) : x.roi) + "%"}</b></td></tr>`).join("")}</tbody></table></div>` : ""}
    ${isAdmin ? `<details class="card team-row add" style="margin-top:12px" ${list.length ? "" : "open"}><summary><div class="avatar">＋</div><div style="flex:1"><b>Add capital</b></div></summary>
      <form data-form="capital" style="margin-top:12px"><div class="grid g2">
        <label class="lbl">Amount (UGX)<input class="field" name="amountUgx" inputmode="numeric" required /></label>
        <label class="lbl">Business<select class="field" name="tag"><option value="trucking">Fleet</option><option value="sugarcane">Cane</option><option value="passion">Passion</option><option value="overhead">General (whole company)</option></select></label>
        <label class="lbl">What<select class="field" name="kind"><option value="cash">Money sent in</option><option value="asset">Truck / equipment brought in</option></select></label>
        <label class="lbl">How<select class="field" name="method"><option value="bank">Bank transfer</option><option value="mobile_money">Mobile money</option><option value="cash">Cash</option><option value="other">Other</option></select></label>
        ${dateField("date", "Date")}
        <label class="lbl">Note<input class="field" name="note" placeholder="e.g. Sent from US for truck repairs" /></label>
      </div><button class="btn btn-primary wide" style="margin-top:10px">Save capital</button></form></details>` : ""}
    <div class="list" style="margin-top:12px">${list.map((c) => `<div class="card item"><div class="row keep" style="align-items:center"><div><b>${ugx(c.amountUgx)} · ${esc(BIZ_LABEL[c.tag] || "General")}</b><div class="muted">${c.kind === "asset" ? "Truck / equipment" : esc(METHOD_LABEL[c.method] || label(c.method || ""))} · ${fmtDay(c.date)}${c.by ? " · " + esc(c.by) : ""}</div>${c.note ? `<div class="muted">${esc(c.note)}</div>` : ""}</div>${isAdmin ? `<button type="button" class="btn btn-ghost btn-sm js-delcap" data-id="${esc(c.id)}">Delete</button>` : ""}</div></div>`).join("") || `<div class="card item muted">No capital recorded yet. Add what you've put in so far — past dates are fine.</div>`}
      ${rows.some((x) => x.cap) ? `<p class="muted" style="font-size:12px">Investments marked on spending (e.g. a big repair) are added to capital automatically.</p>` : ""}</div>`;
}
function bindMoney2() {
  document.querySelectorAll("[data-mk]").forEach((b) => { b.onclick = () => { const k = b.dataset.mk; if (b.classList.contains("js-mclear") || !b.dataset.mv) sessionStorage.removeItem(k); else sessionStorage.setItem(k, b.dataset.mv); route(); }; });
  document.querySelectorAll(".js-mgroup").forEach((b) => { b.onclick = () => { ["mDir", "mClass", "mWho", "mNew"].forEach((k) => sessionStorage.removeItem(k)); sessionStorage.setItem("mGroup", b.dataset.dir + ":" + b.dataset.g); location.hash = "#money-tx"; }; });
  document.querySelectorAll(".js-mclass").forEach((b) => { b.onclick = () => { ["mDir", "mGroup", "mWho", "mNew"].forEach((k) => sessionStorage.removeItem(k)); sessionStorage.setItem("mClass", b.dataset.c); location.hash = "#money-tx"; }; });
  document.querySelectorAll("[data-dirgo]").forEach((a) => { a.onclick = () => { ["mClass", "mGroup", "mWho", "mNew"].forEach((k) => sessionStorage.removeItem(k)); sessionStorage.setItem("mDir", a.dataset.dirgo); }; });
  document.querySelectorAll("[data-newonly]").forEach((a) => { a.onclick = () => { ["mDir", "mClass", "mGroup", "mWho"].forEach((k) => sessionStorage.removeItem(k)); sessionStorage.setItem("mNew", "1"); sessionStorage.removeItem("entriesBase"); }; });
  document.querySelectorAll(".js-invest").forEach((x) => { x.onchange = () => act("set_invest", { id: x.dataset.id, on: x.checked ? "1" : "" }).catch(() => {}); });
  // floats: delete a spending line, or a float sent by mistake; then save to the office and say what happened
  const afterDelete = async (gone) => {
    toast("Deleted · saving to the office…");
    try { await Conacrew.syncNow(); } catch (e) {}
    if (!gone()) { try { DATA = Conacrew.bootstrap(); } catch (e) {} route(); notice("The office copy sent this back, so it isn't deleted yet. Please tell Claude."); }
    else if (Conacrew.server !== "ok") notice("Deleted on this phone. It will be removed from the office copy when the phone is back online.");
    else toast("Deleted");
  };
  document.querySelectorAll(".js-deluse").forEach((b) => { b.onclick = async () => {
    const f = (DATA.disbursements || []).find((x) => x.id === b.dataset.float), u = f && (f.usages || []).find((x) => x.id === b.dataset.use); if (!u) return;
    if (!(await askYes(`Delete this ${ugx(u.amountUgx)} ${catLabel(f.tag, u.category) || "spending"} on ${fmtDay(u.date)}? The money goes back on the float.`))) return;
    try { await act("delete_float_use", { floatId: f.id, useId: u.id }); } catch (e) { return; }
    afterDelete(() => !((Conacrew.db().disbursements || []).find((x) => x.id === f.id) || { usages: [] }).usages.some((x) => x.id === u.id));
  }; });
  document.querySelectorAll(".js-delfloat").forEach((b) => { b.onclick = async () => {
    const f = (DATA.disbursements || []).find((x) => x.id === b.dataset.id); if (!f) return;
    const who = recipientOf(f);
    if (!(await askYes(`Delete this ${ugx(f.amountUgx)} float to ${who ? who.name : "the team"} on ${fmtDay(f.date)}? Its money-out entry is removed too.${f.requestId ? " Their request opens again." : ""}`))) return;
    try { await act("delete_float", { id: f.id }); } catch (e) { return; }
    afterDelete(() => !(Conacrew.db().disbursements || []).some((x) => x.id === f.id));
  }; });
  document.querySelectorAll(".js-delcash").forEach((b) => { b.onclick = async () => {
    const c = (DATA.cash || []).find((x) => x.id === b.dataset.id); if (!c) return;
    const what = `${ugx(c.amountUgx)} ${c.direction === "in" ? "money in" : "expense"}${c.payeeName ? (c.direction === "in" ? " from " : " to ") + c.payeeName : ""} on ${fmtDay(c.date)}`;
    if (!(await askYes(`Delete this ${what}? This can't be undone.`))) return;
    // an expense paid with own money also saved capital: offer to remove that too
    const cap = c.direction === "out" ? (DATA.capital || []).find((k) => k.amountUgx === c.amountUgx && k.tag === c.tag && k.date === c.date && /from my own money/i.test(k.note || "") && (!c.payeeName || String(k.note).includes(c.payeeName))) : null;
    try { await act("delete_cash", { id: c.id }); } catch (e) { return; }
    if (cap && (await askYes(`Also delete the ${ugx(cap.amountUgx)} capital saved with it on ${fmtDay(cap.date)} (paid from your own money)? Keep it if it belongs to a payment you are keeping.`, "Delete capital too"))) { try { await act("delete_capital", { id: cap.id }); } catch (e) {} }
    toast("Deleted · saving to the office…");
    try { await Conacrew.syncNow(); } catch (e) {}
    const back = (Conacrew.db().cash || []).some((x) => x.id === c.id);
    if (back) { try { DATA = Conacrew.bootstrap(); } catch (e) {} route(); notice("The office copy sent this entry back, so it isn't deleted yet. Send Claude this code: " + c.id); }
    else if (Conacrew.server !== "ok") notice("Deleted on this phone. It will be removed from the office copy when the phone is back online.");
    else toast("Entry deleted");
  }; });
  document.querySelectorAll(".js-delcap").forEach((b) => { b.onclick = async () => {
    if (!(await askYes("Delete this capital entry?"))) return;
    const id = b.dataset.id;
    try { await act("delete_capital", { id }); } catch (e) { return; }
    toast("Deleted · saving to the office…");
    try { await Conacrew.syncNow(); } catch (e) {}
    const back = (Conacrew.db().capital || []).some((c) => c.id === id);
    if (back) { try { DATA = Conacrew.bootstrap(); } catch (e) {} route(); notice("The office copy sent this entry back, so it isn't deleted yet. Send Claude this code: " + id); }
    else if (Conacrew.server !== "ok") notice("Deleted on this phone. It will be removed from the office copy when the phone is back online.");
    else toast("Capital entry deleted");
  }; });
  const mi = document.getElementById("moneyIn");
  if (mi) mi.onclick = () => openMoneyIn();
  const hm = document.getElementById("homeMoneyIn");
  if (hm) hm.onclick = () => openMoneyIn();
}
// ═════════════ Clean money forms (Money in, Expense) ═════════════
function chipSet(name, opts, val) {
  return `<div class="cs" data-name="${name}" role="group">${opts.map(([k, l]) => `<button type="button" class="cs-b ${k === val ? "on" : ""}" data-v="${esc(k)}" aria-pressed="${k === val}">${esc(l)}</button>`).join("")}</div><input type="hidden" name="${name}" value="${esc(val)}" />`;
}
function bindChips(root, onChange) {
  root.addEventListener("click", (e) => {
    const b = e.target.closest(".cs-b"); if (!b) return;
    const box = b.closest(".cs"), name = box.dataset.name;
    box.querySelectorAll(".cs-b").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    const inp = root.querySelector(`input[type=hidden][name="${name}"]`); if (inp) inp.value = b.dataset.v;
    if (onChange) onChange(name, b.dataset.v);
  });
}
function nsDate(day) {
  const t = todayYmd(), d = day && day <= t ? day : t;
  return `<label class="lbl ns-date">Date<input class="field" type="date" name="date" value="${d}" max="${t}" required /></label>`;
}
function openMoneyIn(opts) {
  const o = opts || {}, biz = sessionStorage.getItem("flowBiz") || "";
  const tag = o.tag || (["trucking", "sugarcane", "passion", "overhead"].includes(biz) ? biz : "trucking");
  openSheet({ title: "Money in",
    body: `<label class="ns-amt"><span>Amount</span><span class="ns-amt-row"><input class="field ns-big" name="amountUgx" inputmode="numeric" required placeholder="0" autocomplete="off" /><em>UGX</em></span></label>
      <p class="ns-h">Business</p>${chipSet("tag", [["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"], ["overhead", "General"]], tag)}
      <label class="lbl ns-f">What is it for<input class="field" name="note" required placeholder="e.g. Truck hired for a day, scrap sold" /></label>
      <label class="lbl ns-f">From whom <span class="muted">(optional)</span><input class="field" name="from" /></label>
      <p class="ns-h">How it came in</p>${chipSet("method", [["cash", "Cash"], ["mobile_money", "Mobile money"], ["bank", "Bank"]], "cash")}
      ${nsDate(o.day)}`,
    submit: "Save money in", onSubmit: async (fd) => { await act("add_income", fd); toast("Money in saved"); } });
  const sh = document.getElementById("sheet"); if (!sh) return;
  bindChips(sh); setTimeout(() => { const a = sh.querySelector("[name=amountUgx]"); if (a) a.focus(); }, 60);
}
function openExpense(opts) {
  const o = opts || {}, biz = sessionStorage.getItem("flowBiz") || "";
  let tag = o.tag || (["trucking", "sugarcane", "passion", "overhead"].includes(biz) ? biz : "trucking");
  const cats = (t) => chipSet("activity", FUND_FOR[t], FUND_FOR[t][0][0]);
  const links = (t) => t === "overhead" ? `<p class="muted" style="margin:0">Not linked to a truck, load or block</p>` : `${t === "trucking" ? `<label class="lbl">Truck<select class="field" name="truckId"><option value="">— No truck —</option>${(DATA.trucks || []).map((x) => `<option value="${esc(x.id)}">${esc(x.plate)}</option>`).join("")}</select></label>` : ""}${linkSelect(t)}`;
  openSheet({ title: "Money out",
    body: `<label class="ns-amt"><span>Amount</span><span class="ns-amt-row"><input class="field ns-big" name="amountUgx" inputmode="numeric" required placeholder="0" autocomplete="off" /><em>UGX</em></span></label>
      <p class="ns-h">Business</p>${chipSet("tag", [["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"], ["overhead", "General"]], tag)}
      <p class="ns-h">What for</p><div class="js-cats">${cats(tag)}</div>
      <label class="lbl ns-f">Paid to<input class="field" name="payeeName" required placeholder="Person or shop" /></label>
      <p class="ns-h">How it was paid</p>${chipSet("method", [["cash", "Cash"], ["mtn_momo", "MTN MoMo"], ["airtel_money", "Airtel Money"], ["bank", "Bank"]], "cash")}
      <div class="grid g2 ns-f js-mm" style="display:none"><label class="lbl">Mobile money number<input class="field" name="payeePhone" inputmode="tel" placeholder="07XX XXX XXX" /></label><label class="lbl">Transaction ID <span class="muted">(optional)</span><input class="field js-mref" name="reference" /></label></div>
      <div class="grid g2 ns-f js-bank" style="display:none"><label class="lbl">Bank<input class="field" name="bankName" placeholder="e.g. Stanbic" /></label><label class="lbl">Account number<input class="field" name="bankAccount" inputmode="numeric" /></label></div>
      <p class="ns-h">Paid with</p>${chipSet("paidWith", [["company", "Company money"], ["own", "My own money"]], "company")}
      <p class="muted ns-hint js-ownhint" hidden>Counts as capital you put in</p>
      ${nsDate(o.day)}
      <details class="ns-more"><summary>More details <span class="muted">(optional)</span></summary>
        <div class="grid g2 js-links" style="margin-top:8px">${links(tag)}</div>
        <label class="lbl ns-f">Receipt no.<input class="field js-ref2" name="reference" placeholder="From the receipt" /></label>
        ${efrisFields()}
        <label class="lbl ns-f">Note<input class="field" name="note" /></label>
      </details>
      <input type="hidden" name="payee" value="1" />`,
    submit: "Save expense", onSubmit: async (fd) => {
      const own = fd.paidWith === "own"; delete fd.paidWith;
      await act("add_cash", { ...fd, direction: "out", category: fd.activity, payee: "1", ownMoney: own ? "1" : "" });
      // paid from outside: the same amount comes in as capital, so the company's money is untouched
      if (own) await act("save_capital", { amountUgx: fd.amountUgx, tag: fd.tag, kind: "cash", method: fd.method === "cash" ? "cash" : fd.method === "bank" ? "bank" : "mobile_money", date: fd.date, note: "Paid " + (fd.payeeName || "") + " from my own money · " + catLabel(fd.tag, fd.activity) });
      toast(own ? "Expense saved · added as your capital" : "Expense saved");
    } });
  const sh = document.getElementById("sheet"); if (!sh) return;
  const form = sh.querySelector("form");
  const syncMethod = (m) => {
    const mm = form.querySelector(".js-mm"), bk = form.querySelector(".js-bank");
    const isMm = m === "mtn_momo" || m === "airtel_money", isBk = m === "bank";
    mm.style.display = isMm ? "" : "none"; bk.style.display = isBk ? "" : "none";
    mm.querySelectorAll("input").forEach((i) => { i.disabled = !isMm; }); bk.querySelectorAll("input").forEach((i) => { i.disabled = !isBk; i.required = isBk; });
    form.querySelector("[name=payeePhone]").required = isMm;
    form.querySelector(".js-ref2").disabled = isMm; // one reference field at a time
  };
  // paying a cane seller for a buy: fill the seller and the price
  const fillSeller = () => {
    const cb = form.querySelector("[name=caneBuyId]");
    if (form.tag.value !== "sugarcane" || form.activity.value !== "buy" || !cb || !cb.value) return;
    const b = (DATA.caneBuys || []).find((x) => x.id === cb.value), s = b && (DATA.sellers || []).find((x) => x.id === b.sellerId);
    if (s) form.payeeName.value = s.name;
    if (b && b.buyPriceUgx && !form.amountUgx.value) form.amountUgx.value = b.buyPriceUgx;
  };
  bindChips(sh, (name, v) => {
    if (name === "tag") { form.querySelector(".js-cats").innerHTML = cats(v); form.querySelector(".js-links").innerHTML = links(v); }
    if (name === "method") syncMethod(v);
    if (name === "paidWith") form.querySelector(".js-ownhint").hidden = v !== "own";
    fillSeller();
  });
  form.addEventListener("change", (e) => { if (e.target.name === "caneBuyId") fillSeller(); });
  syncMethod("cash");
  setTimeout(() => { const a = form.querySelector("[name=amountUgx]"); if (a) a.focus(); }, 60);
}
function viewMoney(tag, mode) {
  const tx = mode === "tx";
  const period = sessionStorage.getItem("flowPeriod") || "month";
  const biz = tag !== undefined && tag !== null && tag !== "" ? tag : sessionStorage.getItem("flowBiz") || "";
  const type = sessionStorage.getItem("flowType") || "";
  const q = (sessionStorage.getItem("flowQ") || "").toLowerCase();
  const [from, to, plabel] = periodRange(period);
  const rows = flowRows(biz, type, period, q);
  const inn = rows.filter((c) => countsInTotals(c) && c.direction === "in").reduce((s, c) => s + (c.amountUgx || 0), 0);
  const out = rows.filter((c) => countsInTotals(c) && c.direction === "out").reduce((s, c) => s + (c.amountUgx || 0), 0);
  const withTeam = (DATA.disbursements || []).filter((f) => f.status !== "closed" && (!biz || f.tag === biz)).reduce((s, f) => s + advLeft(f).left, 0);
  const bizRows = [["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"], ["overhead", "General"]].map(([k, n]) => {
    const r = flowRows(k, "", period, "").filter(countsInTotals);
    const i = r.filter((c) => c.direction === "in").reduce((s, c) => s + (c.amountUgx || 0), 0), o = r.filter((c) => c.direction === "out").reduce((s, c) => s + (c.amountUgx || 0), 0);
    return { k, n, i, o, net: i - o, count: r.length };
  }).filter((x) => x.count || x.k !== "overhead");
  // money held by people, owed to us, we owe
  const holding = (DATA.disbursements || []).filter((f) => f.status !== "closed" && advLeft(f).left > 0 && (!biz || f.tag === biz)).map((f) => { const p = recipientOf(f); return { who: p ? p.name : "—", tag: f.tag, amt: advLeft(f).left, date: f.date }; });
  const owedUs = [];
  if (!biz || biz === "trucking") (DATA.jobs || []).filter((j) => (["delivered", "invoiced"].includes(j.status) || j.invoice) && !isPaid(j)).forEach((j) => { const c = (DATA.contractors || []).find((x) => x.id === j.contractorId); owedUs.push({ what: "Load " + (j.code || j.id), who: c ? c.name : "", amt: j.incomeUgx || j.rateUgx || 0, tag: "trucking", date: j.deliveredAt || j.invoicedAt || "" }); });
  if (!biz || biz === "passion") (DATA.fruitSales || []).filter((s) => (s.amountUgx || 0) > (s.paidUgx || 0)).forEach((s) => owedUs.push({ what: "Fruit " + s.kg + " kg", who: s.buyer, amt: (s.amountUgx || 0) - (s.paidUgx || 0), tag: "passion", date: s.date }));
  (DATA.receivables || []).filter((r) => r.status === "open" && (!biz || r.tag === biz)).forEach((r) => owedUs.push({ what: r.note || "Receivable", who: "", amt: r.amountUgx, tag: r.tag, date: r.date }));
  const weOwe = [];
  (DATA.payables || []).filter((r) => r.status === "open" && (!biz || r.tag === biz)).forEach((r) => weOwe.push({ what: r.note || "Debt", who: r.payeeName || "", amt: r.amountUgx, tag: r.tag, date: r.date }));
  if (!biz || biz === "sugarcane") (DATA.caneBuys || []).filter((b) => !b.sellerPaid && b.buyPriceUgx).forEach((b) => { const s = (DATA.sellers || []).find((x) => x.id === b.sellerId); weOwe.push({ what: "Cane seller · " + (b.location || ""), who: s ? s.name : "", amt: b.buyPriceUgx, tag: "sugarcane", date: b.date || "" }); });
  const payWait = [];
  if (typeof owedTo === "function") {
    const users = (DATA.users || []).filter((u) => u.active !== false);
    [["driver", DATA.drivers || [], "trucking"], ["cane", users.filter((u) => u.role === "cane_manager"), "sugarcane"], ["passion", users.filter((u) => u.role === "passion_manager"), "passion"]].forEach(([k, ppl, t]) => {
      if (biz && biz !== t) return;
      ppl.forEach((p) => { const w = owedTo(k, p, DATA.payStubs, DATA).waiting; if (w.length) payWait.push({ what: "Pay · " + w.length + " waiting", who: p.name, amt: w.reduce((s, x) => s + (x.amount || 0), 0), tag: t }); });
    });
  }
  (DATA.moneyRequests || []).filter((r) => (r.status === "open" || r.status === "partial") && (!biz || r.tag === biz)).forEach((r) => { const p = requesterOf(r); weOwe.push({ what: "Request · " + catLabel(r.tag, r.activity), who: p ? p.name : r.by, amt: reqLeft(r), tag: r.tag, date: r.date }); });
  const sum = (a) => a.reduce((s, x) => s + (x.amt || 0), 0);
  // group by day
  const days = []; let cur = null;
  rows.slice(0, Number(sessionStorage.getItem("flowShow") || 150)).forEach((c) => { if (!cur || cur.d !== c.date) { cur = { d: c.date, rows: [], i: 0, o: 0 }; days.push(cur); } cur.rows.push(c); if (!countsInTotals(c)) return; if (c.direction === "in") cur.i += c.amountUgx || 0; else cur.o += c.amountUgx || 0; });
  const typeChip = { income: ["green", "Income"], spending: ["red", "Spending"], advance: ["gold", "Float"], payroll: ["purple", "Payroll"], return: ["blue", "Returned"] };
  const sideList = (title, arr, tone) => `<div class="card side-card"><div class="row" style="align-items:center"><b>${title}</b><b class="${tone}">${ugx(sum(arr))}</b></div>${arr.length ? arr.slice(0, 6).map((x) => `<div class="side-line"><span>${esc(x.who || x.what)}<span class="muted"> · ${esc(x.who ? x.what : BIZ_LABEL[x.tag] || "")}</span></span><b>${x.amt ? ugx(x.amt) : "—"}</b></div>`).join("") + (arr.length > 6 ? `<p class="muted">+${arr.length - 6} more</p>` : "") : `<p class="muted">Nothing</p>`}</div>`;
  return `
    <h1>Money · ${tx ? "Transactions" : "Overview"}</h1>
    ${tx ? spendCard() : moneyNeedsYou()}
    <div class="flow-filters">
      <select class="field js-flow" data-k="flowPeriod" aria-label="Period">${[["week", "This week"], ["month", "This month"], ["lastmonth", "Last month"], ["quarter", "This quarter"], ["year", "This year"], ["all", "All time"], ["custom", "Custom dates"]].map(([k, l]) => `<option value="${k}" ${period === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      ${period === "custom" ? `<input class="field js-flow" type="date" data-k="flowFrom" value="${from}" /><input class="field js-flow" type="date" data-k="flowTo" value="${to}" />` : ""}
      <input class="field js-flow" data-k="flowQ" placeholder="Search" value="${esc(sessionStorage.getItem("flowQ") || "")}" />
    </div>
    <div class="seg seg-sm" style="margin-top:8px">${[["", "All"], ["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"], ["overhead", "General"]].map(([k, l]) => `<button type="button" class="seg-btn ${biz === k ? "on" : ""}" data-flowbiz="${k}">${l}</button>`).join("")}</div>
    ${tx ? `<div class="seg seg-sm" style="margin-top:6px">${FLOW_TYPES.map(([k, l]) => `<button type="button" class="seg-btn ${type === k ? "on" : ""}" data-flowtype="${k}">${l}</button>`).join("")}</div>` : ""}
    <div class="grid g4 kpi4" style="margin-top:12px">
      <div class="card kpi in-kpi"><span class="eyebrow">Money in</span><b>${ugx(inn)}</b></div>
      <div class="card kpi out-kpi"><span class="eyebrow">Money out</span><b>${ugx(out)}</b></div>
      <div class="card kpi gold"><span class="eyebrow">Net · ${esc(plabel)}</span><b class="${inn - out < 0 ? "neg" : "pos"}">${inn - out < 0 ? "−" : ""}${ugx(Math.abs(inn - out))}</b></div>
      <div class="card kpi steel"><span class="eyebrow">With the team</span><b>${ugx(withTeam)}</b></div>
    </div>
    ${tx ? "" : `${!biz ? `<div class="card biz-table"><table><thead><tr><th>UGX</th><th style="text-align:right">In</th><th style="text-align:right">Out</th><th style="text-align:right">Net</th></tr></thead><tbody>
      ${bizRows.map((x) => `<tr class="js-bizrow" data-flowbiz="${x.k}"><td><b>${x.n}</b></td><td class="num pos">${Number(x.i).toLocaleString("en-UG")}</td><td class="num neg">${Number(x.o).toLocaleString("en-UG")}</td><td class="num ${x.net < 0 ? "neg" : "pos"}"><b>${x.net < 0 ? "−" : ""}${Math.abs(x.net).toLocaleString("en-UG")}</b></td></tr>`).join("")}
    </tbody></table></div>` : ""}
    <div class="side-grid">
      ${sideList("Money with people", holding.map((h) => ({ who: h.who, what: "float · " + (BIZ_LABEL[h.tag] || ""), amt: h.amt, tag: h.tag })), "gold-t")}
      ${sideList("Owed to us", owedUs, "pos")}
      ${sideList("We owe", weOwe.concat(payWait), "neg")}
    </div>
    <div class="grid g2" style="margin-top:12px">
      <a class="card item link-card" href="#money-tx"><b>Transactions</b><span class="muted">${rows.length} · ${esc(plabel.toLowerCase())}</span><span class="chev">›</span></a>
      <a class="card item link-card" href="#money-adv"><b>Floats</b><span class="muted">${ugx(withTeam)} with the team</span><span class="chev">›</span></a>
    </div>`}
    ${!tx ? "" : `<div class="row keep" style="margin-top:18px;align-items:center"><h2 style="margin:0">${rows.length} transaction${rows.length === 1 ? "" : "s"}</h2><button type="button" class="btn btn-ghost btn-sm" id="flowPdf">⬇ Export PDF</button></div>
    ${days.length ? days.map((d) => `<div class="day-head"><b>${fmtDay(d.d)}</b><span>${d.i ? `<span class="pos">+${ugx(d.i)}</span>` : ""}${d.i && d.o ? " · " : ""}${d.o ? `<span class="neg">−${ugx(d.o)}</span>` : ""}</span></div>
      <div class="card ledger">${d.rows.map((c) => { const ch = typeChip[c._type]; const who = c.payeeName || ""; const how = (METHOD_LABEL[c.method] || label(c.method || "")) + (c.payeePhone ? " " + c.payeePhone : c.bankAccount ? " · " + (c.bankName || "") + " " + c.bankAccount : "") + (c.reference ? " · Ref " + c.reference : ""); const link = cashRef(c); return `<details class="led-row"><summary>
        <span class="badge ${ch[0]}">${ch[1]}</span>
        <span class="led-main"><b>${esc(c.direction === "in" ? (c.category === "advance_return" ? "Float returned" : c.note || "Income") : c.category === "moved" ? "Leftover moved" : c._type === "advance" ? "Float sent" : catLabel(c.tag, c.category) || "Spend")}${who && !(c.direction === "in" && String(c.note || "").includes(who)) ? " · " + esc(who) : ""}</b><span class="muted">${esc(BIZ_LABEL[c.tag] || c.tag || "General")}${c.fromAdvance ? " · from " + esc(c.fromAdvance) + "'s float" : ""}${link ? " · " + esc(link) : ""}</span></span>
        ${countsInTotals(c) ? `<b class="led-amt ${c.direction === "in" ? "pos" : "neg"}">${c.direction === "in" ? "+" : "−"}${ugx(c.amountUgx)}</b>` : `<b class="led-amt muted" title="Company money moving, not in the totals">⇄ ${ugx(c.amountUgx)}</b>`}
      </summary><div class="led-detail">
        ${c.note ? `<div><span class="muted">Note</span> ${esc(c.note)}</div>` : ""}
        <div><span class="muted">Method</span> ${esc(how || "—")}</div>
        ${c.by ? `<div><span class="muted">Recorded by</span> ${esc(c.by)}</div>` : ""}
        ${!countsInTotals(c) ? `<div class="muted">Not in Money in / Money out: the company's own money moving to or from the team.</div>` : ""}
        ${c._type === "advance" || c.fromAdvance ? `<div><a href="${FUND_HOME[c.tag] || "#money-spend"}">Open the float ›</a></div>` : ""}
      </div></details>`; }).join("")}</div>`).join("") : `<div class="card item muted" style="margin-top:8px">No money movements for ${esc(plabel.toLowerCase())}.</div>`}
    ${rows.length > Number(sessionStorage.getItem("flowShow") || 150) ? `<button type="button" class="btn btn-ghost wide" id="flowMore" style="margin-top:10px">Show more</button>` : ""}`}`;
}
function bindFlow() {
  document.querySelectorAll(".js-flow").forEach((el) => { el.onchange = () => { sessionStorage.setItem(el.dataset.k, el.value); sessionStorage.removeItem("flowShow"); route(); }; });
  document.querySelectorAll("[data-flowbiz]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("flowBiz", b.dataset.flowbiz); if (!["#money", "#money-tx"].includes(location.hash)) location.hash = "#money"; else route(); }; });
  document.querySelectorAll("[data-flowtype]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("flowType", b.dataset.flowtype); route(); }; });
  const more = document.getElementById("flowMore"); if (more) more.onclick = () => { sessionStorage.setItem("flowShow", String(Number(sessionStorage.getItem("flowShow") || 150) + 300)); route(); };
  const rpt = document.getElementById("moneyReport");
  if (rpt) rpt.onclick = async () => {
    const label0 = rpt.textContent; rpt.disabled = true; rpt.textContent = "Making the report…";
    try { await moneyReportPdf(); } catch (e) { notice("Couldn't make the report. Check the connection and try again."); }
    rpt.disabled = false; rpt.textContent = label0;
  };
  const pdf = document.getElementById("flowPdf");
  if (pdf) pdf.onclick = async () => {
    const label0 = pdf.textContent; pdf.disabled = true; pdf.textContent = "Making PDF…";
    try { await moneyPdf(); } catch (e) { notice("Couldn't make the PDF. Check the connection and try again."); }
    pdf.disabled = false; pdf.textContent = label0;
  };
}
function loadScript(src) {
  return new Promise((ok, bad) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
}
// The whole Money section as one PDF, in the same order and words as the Money page
async function moneyReportPdf() {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js");
  const period = sessionStorage.getItem("flowPeriod") || "month";
  const biz = sessionStorage.getItem("flowBiz") || "";
  const [from, to, plabel] = periodRange(period);
  const n = (v) => Math.round(Number(v) || 0).toLocaleString("en-UG");
  const sn = (v) => (v < 0 ? "-" : "") + n(Math.abs(v));
  const day = (d) => { try { return new Date(String(d).slice(0, 10) + "T12:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }); } catch (e) { return d; } };
  const range = from === "0000-00-00" ? "All time" : day(from) + " to " + day(to === "9999-99-99" ? todayYmd() : to);
  const bizName = biz ? BIZ_LABEL[biz] || biz : "All businesses";
  const pl = plOf(flowRows(biz, "", period, ""));
  const cash = cashNumbers(biz);
  const o = moneyOutThere(biz);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const NAVY = [16, 36, 63], GREEN = [31, 138, 76], RED = [179, 38, 30], GOLD = [160, 120, 0], MUTE = [74, 93, 117];
  let logo = null;
  try { logo = await new Promise((ok) => { const img = new Image(); img.onload = () => { const c = document.createElement("canvas"); c.width = 120; c.height = 120; c.getContext("2d").drawImage(img, 0, 0, 120, 120); ok(c.toDataURL("image/png")); }; img.onerror = () => ok(null); img.src = "./logo-mark.png"; }); } catch (e) {}
  doc.setFillColor(...NAVY); doc.rect(0, 0, W, 70, "F");
  if (logo) doc.addImage(logo, "PNG", 36, 15, 40, 40);
  doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text("Conacrew Logistics", logo ? 86 : 36, 36);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.text("Money report", logo ? 86 : 36, 54);
  doc.setFontSize(10); doc.text(range, W - 36, 36, { align: "right" }); doc.text(bizName, W - 36, 54, { align: "right" });
  const base = {
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 4, textColor: NAVY, lineColor: [211, 221, 231], lineWidth: 0.4 },
    footStyles: { fillColor: [234, 241, 247], textColor: NAVY, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [247, 250, 252] },
    margin: { left: 36, right: 36, bottom: 40, top: 40 },
    didDrawPage: () => { doc.setFontSize(8); doc.setTextColor(120, 135, 155); doc.text("Made " + new Date().toLocaleString("en-GB") + " by " + (DATA.me.name || "") + "  |  " + bizName + "  |  " + range, 36, H - 18); doc.text("Page " + doc.internal.getNumberOfPages(), W - 36, H - 18, { align: "right" }); },
    didParseCell: (d) => { if (typeof d.cell.text === "object") d.cell.text = d.cell.text.map((x) => String(x).replace(/·/g, "-").replace(/›/g, ">").replace(/−/g, "-")); },
  };
  let y = 92;
  // a section: title, one plain-words line saying what it means, then its table
  const section = (title, note, head, body, foot, color, cols) => {
    if (y > H - 140) { doc.addPage(); y = 50; }
    doc.setTextColor(...NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text(title, 36, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...MUTE); doc.text(note, 36, y + 14, { maxWidth: W - 72 });
    doc.autoTable({ ...base, startY: y + 24, head: [head], body: body.length ? body : [[{ content: "Nothing here", colSpan: head.length, styles: { halign: "center", textColor: [120, 135, 155] } }]], foot: foot ? [foot] : undefined,
      headStyles: { fillColor: color || NAVY, textColor: 255, fontStyle: "bold" }, columnStyles: cols || {},
      didParseCell: (d) => { base.didParseCell(d); if (cols && cols._right) cols._right.forEach((i) => { if (d.column.index === i) d.cell.styles.halign = "right"; }); } });
    y = doc.lastAutoTable.finalY + 30;
  };
  const R = (...i) => { const c = {}; i.forEach((k) => { c[k] = { halign: "right" }; }); c._right = i; return c; };
  // 1. Summary boxes
  const heldNow = (DATA.disbursements || []).filter((f) => f.status !== "closed" && f.status !== "declined" && (!biz || f.tag === biz)).reduce((t, f) => t + advLeft(f).left, 0);
  const boxes = [["Cash you have", cash.bal, NAVY], ["With the team (floats)", heldNow, GOLD], ["Came in · " + plabel, pl.inn, GREEN], ["Went out · " + plabel, pl.out, RED], [(pl.profit < 0 ? "Lost" : "Made") + " · " + plabel, pl.profit, pl.profit < 0 ? RED : GREEN]];
  const bw = (W - 72 - 4 * 10) / 5;
  boxes.forEach(([t, v, col], i) => {
    const x = 36 + i * (bw + 10);
    doc.setDrawColor(211, 221, 231); doc.roundedRect(x, y - 10, bw, 50, 6, 6, "S");
    doc.setTextColor(...MUTE); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text(t.replace(/·/g, "-"), x + 10, y + 6);
    doc.setTextColor(...col); doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text("UGX " + sn(v), x + 10, y + 28); doc.setFont("helvetica", "normal");
  });
  y += 70;
  // 2. By business
  const tags = biz ? [biz] : ["trucking", "sugarcane", "passion", "overhead"];
  const byBiz = tags.map((t) => { const p = plOf(flowRows(t, "", period, "")); return [BIZ_LABEL[t] || t, n(p.inn), n(p.out), sn(p.profit)]; });
  section("How each business did · " + plabel, "Came in = money earned or received. Went out = every cost and payment. Made = came in minus costs (investments are not counted as costs).",
    ["Business", "Came in (UGX)", "Went out (UGX)", "Made (UGX)"], byBiz, biz ? null : ["Total", n(pl.inn), n(pl.out), sn(pl.profit)], NAVY, R(1, 2, 3));
  // 3. Where the cash is
  section("Where the cash is · all time", "Cash you have = earned + your own money put in - paid out - money still with the team. Money you paid from your own pocket doesn't reduce the business's cash.",
    ["", "UGX"], [["Earned (money in)", n(cash.earned)], ["+ Your own money put in (capital)", n(cash.own)], ["- Paid out", n(cash.paid)], ["      of which from your own money" + (cash.who ? " (" + cash.who + ")" : ""), n(cash.fromOwn)], ["      of which from business money", n(cash.paid - cash.fromOwn)], ["- Still with the team (floats)", n(Math.max(0, cash.team))]],
    ["Cash you have", sn(cash.bal)], NAVY, R(1));
  // 4. Who owes whom
  const owe = [];
  o.owedUs.forEach((x) => owe.push(["To collect", x.who || "", x.what || "", n(x.amt)]));
  o.payWait.forEach((x) => owe.push(["To pay", x.who || "", "Pay due", x.amt ? n(x.amt) : "amount not set"]));
  o.weOwe.forEach((x) => owe.push(["To pay", x.who || "", x.what || "", n(x.amt)]));
  (DATA.drivers || []).forEach((d) => { if (biz && biz !== "trucking") return; (owedTo("driver", d, DATA.payStubs, DATA).upcoming || []).forEach((w) => owe.push(["Coming up", d.name, w.title + " - due " + day(w.dueOn), n(w.amount)])); });
  const sumOwe = (k) => owe.filter((r) => r[0] === k).reduce((t, r) => t + (Number(String(r[3]).replace(/,/g, "")) || 0), 0);
  section("Who owes whom · today", "To collect = money clients, the mill or buyers still owe you. To pay = what you still owe: salaries due, cane sellers, team requests.",
    ["", "Who", "What for", "UGX"], owe, ["", "", "To collect " + n(sumOwe("To collect")) + "   |   To pay " + n(sumOwe("To pay")), ""], [90, 60, 140], R(3));
  // 5. What trucks made
  if (!biz || biz === "trucking") {
    const rep = fleetReport(from, to);
    const rows = Object.values(rep).filter((r) => r.t || r.income || r.costTotal);
    section("What trucks made · " + plabel, "Money in from each truck's work, minus its costs (fuel, repairs, pay, other). Lines not tied to a truck are shown as 'Not linked'.",
      ["Truck", "Driver", "Loads", "Money in (UGX)", "Costs (UGX)", "Made (UGX)"],
      rows.map((r) => { const d = r.t && (DATA.drivers || []).find((x) => x.id === r.t.assignedDriverId); return [r.t ? r.t.plate : "Not linked", d ? d.name : "", String(r.loads || 0), n(r.income), n(r.costTotal), sn(r.profit)]; }),
      ["Total", "", String(rows.reduce((t, r) => t + (r.loads || 0), 0)), n(rows.reduce((t, r) => t + r.income, 0)), n(rows.reduce((t, r) => t + r.costTotal, 0)), sn(rows.reduce((t, r) => t + r.profit, 0))], NAVY, R(2, 3, 4, 5));
  }
  // 6. Floats
  const advs = (DATA.disbursements || []).filter((f) => f.status !== "declined" && (!biz || f.tag === biz) && ((f.date >= from && f.date <= to) || advLeft(f).left > 0)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let fs = 0, fsp = 0, fb = 0, fh = 0;
  const fbody = advs.map((f) => { const L = advLeft(f), r = recipientOf(f); if (!f.movedFrom) fs += Number(f.amountUgx) || 0; fsp += L.used; fb += L.back; fh += L.left; return [day(f.date), BIZ_LABEL[f.tag] || "", r ? r.name : "", catLabel(f.tag, f.activity) || f.note || "", f.movedFrom ? "-" : n(f.amountUgx), L.used ? n(L.used) : "-", L.back ? n(L.back) : "-", L.left ? n(L.left) : "-"]; });
  section("Floats · money given to the team", "Sent = given to a team member. Spent = what they recorded spending (already inside Went out). Still held = not yet spent or returned.",
    ["Date sent", "Business", "Given to", "For", "Sent", "Spent", "Returned", "Still held"], fbody, ["", "", "", "Total", n(fs), n(fsp), n(fb), n(fh)], GOLD, R(4, 5, 6, 7));
  // 7. Salaries and pay
  const stubs = (DATA.payStubs || []).filter((x) => x.status === "paid" && String(x.paidAt || "") >= from && String(x.paidAt || "") <= to).filter((x) => !biz || ({ driver: "trucking", cane_manager: "sugarcane", passion_manager: "passion" }[x.role] === biz));
  section("Salaries & pay · " + plabel, "Everything paid to drivers and managers in this period. 'Paid outside the app' means it was settled without money going out here.",
    ["Date", "Who", "For", "How", "UGX"], stubs.map((x) => [day(x.paidAt), x.personName || "", x.refLabel || "", x.paidVia === "outside" ? "Paid outside the app" : METHOD_LABEL[x.method] || "", n(x.amountUgx)]),
    ["", "", "", "Total", n(stubs.reduce((t, x) => t + (Number(x.amountUgx) || 0), 0))], NAVY, R(4));
  // 8. Your capital
  const caps = (DATA.capital || []).filter((c) => !biz || c.tag === biz || (biz === "overhead" && !["trucking", "sugarcane", "passion"].includes(c.tag))).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  section("Your capital · all time", "Money (or things like trucks) you put into the business from outside. It is not income, so it is not in Came in.",
    ["Date", "Business", "What", "Note", "UGX"], caps.map((c) => [day(c.date), BIZ_LABEL[c.tag] || "", c.kind === "asset" ? "Asset" : "Money", c.note || "", n(c.amountUgx)]),
    ["", "", "", "Total", n(caps.reduce((t, c) => t + (c.amountUgx || 0), 0))], NAVY, R(4));
  // 9. All entries
  const rows = flowRows(biz, "", period, "").slice().reverse();
  const main = rows.filter(countsInTotals);
  const who = (c) => [c.payeeName, c.payeePhone || ((c.bankName || "") + " " + (c.bankAccount || "")).trim()].filter(Boolean).join("\n");
  const tin = main.filter((c) => c.direction === "in").reduce((t, c) => t + (Number(c.amountUgx) || 0), 0), tout = main.filter((c) => c.direction === "out").reduce((t, c) => t + (Number(c.amountUgx) || 0), 0);
  if (y > H - 140) { doc.addPage(); y = 50; }
  doc.setTextColor(...NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text("All entries · " + plabel, 36, y);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...MUTE); doc.text("Every money in and money out in this period. These lines make the Came in and Went out totals above.", 36, y + 14);
  doc.autoTable({ ...base, startY: y + 24,
    head: [["Date", "Business", "Type", "Category", "Paid to / from", "Method", "Reference", "Linked to", "In (UGX)", "Out (UGX)"]],
    body: main.length ? main.map((c) => [day(c.date), BIZ_LABEL[c.tag] || c.tag || "", String(c._type || "").replace(/^./, (x) => x.toUpperCase()) + (c.fromAdvance ? "\nfrom " + c.fromAdvance + "'s float" : ""), catLabel(c.tag, c.category) || c.note || "", who(c), METHOD_LABEL[c.method] || c.method || "", c.reference || "", cashRef(c) || "", c.direction === "in" ? n(c.amountUgx) : "", c.direction === "out" ? n(c.amountUgx) : ""]) : [[{ content: "Nothing in this period", colSpan: 10, styles: { halign: "center", textColor: [120, 135, 155] } }]],
    foot: [["", "", "", "", "", "", "", "Total", n(tin), n(tout)]],
    headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 62 }, 8: { halign: "right", cellWidth: 70 }, 9: { halign: "right", cellWidth: 70 } },
    didParseCell: (d) => { if (d.column.index >= 8) d.cell.styles.halign = "right"; base.didParseCell(d); } });
  doc.save(`conacrew-money-report-${(biz || "all")}-${from === "0000-00-00" ? "all" : from}-to-${to === "9999-99-99" ? todayYmd() : to}.pdf`);
}
// Money › Flow as a PDF report: the same rows the page shows (business, type, period, search)
async function moneyPdf() {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js");
  const period = sessionStorage.getItem("flowPeriod") || "month";
  const biz = sessionStorage.getItem("flowBiz") || "", type = sessionStorage.getItem("flowType") || "", q = (sessionStorage.getItem("flowQ") || "").toLowerCase();
  const rows = flowRows(biz, type, period, q).slice().reverse();
  const [from, to] = periodRange(period);
  const sum = (dir) => rows.filter((c) => countsInTotals(c) && c.direction === dir).reduce((s, c) => s + (Number(c.amountUgx) || 0), 0);
  const tin = sum("in"), tout = sum("out");
  const held = (DATA.disbursements || []).filter((f) => f.status !== "closed" && (!biz || f.tag === biz)).reduce((s, f) => s + advLeft(f).left, 0);
  const n = (v) => Math.round(Number(v) || 0).toLocaleString("en-UG");
  const day = (d) => { try { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }); } catch (e) { return d; } };
  const range = from === "0000-00-00" ? "All time" : day(from) + " to " + day(to === "9999-99-99" ? todayYmd() : to);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  let logo = null;
  try { logo = await new Promise((ok) => { const img = new Image(); img.onload = () => { const c = document.createElement("canvas"); c.width = 120; c.height = 120; c.getContext("2d").drawImage(img, 0, 0, 120, 120); ok(c.toDataURL("image/png")); }; img.onerror = () => ok(null); img.src = "./logo-mark.png"; }); } catch (e) {}
  doc.setFillColor(16, 36, 63); doc.rect(0, 0, W, 70, "F");
  if (logo) doc.addImage(logo, "PNG", 36, 15, 40, 40);
  doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text("Conacrew Logistics", logo ? 86 : 36, 36);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.text("Money report", logo ? 86 : 36, 54);
  doc.setFontSize(10); doc.text(range, W - 36, 36, { align: "right" });
  doc.text([biz ? BIZ_LABEL[biz] || biz : "All businesses", type ? "Only: " + type : "", q ? 'Search: "' + q + '"' : ""].filter(Boolean).join("   |   "), W - 36, 54, { align: "right" });
  // totals
  const main = rows.filter(countsInTotals);
  const inRange = (d) => d >= from && d <= to;
  const advs = (DATA.disbursements || []).filter((f) => f.status !== "declined" && (!biz || f.tag === biz) && (inRange(f.date || "") || advLeft(f).left > 0)).slice().reverse().sort((x, y) => String(x.date).localeCompare(String(y.date)));
  const boxes = [["Money in", tin, [31, 138, 76]], ["Money out", tout, [179, 38, 30]], ["Net", tin - tout, [16, 36, 63]], ["With the team (floats)", held, [160, 120, 0]]];
  const bw = (W - 72 - 3 * 10) / 4;
  boxes.forEach(([t, v, col], i) => {
    const x = 36 + i * (bw + 10);
    doc.setDrawColor(211, 221, 231); doc.roundedRect(x, 86, bw, 48, 6, 6, "S");
    doc.setTextColor(74, 93, 117); doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(t, x + 12, 102);
    doc.setTextColor(...col); doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.text("UGX " + n(v), x + 12, 124); doc.setFont("helvetica", "normal");
  });
  const base = {
    styles: { font: "helvetica", fontSize: 8, cellPadding: 4, textColor: [16, 36, 63], lineColor: [211, 221, 231], lineWidth: 0.4 },
    footStyles: { fillColor: [234, 241, 247], textColor: [16, 36, 63], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [247, 250, 252] },
    margin: { left: 36, right: 36, bottom: 40 },
    didDrawPage: () => {
      const H = doc.internal.pageSize.getHeight();
      doc.setFontSize(8); doc.setTextColor(120, 135, 155);
      doc.text("Made " + new Date().toLocaleString("en-GB") + " by " + (DATA.me.name || ""), 36, H - 18);
      doc.text("Page " + doc.internal.getNumberOfPages(), W - 36, H - 18, { align: "right" });
    },
  };
  const clean = (d) => { if (typeof d.cell.text === "object") d.cell.text = d.cell.text.map((x) => String(x).replace(/·/g, "-").replace(/›/g, ">")); };
  const who = (c) => [c.payeeName, c.payeePhone || ((c.bankName || "") + " " + (c.bankAccount || "")).trim()].filter(Boolean).join("\n");
  const title = (y, t, sub) => {
    doc.setTextColor(16, 36, 63); doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text(t, 36, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(74, 93, 117); doc.text(sub, W - 36, y, { align: "right" });
  };
  title(158, "Income & spending", main.length + " transaction" + (main.length === 1 ? "" : "s") + " - these make the totals");
  doc.autoTable({ ...base,
    startY: 166,
    head: [["Date", "Business", "Type", "Category", "Paid to / from", "Method", "Reference", "Linked to", "In (UGX)", "Out (UGX)"]],
    body: main.length ? main.map((c) => [day(c.date), BIZ_LABEL[c.tag] || c.tag || "", String(c._type || "").replace(/^./, (x) => x.toUpperCase()) + (c.fromAdvance ? "\nfrom " + c.fromAdvance + "'s float" : ""), catLabel(c.tag, c.category) || c.note || "", who(c), METHOD_LABEL[c.method] || c.method || "", c.reference || "", cashRef(c) || "", c.direction === "in" ? n(c.amountUgx) : "", c.direction === "out" ? n(c.amountUgx) : ""]) : [[{ content: "Nothing in this period", colSpan: 10, styles: { halign: "center", textColor: [120, 135, 155] } }]],
    foot: [["", "", "", "", "", "", "", "Total", n(tin), n(tout)]],
    headStyles: { fillColor: [16, 36, 63], textColor: 255, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 62 }, 8: { halign: "right", cellWidth: 70 }, 9: { halign: "right", cellWidth: 70 } },
    didParseCell: (d) => { if (d.column.index >= 8) d.cell.styles.halign = "right"; clean(d); },
  });
  if (advs.length) {
    let y = doc.lastAutoTable.finalY + 34;
    if (y > doc.internal.pageSize.getHeight() - 120) { doc.addPage(); y = 50; }
    title(y, "Floats - where the money went", "what was spent is already inside Money out");
    const nameOf = (f) => { const r = recipientOf(f); return r ? r.name : ""; };
    const fromName = (f) => { const o = (DATA.disbursements || []).find((x) => x.id === f.movedFrom); return o ? nameOf(o) : "another float"; };
    let tSent = 0, tSpent = 0, tBack = 0, tHeld = 0;
    const body = advs.map((f) => {
      const L = advLeft(f), amt = Number(f.amountUgx) || 0;
      if (!f.movedFrom) tSent += amt;
      tSpent += L.used; tBack += L.back; tHeld += L.left;
      const dash = (v) => v ? n(v) : "-";
      return [day(f.date), BIZ_LABEL[f.tag] || f.tag || "", nameOf(f), (catLabel(f.tag, f.activity) || f.note || "") + (f.movedFrom ? "\n" + n(amt) + " passed on from " + fromName(f) : ""),
        f.movedFrom ? "-" : n(amt), dash(L.used), dash(L.back), L.moved ? n(L.moved) + "\nto " + (() => { const t = (DATA.disbursements || []).find((x) => x.id === f.movedTo); return t ? nameOf(t) : "someone else"; })() : "-", dash(L.left)];
    });
    doc.autoTable({ ...base,
      startY: y + 8,
      head: [["Date sent", "Business", "Given to", "For", "Sent", "Spent", "Returned", "Passed on", "Still held"]],
      body,
      foot: [["", "", "", "Total", n(tSent), n(tSpent), n(tBack), "", n(tHeld)]],
      headStyles: { fillColor: [160, 120, 0], textColor: 255, fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 62 }, 4: { cellWidth: 92 }, 5: { cellWidth: 70 }, 6: { cellWidth: 62 }, 7: { cellWidth: 82 }, 8: { cellWidth: 70 } },
      didParseCell: (d) => { if (d.column.index >= 4) d.cell.styles.halign = "right"; if (d.section === "body" && d.column.index === 8 && d.cell.raw !== "-") { d.cell.styles.textColor = [160, 120, 0]; d.cell.styles.fontStyle = "bold"; } clean(d); },
    });
    y = doc.lastAutoTable.finalY + 22;
    if (y > doc.internal.pageSize.getHeight() - 60) { doc.addPage(); y = 50; }
    doc.setFontSize(9.5); doc.setTextColor(16, 36, 63);
    doc.text(`UGX ${n(tSent)} sent  =  UGX ${n(tSpent)} spent  +  UGX ${n(tBack)} returned  +  UGX ${n(tHeld)} still with the team`, 36, y);
  }
  doc.save(`conacrew-money-${from === "0000-00-00" ? "all" : from}-to-${to === "9999-99-99" ? todayYmd() : to}.pdf`);
}

// ───────────── Admin Home: what needs you today ─────────────
// ═════════════ Calendar book: the landing page ═════════════
// Each day is coloured by what happened (past) or what is planned (today and ahead).
// Tapping a day only reads the records; nothing here changes money totals.
function homeAttn() {
  const attn = [];
  const req = { trucking: openRequests("trucking").length, sugarcane: openRequests("sugarcane").length, passion: openRequests("passion").length };
  [["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"]].forEach(([t, n]) => { if (req[t]) attn.push([FUND_HOME[t], "gold", `${req[t]} money request${req[t] > 1 ? "s" : ""}`, n]); });
  const replies = (DATA.fleetTasks || []).filter((t) => t.status === "done").length;
  if (replies) attn.push(["#trucks-work", "blue", `${replies} task repl${replies > 1 ? "ies" : "y"} to check`, "Fleet"]);
  [["trucking", "Fleet", "#trucks-docs"], ["sugarcane", "Cane", "#cane-docs"], ["passion", "Passion", "#passion-docs"]].forEach(([t, n, h]) => { const d = docsWaiting(t); if (d) attn.push([h, "blue", `${d} new document${d > 1 ? "s" : ""} from the team`, n]); });
  fuelAlerts().forEach(({ r, v }) => attn.push(["#trucks-profit", "red", `${r.t.plate} bought ${v.pct - 100}% more fuel than its loads need`, "Fleet"]));
  const issN = issuesWaiting(); if (issN) attn.push(["#trucks-issues", "red", `${issN} repair${issN > 1 ? "s" : ""} to fix`, "Fleet"]);
  const phones = DATA.me.assistant ? 0 : phonesWaiting(); if (phones) attn.push(["#team", "gold", `${phones} new phone${phones > 1 ? "s" : ""} to approve`, "Team"]);
  const bkN = bookingsWaiting().length; if (bkN) attn.push(["#trucks-book", "gold", `${bkN} client booking${bkN > 1 ? "s" : ""} to answer`, "Fleet"]);
  let salN = 0;
  (DATA.drivers || []).forEach((d) => { owedTo("driver", d, DATA.payStubs, DATA).waiting.filter((w) => w.kind === "month" && w.dueOn).forEach((w) => { salN++; attn.push(["#money-pay", "purple", `${d.name} · salary due${w.dueOn === todayYmd() ? " today" : " since " + fmtDay(w.dueOn)}`, "Payroll"]); }); });
  const payN = payWaiting() - salN; if (payN > 0) attn.push(["#money-pay", "purple", `${payN} payment${payN > 1 ? "s" : ""} waiting`, "Payroll"]);
  (DATA.alerts || []).forEach((a) => attn.push([a.href || "#trucks", a.tone === "bad" ? "red" : "gold", a.text, ""]));
  return attn;
}
const calYmd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const calDate = (s) => new Date(String(s).slice(0, 10) + "T12:00:00");
const calDay10 = (s) => String(s || "").slice(0, 10);
function calScope() { return DATA.me.role === "cane_manager" ? "cane" : DATA.me.role === "passion_manager" ? "passion" : "all"; }
// every dated thing the signed-in person may see, grouped by day
function calBook() {
  const scope = calScope(), book = {};
  const add = (day, ev) => { const d = calDay10(day); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return; (book[d] = book[d] || { ev: [], money: [] }).ev.push(ev); };
  const plate = (id) => { const t = (DATA.trucks || []).find((x) => x.id === id); return t ? t.plate : ""; };
  const pname = (list, id) => { const x = (list || []).find((y) => y.id === id); return x ? x.name : ""; };
  if (scope === "all") {
    (DATA.jobs || []).forEach((j) => {
      const c = (DATA.contractors || []).find((x) => x.id === j.contractorId);
      add(calDay10(j.pickupAt) || j.startDate, { biz: "fleet", title: `${j.code || "Load"} · ${j.cargo || ""}`, sub: [`${j.origin || "—"} → ${j.destination || "—"}`, j.pickupAt ? String(j.pickupAt).slice(11, 16) : "", plate(j.truckId), pname(DATA.drivers, j.driverId), c ? c.name : ""].filter(Boolean).join(" · "), status: isPaid(j) ? "paid" : j.status, href: "#trucks-jobs" });
    });
  }
  if (scope !== "passion") {
    (DATA.caneBuys || []).forEach((b) => add(b.date, { biz: "cane", title: `Cane buy · ${b.location || ""}`, sub: [pname(DATA.sellers, b.sellerId), b.type === "trip" ? `${b.tripsAgreed || 0} trips` : `${b.acres || 0} acres`, b.buyPriceUgx ? ugx(b.buyPriceUgx) : ""].filter(Boolean).join(" · "), status: b.status, href: "#cane/" + b.id }));
    (DATA.caneSales || []).forEach((s) => add(s.date, { biz: "cane", title: "Cane sale", sub: [s.tonnes ? tonnes(s.tonnes) : "", s.amountUgx ? ugx(s.amountUgx) : ""].filter(Boolean).join(" · "), href: "#cane-sell" }));
    if (scope === "cane") (DATA.caneExpenses || []).forEach((e) => add(e.date, { biz: "cane", title: e.note || "Cane spending", sub: ugx(e.amountUgx), href: "#cane-spend" }));
  }
  if (scope !== "cane") {
    const works = DATA.farmWorks || [];
    works.forEach((w) => add(w.date, { biz: "passion", title: `${label(w.kind || "work")}${w.blockId ? " · Block " + w.blockId : ""}`, sub: [w.kg ? Number(w.kg).toLocaleString() + " kg" : "", w.costUgx ? ugx(w.costUgx) : ""].filter(Boolean).join(" · "), href: "#field" }));
    if (!works.some((w) => w.kind === "harvest")) (DATA.harvests || []).forEach((h) => add(h.date, { biz: "passion", title: "Harvest", sub: Number(h.kg || 0).toLocaleString() + " kg", href: "#passion" }));
    (DATA.fruitSales || []).forEach((s) => add(s.date, { biz: "passion", title: "Fruit sale", sub: [Number(s.kg || 0).toLocaleString() + " kg", s.buyer || "", s.amountUgx ? ugx(s.amountUgx) : ""].filter(Boolean).join(" · "), href: "#passion-sell" }));
  }
  if (scope !== "all") (DATA.disbursements || []).forEach((f) => add(f.date, { biz: scope, title: "Float received", sub: ugx(f.amountUgx) + (f.note ? " · " + f.note : ""), href: scope === "cane" ? "#cane-spend" : "#passion-spend" }));
  if (scope === "all") {
    (DATA.drivers || []).filter((d) => driverPlan(d) !== "trip" && d.payDay).forEach((d) => {
      for (let i = -2; i <= 3; i++) {
        const ym = thisMonth(i), due = payDayOf(d, ym);
        const paid = (DATA.payStubs || []).some((s) => s.personId === d.id && s.kind === "month" && s.refId === ym && realPaid(s));
        add(due, { biz: "fleet", title: `Pay day · ${d.name}`, sub: `Salary ${monthName(ym)}${d.monthRateUgx ? " · " + ugx(d.monthRateUgx) : ""}`, status: paid ? "paid" : due <= todayYmd() ? "due" : "", href: "#money-pay" });
      }
    });
    const BIZ = { trucking: "fleet", sugarcane: "cane", passion: "passion" };
    flowRows("", "", "all", "").filter(countsInTotals).forEach((c) => { const d = calDay10(c.date); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return; (book[d] = book[d] || { ev: [], money: [] }).money.push({ ...c, biz: BIZ[c.tag] || "office" }); });
  }
  return book;
}
function calState() {
  const today = calYmd(new Date());
  return { today, mode: sessionStorage.getItem("calMode") || "week", anchor: sessionStorage.getItem("calAnchor") || today, day: sessionStorage.getItem("calDay") || today };
}
function calGrid(book, st) {
  const a = calDate(st.anchor), days = [];
  let label;
  if (st.mode === "month") {
    const first = new Date(a.getFullYear(), a.getMonth(), 1, 12), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const last = new Date(a.getFullYear(), a.getMonth() + 1, 0, 12), cells = Math.ceil(((first.getDay() + 6) % 7 + last.getDate()) / 7) * 7;
    for (let i = 0; i < cells; i++) { const d = new Date(start); d.setDate(start.getDate() + i); days.push(d); }
    label = a.toLocaleDateString([], { month: "long", year: "numeric" });
  } else {
    const s = new Date(a); s.setDate(a.getDate() - ((a.getDay() + 6) % 7));
    for (let i = 0; i < 7; i++) { const d = new Date(s); d.setDate(s.getDate() + i); days.push(d); }
    const e = days[6];
    label = days[0].getMonth() === e.getMonth() ? `${days[0].getDate()} – ${e.getDate()} ${e.toLocaleDateString([], { month: "long", year: "numeric" })}` : `${days[0].toLocaleDateString([], { day: "numeric", month: "short" })} – ${e.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`;
  }
  const cells = days.map((d) => {
    const k = calYmd(d), b = book[k], has = !!(b && (b.ev.length || b.money.length));
    const cls = (k < st.today ? (has ? "past-on" : "past-off") : has ? "up-on" : "up-off") + (k === st.today ? " today" : "") + (k === st.day ? " sel" : "") + (st.mode === "month" && d.getMonth() !== a.getMonth() ? " out" : "");
    const biz = has ? [...new Set(b.ev.map((e) => e.biz).concat(b.money.map((m) => m.biz)))].filter((x) => x !== "office") : [];
    const n = has ? b.ev.length + b.money.length : 0;
    return `<button type="button" class="cal-d ${cls}" data-day="${k}" aria-pressed="${k === st.day}" aria-label="${d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}${n ? ", " + n + " items" : ""}"><span class="cal-n">${d.getDate()}</span>${biz.length ? `<span class="cal-dots">${biz.map((x) => `<i class="${x}"></i>`).join("")}</span>` : ""}${n && st.mode === "week" ? `<small>${n} item${n === 1 ? "" : "s"}</small>` : ""}</button>`;
  }).join("");
  return `<div class="cal-head"><button type="button" class="cal-nav" data-calmove="-1" aria-label="Previous">‹</button><b>${esc(label)}</b><button type="button" class="cal-nav" data-calmove="1" aria-label="Next">›</button></div>
    <div class="cal-wd">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => `<span>${w}</span>`).join("")}</div>
    <div class="cal-g ${st.mode}">${cells}</div>
    <button type="button" class="cal-grip" data-calmode="${st.mode === "week" ? "month" : "week"}">${st.mode === "week" ? "Swipe down or tap for the whole month" : "Swipe up or tap for this week"}<span aria-hidden="true">${st.mode === "week" ? "⌄" : "⌃"}</span></button>`;
}
// the day's money, each thing once: a short name, who it was for, and lines of the same thing added together
const calNum = (n) => Math.round(n || 0).toLocaleString("en-US");
function calMoney(list) {
  const out = [];
  list.forEach((c) => {
    const cat = catLabel(c.tag, c.category) || (c.direction === "in" ? "Money in" : "Spending"), note = String(c.note || "").trim(), rm = String(c.id || "").startsWith("rm-");
    let t = note || cat, who = [note && note.toLowerCase() !== cat.toLowerCase() ? cat : "", c.payeeName].filter(Boolean).join(", ");
    if (rm) {
      const p = note.split(" · "), has = (w) => p[0] === w;
      who = c.payeeName || "";
      if (has("Debt paid") || has("Invoice paid")) { t = p[0]; who = who || p.slice(1).join(", "); }
      else if (has("Allowance")) { t = "Allowances"; who = ""; }
      else if (c.direction === "in") { t = "Client paid"; who = [p[0], c.payeeName].filter(Boolean).join(", "); }
      else if (has("Fuel") || has("Trip costs") || has("Tyres")) { t = p[0]; who = who || (has("Tyres") ? p.slice(1).join(", ") : ""); }
      else if (c.category === "trip") t = p[0];
    }
    const same = out.find((l) => l.rm && rm && l.t === t && l.who === who && l.dir === c.direction);
    if (same) same.a += c.amountUgx || 0; else out.push({ t, who, dir: c.direction, a: c.amountUgx || 0, rm });
  });
  return out.sort((a, b) => (a.dir === b.dir ? b.a - a.a : a.dir === "in" ? -1 : 1));
}
function calPanel(book, st) {
  const k = st.day, b = book[k] || { ev: [], money: [] }, d = calDate(k), scope = calScope();
  const when = k === st.today ? "Today" : k < st.today ? "Past day" : "Coming up";
  const inn = b.money.filter((m) => m.direction === "in").reduce((s, m) => s + (m.amountUgx || 0), 0), out = b.money.filter((m) => m.direction === "out").reduce((s, m) => s + (m.amountUgx || 0), 0);
  const BN = { fleet: "Fleet", cane: "Cane", passion: "Passion fruit" };
  const groups = ["fleet", "cane", "passion"].map((z) => [z, b.ev.filter((e) => e.biz === z)]).filter(([, l]) => l.length);
  const adds = [];
  if (scope === "all") { adds.push(["#trucks-new", "＋ Load"]); if (k <= st.today) adds.push(["#cane-new", "＋ Cane buy"], ["money-in", "＋ Money in"], ["expense", "＋ Expense"]); }
  if (scope === "cane" && k <= st.today) adds.push(["#cane-new", "＋ New buy"], ["#cane-sell", "＋ Sale"]);
  if (scope === "passion" && k <= st.today) adds.push(["#field", "＋ Work"], ["#passion-sell", "＋ Sale"]);
  return `<div class="cal-ph"><div><span class="cal-when ${k < st.today ? "past" : "up"}">${when}</span><h2>${d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</h2></div>
      ${scope === "all" && (inn || out) ? `<div class="cal-net"><span>Day net</span><b class="${inn - out < 0 ? "neg" : "pos"}">${inn - out < 0 ? "−" : ""}${ugx(Math.abs(inn - out))}</b></div>` : ""}</div>
    ${groups.map(([z, l]) => `<div class="cal-sec"><b class="cal-sec-h ${z}">${BN[z]}</b>${l.map((e) => `<a class="do-line ${z}" href="${e.href}"><span class="do-bar"></span><span class="do-t"><b>${esc(e.title)}</b>${e.sub ? `<small>${esc(e.sub)}</small>` : ""}</span>${e.status ? badge(e.status) : ""}</a>`).join("")}</div>`).join("")}
    ${b.money.length ? `<details class="cal-mon" ${sessionStorage.getItem("calMon") === k ? "open" : ""} ontoggle="try{sessionStorage.setItem('calMon',this.open?'${k}':'')}catch(e){}"><summary><span>In <b class="pos">${calNum(inn)}</b></span><span>Out <b class="neg">${calNum(out)}</b></span></summary>${calMoney(b.money).map((l) => `<a class="do-money" href="#money-tx"><span><b>${esc(l.t)}</b>${l.who ? `<small>${esc(l.who)}</small>` : ""}</span><b class="${l.dir === "in" ? "pos" : "neg"}">${l.dir === "in" ? "+" : "−"}${calNum(l.a)}</b></a>`).join("")}</details>` : ""}
    ${!groups.length && !b.money.length ? `<p class="muted cal-empty">${k < st.today ? "Nothing was recorded on this day." : "Nothing planned yet."}</p>` : ""}
    ${adds.length ? `<div class="cal-adds">${adds.map(([h, t]) => h === "expense" ? `<button type="button" class="btn btn-ghost js-calexp" data-day="${k}">${t}</button>` : h === "money-in" ? `<button type="button" class="btn btn-ghost js-calmoney" data-day="${k}">${t}</button>` : `<a class="btn btn-ghost js-caladd" data-day="${k}" href="${h}">${t}</a>`).join("")}</div>` : ""}
    `;
}
function calBody() {
  const book = calBook(), st = calState();
  return `<div class="cal card" id="calBox" data-mode="${st.mode}">${calGrid(book, st)}</div><div class="card cal-panel" id="calPanel">${calPanel(book, st)}</div>`;
}
function viewCal() {
  const scope = calScope(), now = new Date();
  const legend = `<div class="cal-leg"><span><i class="past-on"></i>Past, had activity</span><span><i class="past-off"></i>Past, nothing</span><span><i class="up-on"></i>Today / coming, planned</span><span><i class="up-off"></i>Coming, nothing yet</span></div>`;
  let top = "";
  if (scope === "all") {
    const attn = homeAttn();
    const [mFrom, td] = periodRange("month");
    const rows = flowRows("", "", "month", "").filter(countsInTotals);
    const net = rows.reduce((s, c) => s + (c.direction === "in" ? 1 : -1) * (c.amountUgx || 0), 0);
    const team = DATA.me.assistant ? "" : `<a href="#team">Team &amp; logins</a><a href="#team-live">Team live</a>`;
    top = `<div class="cal-top">
      <details class="cal-pop attn"><summary><span class="dot ${attn.length ? "gold" : "green"}"></span>Needs you <b>${attn.length || "0"}</b></summary>
        <div class="cal-drop">${attn.length ? attn.slice(0, 12).map(([h, tone, text, where]) => `<a class="attn-line" href="${h}"><span class="dot ${tone}"></span><span class="t">${esc(text)}</span>${where ? `<span class="muted">${where}</span>` : ""}<span class="chev">›</span></a>`).join("") : `<p class="muted">Nothing waiting on you.</p>`}</div></details>
      <a class="cal-month" href="#money"><span>${now.toLocaleDateString([], { month: "long" })} net</span><b class="${net < 0 ? "neg" : "pos"}">${net < 0 ? "−" : ""}${ugx(Math.abs(net))}</b></a>
      <details class="cal-pop menu"><summary aria-label="Menu">☰<span class="cal-mt"> Menu</span></summary><nav class="cal-drop cal-menu"><a href="#trucks-jobs">Fleet</a><a href="#cane">Cane</a><a href="#passion">Passion</a><a href="#money">Money</a><a href="#trucks-daily">Daily log</a><a href="#trucks-tyres">Tyres</a><a href="#today">Today list</a>${team}</nav></details>
    </div>`;
  }
  const hello = now.getHours() < 12 ? "Good morning" : now.getHours() < 17 ? "Good afternoon" : "Good evening";
  if (scope === "cane") top = caneTabs("cane-cal");
  if (scope === "passion") top = farmTabs("passion-cal");
  return `${top}<div class="cal-hello"><h1 class="no-sub">${hello}, ${esc((DATA.me.name || "").split(" ")[0])}</h1></div>${legend}<div class="cal-wrap" id="calWrap">${calBody()}</div>${scope === "all" && DATA.me.role === "admin" && !DATA.viewingAs ? `<a class="btn btn-primary wide roadmap-btn" href="./roadmap" onclick="try{sessionStorage.setItem('conacrew.fromapp','1')}catch(e){}">2027 roadmap</a>` : ""}`;
}
function bindCal() {
  const wrap = document.getElementById("calWrap"); if (!wrap) return;
  const redraw = () => { wrap.innerHTML = calBody(); };
  const move = (n) => { const st = calState(), a = calDate(st.anchor); if (st.mode === "month") a.setMonth(a.getMonth() + n, 1); else a.setDate(a.getDate() + 7 * n); sessionStorage.setItem("calAnchor", calYmd(a)); redraw(); };
  const setMode = (m) => { const st = calState(); sessionStorage.setItem("calMode", m); sessionStorage.setItem("calAnchor", st.day); redraw(); };
  wrap.onclick = (e) => {
    const t = e.target.closest(".js-calmoney,.js-calexp,.js-caladd,[data-day],[data-calmove],[data-calmode]"); if (!t) return;
    if (t.classList.contains("js-calmoney")) return openMoneyIn({ day: t.dataset.day });
    if (t.classList.contains("js-calexp")) return openExpense({ day: t.dataset.day });
    if (t.classList.contains("js-caladd")) { sessionStorage.setItem("calDate", t.dataset.day); return; }
    if (t.dataset.calmove) return move(Number(t.dataset.calmove));
    if (t.dataset.calmode) return setMode(t.dataset.calmode);
    if (t.dataset.day) { sessionStorage.setItem("calDay", t.dataset.day); redraw(); const p = document.getElementById("calPanel"); if (p && window.innerWidth < 900) p.scrollIntoView({ behavior: "smooth", block: "start" }); }
  };
  let sx = 0, sy = 0, on = false;
  wrap.addEventListener("touchstart", (e) => { if (!e.target.closest("#calBox")) return; on = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  wrap.addEventListener("touchend", (e) => {
    if (!on) return; on = false;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) return move(dx < 0 ? 1 : -1);
    const mode = calState().mode;
    if (dy > 50 && Math.abs(dy) > Math.abs(dx) * 1.3 && mode === "week") return setMode("month");
    if (dy < -50 && Math.abs(dy) > Math.abs(dx) * 1.3 && mode === "month") return setMode("week");
  }, { passive: true });
}
// step-by-step form: one section at a time; Next checks the section before moving on
function bindWizard() {
  document.querySelectorAll("form.wz").forEach((form) => {
    if (form.dataset.wz) return; form.dataset.wz = "1";
    const steps = [...form.querySelectorAll(".wz-step")]; let at = 0;
    const show = (n) => {
      at = Math.max(0, Math.min(steps.length - 1, n));
      steps.forEach((st, i) => { st.hidden = i !== at; });
      form.querySelector(".js-wzn").textContent = `Step ${at + 1} of ${steps.length}`;
      form.querySelector(".js-wzt").textContent = steps[at].dataset.title;
      form.querySelector(".wz-bar i").style.width = ((at + 1) / steps.length) * 100 + "%";
      form.querySelector(".js-wzback").hidden = at === 0;
      form.querySelector(".js-wznext").hidden = at === steps.length - 1;
      form.querySelector(".js-wzsave").hidden = at !== steps.length - 1;
      setTimeout(() => window.dispatchEvent(new Event("resize")), 30); // the map sizes itself when its step shows
      const top = form.getBoundingClientRect().top; if (top < 0) window.scrollBy({ top: top - 80 });
    };
    const ok = (st) => { for (const el of st.querySelectorAll("input, select, textarea")) { if (el.disabled || el.type === "hidden" || el.offsetParent === null) continue; if (!el.checkValidity()) { el.reportValidity(); return false; } } return true; };
    form.querySelector(".js-wznext").onclick = () => { if (ok(steps[at])) show(at + 1); };
    form.querySelector(".js-wzback").onclick = () => show(at - 1);
    form.addEventListener("invalid", (e) => { const i = steps.indexOf(e.target.closest(".wz-step")); if (i >= 0 && i !== at) show(i); }, true);
    form.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT" && at < steps.length - 1) { e.preventDefault(); if (ok(steps[at])) show(at + 1); } });
    show(0);
  });
}
// a form opened from a calendar day starts on that day
function applyCalDate() {
  const d = sessionStorage.getItem("calDate"); if (!d) return;
  sessionStorage.removeItem("calDate");
  const pick = document.querySelector('#app input[name="pickupAt"]');
  if (pick && !pick.value) pick.value = d + "T08:00";
  const dt = document.querySelector('#app input[type="date"][name="date"]');
  if (dt && (!dt.max || d <= dt.max)) dt.value = d;
}

function viewHome() {
  // Daily Ops: today first (jobs and money), then what needs you, the week, and each business
  const now = new Date();
  const hr = now.getHours();
  const hello = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const [mFrom, td] = periodRange("month");
  const req = { trucking: openRequests("trucking").length, sugarcane: openRequests("sugarcane").length, passion: openRequests("passion").length };
  const replies = (DATA.fleetTasks || []).filter((t) => t.status === "done").length;
  const phones = DATA.me.assistant ? 0 : phonesWaiting();
  const payN = payWaiting(), issN = issuesWaiting();
  const attn = [];
  [["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"]].forEach(([t, n]) => { if (req[t]) attn.push([FUND_HOME[t], "gold", `${req[t]} money request${req[t] > 1 ? "s" : ""}`, n]); });
  if (replies) attn.push(["#trucks-work", "blue", `${replies} task repl${replies > 1 ? "ies" : "y"} to check`, "Fleet"]);
  [["trucking", "Fleet", "#trucks-docs"], ["sugarcane", "Cane", "#cane-docs"], ["passion", "Passion", "#passion-docs"]].forEach(([t, n, h]) => { const d = docsWaiting(t); if (d) attn.push([h, "blue", `${d} new document${d > 1 ? "s" : ""} from the team`, n]); });
  fuelAlerts().forEach(({ r, v }) => attn.push(["#trucks-profit", "red", `${r.t.plate} bought ${v.pct - 100}% more fuel than its loads need`, "Fleet"]));
  if (issN) attn.push(["#trucks-issues", "red", `${issN} repair${issN > 1 ? "s" : ""} to fix`, "Fleet"]);
  if (phones) attn.push(["#team", "gold", `${phones} new phone${phones > 1 ? "s" : ""} to approve`, "Team"]);
  const bkN = bookingsWaiting().length;
  if (bkN) attn.push(["#trucks-book", "gold", `${bkN} client booking${bkN > 1 ? "s" : ""} to answer`, "Fleet"]);
  if (payN) attn.push(["#money-pay", "purple", `${payN} payment${payN > 1 ? "s" : ""} waiting`, "Payroll"]);
  (DATA.alerts || []).forEach((a) => attn.push([a.href || "#trucks", a.tone === "bad" ? "red" : "gold", a.text, ""]));

  // money: same ledger and rules as the Money page
  const all = flowRows("", "", "all", "").filter(countsInTotals);
  const sumIn = (a) => a.filter((c) => c.direction === "in").reduce((s, c) => s + (c.amountUgx || 0), 0);
  const sumOut = (a) => a.filter((c) => c.direction === "out").reduce((s, c) => s + (c.amountUgx || 0), 0);
  const tRows = all.filter((c) => String(c.date || "").slice(0, 10) === td);
  const mRows = all.filter((c) => String(c.date || "") >= mFrom && String(c.date || "") <= td);
  const mIn = sumIn(mRows), mOut = sumOut(mRows);
  const bizNet = (t) => mRows.filter((c) => c.tag === t).reduce((s, c) => s + (c.direction === "in" ? 1 : -1) * (c.amountUgx || 0), 0);
  const net = (n) => `<b class="${n < 0 ? "neg" : "pos"}">${n < 0 ? "−" : ""}${ugx(Math.abs(n))}</b>`;

  // jobs: fleet loads and cane deals, each with their own fields
  const jobs = DATA.jobs || [], buys = DATA.caneBuys || [];
  const loadDay = (j) => String(j.pickupAt || "").slice(0, 10) || String(j.startDate || "").slice(0, 10);
  const moving = ["to_pickup", "loading", "en_route"];
  const nameOf = (list, id) => { const x = (list || []).find((y) => y.id === id); return x ? x.name || x.plate || "" : ""; };
  const plateOf = (id) => { const t = (DATA.trucks || []).find((x) => x.id === id); return t ? t.plate : ""; };
  const todayLoads = jobs.filter((j) => !isPaid(j) && tripIdx(j.status) < 4 && (loadDay(j) === td || moving.includes(j.status))).sort((a, b) => String(a.pickupAt || "9").localeCompare(String(b.pickupAt || "9")));
  const lateLoads = jobs.filter((j) => j.status === "booked" && loadDay(j) && loadDay(j) < td);
  const caneLive = buys.filter((b) => ["cutting", "loading", "in_transit"].includes(b.status) || (b.status === "booked" && String(b.date || "").slice(0, 10) <= td));
  const fruitT = (DATA.fruitSales || []).filter((s) => String(s.date || "").slice(0, 10) === td);
  const hWorks = (DATA.farmWorks || []).filter((w) => w.kind === "harvest");
  const harvT = (hWorks.length ? hWorks : DATA.harvests || []).filter((h) => String(h.date || "").slice(0, 10) === td);
  const unpaid = jobs.filter((j) => (["delivered", "invoiced"].includes(j.status) || j.invoice) && !isPaid(j));
  const left = (j) => Math.max(0, (j.incomeUgx || j.rateUgx || 0) - jobReceived(j));
  const owedSellers = buys.filter((b) => !b.sellerPaid && b.buyPriceUgx).reduce((s, b) => s + (b.buyPriceUgx || 0), 0);

  const loadLine = (j) => {
    const c = (DATA.contractors || []).find((x) => x.id === j.contractorId);
    const bits = [j.pickupAt ? String(j.pickupAt).slice(11, 16) : "", plateOf(j.truckId), nameOf(DATA.drivers, j.driverId), c ? c.name : ""].filter(Boolean).map(esc).join(" · ");
    return `<a class="do-line fleet" href="#trucks-jobs"><span class="do-bar"></span><span class="do-t"><b>${esc(j.code || "Load")} · ${esc(j.cargo || "")}</b><small>${esc(j.origin || "—")} → ${esc(j.destination || "—")}${bits ? " · " + bits : ""}</small></span>${badge(j.status)}</a>`;
  };
  const caneLine = (b) => {
    const s = (DATA.sellers || []).find((x) => x.id === b.sellerId);
    const how = b.type === "trip" ? `${b.tripsAgreed || 0} trip${b.tripsAgreed === 1 ? "" : "s"}` : `${b.acres || 0} acre${b.acres === 1 ? "" : "s"}`;
    return `<a class="do-line cane" href="#cane/${esc(b.id)}"><span class="do-bar"></span><span class="do-t"><b>Cane · ${esc(b.location || "")}</b><small>${esc(s ? s.name : "Seller")} · bought by ${how}${b.millTonnes ? " · " + tonnes(b.millTonnes) + " at mill" : ""}</small></span>${badge(b.status)}</a>`;
  };
  const todayList = todayLoads.map(loadLine).concat(caneLive.map(caneLine));
  if (harvT.length || fruitT.length) todayList.push(`<a class="do-line passion" href="#passion"><span class="do-bar"></span><span class="do-t"><b>Passion fruit</b><small>${harvT.length ? harvT.reduce((s, h) => s + (Number(h.kg) || 0), 0).toLocaleString() + " kg harvested" : ""}${harvT.length && fruitT.length ? " · " : ""}${fruitT.length ? fruitT.reduce((s, x) => s + (x.kg || 0), 0).toLocaleString() + " kg sold" : ""}</small></span></a>`);

  // the week: loads by pickup day, cane buys by buy day
  const mon = new Date(td + "T12:00:00");
  const days = [...Array(7)].map((_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); });
  const week = days.map((d) => {
    const L = jobs.filter((j) => loadDay(j) === d), B = buys.filter((b) => String(b.date || "").slice(0, 10) === d);
    const dt = new Date(d + "T12:00:00");
    return `<div class="wk-day${d === td ? " now" : ""}"><b>${d === td ? "Today" : dt.toLocaleDateString([], { weekday: "short" })} <span>${dt.getDate()}</span></b>
      ${L.map((j) => `<a class="wk-it fleet${isPaid(j) || tripIdx(j.status) >= 4 ? " done" : ""}" href="#trucks-jobs">${esc(j.code || "Load")}<small>${esc(plateOf(j.truckId) || j.cargo || "")}</small></a>`).join("")}
      ${B.map((b) => `<a class="wk-it cane" href="#cane/${esc(b.id)}">Cane<small>${esc(b.location || "")}</small></a>`).join("")}
      ${L.length || B.length ? "" : `<span class="wk-free">Free</span>`}</div>`;
  }).join("");

  return `
    <div class="hello"><h1>${hello}, ${esc((DATA.me.name || "").split(" ")[0])}</h1><span class="muted">${now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</span></div>
    <div class="do-kpis">
      <a class="card do-kpi main" href="#money"><span>Net this month</span>${net(mIn - mOut)}<small>In ${ugx(mIn)} · Out ${ugx(mOut)}</small></a>
      <a class="card do-kpi" href="#money-tx"><span>Money in today</span><b class="pos">${ugx(sumIn(tRows))}</b></a>
      <a class="card do-kpi" href="#money-tx"><span>Money out today</span><b class="neg">${ugx(sumOut(tRows))}</b></a>
      <a class="card do-kpi" href="#trucks-jobs"><span>Working today</span><b>${todayLoads.length} load${todayLoads.length === 1 ? "" : "s"} · ${caneLive.length} cane</b></a>
    </div>
    <div class="do-add" role="group" aria-label="Add">
      <a class="btn btn-primary" href="#trucks-new">＋ Load</a>
      <a class="btn btn-primary" href="#cane-new">＋ Cane buy</a>
      <button type="button" class="btn btn-ghost" id="homeMoneyIn">＋ Money in</button>
      <button type="button" class="btn btn-ghost js-newexpense">＋ Expense</button>
      <a class="btn btn-ghost" href="#cane-sell">＋ Cane sale</a>
      <a class="btn btn-ghost" href="#passion-sell">＋ Fruit sale</a>
      <a class="btn btn-ghost" href="#trucks-work">＋ Task</a>
    </div>
    <div class="do-cols">
      <div>
        <div class="card do-card"><div class="row" style="align-items:center"><b>Today's work</b><span class="muted">${todayList.length || "Nothing on"}</span></div>
          ${todayList.length ? todayList.join("") : `<p class="muted" style="margin-top:6px">No loads or cane on the move today. Use ＋ Load or ＋ Cane buy to plan one.</p>`}
        </div>
        ${lateLoads.length ? `<div class="card do-card"><div class="row" style="align-items:center"><b>Past their day, not started</b><span class="badge red">${lateLoads.length}</span></div>${lateLoads.map(loadLine).join("")}</div>` : ""}
        <div class="card do-card"><div class="row" style="align-items:center"><b>Next 7 days</b><a class="muted" href="#trucks-jobs">All loads ›</a></div><div class="wk">${week}</div></div>
      </div>
      <div>
        <div class="card attn-card-list" style="margin-top:0">
          <div class="row" style="align-items:center"><b>Needs you</b><span class="badge ${attn.length ? "gold" : "green"}">${attn.length || "All clear"}</span></div>
          ${attn.length ? attn.slice(0, 10).map(([h, tone, text, where]) => `<a class="attn-line" href="${h}"><span class="dot ${tone}"></span><span class="t">${esc(text)}</span>${where ? `<span class="muted">${where}</span>` : ""}<span class="chev">›</span></a>`).join("") : `<p class="muted" style="margin-top:6px">Nothing waiting on you.</p>`}
        </div>
        ${unpaid.length ? `<div class="card do-card"><div class="row" style="align-items:center"><b>Delivered, not paid</b><b class="gold-t">${ugx(unpaid.reduce((s, j) => s + left(j), 0))}</b></div>
          ${unpaid.slice(0, 5).map((j) => { const c = (DATA.contractors || []).find((x) => x.id === j.contractorId); return `<div class="owe-line"><div class="owe-l"><b>${esc(j.code || "Load")} · ${esc(j.cargo || "")}</b><span class="muted">${esc(c ? c.name : "")}</span></div><div class="owe-r"><b>${ugx(left(j))}</b><button type="button" class="btn btn-primary btn-sm js-paid" data-id="${esc(j.id)}">Client paid</button></div></div>`; }).join("")}
          ${unpaid.length > 5 ? `<a class="muted" href="#money-owed">See all ${unpaid.length} ›</a>` : ""}</div>` : ""}
        <div class="card do-card"><div class="row" style="align-items:center"><b>Today's money</b><a class="muted" href="#money-tx">Entries ›</a></div>
          ${tRows.length ? tRows.slice(0, 8).map((c) => `<div class="do-money"><span><b>${esc(c.note || catLabel(c.tag, c.category) || (c.direction === "in" ? "Money in" : "Spending"))}</b><small>${esc(catLabel(c.tag, c.category) || "")}${c.payeeName ? " · " + esc(c.payeeName) : ""}</small></span><b class="${c.direction === "in" ? "pos" : "neg"}">${c.direction === "in" ? "+" : "−"}${ugx(c.amountUgx)}</b></div>`).join("") : `<p class="muted" style="margin-top:6px">No money recorded today.</p>`}
        </div>
      </div>
    </div>
    <div class="biz-cards">
      <a class="card biz-card fleet" href="#trucks"><div class="row"><b>Fleet</b>${net(bizNet("trucking"))}</div>
        <div class="biz-stats"><span><b>${(DATA.trucks || []).filter((t) => t.status === "on_trip").length}</b> on the road</span><span><b>${(DATA.trucks || []).filter((t) => t.status === "idle").length}</b> idle</span><span><b>${(DATA.trucks || []).filter((t) => t.status === "workshop").length}</b> workshop</span></div>
        <div class="muted">${jobs.filter((j) => !isPaid(j)).length} open loads</div></a>
      <a class="card biz-card cane" href="#cane"><div class="row"><b>Cane</b>${net(bizNet("sugarcane"))}</div>
        <div class="biz-stats"><span><b>${caneLive.length}</b> moving</span><span><b>${buys.length}</b> buys</span></div>
        <div class="muted">Sales this month ${ugx((DATA.caneSales || []).filter((s) => String(s.date) >= mFrom).reduce((s, x) => s + (x.amountUgx || 0), 0))}${owedSellers ? " · owe sellers " + ugx(owedSellers) : ""}</div></a>
      <a class="card biz-card passion" href="#passion"><div class="row"><b>Passion</b>${net(bizNet("passion"))}</div>
        <div class="biz-stats"><span><b>${Number(DATA.stockKg || 0).toLocaleString()}</b> kg in stock</span></div>
        <div class="muted">Sales this month ${ugx((DATA.fruitSales || []).filter((s) => String(s.date) >= mFrom).reduce((s, x) => s + (x.amountUgx || 0), 0))}</div></a>
    </div>
    ${DATA.me.assistant ? "" : `<div class="quick"><a class="btn btn-ghost" href="#trucks-docs">＋ Doc</a><a class="btn btn-ghost" href="#team">Team</a></div>`}`;
}

// ───────────── Consistent look for older forms + page titles ─────────────
function enhanceFields(root) {
  // older forms used grey placeholder text only; give every field a visible label
  (root || document).querySelectorAll("#app input.field[placeholder], #app textarea.field[placeholder]").forEach((el) => {
    if (el.closest("label") || el.type === "hidden" || el.dataset.nolabel || el.classList.contains("js-doc-q") || el.classList.contains("js-flow")) return;
    if (el.previousElementSibling && el.previousElementSibling.classList && el.previousElementSibling.classList.contains("auto-lbl")) return;
    const text = el.getAttribute("placeholder").replace(/\s*\(optional[^)]*\)/i, "").replace(/ if known$/i, "");
    const lab = document.createElement("label"); lab.className = "lbl auto"; lab.textContent = text;
    const mt = el.style.marginTop; el.style.marginTop = ""; lab.style.marginTop = mt || "";
    el.parentNode.insertBefore(lab, el); lab.appendChild(el);
    if (!/e\.g\./i.test(el.placeholder)) el.placeholder = /optional/i.test(el.getAttribute("placeholder")) ? "Optional" : "";
  });
  (root || document).querySelectorAll("#app select.field[aria-label]").forEach((el) => {
    if (el.closest("label") || el.classList.contains("js-flow") || el.classList.contains("js-pagepick") || el.classList.contains("js-tripset")) return;
    const lab = document.createElement("label"); lab.className = "lbl auto"; lab.textContent = el.getAttribute("aria-label");
    const mt = el.style.marginTop; el.style.marginTop = ""; lab.style.marginTop = mt || "";
    el.parentNode.insertBefore(lab, el); lab.appendChild(el);
  });
}
function fixPageTitle() {
  const h1 = document.querySelector("#app h1");
  const on = document.querySelector(".admin-nav .sub a.on, .page-links a.on");
  if (!h1 || !on || h1.classList.contains("no-sub")) return;
  const biz = h1.textContent.trim();
  if (!["Fleet", "Cane", "Passion", "Money", "Home"].includes(biz)) return;
  const sub = on.childNodes[0] ? on.childNodes[0].textContent.trim() : on.textContent.trim();
  if (sub && sub !== biz) h1.textContent = biz + " · " + sub;
}

// ───────────── Money: Spend + Payroll ─────────────
function moneyTabs(on) {
  return tabMenu([
    ["#money", "Flow", "money"],
    ["#money-spend", "Expenses", "money-spend"],
    ["#money-pay", "Pay", "money-pay"],
  ], on);
}
function cashRef(c) {
  const bits = [];
  if (c.truckId) { const t = (DATA.trucks || []).find((x) => x.id === c.truckId); if (t) bits.push(t.plate); }
  if (c.jobId) { const j = (DATA.jobs || []).find((x) => x.id === c.jobId); if (j) bits.push("Load " + (j.code || j.id) + (j.bookingRef ? " (" + j.bookingRef + ")" : "")); }
  else if (c.bookingId) { const bk = (DATA.bookings || []).find((x) => x.id === c.bookingId); if (bk) bits.push("Booking " + bk.ref); }
  if (c.caneBuyId) { const b = (DATA.caneBuys || []).find((x) => x.id === c.caneBuyId); bits.push(b ? "Cane buy · " + (b.location || b.id) : c.caneBuyId); }
  if (c.blockId) bits.push("Block " + c.blockId);
  return bits.join(" · ");
}
function esc(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
const PAY_METHODS = [["cash", "Cash"], ["mtn_momo", "MTN MoMo"], ["airtel_money", "Airtel Money"], ["bank", "Bank transfer"]];
function methodOptions(sel) { return PAY_METHODS.map(([k, l]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${l}</option>`).join(""); }
// a bottom sheet for a short form (payment received, payment sent)
// "Are you sure?" inside the app. The phone's own pop-up can be blocked (in-app browsers, iPhone after
// several pop-ups) and then silently answers No, so nothing would happen.
function notice(message) {
  const old = document.getElementById("noticeBox"); if (old) old.remove();
  const wrap = document.createElement("div");
  wrap.className = "ask-wrap"; wrap.id = "noticeBox";
  wrap.innerHTML = `<div class="ask" role="alertdialog" aria-modal="true" aria-labelledby="noticeMsg"><p id="noticeMsg"></p><div class="ask-btns one"><button type="button" class="btn btn-primary js-ok">OK</button></div></div>`;
  wrap.querySelector("#noticeMsg").textContent = String(message || "");
  const done = () => wrap.remove();
  wrap.querySelector(".js-ok").onclick = done;
  wrap.onclick = (e) => { if (e.target === wrap) done(); };
  document.body.appendChild(wrap);
  wrap.querySelector(".js-ok").focus();
}
function askYes(message, yes) {
  return new Promise((resolve) => {
    const old = document.getElementById("askBox"); if (old) old.remove();
    const wrap = document.createElement("div");
    wrap.className = "ask-wrap"; wrap.id = "askBox";
    const danger = /delete|remove|clear|trash|for good/i.test(message);
    wrap.innerHTML = `<div class="ask" role="alertdialog" aria-modal="true" aria-labelledby="askMsg"><p id="askMsg"></p><div class="ask-btns"><button type="button" class="btn btn-ghost js-ask-no">Cancel</button><button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"} js-ask-yes"></button></div></div>`;
    wrap.querySelector("#askMsg").textContent = message;
    wrap.querySelector(".js-ask-yes").textContent = yes || (/^delete/i.test(message) ? "Delete" : /^remove/i.test(message) ? "Remove" : "Yes");
    const done = (v) => { wrap.remove(); document.removeEventListener("keydown", key); resolve(v); };
    const key = (e) => { if (e.key === "Escape") done(false); };
    wrap.querySelector(".js-ask-no").onclick = () => done(false);
    wrap.querySelector(".js-ask-yes").onclick = () => done(true);
    wrap.onclick = (e) => { if (e.target === wrap) done(false); };
    document.addEventListener("keydown", key);
    document.body.appendChild(wrap);
    wrap.querySelector(".js-ask-yes").focus();
  });
}
function openSheet({ title, sub, body, submit, onSubmit }) {
  closeSheet();
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap"; wrap.id = "sheet";
  wrap.innerHTML = `<form class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="sheet-head"><div><b>${esc(title)}</b>${sub ? `<div class="muted">${sub}</div>` : ""}</div><button type="button" class="icon-x js-sheet-x" aria-label="Close">✕</button></div>
    <div class="sheet-body">${body}</div>
    <p class="err js-sheet-err" role="alert"></p>
    <button class="btn btn-primary wide">${esc(submit || "Save")}</button>
  </form>`;
  document.body.appendChild(wrap);
  document.body.classList.add("sheet-open");
  const form = wrap.querySelector("form");
  wrap.onclick = (e) => { if (e.target === wrap) closeSheet(); };
  wrap.querySelector(".js-sheet-x").onclick = closeSheet;
  const m = form.querySelector("[name=method]"), refBox = form.querySelector(".js-ref");
  if (m && refBox) { const s = () => { refBox.hidden = m.value === "cash"; }; m.onchange = s; s(); }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form).entries());
    try { await onSubmit(fd); closeSheet(); } catch (err) { form.querySelector(".js-sheet-err").textContent = err.message || "Could not save"; }
  };
  setTimeout(() => { const f = form.querySelector("input:not([type=hidden]),select"); if (f) f.focus(); }, 50);
}
function closeSheet() { const s = document.getElementById("sheet"); if (s) s.remove(); document.body.classList.remove("sheet-open"); }
function payFields(amount, opts) {
  const o = opts || {};
  return `<label class="lbl">Amount (UGX)<input class="field" name="amountUgx" inputmode="numeric" required value="${amount || ""}" ${o.fixed ? "readonly" : ""} /></label>
    <label class="lbl">${o.methodLabel || "Paid by"}<select class="field" name="method">${methodOptions(o.method || "cash")}</select></label>
    <label class="lbl js-ref">Transaction ID / reference<input class="field" name="reference" maxlength="60" placeholder="From the SMS or bank slip" /></label>
    <label class="lbl">Date<input class="field" type="date" name="date" required value="${todayYmd()}" max="${todayYmd()}" /></label>`;
}
function jobReceived(j) { return (DATA.cash || []).filter((c) => c.direction === "in" && (c.jobId === j.id || c.refId === j.id) && c.category !== "advance_return").reduce((s, c) => s + (Number(c.amountUgx) || 0), 0); }
function openJobPaid(id) {
  const j = (DATA.jobs || []).find((x) => x.id === id); if (!j) return;
  const total = j.incomeUgx || j.rateUgx || 0, got = jobReceived(j), left = Math.max(0, total - got);
  const c = (DATA.contractors || []).find((x) => x.id === j.contractorId);
  openSheet({
    title: "Client paid · " + (j.code || "Load"),
    sub: esc((c ? c.name + " · " : "") + (j.cargo || "")) + (got ? ` · ${ugx(got)} already in` : ""),
    body: payFields(left || total),
    submit: "Mark load paid",
    onSubmit: (fd) => {
      const amt = Number(String(fd.amountUgx).replace(/[^\d]/g, ""));
      if (!amt) throw new Error("Enter the amount received");
      return act("mark_job_paid", { id: j.id, paidUgx: got + amt, method: fd.method, reference: fd.reference, paidAt: fd.date });
    },
  });
}
function openSellerPaid(id) {
  const b = (DATA.caneBuys || []).find((x) => x.id === id); if (!b) return;
  const s = (DATA.sellers || []).find((x) => x.id === b.sellerId);
  openSheet({
    title: "Pay cane seller", sub: esc((s ? s.name + " · " : "") + (b.location || "")),
    body: payFields(b.buyPriceUgx, { fixed: true, methodLabel: "Paid with", method: s && s.phone ? "mtn_momo" : "cash" }) + advSource("sugarcane", { noPayee: true, useSpent: true, need: b.buyPriceUgx }),
    submit: "Save payment",
    onSubmit: (fd) => act("pay_seller", { id: b.id, method: fd.method, reference: fd.reference, date: fd.date, source: fd.source || "" }),
  });
}
const METHOD_LABEL = { cash: "Cash", mtn_momo: "MTN MoMo", airtel_money: "Airtel Money", bank: "Bank transfer", mobile_money: "Mobile money", invoice: "Invoice" };
const BIZ_LABEL = { trucking: "Fleet", sugarcane: "Cane", passion: "Passion", overhead: "General" };
function methodText(r) {
  const m = METHOD_LABEL[r.method] || label(r.method || "") || "—";
  if (r.method === "bank") return m + (r.bankName || r.bankAccount ? `<div class="muted">${esc(r.bankName)} · ${esc(r.bankAccount)}</div>` : "");
  const num = r.payeePhone || (r.method !== "cash" ? r.phone : "");
  return m + (num ? `<div class="muted">${esc(num)}</div>` : "");
}
function fmtDay(d) {
  if (!d) return "";
  const x = new Date(String(d).slice(0, 10) + "T12:00:00");
  return isNaN(x) ? esc(d) : x.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}
function monthName(ym) {
  return new Date(ym + "-15T12:00:00").toLocaleDateString([], { month: "long", year: "numeric" });
}
function ytdPaid(list) {
  return paySums(list).ytd;
}

// A stub counts as money actually sent only if the payroll recorded how it was paid.
// (Older versions auto-marked driver pay as "paid" when a customer paid a load.)
function realPaid(s) {
  return s && s.status === "paid" && !!(s.method || s.paidVia);
}
function paySums(stubs) {
  const today = new Date();
  const wk = new Date(today); wk.setHours(0, 0, 0, 0); wk.setDate(wk.getDate() - ((wk.getDay() + 6) % 7));
  const wkKey = wk.getFullYear() + "-" + String(wk.getMonth() + 1).padStart(2, "0") + "-" + String(wk.getDate()).padStart(2, "0");
  const mKey = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0");
  const yKey = String(today.getFullYear());
  const out = { week: 0, month: 0, ytd: 0 };
  (stubs || []).filter(realPaid).forEach((s) => {
    const d = String(s.paidAt || "");
    const a = Number(s.amountUgx) || 0;
    if (d >= wkKey) out.week += a;
    if (d.startsWith(mKey)) out.month += a;
    if (d.startsWith(yKey)) out.ytd += a;
  });
  return out;
}
function thisMonth(offset) {
  const d = new Date(); d.setDate(15); d.setMonth(d.getMonth() + (offset || 0));
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

// ---- who is owed what ----
// the date a monthly salary is due in month ym ("2026-12"), or "" when no pay day is set
function payDayOf(person, ym) {
  const d = Number(person && person.payDay) || 0; if (!d) return "";
  const [y, m] = ym.split("-").map(Number), last = new Date(y, m, 0).getDate();
  return ym + "-" + String(Math.min(d, last)).padStart(2, "0");
}
function driverPlan(d) {
  const p = d.payPlan || d.payType || "trip";
  return ["trip", "month", "both"].includes(p) ? p : "trip";
}
function planText(kind, p) {
  if (kind === "driver") {
    const plan = driverPlan(p);
    const trip = p.tripAllowanceUgx ? ugx(p.tripAllowanceUgx) + " per delivered load" : "per delivered load";
    const month = p.monthRateUgx ? ugx(p.monthRateUgx) + " a month" : "monthly";
    return plan === "trip" ? "Trip allowance · " + trip : plan === "month" ? "Monthly salary · " + month : "Salary " + month + " + trip allowance " + trip;
  }
  if (kind === "cane") return "Paid per delivered trip" + (p.perTripUgx ? " · " + ugx(p.perTripUgx) : "");
  if (p.perSalePct) return "Paid per sale · " + p.perSalePct + "% of each sale";
  return "Paid per sale" + (p.perSaleUgx ? " · " + ugx(p.perSaleUgx) : "");
}
function payoutText(p) {
  const m = p.payMethod;
  if (!m) return `<span class="muted">No payout details yet</span>`;
  const who = p.accountName && String(p.accountName).trim().toLowerCase() !== String(p.name || "").trim().toLowerCase() ? " · " + esc(p.accountName) : "";
  if (m === "bank") return `${METHOD_LABEL.bank} · ${esc(p.bankName || "")} ${esc(p.bankAccount || "")}${who}`;
  return `${METHOD_LABEL[m] || label(m)}${p.payPhone ? " · " + esc(p.payPhone) : ""}${who}`;
}
const PAY_START = "2026-10"; // clean start: salaries before October 2026 were settled outside the app
function deliveredOn(j) {
  return j.deliveredAt || (j.dropAt || "").slice(0, 10) || j.paidAt || j.startDate || "";
}
// Returns { waiting: [...], paid: [...] } for one worker.
function owedTo(kind, person, stubs, src) {
  const mine = (stubs || []).filter((s) => s.personId === person.id);
  const paidRef = (refId, k) => mine.some((s) => realPaid(s) && s.refId === refId && (!k || s.kind === k || (k === "trip" && !s.kind)));
  const waiting = [], upcoming = [];
  if (kind === "driver") {
    const plan = driverPlan(person);
    if (plan !== "month") {
      (src.jobs || []).filter((j) => j.driverId === person.id && j.payBasis === "count").forEach((j) => {
        const ok = (j.trips || []).filter((t) => t.ok).length, paidT = mine.filter((s) => s.kind === "pertrip" && s.jobId === j.id && realPaid(s)).reduce((a, s) => a + (s.trips || 0), 0);
        if (ok > paidT) waiting.push({ kind: "pertrip", refId: j.id, trips: ok - paidT, title: (ok - paidT) + " trip" + (ok - paidT > 1 ? "s" : "") + " · Load " + (j.code || j.id), sub: [j.cargo, (j.origin || "") + " → " + (j.destination || ""), (Number(j.driverPerTrip) || 0).toLocaleString() + " per trip"].filter(Boolean).join(" · "), date: String((j.trips || []).slice(-1)[0]?.at || "").slice(0, 10), amount: (ok - paidT) * (Number(j.driverPerTrip) || 0) });
      });
      (src.jobs || []).filter((j) => j.driverId === person.id && j.payBasis !== "count" && (["delivered", "invoiced", "paid"].includes(j.status) || isPaid(j)))
        .forEach((j) => {
          if (paidRef(j.id, "trip")) return;
          waiting.push({ kind: "trip", refId: j.id, title: "Load " + (j.code || j.id), sub: [j.cargo, (j.origin || "") + " → " + (j.destination || "")].filter(Boolean).join(" · "), date: deliveredOn(j), amount: Number(person.tripAllowanceUgx) || 0 });
        });
    }
    if (plan !== "trip") {
      [thisMonth(-1), thisMonth(0)].filter((ym) => ym >= PAY_START).forEach((ym) => {
        if (paidRef(ym, "month")) return;
        const due = payDayOf(person, ym), item = { kind: "month", refId: ym, title: "Salary for " + monthName(ym), sub: due ? (due <= todayYmd() ? "Was due " : "Due ") + fmtDay(due) : ym === thisMonth(0) ? "This month" : "Last month", date: "", amount: Number(person.monthRateUgx) || 0, dueOn: due };
        if (due && due > todayYmd()) upcoming.push({ ...item, early: true }); else waiting.push(item);
      });
    }
  } else if (kind === "cane") {
    (src.caneSales || []).forEach((s) => {
      if (s.byUserId && s.byUserId !== person.id) return;
      if (paidRef(s.id)) return;
      waiting.push({ kind: "cane_trip", refId: s.id, title: "Delivered trip · " + (s.tonnes || 0) + " t", sub: "Mill sale " + ugx(s.amountUgx || 0) + (s.note ? " · " + s.note : ""), date: s.date, amount: Number(person.perTripUgx) || 0 });
    });
  } else {
    (src.fruitSales || []).forEach((s) => {
      if (paidRef(s.id)) return;
      const amt = person.perSalePct ? Math.round((Number(s.amountUgx) || 0) * Number(person.perSalePct) / 100) : Number(person.perSaleUgx) || 0;
      waiting.push({ kind: "sale", refId: s.id, title: "Sale · " + (s.kg || 0) + " kg", sub: (s.buyer || "Buyer") + " · " + ugx(s.amountUgx || 0), date: s.date, amount: amt });
    });
  }
  waiting.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const paid = mine.filter(realPaid).sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
  return { waiting, upcoming, paid, sums: paySums(mine) };
}

// ---- shared form parts ----
function efrisFields() {
  return `<div class="grid g2 efris-row" style="margin-top:10px">
    <label class="lbl">EFRIS receipt no. (FDN)<input class="field" name="efrisNo" inputmode="numeric" placeholder="On the e-receipt" autocomplete="off" /></label>
    <label class="lbl">Supplier TIN<input class="field" name="supplierTin" inputmode="numeric" placeholder="Optional" autocomplete="off" /></label>
  </div>`;
}
function payeeFields(prefix, v, opts) {
  v = v || {};
  const m = v.method || "mtn_momo";
  const req = opts && opts.required !== false;
  return `
    <div class="pay-fields js-payee" data-prefix="${prefix}">
      <div class="grid g2">
        <label class="lbl">Paid to (full name)<input class="field" name="payeeName" ${req ? "required" : ""} value="${esc(v.name || "")}" /></label>
        <label class="lbl">Method<select class="field js-method" name="method">
          ${["mtn_momo", "airtel_money", "bank", "cash"].map((k) => `<option value="${k}" ${m === k ? "selected" : ""}>${METHOD_LABEL[k]}</option>`).join("")}
        </select></label>
      </div>
      <div class="grid g2 js-if-mobile" style="margin-top:10px">
        <label class="lbl">Mobile money number<input class="field" name="payeePhone" inputmode="tel" placeholder="07XX XXX XXX" value="${esc(v.phone || "")}" /></label>
        <label class="lbl">Transaction ID (optional)<input class="field" name="reference" placeholder="From the MoMo SMS" value="" /></label>
      </div>
      <div class="grid g3 js-if-bank" style="margin-top:10px">
        <label class="lbl">Bank<input class="field" name="bankName" placeholder="e.g. Stanbic, Centenary" value="${esc(v.bankName || "")}" /></label>
        <label class="lbl">Account number<input class="field" name="bankAccount" inputmode="numeric" placeholder="Account number" value="${esc(v.bankAccount || "")}" /></label>
        <label class="lbl">Bank reference (optional)<input class="field" name="reference" placeholder="Transfer reference" value="" /></label>
      </div>
      <div class="grid g2 js-if-cash" style="margin-top:10px">
        <label class="lbl">Phone (optional)<input class="field" name="payeePhone" inputmode="tel" placeholder="Contact number" value="${esc(v.phone || "")}" /></label>
        <label class="lbl">Receipt no. (optional)<input class="field" name="reference" placeholder="Receipt number" value="" /></label>
      </div>
      ${opts && opts.efris ? efrisFields() : ""}
    </div>`;
}
// Shows only the inputs for the chosen method and disables the rest so they aren't submitted.
function bindPayee(root) {
  (root || document).querySelectorAll(".js-payee").forEach((box) => {
    const sel = box.querySelector(".js-method");
    const sync = () => {
      const m = sel.value;
      const show = { ".js-if-mobile": m === "mtn_momo" || m === "airtel_money", ".js-if-bank": m === "bank", ".js-if-cash": m === "cash" };
      Object.entries(show).forEach(([cls, on]) => {
        const el = box.querySelector(cls);
        if (!el) return;
        el.style.display = on ? "" : "none";
        el.querySelectorAll("input").forEach((i) => { i.disabled = !on; });
      });
      const ph = box.querySelector(".js-if-mobile [name=payeePhone]");
      if (ph) ph.required = show[".js-if-mobile"];
      box.querySelectorAll(".js-if-bank [name=bankName], .js-if-bank [name=bankAccount]").forEach((i) => { i.required = show[".js-if-bank"]; });
    };
    sel.onchange = sync;
    sync();
  });
}
function profilePayee(p) {
  return { name: p.accountName || p.name || "", method: p.payMethod || "mtn_momo", phone: p.payPhone || p.phone || "", bankName: p.bankName || "", bankAccount: p.bankAccount || "" };
}

// ───────────── Spend: requests → float → confirm → allocate (all businesses) ─────────────
const FUND_FOR = {
  trucking: [["diesel", "Diesel / fuel"], ["parts", "Spare parts"], ["workshop", "Workshop & repairs"], ["tyres", "Tyres"], ["papers", "Insurance, licence & papers"], ["road", "Road fees & permits"], ["labour", "Loading / offloading labour"], ["trip", "Food & lodging on trip"], ["other", "Other"]],
  sugarcane: [["buy", "Pay cane seller"], ["cut", "Cutting labour"], ["load", "Loading labour"], ["transport", "Transport"], ["fuel", "Fuel"], ["labour", "Other labour"], ["other", "Other"]],
  overhead: [["accountant", "Accountant & legal"], ["company_fees", "Registration, licences & tax fees"], ["rent", "Office rent"], ["staff", "Staff pay (whole company)"], ["phone", "Phone, data & internet"], ["bank", "Bank charges"], ["other", "Other"]],
  passion: [["harvest", "Harvest labour"], ["prune", "Pruning labour"], ["spray", "Spraying"], ["weed", "Weeding"], ["fertilize", "Fertilizer"], ["inputs", "Seedlings & farm inputs"], ["transport", "Transport"], ["other", "Other"]],
};
const ADVANCE_FOR = FUND_FOR.trucking;
const SPEND_CATS = FUND_FOR;
const FUND_HOME = { trucking: "#trucks-spend", sugarcane: "#cane-spend", passion: "#passion-spend" };
const WORKER_HOME = { trucking: "#drive-money", sugarcane: "#cane-spend", passion: "#passion-spend" };
function catLabel(tag, key) {
  const hit = (FUND_FOR[tag] || []).find(([k]) => k === key) || Object.values(FUND_FOR).flat().find(([k]) => k === key);
  if (hit) return hit[1];
  return { unaccounted: "Not accounted for", moved: "Leftover moved", load_income: "Load income", employee_pay: "Employee pay", to_driver: "Driver float", advance_return: "Float returned", food: "Food", toll: "Toll", fuel: "Fuel" }[key] || (key ? label(key) : "");
}
function openRequests(tag) {
  return (DATA.moneyRequests || []).filter((r) => r.tag === tag && (r.status === "open" || r.status === "partial"));
}
function toConfirm(tag) {
  return (DATA.disbursements || []).filter((f) => (f.tag || "trucking") === tag && f.status === "sent");
}
function advLeft(f) {
  const used = (f.usages || []).reduce((s, u) => s + (u.amountUgx || 0), 0);
  return { used, left: Math.max(0, (f.amountUgx || 0) - used - (f.returnedUgx || 0) - (f.movedUgx || 0)), back: f.returnedUgx || 0, moved: f.movedUgx || 0 };
}
function recipientOf(f) {
  if (f.toDriverId) return (DATA.drivers || []).find((x) => x.id === f.toDriverId) || (DATA.driver && DATA.driver.id === f.toDriverId ? { ...DATA.driver, name: DATA.me.name } : null);
  return (DATA.users || []).find((u) => u.id === f.toUserId) || (DATA.me && DATA.me.id === f.toUserId ? DATA.me : null);
}
function requesterOf(r) {
  if (r.driverId) return (DATA.drivers || []).find((x) => x.id === r.driverId);
  return (DATA.users || []).find((u) => u.id === r.userId) || null;
}
function driverLabel(d) {
  const t = (DATA.trucks || []).find((x) => x.id === d.assignedTruckId);
  return d.name + (t ? " · " + t.plate : "");
}
function linkText(x) {
  const bits = [];
  const t = (DATA.trucks || []).find((v) => v.id === x.truckId) || (DATA.truck && DATA.truck.id === x.truckId ? DATA.truck : null);
  if (t) bits.push(t.plate);
  const j = (DATA.jobs || []).find((v) => v.id === x.jobId); if (j) bits.push("Load " + (j.code || j.id));
  const b = (DATA.caneBuys || []).find((v) => v.id === x.caneBuyId); if (b) { const s = (DATA.sellers || []).find((v) => v.id === b.sellerId); bits.push("Cane buy · " + (s ? s.name + " · " : "") + (b.location || "")); }
  if (x.blockId) bits.push("Block " + x.blockId);
  return bits.join(" · ");
}
function advanceStatus(f) {
  return { sent: ["gold", "Waiting for confirmation"], received: ["blue", "Being spent"], spent: ["green", "Fully spent"], closed: ["green", "Closed"] }[f.status] || ["gold", label(f.status)];
}
function useRow(u, tag, f) {
  return `<div class="use-row">
    ${u.photo ? `<img class="receipt" src="${u.photo}" alt="Receipt" />` : `<div class="receipt none">No<br>receipt</div>`}
    <div style="flex:1;min-width:0"><b>${esc(catLabel(tag, u.category) || "Spend")}${u.litres ? " · " + u.litres + " L" : ""}</b>
      <div class="muted">${fmtDay(u.date)}${u.category === "unaccounted" ? "" : ` · Paid to ${u.payeeName ? `<b>${esc(u.payeeName)}</b>` : "—"} · ${METHOD_LABEL[u.method] || "Cash"}`}${u.payeePhone ? " " + esc(u.payeePhone) : ""}${u.bankAccount ? " " + esc(u.bankName || "") + " " + esc(u.bankAccount) : ""}${u.reference ? " · Ref " + esc(u.reference) : ""}</div>
      ${u.note ? `<div class="muted">${esc(u.note)}</div>` : ""}</div>
    <b class="amt">${ugx(u.amountUgx)}</b>
    ${f && DATA.me.role === "admin" ? `<button type="button" class="use-del js-deluse" data-float="${esc(f.id)}" data-use="${esc(u.id)}" aria-label="Delete this spending">✕</button>` : ""}
  </div>`;
}
function advanceCard(f, admin) {
  const tag = f.tag || "trucking";
  const who = recipientOf(f);
  const { used, left, back } = advLeft(f);
  const pct = f.amountUgx ? Math.min(100, Math.round((used / f.amountUgx) * 100)) : 0;
  const [tone, st] = advanceStatus(f);
  const via = (METHOD_LABEL[f.method] || "Cash") + (f.payeePhone ? " " + esc(f.payeePhone) : f.bankAccount ? " · " + esc(f.bankName || "") + " " + esc(f.bankAccount) : "") + (f.reference ? " · Ref " + esc(f.reference) : "");
  const link = linkText(f);
  return `<section class="card adv-card ${!admin && f.status === "sent" ? "flash" : ""}">
    <div class="adv-head">
      <div style="min-width:0">
        <b class="adv-title">${esc(catLabel(tag, f.activity) || "Float")}</b>
        <div class="muted">${admin ? `<b>${esc(who ? who.name : "—")}</b> · ` : ""}${link ? esc(link) + " · " : ""}${fmtDay(f.date)}</div>
        <div class="muted">Sent by ${via}</div>
        ${f.note ? `<div class="muted">${esc(f.note)}</div>` : ""}
      </div>
      <div class="adv-right"><b class="adv-amt">${ugx(f.amountUgx)}</b><div><span class="badge ${tone}">${st}</span></div></div>
    </div>
    <div class="adv-bar"><span style="width:${pct}%"></span></div>
    <div class="adv-flow"><div><span>Given</span><b>${ugx(f.amountUgx)}</b></div><i>→</i><div><span>Spent</span><b class="neg">${ugx(used)}</b></div><i>→</i><div><span>${f.status === "closed" ? "Returned" : "Left"}</span><b class="gold-t">${ugx(f.status === "closed" ? back : left)}</b></div></div>
    ${(f.usages || []).length ? `<div class="use-list">${f.usages.map((u) => useRow(u, tag, admin ? f : null)).join("")}</div>` : `<p class="muted" style="margin-top:8px">${f.status === "sent" ? (admin ? "Not confirmed yet" : "") : "No spending yet"}</p>`}
    ${admin && DATA.me.role === "admin" && !(f.usages || []).length && f.status !== "closed" && !(Number(f.returnedUgx) || 0) && !(Number(f.movedUgx) || 0) ? `<button type="button" class="btn btn-sm ent-del js-delfloat" data-id="${esc(f.id)}">Delete this float</button>` : ""}
    ${admin && f.status !== "closed" && f.status !== "sent" ? `<details class="settings" style="margin-top:10px"><summary>Close this float</summary>
      <form data-form="close-advance" data-id="${esc(f.id)}" style="margin-top:10px">
        <div class="grid g2">
          <label class="lbl">Cash returned (UGX)<input class="field" name="returnedUgx" inputmode="numeric" value="${left}" /></label>
          <label class="lbl">Returned by<select class="field" name="method">${["cash", "mtn_momo", "airtel_money", "bank"].map((k) => `<option value="${k}">${METHOD_LABEL[k]}</option>`).join("")}</select></label>
        </div>
        <div class="grid g2" style="margin-top:10px">${dateField("date", "Date closed")}<label class="lbl">Note<input class="field" name="note" placeholder="Optional" /></label></div>
        <button class="btn btn-steel wide" style="margin-top:10px">Close float</button>
      </form></details>` : ""}
    ${admin && f.status !== "closed" && f.status !== "sent" && left > 0 ? `<details class="settings" style="margin-top:10px"><summary>Move what's left (${ugx(left)}) to someone else</summary>
      <form data-form="move-advance" data-id="${esc(f.id)}" style="margin-top:10px">
        <label class="lbl">Give it to<select class="field" name="to" required>${moveTargets(f).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
        <label class="lbl" style="margin-top:10px">What for <span class="muted">(optional)</span><input class="field" name="note" placeholder="e.g. Diesel for Busia trip" /></label>
        <button class="btn btn-primary wide" style="margin-top:10px">Move ${ugx(left)}</button>
      </form></details>` : ""}
    ${f.movedFrom ? `<p class="muted" style="margin-top:8px">Moved from ${esc((recipientOf((DATA.disbursements || []).find((x) => x.id === f.movedFrom) || {}) || {}).name || "another float")}</p>` : ""}
    ${f.status === "closed" ? `<p class="muted" style="margin-top:8px">Closed ${fmtDay(f.closedAt)}${f.closeNote ? " · " + esc(f.closeNote) : ""}</p>` : ""}
  </section>`;
}
// ---- Money › Advances: every float, who has it and how it was spent ----
function viewAllAdvances() {
  const per = sessionStorage.getItem("advPer") || "month", biz = sessionStorage.getItem("advBiz") || "", st = sessionStorage.getItem("advSt") || "open", who = sessionStorage.getItem("advWho") || "";
  const [from, to, plabel] = periodRange(per);
  const inP = (d) => { d = String(d || "").slice(0, 10); return d >= from && d <= to; };
  const all = (DATA.disbursements || []).map((f) => ({ f, p: recipientOf(f), ...advLeft(f) }));
  const scope = all.filter(({ f }) => !biz || (f.tag || "trucking") === biz);
  const pkey = (f) => (f.toDriverId ? "d:" + f.toDriverId : "u:" + f.toUserId);
  const list = scope.filter(({ f }) => (st === "all" || (st === "open" ? f.status !== "closed" : f.status === "closed")) && (!who || pkey(f) === who) && (st === "open" || inP(f.date) || (f.usages || []).some((u) => inP(u.date))))
    .sort((x, y) => (x.f.status === "closed") - (y.f.status === "closed") || String(y.f.date).localeCompare(String(x.f.date)));
  const held = scope.filter(({ f }) => f.status !== "closed").reduce((s, x) => s + x.left, 0);
  const sent = scope.filter(({ f }) => inP(f.date) && !f.movedFrom).reduce((s, x) => s + (x.f.amountUgx || 0), 0);
  const uses = scope.flatMap(({ f, p }) => (f.usages || []).filter((u) => inP(u.date)).map((u) => ({ u, f, p })));
  const spent = uses.reduce((s, x) => s + (Number(x.u.amountUgx) || 0), 0);
  const waiting = scope.filter(({ f }) => f.status === "sent").length;
  // spending by type and by person in the period
  const byCat = {}; uses.forEach(({ u, f }) => { const k = catLabel(f.tag, u.category) || "Other"; byCat[k] = (byCat[k] || 0) + (Number(u.amountUgx) || 0); });
  const cats = Object.entries(byCat).sort((x, y) => y[1] - x[1]);
  const people = {}; scope.forEach(({ f, p, left }) => { const k = pkey(f); const e = people[k] = people[k] || { name: p ? p.name : "—", biz: BIZ_LABEL[f.tag] || "", held: 0, spent: 0, open: 0 }; if (f.status !== "closed") { e.held += left; e.open++; } });
  uses.forEach(({ u, f }) => { const e = people[pkey(f)]; if (e) e.spent += Number(u.amountUgx) || 0; });
  const ppl = Object.entries(people).filter(([, e]) => e.held || e.spent).sort((x, y) => y[1].held - x[1].held || y[1].spent - x[1].spent);
  const max = Math.max(1, ...cats.map(([, v]) => v));
  const card = ({ f, p, used, left }) => {
    const pct = f.amountUgx ? Math.min(100, Math.round((used / f.amountUgx) * 100)) : 0;
    const state = f.status === "sent" ? ["gold", "Not confirmed"] : f.status === "closed" ? ["green", "Closed"] : left > 0 ? ["blue", ugx(left) + " left"] : ["green", "All spent"];
    const head = `<span class="avatar sm">${esc(((p && p.name) || "?").charAt(0).toUpperCase())}</span><span class="adv-h"><b>${esc(p ? p.name : "—")}</b><span class="muted">${esc(catLabel(f.tag, f.activity) || "Float")} · ${esc(BIZ_LABEL[f.tag] || "")} · ${fmtDay(f.date)}</span><span class="adv-mini"><i style="width:${pct}%"></i></span></span><span class="adv-r"><b>${ugx(f.amountUgx)}</b><span class="badge ${state[0]}">${state[1]}</span></span>`;
    return foldCard(head, advanceCard(f, true), f.status === "sent" ? "adv-fold waiting" : "adv-fold");
  };
  const peopleOpts = Object.entries(people).sort((x, y) => x[1].name.localeCompare(y[1].name));
  return `
    <h1>Money · Floats</h1>
    ${advRequestsBlock(biz)}
    <div class="card fl-head"><span>With the team now</span><b>${ugx(held)}</b><small>${waiting ? waiting + " float" + (waiting > 1 ? "s" : "") + " not confirmed yet" : "Everyone has confirmed"}</small></div>
    ${ppl.length ? `<div class="card item"><b>By person</b>${ppl.map(([k, e]) => `<button type="button" class="person-line" data-advset="advWho" data-v="${who === k ? "" : k}"><span><b>${esc(e.name)}</b><span class="muted"> · ${esc(e.biz)}</span></span><span class="pl-nums"><span>Holding <b>${ugx(e.held)}</b></span><span class="muted">Spent ${ugx(e.spent)}</span></span></button>`).join("") || `<p class="muted">No one</p>`}</div>` : ""}
    <div class="row keep" style="margin-top:16px;align-items:center"><h2 style="margin:0">${list.length} float${list.length === 1 ? "" : "s"}</h2>
      <div class="seg seg-sm">${[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([k, l]) => `<button type="button" class="seg-btn ${st === k ? "on" : ""}" data-advset="advSt" data-v="${k}">${l}</button>`).join("")}</div></div>
    <details class="mx-filters fl-more"><summary>Filters &amp; spending</summary>
    <div class="flow-filters" style="margin-top:18px">
      <select class="field js-advf" data-k="advPer" aria-label="Period">${[["week", "This week"], ["month", "This month"], ["lastmonth", "Last month"], ["quarter", "This quarter"], ["year", "This year"], ["all", "All time"]].map(([k, l]) => `<option value="${k}" ${per === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select class="field js-advf" data-k="advWho" aria-label="Person"><option value="">Everyone</option>${peopleOpts.map(([k, e]) => `<option value="${k}" ${who === k ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select>
    </div>
    <div class="seg seg-sm" style="margin-top:8px">${[["", "All"], ["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"]].map(([k, l]) => `<button type="button" class="seg-btn ${biz === k ? "on" : ""}" data-advset="advBiz" data-v="${k}">${l}</button>`).join("")}</div>
      <div class="grid g2" style="margin-top:10px"><div class="card kpi out-kpi"><span class="eyebrow">Spent · ${esc(plabel)}</span><b>${ugx(spent)}</b></div><div class="card kpi"><span class="eyebrow">Sent · ${esc(plabel)}</span><b>${ugx(sent)}</b></div></div>
      ${cats.length ? `<div class="card item"><b>What it was spent on</b>${cats.length ? cats.map(([k, v]) => `<div class="bar-line"><span>${esc(k)}</span><span class="bar"><i style="width:${Math.round((v / max) * 100)}%"></i></span><b>${ugx(v)}</b></div>`).join("") : `<p class="muted">Nothing spent ${esc(plabel.toLowerCase())}</p>`}</div>` : ""}
    </details>
    <div class="list" style="margin-top:10px">${list.length ? list.map(card).join("") : `<div class="card item muted">${st === "open" ? "No open floats." : "None for " + esc(plabel.toLowerCase()) + "."}</div>`}</div>
`;
}
// people a leftover can move to: drivers and the two managers (not the person holding it)
function moveTargets(f) {
  const out = [];
  liveDrivers().forEach((d) => { if (d.id !== f.toDriverId) out.push(["d:" + d.id, d.name + " · driver"]); });
  (DATA.users || []).filter((u) => u.active !== false && ["cane_manager", "passion_manager"].includes(u.role) && u.id !== f.toUserId).forEach((u) => out.push(["u:" + u.id, u.name + " · " + (u.role === "cane_manager" ? "Cane" : "Passion")]));
  return out;
}
function linkSelect(tag, name) {
  if (tag === "trucking") {
    const jobs = (DATA.jobs || []).filter((j) => !isPaid(j)).slice(0, 60);
    return `<label class="lbl">Load (optional)<select class="field" name="jobId"><option value="">— No load —</option>${jobs.map((j) => `<option value="${esc(j.id)}">${esc((j.code || "Load") + " · " + (j.origin || "") + " → " + (j.destination || ""))}</option>`).join("")}</select></label>`;
  }
  if (tag === "sugarcane") {
    return `<label class="lbl">Cane buy (optional)<select class="field" name="caneBuyId"><option value="">— Not linked —</option>${(DATA.caneBuys || []).filter((b) => !b.sellerPaid || b.status !== "settled").map((b) => { const s = (DATA.sellers || []).find((x) => x.id === b.sellerId); return `<option value="${esc(b.id)}">${esc((s ? s.name + " · " : "") + (b.location || "") + " · " + ugx(b.buyPriceUgx || 0))}</option>`; }).join("")}</select></label>`;
  }
  return `<label class="lbl">Block (optional)<select class="field" name="blockId"><option value="">— Whole farm —</option>${(DATA.blocks || []).map((b) => `<option value="${esc(b.id)}">${esc(b.name || b.id)}</option>`).join("")}</select></label>`;
}
function reqAsked(r) { return Number(r.amountUgx || r.totalUgx) || 0; }
function reqSent(r) { return Number(r.sentUgx) || 0; }
function reqLeft(r) { return Math.max(0, reqAsked(r) - reqSent(r)); }
function reqWhat(tag, r) {
  return (r.lines || []).length > 1 ? r.lines.map((l) => catLabel(tag, l.activity) + " " + ugx(l.amountUgx)).join(", ") : catLabel(tag, r.activity || (r.lines && r.lines[0] && r.lines[0].activity));
}
// The person who receives money for this business: the requester, the business manager, or (fleet, no request) a chosen driver.
function fundPeople(tag) {
  const mgrRole = { sugarcane: "cane_manager", passion: "passion_manager" }[tag];
  return tag === "trucking" ? liveDrivers() : (DATA.users || []).filter((u) => u.role === mgrRole && u.active !== false);
}
function sendForm(tag, req) {
  const people = fundPeople(tag);
  const who = tag === "trucking" ? "Driver" : tag === "sugarcane" ? "Cane manager" : "Passion manager";
  const fixed = req ? requesterOf(req) || (tag !== "trucking" ? people[0] : null) : tag !== "trucking" && people.length === 1 ? people[0] : null;
  const field = tag === "trucking" ? "driverId" : "toUserId";
  const left = req ? reqLeft(req) : 0;
  const act = req ? (req.activity || (req.lines && req.lines[0] && req.lines[0].activity) || "other") : "";
  const t = fixed && tag === "trucking" ? (DATA.trucks || []).find((x) => x.id === fixed.assignedTruckId) : null;
  if (!fixed && !people.length) return `<p class="err">No ${who.toLowerCase()} login yet. Add one on Home › Team &amp; logins.</p>`;
  return `<form class="spend-form" data-form="advance" data-tag="${tag}" ${req ? `data-left="${left}"` : ""}>
    <input type="hidden" name="tag" value="${tag}" />
    ${req ? `<input type="hidden" name="requestId" value="${esc(req.id)}" />` : ""}
    ${fixed ? `<input type="hidden" name="${field}" value="${esc(fixed.id)}" />
      ${tag === "trucking" && fixed.assignedTruckId ? `<input type="hidden" name="truckId" value="${esc(fixed.assignedTruckId)}" />` : ""}
      ${req && req.jobId ? `<input type="hidden" name="jobId" value="${esc(req.jobId)}" />` : ""}${req && req.caneBuyId ? `<input type="hidden" name="caneBuyId" value="${esc(req.caneBuyId)}" />` : ""}${req && req.blockId ? `<input type="hidden" name="blockId" value="${esc(req.blockId)}" />` : ""}
      <div class="receiver"><div class="avatar">${esc((fixed.name || "?").charAt(0))}</div><div><span class="muted">Receiver</span><b>${esc(fixed.name)}</b><div class="muted">${who}${t ? " · " + esc(t.plate) : ""}</div></div></div>`
    : `<div class="grid g2">
        <label class="lbl">${who}<select class="field" name="${field}" required><option value="">— Choose —</option>${people.map((d) => `<option value="${esc(d.id)}">${esc(tag === "trucking" ? driverLabel(d) : d.name)}</option>`).join("")}</select></label>
        ${tag === "trucking" ? `<label class="lbl">Truck<select class="field" name="truckId"><option value="">— No truck —</option>${(DATA.trucks || []).map((x) => `<option value="${esc(x.id)}">${esc(x.plate)}</option>`).join("")}</select></label>` : linkSelect(tag)}
      </div>`}
    <div class="grid g2" style="margin-top:10px">
      ${req ? `<input type="hidden" name="activity" value="${esc(act)}" />` : `<label class="lbl">Purpose<select class="field" name="activity">${FUND_FOR[tag].map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>`}
      <label class="lbl">Amount to send (UGX)<input class="field" name="amountUgx" required inputmode="numeric" placeholder="0" value="${req ? left : ""}" ${req ? `max="${left}"` : ""} /></label>
      ${!req && tag === "trucking" ? linkSelect(tag) : ""}
    </div>
    ${req ? `<div class="part-choice js-part" style="display:none">
      <p class="muted">Less than the UGX ${left.toLocaleString("en-UG")} requested</p>
      <label class="check"><input type="radio" name="final" value="0" checked /> <span><b>Part payment</b>, the rest will follow later (request stays open)</span></label>
      <label class="check"><input type="radio" name="final" value="1" /> <span><b>Final</b>, this amount settles the request (not declined, just less)</span></label>
    </div>` : ""}
    <div class="pay-fields js-adv-pay" style="margin-top:10px">
      <label class="lbl">Sent by<select class="field" name="method">${["mtn_momo", "airtel_money", "bank", "cash"].map((k) => `<option value="${k}" ${fixed && fixed.payMethod === k ? "selected" : ""}>${METHOD_LABEL[k]}</option>`).join("")}</select></label>
      <div class="grid g2 js-a-mobile" style="margin-top:10px">
        <label class="lbl">Mobile money number<input class="field" name="payeePhone" inputmode="tel" placeholder="07XX XXX XXX" value="${esc(fixed ? fixed.payPhone || fixed.phone || "" : "")}" /></label>
        <label class="lbl">Transaction ID (optional)<input class="field" name="reference" placeholder="From the MoMo SMS" /></label>
      </div>
      <label class="check js-a-mobile"><input type="checkbox" name="saveNumber" value="1" checked /> Save this number for next time</label>
      <div class="grid g3 js-a-bank" style="margin-top:10px">
        <label class="lbl">Bank<input class="field" name="bankName" value="${esc(fixed ? fixed.bankName || "" : "")}" placeholder="e.g. Stanbic" /></label>
        <label class="lbl">Account number<input class="field" name="bankAccount" inputmode="numeric" value="${esc(fixed ? fixed.bankAccount || "" : "")}" /></label>
        <label class="lbl">Reference (optional)<input class="field" name="reference" /></label>
      </div>
      <p class="muted js-a-cash" style="margin-top:10px">Cash in hand</p>
    </div>
    <div class="grid g2" style="margin-top:10px">${dateField("date", "Date sent")}<label class="lbl">Note<input class="field" name="note" placeholder="Optional" value="${esc(req ? req.note || "" : "")}" /></label></div>
    <button class="btn btn-primary wide" style="margin-top:12px">Send money</button>
  </form>`;
}
function reqStatusText(r) {
  const asked = reqAsked(r), sent = reqSent(r);
  if (r.status === "partial") return ["gold", "Part sent · " + ugx(sent) + " of " + ugx(asked)];
  if (r.status === "final") return ["blue", "Settled at " + ugx(sent) + " (asked " + ugx(asked) + ")"];
  if (r.status === "sent") return ["green", "Sent in full"];
  if (r.status === "rejected") return ["red", "Declined"];
  if (r.status === "approved") return ["green", "Approved"];
  return ["gold", "Waiting"];
}
// Admin: <Business> › Spend
function requestCard(r, single) {
  const tag = r.tag, p = requesterOf(r), link = linkText(r), [tone] = reqStatusText(r);
  return `<details class="card req-card flash" ${single ? "open" : ""}>
      <summary>
        <div style="min-width:0"><b>${esc(p ? p.name : r.by)}</b> · <b>${ugx(reqAsked(r))}</b>
          <div class="muted">${esc(BIZ_LABEL[tag] || "")} · ${esc(reqWhat(tag, r))}${link ? " · " + esc(link) : ""} · ${fmtDay(r.date)}${r.neededBy ? " · <b>needed by " + fmtDay(r.neededBy) + "</b>" : ""}</div>
          ${r.note ? `<div class="muted">“${esc(r.note)}”</div>` : ""}
          ${r.status === "partial" ? `<div class="req-progress"><span style="width:${Math.round(reqSent(r) / reqAsked(r) * 100)}%"></span></div><div class="muted">Sent ${ugx(reqSent(r))} · <b>${ugx(reqLeft(r))} still waiting</b></div>` : ""}
        </div>
        <div class="due-right"><span class="badge ${tone}">${r.status === "partial" ? "Part sent" : "Waiting"}</span><span class="btn btn-primary btn-sm">Pay</span></div>
      </summary>
      <div class="req-body">
        ${sendForm(tag, r)}
        <div class="req-alt">
          ${r.status === "partial"
            ? `<form data-form="finalize-request" data-id="${esc(r.id)}"><button class="btn btn-ghost btn-sm">Settle at ${ugx(reqSent(r))}, no more to send</button></form>`
            : `<button type="button" class="btn btn-ghost btn-sm" data-act="decline_advance" data-id="${esc(r.id)}">Decline request</button>`}
        </div>
      </div>
    </details>`;
}
function advRequestsBlock(biz) {
  const tags = biz ? [biz] : ["trucking", "sugarcane", "passion"];
  const reqs = tags.flatMap((t) => openRequests(t));
  const done = (DATA.moneyRequests || []).filter((r) => tags.includes(r.tag) && !["open", "partial"].includes(r.status)).slice(0, 6);
  const sendTag = sessionStorage.getItem("advSendTag") || biz || "trucking";
  const sendOpen = !!sessionStorage.getItem("advSendTo") || sessionStorage.getItem("advSendOpen") === "1";
  return `
    ${reqs.length ? `<h2 style="margin:14px 0 0">Requests <span class="attn-n big">${reqs.length}</span></h2>${reqs.map((r) => requestCard(r, reqs.length === 1)).join("")}` : ""}
    <details class="card team-row js-sendcard" style="margin-top:12px" ${sendOpen ? "open" : ""}>
      <summary><div class="avatar">＋</div><div style="flex:1"><b>Send money</b></div></summary>
      <div style="margin-top:12px">
        <div class="seg seg-sm" style="margin-bottom:10px">${[["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"]].map(([k, l]) => `<button type="button" class="seg-btn ${sendTag === k ? "on" : ""}" data-sendtag="${k}">${l}</button>`).join("")}</div>
        ${sendForm(sendTag)}
      </div>
    </details>
    ${done.length ? `<details class="settings" style="margin-top:10px"><summary>Recently settled requests</summary>${done.map((r) => { const p = requesterOf(r); const [tone, st] = reqStatusText(r); return `<div class="pay-line"><div><b>${esc(p ? p.name : r.by)} · ${ugx(reqAsked(r))}</b><div class="muted">${esc(BIZ_LABEL[r.tag] || "")} · ${esc(reqWhat(r.tag, r))} · ${fmtDay(r.date)}</div></div><span class="badge ${tone}">${esc(st)}</span></div>`; }).join("")}</details>` : ""}`;
}
function viewFundsAdmin(tag) {
  const title = { trucking: "Fleet", sugarcane: "Cane", passion: "Passion" }[tag];
  const floats = (DATA.disbursements || []).filter((f) => (f.tag || "trucking") === tag);
  const reqs = openRequests(tag);
  const done = (DATA.moneyRequests || []).filter((r) => r.tag === tag && !["open", "partial"].includes(r.status)).slice(0, 6);
  const withThem = floats.filter((f) => f.status !== "closed").reduce((s, f) => s + advLeft(f).left, 0);
  const mKey = thisMonth(0);
  const spentMonth = floats.reduce((s, f) => s + (f.usages || []).filter((u) => String(u.date).startsWith(mKey)).reduce((a, u) => a + (u.amountUgx || 0), 0), 0);
  return `
    <div class="row" style="align-items:center"><h1>${title} · Floats</h1></div>
    <h2 style="margin:16px 0 0">Requests ${reqs.length ? `<span class="attn-n big">${reqs.length}</span>` : ""}</h2>
    ${reqs.length ? reqs.map((r) => { const p = requesterOf(r); const link = linkText(r); const [tone, st] = reqStatusText(r); return `<details class="card req-card flash" ${reqs.length === 1 ? "open" : ""}>
      <summary>
        <div style="min-width:0"><b>${esc(p ? p.name : r.by)}</b> · <b>${ugx(reqAsked(r))}</b>
          <div class="muted">${esc(reqWhat(tag, r))}${link ? " · " + esc(link) : ""} · asked ${fmtDay(r.date)}${r.neededBy ? " · <b>needed by " + fmtDay(r.neededBy) + "</b>" : ""}</div>
          ${r.note ? `<div class="muted">“${esc(r.note)}”</div>` : ""}
          ${r.status === "partial" ? `<div class="req-progress"><span style="width:${Math.round(reqSent(r) / reqAsked(r) * 100)}%"></span></div><div class="muted">Sent ${ugx(reqSent(r))} · <b>${ugx(reqLeft(r))} still waiting</b></div>` : ""}
        </div>
        <div class="due-right"><span class="badge ${tone}">${r.status === "partial" ? "Part sent" : "Waiting"}</span><span class="btn btn-primary btn-sm">Pay</span></div>
      </summary>
      <div class="req-body">
        ${sendForm(tag, r)}
        <div class="req-alt">
          ${r.status === "partial"
            ? `<form data-form="finalize-request" data-id="${esc(r.id)}"><button class="btn btn-ghost btn-sm">Settle at ${ugx(reqSent(r))} — no more to send</button></form>`
            : `<button type="button" class="btn btn-ghost btn-sm" data-act="decline_advance" data-id="${esc(r.id)}">Decline request</button>`}
        </div>
      </div>
    </details>`; }).join("") : `<div class="card item muted" style="margin-top:10px">No requests waiting.</div>`}
    ${done.length ? `<details class="settings" style="margin-top:10px"><summary>Recently settled requests</summary>${done.map((r) => { const p = requesterOf(r); const [tone, st] = reqStatusText(r); return `<div class="pay-line"><div><b>${esc(p ? p.name : r.by)} · ${ugx(reqAsked(r))}</b><div class="muted">${esc(reqWhat(tag, r))} · ${fmtDay(r.date)}</div></div><span class="badge ${tone}">${esc(st)}</span></div>`; }).join("")}</details>` : ""}
    <details class="card team-row" style="margin-top:12px">
      <summary><div class="avatar">＋</div><div style="flex:1"><b>Send money without a request</b></div></summary>
      <div style="margin-top:12px">${sendForm(tag)}</div>
    </details>
    <div class="row keep" style="margin:22px 0 0;align-items:center"><h2 style="margin:0">Open floats</h2><a class="btn btn-ghost btn-sm js-alladv" data-biz="${tag}" href="#money-adv">All floats ›</a></div>
    <div class="grid g3" style="margin-top:10px">
      <div class="card kpi gold"><span class="eyebrow">Not yet spent</span><b>${ugx(withThem)}</b></div>
      <div class="card kpi"><span class="eyebrow">Waiting confirmation</span><b>${floats.filter((f) => f.status === "sent").length}</b></div>
      <div class="card kpi steel"><span class="eyebrow">Spent this month</span><b>${ugx(spentMonth)}</b></div>
    </div>
    <div class="list" style="margin-top:10px">${floats.filter((f) => f.status !== "closed").length ? floats.filter((f) => f.status !== "closed").map((f) => advanceCard(f, true)).join("") : `<div class="card item muted">No open floats.</div>`}</div>`;
}
function bindAdvanceForms() {
  document.querySelectorAll("form[data-form=advance]").forEach((af) => {
    const tag = af.dataset.tag;
    const pick = af.querySelector(tag === "trucking" ? "select[name=driverId]" : "select[name=toUserId]");
    const methodSel = af.querySelector("[name=method]");
    const phone = af.querySelector(".js-a-mobile [name=payeePhone]");
    const syncMethod = () => {
      const m = methodSel.value;
      const show = { ".js-a-mobile": m === "mtn_momo" || m === "airtel_money", ".js-a-bank": m === "bank", ".js-a-cash": m === "cash" };
      Object.entries(show).forEach(([cls, on]) => af.querySelectorAll(cls).forEach((el) => {
        el.style.display = on ? "" : "none";
        el.querySelectorAll("input").forEach((i) => { i.disabled = !on; });
      }));
      phone.required = show[".js-a-mobile"];
      af.querySelectorAll(".js-a-bank [name=bankName], .js-a-bank [name=bankAccount]").forEach((i) => { i.required = show[".js-a-bank"]; });
    };
    if (pick) pick.onchange = () => {
      const p = tag === "trucking" ? (DATA.drivers || []).find((x) => x.id === pick.value) : (DATA.users || []).find((x) => x.id === pick.value);
      if (!p) return;
      if (tag === "trucking" && p.assignedTruckId && af.truckId) af.truckId.value = p.assignedTruckId;
      phone.value = p.payPhone || p.phone || "";
      if (p.payMethod) methodSel.value = p.payMethod;
      if (p.payMethod === "bank") { af.bankName.value = p.bankName || ""; af.bankAccount.value = p.bankAccount || ""; }
      syncMethod();
    };
    methodSel.onchange = syncMethod;
    syncMethod();
    // sending less than requested: ask part payment or final
    const left = Number(af.dataset.left || 0), part = af.querySelector(".js-part");
    if (left && part) {
      const amt = af.querySelector("[name=amountUgx]");
      const sync = () => { const v = Number(amt.value) || 0; part.style.display = v > 0 && v < left ? "" : "none"; };
      amt.addEventListener("input", sync); sync();
    }
  });
}

// Requester (driver / cane manager / passion manager): request, confirm, allocate
function workerFundsView(tag) {
  const floats = (DATA.disbursements || []).filter((f) => (f.tag || "trucking") === tag);
  const reqs = (DATA.moneyRequests || []).filter((r) => r.tag === tag).slice(0, 8);
  const open = floats.filter((f) => f.status !== "closed");
  const withMe = open.filter((f) => f.status !== "sent").reduce((s, f) => s + advLeft(f).left, 0);
  const mKey = thisMonth(0);
  const spentMonth = floats.reduce((s, f) => s + (f.usages || []).filter((u) => String(u.date).startsWith(mKey)).reduce((a, u) => a + (u.amountUgx || 0), 0), 0);
  const reqTone = { open: ["gold", "Waiting"], sent: ["green", "Sent"], rejected: ["red", "Declined"], approved: ["green", "Approved"] };
  const fuelKey = tag === "trucking" ? "diesel" : tag === "sugarcane" ? "fuel" : "";
  return `
    <div class="grid g3 kpi4" style="margin-top:14px">
      <div class="card kpi gold"><span class="eyebrow">With me now</span><b>${ugx(withMe)}</b></div>
      <div class="card kpi ${toConfirm(tag).length ? "attn-kpi" : ""}"><span class="eyebrow">To confirm</span><b>${floats.filter((f) => f.status === "sent").length}</b></div>
      <div class="card kpi steel"><span class="eyebrow">Spent this month</span><b>${ugx(spentMonth)}</b></div>
    </div>
    ${(() => {
      const usable = open.filter((f) => advLeft(f).left > 0).sort((x, y) => String(x.date).localeCompare(String(y.date)));
      return `<details class="card team-row spend-card" style="margin-top:10px" ${usable.length ? "open" : ""}>
      <summary><div class="avatar">＋</div><div style="flex:1"><b>Record spending</b><div class="muted">${usable.length ? "Float · " + ugx(advAvailable(tag, false)) + " available" : "No float available"}</div></div></summary>
      <form data-form="worker-spend" style="margin-top:12px">
        <div class="grid g3">
          <label class="lbl">What<select class="field js-use-cat" name="category" data-fuel="${fuelKey}">${FUND_FOR[tag].map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
          <label class="lbl">Amount (UGX)<input class="field js-spend-amt js-src-amt" name="amountUgx" required inputmode="numeric" placeholder="0" /></label>
          <label class="lbl js-use-litres">Litres<input class="field" name="litres" inputmode="decimal" placeholder="e.g. 120" /></label>
        </div>
        ${advSource(tag, { noPayee: true })}
        ${tag !== "trucking" ? `<div style="margin-top:10px">${linkSelect(tag)}</div>` : ""}
        <div style="margin-top:10px">${payeeFields("ws", { method: "cash" }, { efris: true })}</div>
        <div class="grid g3" style="margin-top:10px">
          ${dateField("date", "Date spent")}
          <label class="lbl">Receipt photo<input class="field use-photo" type="file" accept="image/*" capture="environment" /></label>
          <label class="lbl">Note<input class="field" name="note" placeholder="Optional" /></label>
        </div>
        <div class="thumbs use-preview"></div>
        <button class="btn btn-primary wide" style="margin-top:12px">Save spending</button>
      </form>
    </details>`; })()}
    <details class="card team-row" style="margin-top:10px">
      <summary><div class="avatar">+</div><div style="flex:1"><b>Request money</b></div></summary>
      <form data-form="request-advance" style="margin-top:12px">
        <div class="grid g2">
          <label class="lbl">What for<select class="field" name="activity">${FUND_FOR[tag].map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
          <label class="lbl">Amount needed (UGX)<input class="field" name="amountUgx" required inputmode="numeric" placeholder="0" /></label>
        </div>
        <div class="grid g2" style="margin-top:10px">${linkSelect(tag)}${dateField("neededBy", "Needed by", { optional: true, future: true, min: todayYmd() })}</div>
        <label class="lbl" style="margin-top:10px">Details<input class="field" name="note" placeholder="${tag === "trucking" ? "e.g. 150 L diesel for Busia trip" : tag === "sugarcane" ? "e.g. cutting crew for Kamuli, 3 days" : "e.g. 6 workers for harvest, Block B2"}" /></label>
        <button class="btn btn-primary wide" style="margin-top:12px">Send request</button>
      </form>
    </details>
    ${reqs.length ? `<p class="eyebrow" style="margin-top:16px">My requests</p>
      <div class="card" style="padding:4px 14px;margin-top:8px">${reqs.map((r) => { const t = reqStatusText(r); return `<div class="pay-line">
        <div><b>${ugx(r.amountUgx || r.totalUgx || 0)} · ${esc(catLabel(tag, r.activity || (r.lines && r.lines[0] && r.lines[0].activity)))}</b><div class="muted">${fmtDay(r.date)}${r.note ? " · " + esc(r.note) : ""}${r.reason ? " · " + esc(r.reason) : ""}</div></div>
        <span class="badge ${t[0]}">${t[1]}</span></div>`; }).join("")}</div>` : ""}
    <h2 style="margin:18px 0 0">Money received</h2>
    <div class="list" style="margin-top:8px">
      ${floats.length ? floats.map((f) => {
        const { left } = advLeft(f);
        return `${advanceCard(f, false)}
        ${f.status === "sent" ? `<button class="btn btn-primary wide adv-act" data-act="ack_float" data-id="${esc(f.id)}">I received ${ugx(f.amountUgx)}</button>` : ""}
`;
      }).join("") : `<div class="card item muted">Nothing received yet.</div>`}
    </div>
`;
}
function driverAdvanceView() { return `<h1>Float</h1>${workerFundsView("trucking")}`; }
function viewCaneSpend() {
  if (DATA.me.role === "admin") return viewFundsAdmin("sugarcane");
  return `<h1>Cane</h1>${caneTabs("cane-spend")}<h2 style="margin:16px 0 0">Floats</h2>${workerFundsView("sugarcane")}`;
}
function viewCaneAsk() { return viewCaneSpend(); }
function viewPassionSpend() {
  if (DATA.me.role === "admin") return viewFundsAdmin("passion");
  return `<h1>Passion</h1>${farmTabs("passion-spend")}<h2 style="margin:16px 0 0">Floats</h2>${workerFundsView("passion")}`;
}
function viewFleetSpend() { return viewFundsAdmin("trucking"); }
// "Pay from" select for manager forms that cost money (paying a seller, farm work)
// Paid from: float on hand · spending already recorded from a float (assign it, no new money) · new money
function unassignedOf(u) { return u.blockId || u.caneBuyId || u.jobId ? 0 : Math.max(0, (Number(u.amountUgx) || 0) - (Number(u.assignedUgx) || 0)); }
function paySource(tag, opts = {}) {
  const admin = DATA.me.role === "admin";
  const fl = (DATA.disbursements || []).filter((f) => (f.tag || "trucking") === tag && f.status !== "closed");
  const holder = (f) => { const p = recipientOf(f); return p ? String(p.name || "").split(" ")[0] : ""; };
  const onHand = fl.filter((f) => f.status !== "sent" && advLeft(f).left > 0 && (!opts.need || advLeft(f).left >= opts.need)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const spent = fl.flatMap((f) => (f.usages || []).filter((u) => unassignedOf(u) > 0 && (!opts.need || unassignedOf(u) >= opts.need)).map((u) => ({ f, u, free: unassignedOf(u) })));
  const match = (k) => opts.cat && String(k || "").slice(0, 4) === String(opts.cat).slice(0, 4);
  const best = spent.find((x) => match(x.u.category)) ? "use:" + spent.find((x) => match(x.u.category)).f.id + ":" + spent.find((x) => match(x.u.category)).u.id : onHand.length ? "adv:" + onHand[0].id : spent.length ? "use:" + spent[0].f.id + ":" + spent[0].u.id : "";
  const o = (v, label, left) => `<option value="${esc(v)}" data-left="${left || 0}" ${v === best ? "selected" : ""}>${label}</option>`;
  return `<label class="lbl" style="margin-top:10px">Paid from<select class="field js-paysource" name="source">
      ${spent.length ? `<optgroup label="Already spent from a float — no new money">${spent.map(({ f, u, free }) => o("use:" + f.id + ":" + u.id, `${esc(catLabel(tag, u.category) || "Spending")} · ${fmtDay(u.date)}${admin && holder(f) ? " · " + esc(holder(f)) : ""} · ${ugx(free)} to assign`, free)).join("")}</optgroup>` : ""}
      ${onHand.length ? `<optgroup label="Float on hand">${onHand.map((f) => o("adv:" + f.id, `Float ${fmtDay(f.date)}${admin && holder(f) ? " · " + esc(holder(f)) : ""} · ${ugx(advLeft(f).left)} left`, advLeft(f).left)).join("")}</optgroup>` : ""}
      ${o("", admin ? "Office pays now (new money out)" : "Cash on hand (new money out)")}
    </select></label>
    ${opts.noPayee ? "" : `<label class="lbl" style="margin-top:10px">Paid to<input class="field" name="payeeName" placeholder="e.g. 5 workers / supplier name" /></label>`}`;
}
function bindSrcSplit(root) {
  root.querySelectorAll("select.js-src").forEach((sel) => {
    const form = sel.closest("form"), amt = form && form.querySelector(".js-src-amt"), out = sel.closest("label").nextElementSibling;
    const calc = () => { if (!out || !out.classList.contains("js-src-split")) return; const opt = sel.selectedOptions[0], left = Number(opt && opt.dataset.left) || 0, a = Number(sel.dataset.need) || Number(String(amt ? amt.value : "").replace(/[^\d.]/g, "")) || 0;
      out.textContent = !sel.value || !a || (sel.name === "paidBy" && !left) ? (sel.name === "paidBy" && sel.value === "client" ? "No cost to Conacrew" : sel.name === "paidBy" && sel.value === "office" ? "Recorded as office money" : "") : a <= left ? `${ugx(left - a)} float left after this` : `${ugx(left)} from the float · ${ugx(a - left)} own cash`; };
    if (amt) amt.addEventListener("input", calc); sel.addEventListener("change", calc); calc();
  });
}
function openEditWork(id) {
  const w = (DATA.farmWorks || []).find((x) => x.id === id); if (!w) return;
  const blocks = (DATA.blocks || []).length ? DATA.blocks.map((b) => b.id) : ["B1", "B2", "B3", "B4"];
  const mine = Number(w.fromAdvanceUgx) || (w.floatId && w.paidFrom !== "cash" ? Number(w.costUgx) || 0 : 0); // what this record already takes from the float
  const avail = advAvailable("passion", true) + mine, fromAdv = w.paidFrom && w.paidFrom !== "cash";
  openSheet({ title: "Edit " + ({ harvest: "harvest", prune: "pruning", spray: "spraying", fertilize: "fertilizing", weed: "weeding" }[w.kind] || "work"), sub: "Block " + esc(w.blockId) + " · " + fmtDay(w.date),
    body: `<div class="grid g2">
        <label class="lbl">Block<select class="field" name="blockId">${blocks.map((b) => `<option value="${esc(b)}" ${b === w.blockId ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
        <label class="lbl">Date<input class="field" type="date" name="date" value="${esc(String(w.date).slice(0, 10))}" max="${todayYmd()}" /></label>
        <label class="lbl">Cost (UGX)<input class="field js-src-amt" name="costUgx" inputmode="numeric" value="${w.costUgx || ""}" /></label>
        ${w.kind === "harvest" ? `<label class="lbl">Kg picked<input class="field" name="kg" inputmode="decimal" value="${w.kg || ""}" /></label>` : `<label class="lbl">Note<input class="field" name="note" value="${esc(w.note || "")}" /></label>`}
      </div>
      <label class="lbl" style="margin-top:10px">Paid from<select class="field js-src" name="source">
        ${avail > 0 ? `<option value="advance" data-left="${avail}" ${fromAdv || !w.costUgx ? "selected" : ""}>Float · ${ugx(avail)} available</option>` : ""}
        <option value="" data-left="0" ${!fromAdv && w.costUgx ? "selected" : ""}>${DATA.me.role === "admin" ? "Office pays now" : "Cash on hand"}</option>
      </select></label>
      <p class="muted js-src-split" style="margin:6px 0 0"></p>
      <button type="button" class="btn btn-ghost btn-remove wide js-delwork" style="margin-top:14px">Delete this record</button>`,
    submit: "Save changes",
    onSubmit: (fd) => act("update_farm_work", { ...fd, id: w.id }) });
  const sh = document.getElementById("sheet");
  bindSrcSplit(sh);
  sh.querySelector(".js-delwork").onclick = async () => {
    if (!(await askYes("Delete this record? Its cost goes back: float money becomes available again and any cash line is removed."))) return;
    try { await act("delete_farm_work", { id: w.id }); closeSheet(); } catch (e) {}
  };
}
// One float balance per business: "Float · UGX X available" or cash on hand. The app works out which float it comes from.
function advAvailable(tag, useSpent) {
  const admin = DATA.me.role === "admin";
  return (DATA.disbursements || []).filter((f) => (f.tag || "trucking") === tag && f.status !== "closed").reduce((a, f) =>
    a + (f.status === "sent" && admin ? 0 : advLeft(f).left) + (useSpent ? (f.usages || []).reduce((t, u) => t + unassignedOf(u), 0) : 0), 0);
}
function advSource(tag, opts = {}) {
  const avail = advAvailable(tag, opts.useSpent), admin = DATA.me.role === "admin";
  return `<label class="lbl" style="margin-top:10px">Paid from<select class="field js-src" name="source" ${opts.need ? `data-need="${opts.need}"` : ""}>
      ${avail > 0 ? `<option value="advance" data-left="${avail}" selected>Float · ${ugx(avail)} available</option>` : ""}
      <option value="" data-left="0">${admin ? "Office pays now" : "Cash on hand"}</option>
    </select></label>
    <p class="muted js-src-split" style="margin:6px 0 0">${avail > 0 ? "" : "No float available"}</p>
    ${opts.noPayee ? "" : `<label class="lbl" style="margin-top:10px">Paid to<input class="field" name="payeeName" placeholder="e.g. 5 workers / supplier name" /></label>`}`;
}
function fundSelect(tag, noPayee, need) {
  if (!DATA || DATA.me.role === "admin") return "";
  // only offer office money that can cover the payment; the fullest first
  const open = (DATA.disbursements || []).filter((f) => (f.tag || "trucking") === tag && f.status === "received" && advLeft(f).left > 0 && (!need || advLeft(f).left >= need))
    .sort((x, y) => advLeft(y).left - advLeft(x).left);
  return `<label class="lbl" style="margin-top:10px">Paid from<select class="field" name="floatId">
    ${open.map((f, i) => `<option value="${esc(f.id)}" ${i === 0 ? "selected" : ""}>Office money · ${fmtDay(f.date)} · ${ugx(advLeft(f).left)} left</option>`).join("")}
    <option value="">Cash on hand</option></select></label>
    ${noPayee ? "" : `<label class="lbl" style="margin-top:10px">Paid to<input class="field" name="payeeName" placeholder="e.g. 5 workers / supplier name" /></label>`}`;
}

// Money › Spend (admin): every shilling out across businesses, plus office-paid-directly
function spendCard() {
  return `<button type="button" class="btn btn-primary wide js-newexpense" style="margin-top:12px">＋ Record an expense</button>`;
}
// ───────────── Money › Tax (EFRIS-ready records) ─────────────
const NO_EFRIS_CATS = ["unaccounted", "moved", "employee_pay"];
function taxInfo() { return { company: "Conacrew Logistics Ltd", tin: "1049236818", vat: true, vatRate: 18, inclusive: true, tags: ["trucking"], ...(DATA.taxInfo || {}) }; }
function taxWaiting() { return DATA && DATA.me.role === "admin" && !DATA.me.assistant && !taxInfo().tin ? 1 : 0; }
function taxMonthRows(ym) {
  const ti = taxInfo();
  const all = flowRows("", "", "all", "").filter((c) => String(c.date || "").startsWith(ym) && ti.tags.includes(c.tag || ""));
  const sales = all.filter((c) => c._type === "income");
  const costs = all.filter((c) => c._type === "spending" && !NO_EFRIS_CATS.includes(c.category));
  return { ti, sales, costs };
}
function vatOf(amt, ti) { const r = Number(ti.vatRate) || 0; return ti.vat ? Math.round(ti.inclusive ? (amt * r) / (100 + r) : (amt * r) / 100) : 0; }
function clientOfRow(c) {
  const j = c.jobId ? (DATA.jobs || []).find((x) => x.id === c.jobId) : null;
  return (DATA.contractors || []).find((x) => x.id === (c.contractorId || (j && j.contractorId))) || null;
}
function viewTax() {
  const now = new Date(), months = [];
  for (let i = 0; i < 12; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); }
  const ym = sessionStorage.getItem("taxMonth") || months[0];
  const { ti, sales, costs } = taxMonthRows(ym);
  const sum = (a) => a.reduce((s, c) => s + (Number(c.amountUgx) || 0), 0);
  const withR = costs.filter((c) => c.efrisNo), noR = costs.filter((c) => !c.efrisNo);
  const outVat = vatOf(sum(sales), ti), inVat = vatOf(sum(withR), ti), due = outVat - inVat;
  const mName = (m) => new Date(m + "-15").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const dueBy = (() => { const [y, m] = ym.split("-").map(Number); return new Date(y, m, 15).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); })();
  const needTin = []; sales.forEach((c) => { const cl = clientOfRow(c); if (cl && !cl.taxId && !needTin.includes(cl)) needTin.push(cl); });
  const main = !DATA.me.assistant;
  const bizNames = ti.tags.map((t) => BIZ_LABEL[t] || t).join(", ");
  const costLine = (c) => `<div class="tax-line"><div class="tax-l"><b>${esc(catLabel(c.tag, c.category) || "Spending")}${c.payeeName ? " · " + esc(c.payeeName) : ""}</b><span class="muted">${fmtDay(c.date)} · ${esc(BIZ_LABEL[c.tag] || "")}${c.fromAdvance ? " · " + esc(c.fromAdvance) : ""}</span></div><b>${ugx(c.amountUgx)}</b>
    <form data-form="set-efris" class="tax-fix" data-ref="${c.useId ? "use" : "cash"}" data-id="${esc(c.useId || c.id)}" data-float="${esc(c.floatId || "")}"><input class="field" name="efrisNo" inputmode="numeric" placeholder="EFRIS FDN" required autocomplete="off" /><input class="field" name="supplierTin" inputmode="numeric" placeholder="Supplier TIN" autocomplete="off" /><button class="btn btn-primary btn-sm">Add</button></form></div>`;
  return `
    <h1>Money · Tax</h1>
    ${!ti.tin ? `<div class="card item tax-setup flash"><b>Add the company TIN</b><a class="btn btn-primary btn-sm" href="#taxSettings" onclick="document.getElementById('taxSettings').open=true">Add TIN</a></div>` : ""}
    <div class="flow-filters"><select class="field js-taxm" aria-label="Month">${months.map((m) => `<option value="${m}" ${m === ym ? "selected" : ""}>${mName(m)}</option>`).join("")}</select>
      <button type="button" class="btn btn-ghost js-taxcsv">⬇ CSV for accountant</button></div>
    <p class="muted tax-sub">${esc(ti.company)}${ti.tin ? " · TIN " + esc(ti.tin) : ""} · ${esc(bizNames)}${ti.vat ? ` · VAT ${ti.vatRate}% ${ti.inclusive ? "inside prices" : "on top of prices"}` : " · not VAT registered"}</p>
    <div class="grid g4 kpi4" style="margin-top:8px">
      <div class="card kpi in-kpi"><span class="eyebrow">Sales</span><b>${ugx(sum(sales))}</b></div>
      <div class="card kpi"><span class="eyebrow">VAT on sales</span><b>${ugx(outVat)}</b></div>
      <div class="card kpi steel"><span class="eyebrow">VAT on costs (claimable)</span><b>${ugx(inVat)}</b></div>
      <div class="card kpi gold"><span class="eyebrow">VAT to pay · by ${dueBy}</span><b class="${due < 0 ? "pos" : ""}">${due < 0 ? "Credit " : ""}${ugx(Math.abs(due))}</b></div>
    </div>
    <div class="card item tax-receipts">
      <div class="row keep" style="align-items:center"><b>Costs with an EFRIS e-receipt</b><b>${costs.length ? Math.round((withR.length / costs.length) * 100) : 100}%</b></div>
      <span class="bar" style="margin-top:8px"><i class="pos-bar" style="width:${costs.length ? Math.round((withR.length / costs.length) * 100) : 100}%"></i></span>
      <div class="tax-split"><span><b>${ugx(sum(withR))}</b> with e-receipt · ${withR.length}</span><span class="neg"><b>${ugx(sum(noR))}</b> missing · ${noR.length}</span></div>
      ${noR.length ? `<p class="muted" style="margin:6px 0 0">Costs without an e-receipt can't be deducted for income tax, and their VAT can't be claimed.</p>` : ""}
    </div>
    ${noR.length ? `<h2 style="margin:18px 0 0">Missing e-receipts <span class="attn-n big">${noR.length}</span></h2><div class="card item tax-list">${noR.slice(0, 40).map(costLine).join("")}${noR.length > 40 ? `<p class="muted">+${noR.length - 40} more</p>` : ""}</div>` : ""}
    ${needTin.length ? `<h2 style="margin:18px 0 0">Clients without a TIN</h2><div class="card item tax-list">${needTin.map((cl) => `<div class="tax-line"><div class="tax-l"><b>${esc(cl.name)}</b><span class="muted">${esc(cl.phone || "")}</span></div><form data-form="client-tax" class="tax-fix tax-fix2" data-id="${esc(cl.id)}"><input class="field" name="taxId" placeholder="TIN or NIN" required autocomplete="off" /><button class="btn btn-primary btn-sm">Save</button></form></div>`).join("")}</div>` : ""}
    <details class="card team-row" id="taxSettings" style="margin-top:16px">
      <summary><div class="avatar">⚙</div><div style="flex:1"><b>Company tax details</b></div></summary>
      ${main ? `<form data-form="taxinfo" style="margin-top:12px">
        <div class="grid g2">
          <label class="lbl">Company name<input class="field" name="company" value="${esc(ti.company)}" required /></label>
          <label class="lbl">Company TIN<input class="field" name="tin" inputmode="numeric" value="${esc(ti.tin)}" placeholder="10 digits" /></label>
          <label class="lbl">VAT registered<select class="field" name="vat"><option value="1" ${ti.vat ? "selected" : ""}>Yes</option><option value="0" ${ti.vat ? "" : "selected"}>No</option></select></label>
          <label class="lbl">VAT rate (%)<input class="field" name="vatRate" inputmode="decimal" value="${ti.vatRate}" /></label>
          <label class="lbl">Prices to clients<select class="field" name="inclusive"><option value="1" ${ti.inclusive ? "selected" : ""}>Include VAT</option><option value="0" ${ti.inclusive ? "" : "selected"}>Plus VAT</option></select></label>
        </div>
        <p class="form-step">Businesses under this TIN</p>
        <div class="check-row">${[["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"]].map(([k, l]) => `<label class="check"><input type="checkbox" name="tag" value="${k}" ${ti.tags.includes(k) ? "checked" : ""} /> ${l}</label>`).join("")}</div>
        <button class="btn btn-primary wide" style="margin-top:12px">Save</button>
      </form>` : `<p class="muted" style="margin-top:10px">Only the main admin can change these.</p>`}
    </details>
    <p class="muted" style="margin-top:12px">Estimates for your records and your accountant. URA's figures on the filed return are final.</p>`;
}
function taxCsv() {
  const ym = sessionStorage.getItem("taxMonth") || new Date().toISOString().slice(0, 7);
  const { ti, sales, costs } = taxMonthRows(ym);
  const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  const lines = [["Date", "Business", "Type", "Description", "Client / supplier", "Client TIN / Supplier TIN", "EFRIS receipt no.", "Amount (UGX)", "VAT (UGX)"]];
  sales.forEach((c) => { const cl = clientOfRow(c); lines.push([c.date, BIZ_LABEL[c.tag] || c.tag, "Sale", c.note || "Income", cl ? cl.name : c.payeeName || "", cl ? cl.taxId || "" : "", "", c.amountUgx, vatOf(c.amountUgx, ti)]); });
  costs.forEach((c) => lines.push([c.date, BIZ_LABEL[c.tag] || c.tag, "Cost", catLabel(c.tag, c.category) || c.note || "", c.payeeName || "", c.supplierTin || "", c.efrisNo || "", c.amountUgx, c.efrisNo ? vatOf(c.amountUgx, ti) : 0]));
  const blob = new Blob([lines.map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `conacrew-tax-${ym}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function moneyNeedsYou() {
  const reqs = ["trucking", "sugarcane", "passion"].reduce((s, t) => s + openRequests(t).length, 0), unc = advUnconfirmed(), pay = payWaiting();
  const items = [[reqs, "#money-adv", "gold", `${reqs} money request${reqs > 1 ? "s" : ""}`], [unc, "#money-adv", "blue", `${unc} float${unc > 1 ? "s" : ""} not confirmed`], [pay, "#money-pay", "purple", `${pay} payment${pay > 1 ? "s" : ""} waiting`]].filter((x) => x[0]);
  return items.length ? `<div class="needs-you">${items.map(([, h, tone, t]) => `<a class="ny-chip ${tone} js-nyadv" href="${h}">${t}<span class="chev">›</span></a>`).join("")}</div>` : "";
}
function viewSpend() {
  const biz = sessionStorage.getItem("spendBiz") || "";
  const formBiz = sessionStorage.getItem("spendForm") || "trucking";
  const all = (DATA.cash || []).filter((c) => c.direction === "out");
  const rows = all.filter((c) => !biz || c.tag === biz);
  const mKey = thisMonth(0);
  const monthTotal = rows.filter((c) => String(c.date || "").startsWith(mKey)).reduce((s, c) => s + (c.amountUgx || 0), 0);
  const floats = DATA.disbursements || [];
  const pend = { trucking: openRequests("trucking").length, sugarcane: openRequests("sugarcane").length, passion: openRequests("passion").length };
  const kind = (c) => (c.refId && floats.some((f) => f.id === c.refId)) ? "Float · " : c.category === "employee_pay" ? "" : c.source === "cash_on_hand" ? "From cash on hand · " : "";
  return `
    <h1>Money</h1>
    ${moneyTabs("money-spend")}
    <div class="grid g3" style="margin-top:14px">
      ${[["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"]].map(([t, n]) => `<a class="card kpi req-link ${pend[t] ? "attn-kpi" : ""}" href="${FUND_HOME[t]}"><span class="eyebrow">${n} requests</span><b>${pend[t] ? pend[t] + " waiting" : "None"}</b><span class="muted">Open ${n} › Floats</span></a>`).join("")}
    </div>
    ${spendCard()}
    <div class="row" style="margin-top:22px;align-items:center">
      <h2 style="margin:0">Office expenses</h2>
      <div class="seg seg-sm">${[["", "All"], ["trucking", "Fleet"], ["sugarcane", "Cane"], ["passion", "Passion"]].map(([k, t]) => `<button type="button" class="seg-btn ${biz === k ? "on" : ""}" data-spendfilter="${k}">${t}</button>`).join("")}</div>
    </div>
    <div class="grid g2" style="margin-top:10px">
      <div class="card kpi gold"><span class="eyebrow">This month</span><b>${ugx(monthTotal)}</b></div>
      <div class="card kpi"><span class="eyebrow">All time</span><b>${ugx(rows.reduce((s, c) => s + (c.amountUgx || 0), 0))}</b></div>
    </div>
    <div class="card" style="margin-top:10px;overflow:auto">
      <table class="money-table">
        <thead><tr><th>Date</th><th>For</th><th>Paid to</th><th>Method</th><th>Linked to</th><th style="text-align:right">Amount</th></tr></thead>
        <tbody>
          ${rows.length ? rows.map((c) => `<tr>
            <td class="nowrap">${fmtDay(c.date)}</td>
            <td><b>${esc(kind(c) + (catLabel(c.tag, c.category) || "Spend"))}</b><div class="muted">${BIZ_LABEL[c.tag] || esc(c.tag)}${c.note ? " · " + esc(c.note) : ""}</div></td>
            <td>${c.payeeName ? `<b>${esc(c.payeeName)}</b>` : `<span class="muted">Not recorded</span>`}</td>
            <td>${methodText(c)}${c.reference ? `<div class="muted">Ref ${esc(c.reference)}</div>` : ""}</td>
            <td class="muted">${esc(cashRef(c)) || "—"}</td>
            <td class="nowrap" style="text-align:right"><b>−${ugx(c.amountUgx)}</b></td>
          </tr>`).join("") : `<tr><td colspan="6" class="muted">Nothing recorded${biz ? " for " + BIZ_LABEL[biz] : ""} yet.</td></tr>`}
        </tbody>
      </table>
    </div>`;
}
function bindSpend() {
  document.querySelectorAll("[data-spendfilter]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("spendBiz", b.dataset.spendfilter); route(); }; });
  document.querySelectorAll("[data-spendform]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("spendForm", b.dataset.spendform); route(); setTimeout(() => { const d = document.querySelector("form[data-form=spend]"); if (d) d.closest("details").open = true; }, 0); }; });
  bindAdvanceForms();
  const form = document.querySelector("form[data-form=spend]");
  if (form) {
    bindPayee(form);
    // paying for a cane buy: fill in the seller
    const fillSeller = () => {
      if (form.tag.value !== "sugarcane" || !form.caneBuyId || !form.caneBuyId.value) return;
      if (form.activity.value !== "buy") return;
      const b = (DATA.caneBuys || []).find((x) => x.id === form.caneBuyId.value);
      const s = b && (DATA.sellers || []).find((x) => x.id === b.sellerId);
      if (!s) return;
      form.querySelectorAll("[name=payeeName]").forEach((i) => { i.value = s.name; });
      if (s.phone) { form.querySelector("[name=method]").value = "mtn_momo"; form.querySelectorAll("[name=payeePhone]").forEach((i) => { i.value = s.phone; }); bindPayee(form); }
      if (b.buyPriceUgx && !form.amountUgx.value) form.amountUgx.value = b.buyPriceUgx;
    };
    if (form.caneBuyId) form.caneBuyId.addEventListener("change", fillSeller);
    form.activity.addEventListener("change", fillSeller);
  }
  document.querySelectorAll("form[data-form=direct-spend], form[data-form=worker-spend]").forEach((f) => bindPayee(f));
}
function bindDriverAdvance() {
  document.querySelectorAll("form[data-form=float-use], form[data-form=worker-spend]").forEach((form) => {
    const cat = form.querySelector(".js-use-cat"), lit = form.querySelector(".js-use-litres");
    if (cat && lit) {
      const fuel = cat.dataset.fuel, viaFuel = DATA.me.role === "driver" && fuel === "diesel";
      let note = form.querySelector(".js-fuel-note");
      if (viaFuel && !note) { note = document.createElement("div"); note.className = "card item req-box js-fuel-note"; note.innerHTML = `<b>Log diesel on the Fuel page</b><a class="btn btn-primary wide" href="#drive-fuel" style="margin-top:8px">Log fuel</a>`; cat.closest(".grid").after(note); }
      const s = () => {
        const isFuel = fuel && cat.value === fuel;
        lit.style.display = isFuel && !viaFuel ? "" : "none";
        if (viaFuel) {
          note.hidden = !isFuel;
          const keep = cat.closest("label");
          [...form.children].forEach((el) => { if (el === note) return; if (el.contains(cat)) [...el.children].forEach((c) => { if (c !== keep) c.style.display = isFuel ? "none" : ""; }); else el.style.display = isFuel ? "none" : ""; });
          if (!isFuel) lit.style.display = "none";
        }
      };
      cat.addEventListener("change", s); s();
    }
  });
}

// ───────────── Team & logins (admin) ─────────────
const ROLE_NAMES = { admin: "Admin", driver: "Driver", cane_manager: "Cane manager", passion_manager: "Passion manager" };
const LOG_TEXT = { no_location: ["gold", "Location off, not let in"], ok: ["green", "Signed in"], wrong_pin: ["gold", "Wrong PIN"], locked_now: ["red", "Locked (5 wrong PINs)"], locked: ["red", "Tried while locked"], new_phone: ["gold", "New phone, waiting approval"], phone_approved: ["green", "Phone approved"], phone_removed: ["gold", "Phone removed"], unlocked: ["green", "Unlocked"], unknown_phone: ["red", "Unknown phone number"], computer_trusted: ["blue", "Computer trusted"], computer_untrusted: ["gold", "Computer untrusted"], turned_off: ["red", "Login is off"], no_pin: ["gold", "No PIN set"], blocked_device: ["red", "Blocked device tried"], blocked_login: ["red", "Blocked: too many tries"], office_book_started: ["blue", "Office book started"], fresh_start: ["blue", "Started fresh for launch"] };
// main admin: devices and connections blocked after wrong tries (they only ever see "try again later")
// ---- backups (main admin) ----
async function backupCall(op) {
  const res = await fetch("/.netlify/functions/sync", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + Conacrew.token() }, body: JSON.stringify({ op }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j.error || "Couldn't reach the office");
  return j;
}
async function loadBackups() {
  const box = document.getElementById("backupBox");
  if (!box) return;
  if (!Conacrew.token()) { box.innerHTML = `<div class="card item backup-card"><b>Backups</b><p class="muted">Not connected</p></div>`; return; }
  let s = null; try { s = await backupCall("backup_status"); } catch (e) {}
  const last = s && s.last;
  const age = last ? (Date.now() - Date.parse(last.at)) / 36e5 : null;
  box.innerHTML = `<div class="card item backup-card">
    <div class="row keep" style="align-items:center"><div><b>Backups</b></div><span class="badge ${!last ? "gold" : age > 36 ? "red" : "green"}">${!last ? "None yet" : age > 36 ? "Late" : "OK"}</span></div>
    ${last ? `<p style="margin:10px 0 0">Last copy <b>${whenShort(last.at)}</b> <span class="muted">· ${Math.max(1, Math.round(last.bytes / 1024)).toLocaleString()} KB · ${esc(last.why)}</span></p>` : ""}
    ${s ? `<p class="muted" style="margin:4px 0 0">${s.daily.length} daily · ${s.months.length} monthly</p>` : ""}
    <div class="grid g2" style="margin-top:12px"><button type="button" class="btn btn-ghost js-bk-now">Back up now</button><button type="button" class="btn btn-primary js-bk-dl">Download a copy</button></div>
  </div>`;
  box.querySelector(".js-bk-now").onclick = async (e) => { const b = e.target; b.disabled = true; b.textContent = "Saving…"; try { await backupCall("backup_now"); loadBackups(); } catch (x) { notice(x.message); b.disabled = false; b.textContent = "Back up now"; } };
  box.querySelector(".js-bk-dl").onclick = async (e) => {
    const b = e.target; b.disabled = true; b.textContent = "Preparing…";
    try {
      const j = await backupCall("backup_download");
      const blob = new Blob([JSON.stringify(j.book, null, 1)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "conacrew-backup-" + todayYmd() + ".json"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (x) { notice(x.message); }
    b.disabled = false; b.textContent = "Download a copy";
  };
}
async function loadBlocks(op, extra) {
  const box = document.getElementById("blocksBox");
  if (!box || !Conacrew.token()) return;
  try {
    const res = await fetch("/.netlify/functions/sync", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + Conacrew.token() }, body: JSON.stringify({ op: op || "blocks", ...(extra || {}) }) });
    if (!res.ok) return;
    const { blocks } = await res.json();
    if (!document.body.contains(box)) return;
    box.innerHTML = blocks && blocks.length ? `<div class="card item" style="margin-top:12px;border:1px solid #ff5a5a">
      <b>Blocked from signing in</b>
      ${blocks.map((x) => `<div class="pay-line"><div><b>${esc(x.label)}</b><div class="muted">${x.tries} wrong tries · until ${whenShort(new Date(x.until).toISOString())}</div></div><button type="button" class="btn btn-ghost btn-sm js-unblock" data-kind="${esc(x.kind)}" data-id="${esc(x.id)}">Lift</button></div>`).join("")}
    </div>` : "";
    box.querySelectorAll(".js-unblock").forEach((b) => { b.onclick = () => loadBlocks("unblock", { kind: b.dataset.kind, id: b.dataset.id }); });
  } catch (e) {}
}
// what is waiting on someone: it flashes until they respond
function issuesWaiting() { return (DATA.issues || []).filter((i) => i.status === "open").length; }
function payWaiting() {
  if (typeof owedTo !== "function") return 0;
  let n = 0;
  (DATA.drivers || []).forEach((d) => { n += owedTo("driver", d, DATA.payStubs, DATA).waiting.length; });
  (DATA.users || []).filter((u) => u.role === "cane_manager").forEach((u) => { n += owedTo("cane", u, DATA.payStubs, DATA).waiting.length; });
  (DATA.users || []).filter((u) => u.role === "passion_manager").forEach((u) => { n += owedTo("passion", u, DATA.payStubs, DATA).waiting.length; });
  return n;
}
function newOfficeLoad(j) { return j.fromOffice && j.status === "booked" && !isPaid(j); }
function driverWaiting() {
  const my = DATA.me.driverId;
  return {
    tasks: (DATA.fleetTasks || []).filter((t) => t.driverId === my && t.status === "open").length,
    jobs: (DATA.jobs || []).filter((j) => j.driverId === my && newOfficeLoad(j)).length,
    notes: (DATA.notifications || []).filter((n) => n.status === "unread" && !n.taskId).length,
  };
}
// where a phone signed in from: network area, and exact GPS when the person shared it
function whereLine(p, opts) {
  if (!p) return "";
  const bits = [];
  if (p.place) bits.push(`<span class="where-net" title="From the mobile network or Wi-Fi, accurate to the town">📍 ${esc(p.place)}</span>`);
  if (p.gps && p.gps.lat) bits.push(`<a class="where-gps" href="https://www.google.com/maps?q=${p.gps.lat},${p.gps.lng}" target="_blank" rel="noopener">Exact spot${p.gps.acc ? " ±" + (p.gps.acc > 999 ? Math.round(p.gps.acc / 100) / 10 + " km" : p.gps.acc + " m") : ""} ›</a>`);
  else if (opts && opts.askedGps) bits.push(`<span class="muted">GPS not shared</span>`);
  if (!bits.length && !(opts && opts.ip && p.ip)) return "";
  return `<div class="where">${bits.join(" ")}${opts && opts.ip && p.ip ? `<span class="muted where-ip">Network ${esc(p.ip)}</span>` : ""}</div>`;
}
// ---- ring and buzz when something new arrives ----
function arrivals() {
  const me = DATA.me, out = [];
  const add = (key, text, href) => out.push([key, text, href]);
  if (me.role === "admin") {
    (DATA.bookings || []).filter((b) => !b.trashed && ["new", "seen", "payment_check", "accepted"].includes(b.status)).forEach((b) => add("bk:" + b.id + ":" + b.status, (b.status === "payment_check" ? "Payment to check · " : b.status === "accepted" ? "Booking confirmed · " : "New booking · ") + ((b.client || {}).company || (b.client || {}).name || b.ref), "#trucks-book"));
    (DATA.moneyRequests || []).filter((r) => r.status === "open" || r.status === "partial").forEach((r) => add("rq:" + r.id, "Money request · " + (r.byName || r.by || ""), "#money-spend"));
    (DATA.fleetTasks || []).filter((t) => t.status === "done").forEach((t) => add("tk:" + t.id + ":" + (t.doneAt || ""), "Task reply · " + taskTitle(t), "#trucks-work"));
    (DATA.issues || []).filter((i) => i.status === "open").forEach((i) => add("is:" + i.id, "Driver issue · " + (i.title || ""), "#trucks-issues"));
    (DATA.dayLogs || []).filter((x) => x.kind === "stop" && !x.closedAt).forEach((x) => add("dl:" + x.id, "Truck stopped · " + x.plate + " · " + x.reason, "#trucks-daily"));
    (DATA.dayLogs || []).filter((x) => x.kind === "fault" && !x.closedAt).forEach((x) => { const u = (x.updates || []).filter((v) => !v.office), l = u[u.length - 1]; add("fa:" + x.id + ":" + u.length, (l ? "Repair update · " : "Mechanical problem · ") + x.plate + " · " + x.part, "#trucks-daily"); });
    (DATA.dayLogs || []).filter((x) => x.alert && !x.alertOk).forEach((x) => add("al:" + x.id, "Check this · " + x.plate + " · " + x.alert, "#trucks-daily"));
    if (!me.assistant) (DATA.users || []).forEach((u) => (u.pendingDevices || []).forEach((p) => add("ph:" + p.id, "New phone · " + u.name, "#team")));
    (DATA.docs || []).filter((x) => docFromTeam(x) && !x.seenAt).forEach((x) => add("dc:" + x.id, "New document · " + (x.by || ""), "#home"));
  } else {
    if (me.role === "driver") {
      const my = me.driverId;
      (DATA.fleetTasks || []).filter((t) => t.driverId === my && t.status === "open").forEach((t) => add("tk:" + t.id + ":" + (t.sentBack || ""), (t.sentBack ? "Task sent back · " : "New task · ") + taskTitle(t), "#drive-tasks"));
      (DATA.jobs || []).filter((j) => j.driverId === my && newOfficeLoad(j)).forEach((j) => add("ld:" + j.id, "New load · " + (j.code || "") + " " + (j.cargo || ""), "#drive-jobs"));
      (DATA.notifications || []).filter((n) => n.status === "unread" && !n.taskId).forEach((n) => add("nt:" + n.id, n.title || "From the office", "#drive"));
    }
    (DATA.disbursements || []).filter((f) => f.status === "sent").forEach((f) => add("fl:" + f.id, "Money sent · " + ugx(f.amountUgx), DATA.me.role === "driver" ? "#drive-money" : DATA.me.role === "cane_manager" ? "#cane-spend" : "#passion-spend"));
  }
  return out;
}
// ---- notifications when the app is closed (web push: iPhone home-screen app, Android Chrome) ----
function pushSupported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
function isIos() { return /iPhone|iPad|iPod/.test(navigator.userAgent); }
function inHomeScreenApp() { return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; }
function b64ToBytes(s) { const pad = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...raw].map((c) => c.charCodeAt(0))); }
async function pushCall(op, extra) {
  const res = await fetch("/.netlify/functions/sync", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + Conacrew.token() }, body: JSON.stringify({ op, ...(extra || {}) }) });
  const j = await res.json().catch(() => ({})); if (!res.ok || j.error) throw new Error(j.error || "Couldn't reach the office"); return j;
}
async function subscribePush(ask) {
  if (!pushSupported() || !Conacrew.token()) return false;
  if (ask) { const p = await Notification.requestPermission(); if (p !== "granted") return false; }
  if (Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) { const { key } = await pushCall("push_key"); sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }); }
  await pushCall("push_sub", { sub: sub.toJSON(), dev: deviceLabel() });
  try { localStorage.setItem("conacrew.push", DATA.me.id); } catch (e) {}
  return true;
}
function pushBanner() {
  if (!DATA || DATA.viewingAs || (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())) return "";
  let dismissed = false; try { dismissed = sessionStorage.getItem("pushLater") === "1"; } catch (e) {}
  if (dismissed) return "";
  if (isIos() && !inHomeScreenApp()) return "";
  if (!pushSupported() || Notification.permission !== "default") return "";
  return `<div class="card item push-card"><div><b>🔔 Notifications</b></div><div class="push-btns"><button type="button" class="btn btn-primary btn-sm js-push-on">Turn on</button><button type="button" class="btn btn-ghost btn-sm js-push-later">Later</button></div></div>`;
}
async function signOut() {
  try {
    if (pushSupported() && Conacrew.token()) {
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 1500))]);
      const sub = reg && (await reg.pushManager.getSubscription());
      if (sub) { await Promise.race([pushCall("push_unsub", { sub: sub.toJSON() }), new Promise((r) => setTimeout(r, 2500))]).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
    }
  } catch (e) {}
  try { Conacrew.logout(); } catch (e) {}
  location.href = "./index.html";
}
function bindPush() {
  const on = document.querySelector(".js-push-on"), later = document.querySelector(".js-push-later");
  if (on) on.onclick = async () => { on.disabled = true; on.textContent = "Turning on…"; try { const ok = await subscribePush(true); toast(ok ? "Notifications on for this phone." : "Notifications are blocked. Allow them in the phone's settings."); } catch (e) { toast(e.message); } route(); };
  if (later) later.onclick = () => { try { sessionStorage.setItem("pushLater", "1"); } catch (e) {} route(); };
  // keep this phone's subscription current (new login on the phone, or the browser renewed it)
  if (pushSupported() && Notification.permission === "granted" && !window.__pushChecked) { window.__pushChecked = true; subscribePush(false).catch(() => {}); }
}
function soundOn() { try { return localStorage.getItem("conacrew.sound") !== "off"; } catch (e) { return true; } }
let AUDIO = null;
function unlockAudio() { try { AUDIO = AUDIO || new (window.AudioContext || window.webkitAudioContext)(); if (AUDIO.state === "suspended") AUDIO.resume(); } catch (e) {} }
["pointerdown", "keydown", "touchstart"].forEach((ev) => window.addEventListener(ev, unlockAudio, { passive: true }));
function ring() {
  if (!soundOn()) return;
  try { if (navigator.vibrate) navigator.vibrate([220, 120, 220, 120, 220]); } catch (e) {}
  try {
    unlockAudio(); if (!AUDIO) return;
    const t0 = AUDIO.currentTime + 0.02;
    // two bright bell taps, twice: ding-dong, ding-dong
    [[0, 1318.5], [0.18, 987.8], [0.62, 1318.5], [0.8, 987.8]].forEach(([dt, f]) => {
      const o = AUDIO.createOscillator(), o2 = AUDIO.createOscillator(), g = AUDIO.createGain();
      o.type = "sine"; o.frequency.value = f; o2.type = "triangle"; o2.frequency.value = f * 2;
      g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.5, t0 + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.55);
      o.connect(g); o2.connect(g); g.connect(AUDIO.destination);
      o.start(t0 + dt); o2.start(t0 + dt); o.stop(t0 + dt + 0.6); o2.stop(t0 + dt + 0.6);
    });
  } catch (e) {}
}
function toast(text, href) {
  let el = document.getElementById("toast");
  if (!el) { el = document.createElement("a"); el.id = "toast"; el.className = "toast"; document.body.appendChild(el); }
  el.textContent = "🔔 " + text; el.href = href || "#"; el.classList.add("on");
  el.onclick = () => el.classList.remove("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 7000);
}
function checkArrivals(fromOthers) {
  if (!DATA || !DATA.me || DATA.viewingAs) return;
  const key = "conacrew.seen." + DATA.me.id;
  const now = arrivals();
  let seen = null; try { seen = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) {}
  const fresh = seen ? now.filter(([k]) => !seen.includes(k)) : [];
  try { localStorage.setItem(key, JSON.stringify(now.map(([k]) => k).slice(0, 400))); } catch (e) {}
  if (!fresh.length || !fromOthers) return;
  if (native() && document.hidden) { nativeNotify(fresh[0][1].split(" · ")[0], fresh.length > 1 ? fresh[0][1].split(" · ").slice(1).join(" · ") + ` (+${fresh.length - 1} more)` : fresh[0][1].split(" · ").slice(1).join(" · "), fresh[0][2]); return; }
  ring();
  toast(fresh[0][1] + (fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ""), fresh.length > 1 && DATA.me.role === "admin" ? "#home" : fresh[0][2] || "#home");
}
function phonesWaiting() {
  return (DATA.users || []).reduce((n, u) => n + ((u.pendingDevices || []).length), 0);
}
function whenShort(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
function viewTeam() {
  const users = DATA.users || [];
  const trucks = DATA.trucks || [];
  const drivers = DATA.drivers || [];
  const order = ["admin", "admin2", "driver", "cane_manager", "passion_manager"];
  const rk = (u) => (u.role === "admin" && u.assistant ? "admin2" : u.role);
  const sorted = users.slice().sort((a, b) => (b.pendingDevices || []).length - (a.pendingDevices || []).length || order.indexOf(rk(a)) - order.indexOf(rk(b)) || String(a.name).localeCompare(String(b.name)));
  const iAmII = !!DATA.me.assistant;
  const truckOpts = (sel) => `<option value="">— No truck —</option>` + trucks.map((t) => `<option value="${esc(t.id)}" ${t.id === sel ? "selected" : ""}>${esc(t.plate)}</option>`).join("");
  const row = (u) => {
    const main = u.role === "admin" && !u.assistant;
    const d = u.role === "driver" ? drivers.find((x) => x.id === u.driverId) : null;
    const t = d ? trucks.find((x) => x.id === d.assignedTruckId) : null;
    const pend = u.pendingDevices || [];
    const devs = u.devices || [];
    const state = u.active === false ? ["red", "Turned off"] : u.locked ? ["red", "Locked"] : pend.length ? ["gold", "Phone waiting"] : !u.phone ? ["gold", "No phone"] : !u.hasPin ? ["gold", "No PIN"] : !main && !devs.length ? ["gold", "No phone approved"] : ["green", "Can sign in"];
    const pinText = !u.hasPin ? "not set" : u.pinLen === 6 ? "set (6 digits)" : `set (${u.pinLen} digits) · <span class="warn-t">set a new 6-digit PIN</span>`;
    const canEdit = !(iAmII && u.role === "admin" && u.id !== DATA.me.id);
    return `<details class="card team-row ${pend.length ? "attn-row flash" : ""}" ${pend.length ? "open" : ""}>
      <summary>
        <div class="avatar">${esc((u.name || "?").charAt(0).toUpperCase())}</div>
        <div style="flex:1;min-width:0"><b>${esc(u.name)}</b>
          <div class="muted">${u.role === "admin" ? (u.assistant ? "Admin II · assistant admin" : "Main admin") : ROLE_NAMES[u.role] || u.role}${t ? " · " + esc(t.plate) : ""}</div>
          <div class="login-line"><span>Phone <b>${u.phone ? esc(u.phone) : "not set"}</b></span><span>PIN <b>${pinText}</b></span></div></div>
        <span class="badge ${state[0]}">${state[1]}</span>
      </summary>
      ${pend.length ? `<div class="phone-box attn">
        <p class="eyebrow">New phone wants to sign in</p>
        ${pend.map((p) => `<div class="pay-line"><div><b>${esc(p.label)}</b><div class="muted">Asked ${whenShort(p.requestedAt)}</div>${whereLine(p, { askedGps: true, ip: true }) || `<div class="muted">Location not known</div>`}</div>
          ${canEdit ? `<div class="due-right"><button type="button" class="btn btn-primary btn-sm" data-act="approve_device" data-user="${esc(u.id)}" data-device="${esc(p.id)}">Approve</button><button type="button" class="btn btn-ghost btn-sm" data-act="reject_device" data-user="${esc(u.id)}" data-device="${esc(p.id)}">Reject</button></div>` : ""}</div>`).join("")}
      </div>` : ""}
      ${!main ? `<div class="phone-box">
        <p class="eyebrow">Approved phones</p>
        ${devs.length ? devs.map((p) => `<div class="pay-line"><div><b>${esc(p.label)}</b><div class="muted">Approved ${whenShort(p.approvedAt)}${p.approvedBy ? " by " + esc(p.approvedBy) : ""}</div>${p.lastAt ? `<div class="muted">Last sign-in ${whenShort(p.lastAt)}</div>` : ""}${whereLine(p.lastPlace || p.lastGps ? { place: p.lastPlace, gps: p.lastGps } : p)}</div>${canEdit ? `<button type="button" class="btn btn-ghost btn-sm" data-act="remove_device" data-user="${esc(u.id)}" data-device="${esc(p.id)}">Remove</button>` : ""}</div>`).join("") : `<p class="muted">None yet</p>`}
      </div>` : ""}
      ${u.locked && canEdit ? `<div class="phone-box"><p class="muted">Locked after ${u.failCount || 5} wrong PINs.</p><button type="button" class="btn btn-steel btn-sm" data-act="unlock_login" data-user="${esc(u.id)}">Unlock</button> <span class="muted">or set a new PIN below</span></div>` : ""}
      <div class="team-actions">
        ${u.id !== DATA.me.id && !(iAmII && main) ? `<button type="button" class="btn btn-ghost btn-sm js-viewas" data-user="${esc(u.id)}">👁 View as ${esc((u.name || "").split(" ")[0])} (look only)</button>` : ""}
      </div>
      ${!canEdit ? `<p class="muted" style="margin-top:12px">Main admin only</p>` : `<form data-form="login" style="margin-top:12px">
        <input type="hidden" name="id" value="${esc(u.id)}" />
        <div class="grid g3">
          <label class="lbl">Name<input class="field" name="name" value="${esc(u.name)}" /></label>
          <label class="lbl">Sign-in phone<input class="field" name="phone" inputmode="tel" value="${esc(u.phone || "")}" placeholder="07XX XXX XXX" /></label>
          <label class="lbl">${u.hasPin ? "New PIN" : "Set 6-digit PIN"}<input class="field" name="pin" inputmode="numeric" maxlength="6" pattern="\\d{6}" placeholder="6 digits" /></label>
        </div>
        ${u.role === "driver" ? `<label class="lbl" style="margin-top:10px">Truck<select class="field" name="truckId">${truckOpts(d && d.assignedTruckId)}</select></label>` : ""}
        ${u.role !== "admin" || (u.assistant && !iAmII) ? `<label class="check"><input type="checkbox" name="active" value="1" ${u.active !== false ? "checked" : ""} /> Login is on (untick to stop this person signing in)</label><input type="hidden" name="activeSent" value="1" />` : ""}
        <button class="btn btn-primary wide" style="margin-top:12px">Save ${esc(u.name)}</button>
      </form>`}
    </details>`;
  };
  const myDev = deviceId();
  const trusted = DATA.trustedDevices || [];
  const thisTrusted = trusted.some((d) => d.id === myDev);
  const isMain = DATA.me.role === "admin" && !DATA.me.assistant;
  const ok = users.filter((u) => u.active !== false && u.phone && u.hasPin && !u.locked && ((u.role === "admin" && !u.assistant) || (u.devices || []).length)).length;
  const waiting = phonesWaiting();
  const log = DATA.loginLog || [];
  return `
    <h1>Team &amp; logins</h1>
    ${isMain ? `<div class="card item trust-card ${thisTrusted ? "on" : ""}" style="margin-top:12px">
      <div class="row keep" style="align-items:center"><div><b>This computer</b><div class="muted">${esc(deviceLabel())}${thisTrusted ? " · trusted" : ""}</div></div>
      <button type="button" class="btn ${thisTrusted ? "btn-ghost" : "btn-primary"} btn-sm" data-act="${thisTrusted ? "untrust_device" : "trust_device"}" data-device="${esc(myDev)}" data-label="${esc(deviceLabel())}">${thisTrusted ? "Stop trusting" : "Trust this computer"}</button></div>
      ${trusted.filter((d) => d.id !== myDev).map((d) => `<div class="pay-line"><div><b>${esc(d.label)}</b><div class="muted">Trusted ${whenShort(d.addedAt)}</div></div><button type="button" class="btn btn-ghost btn-sm" data-act="untrust_device" data-device="${esc(d.id)}">Remove</button></div>`).join("")}
    </div>` : ""}
    ${isMain ? `<div id="backupBox" style="margin-top:12px"></div><div id="blocksBox"></div>` : ""}
    ${isMain ? `<div class="card item app-card" style="margin-top:12px"><div class="row keep" style="align-items:center"><div><b>📱 Android app</b></div><div style="display:flex;gap:6px"><button type="button" class="btn btn-ghost btn-sm js-copylink" data-link="https://github.com/petermuta/conacrewlog/releases/latest/download/conacrew.apk">Copy</button><a class="btn btn-whatsapp btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent("Conacrew app for Android: open this link on your phone, download, then open the file to install. https://github.com/petermuta/conacrewlog/releases/latest/download/conacrew.apk")}">Share</a></div></div></div>` : ""}
    ${payInfoCard().replace("<summary>Where clients pay</summary>", "<summary><b>Where clients pay</b></summary>").replace('style="margin-top:10px"', 'style="margin-top:12px"')}
    <div class="grid g3" style="margin-top:14px">
      <div class="card kpi"><span class="eyebrow">People</span><b>${users.length}</b></div>
      <div class="card kpi steel"><span class="eyebrow">Ready to sign in</span><b>${ok}</b></div>
      <div class="card kpi ${waiting ? "attn-kpi" : ""}"><span class="eyebrow">Phones waiting</span><b>${waiting}</b></div>
    </div>
    <details class="card team-row add" ${users.length <= 1 || sessionStorage.getItem("openAddLogin") ? "open" : ""}>
      <summary><div class="avatar">+</div><div style="flex:1"><b>Add a login</b></div></summary>
      <form data-form="login" style="margin-top:12px">
        <div class="grid g2">
          <label class="lbl">Role<select class="field" name="role" id="newRole">
            <option value="driver">Driver</option><option value="cane_manager">Cane manager</option><option value="passion_manager">Passion manager</option>${iAmII ? "" : `<option value="admin2">Admin II</option>`}
          </select></label>
          <label class="lbl">Full name<input class="field" name="name" required placeholder="e.g. Paul Balikaita" /></label>
        </div>
        <div class="grid g2" style="margin-top:10px">
          <label class="lbl">Sign-in phone<input class="field" name="phone" required inputmode="tel" placeholder="07XX XXX XXX" /></label>
          <label class="lbl">6-digit PIN<input class="field" name="pin" required inputmode="numeric" maxlength="6" pattern="\\d{6}" placeholder="6 digits" /></label>
        </div>
        <label class="lbl" style="margin-top:10px" id="newTruck">Truck (drivers)<select class="field" name="truckId">${truckOpts("")}</select></label>
        <button class="btn btn-primary wide" style="margin-top:12px">Add login</button>
      </form>
    </details>
    <div class="list" style="margin-top:10px">${sorted.filter((u) => !u.removedAt).map(row).join("")}</div>
    ${sorted.some((u) => u.removedAt) ? `<details class="settings" style="margin-top:10px"><summary>Removed · ${sorted.filter((u) => u.removedAt).length}</summary>${sorted.filter((u) => u.removedAt).map((u) => `<div class="pay-line"><div><b>${esc(u.name)}</b><div class="muted">${ROLE_NAMES[u.role] || u.role} · removed ${fmtDay(u.removedAt)}</div></div></div>`).join("")}</details>` : ""}
    <h2 style="margin:22px 0 0">Sign-in history</h2>
    <div class="card" style="padding:4px 14px;margin-top:10px">
      ${log.length ? log.slice(0, 40).map((l) => { const t = LOG_TEXT[l.result] || ["blue", label(l.result)]; return `<div class="pay-line"><div><b>${esc(l.name || "—")}</b><div class="muted">${whenShort(l.at)} · ${esc(l.device || "")}${l.by ? " · by " + esc(l.by) : ""}</div>${whereLine(l)}</div><span class="badge ${t[0]}">${t[1]}</span></div>`; }).join("") : `<p class="muted" style="padding:10px 0">No sign-ins yet.</p>`}
    </div>`;
}
function bindTeam() {
  loadBlocks();
  loadBackups();
  const ff = document.getElementById("freshForm");
  if (ff) ff.onsubmit = async (e) => {
    e.preventDefault();
    const er = document.getElementById("freshErr"); er.textContent = "";
    if (!Conacrew.token()) { er.textContent = "Connect to the office first (sync light green)."; return; }
    if (!(await askYes("Clear all test records for everyone? A backup copy is kept on the server."))) return;
    const btn = ff.querySelector("button"); btn.disabled = true; btn.textContent = "Clearing…";
    try {
      await Conacrew.syncNow();
      const res = await fetch("/.netlify/functions/sync", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + Conacrew.token() }, body: JSON.stringify({ op: "reset", pin: ff.pin.value, confirm: ff.confirm.value, keep: { trucks: ff.trucks.checked, blocks: ff.blocks.checked, contractors: ff.contractors.checked, sellers: ff.sellers.checked } }) });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || "Couldn't clear");
      await Conacrew.syncNow();
      const n = Object.values(j.cleared || {}).reduce((a, b) => a + b, 0);
      notice("Done. " + n + " test records cleared. The app is ready for launch.");
      location.hash = "home"; location.reload();
    } catch (x) { er.textContent = x.message; btn.disabled = false; btn.textContent = "Clear test records"; }
  };
  const role = document.getElementById("newRole");
  const truck = document.getElementById("newTruck");
  if (role && truck) {
    const sync = () => { const on = role.value === "driver"; truck.style.display = on ? "" : "none"; truck.querySelector("select").disabled = !on; };
    role.onchange = sync; sync();
  }
  document.querySelectorAll(".js-viewas").forEach((b) => {
    b.onclick = () => {
      Conacrew.viewAs(b.dataset.user);
      const u = (DATA.users || []).find((x) => x.id === b.dataset.user);
      const home = { admin: "home", driver: "drive", cane_manager: "cane-cal", passion_manager: "passion-cal" }[u && u.role] || "home";
      location.hash = home;
      location.reload();
    };
  });
}
// Look-only banner and lock while viewing as someone else
function viewingBanner() {
  if (!DATA || !DATA.viewingAs) return "";
  return `<div class="view-banner"><span>👁 Viewing as <b>${esc(DATA.viewingAs.name)}</b> · look only</span><button type="button" class="btn btn-sm" id="stopViewing">Back to my view</button></div>`;
}
function lockForViewing() {
  if (!DATA || !DATA.viewingAs) return;
  const app = document.getElementById("app");
  app.querySelectorAll("form").forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); }; });
  app.querySelectorAll("input, select, textarea, button, [data-act]").forEach((el) => {
    if (el.id === "stopViewing") return;
    el.disabled = true;
    if (el.dataset && el.dataset.act) el.onclick = null;
    el.classList.add("view-off");
  });
  const stop = document.getElementById("stopViewing");
  if (stop) stop.onclick = () => { Conacrew.stopViewing(); location.hash = "team"; location.reload(); };
}

// ───────────── Driver: Fuel ─────────────
function driverFuelView() {
  const open = (DATA.disbursements || []).filter((f) => f.status === "received" && advLeft(f).left > 0);
  const logs = (DATA.fuelLogs || []).slice(0, 10);
  return `
    <h1>Fuel</h1>
    <form class="card item" data-form="fuel" style="margin-top:14px">
      <div class="grid g3">
        <label class="lbl">Litres<input class="field" name="litres" required inputmode="decimal" placeholder="0" /></label>
        <label class="lbl">Amount (UGX)<input class="field js-src-amt" name="amountUgx" inputmode="numeric" placeholder="0" /></label>
        <label class="lbl">Odometer (km)<input class="field" name="odometerKm" inputmode="numeric" placeholder="Optional" /></label>
      </div>
      <div class="grid g2" style="margin-top:10px">${dateField("date", "Date")}</div>
      <div class="grid g2" style="margin-top:10px">
        <label class="lbl">Station<input class="field" name="station" placeholder="e.g. Shell Mukono" /></label>
        <label class="lbl">Receipt photo<input class="field use-photo" type="file" accept="image/*" capture="environment" /></label>
      </div>
      ${efrisFields()}
      <div class="thumbs use-preview"></div>
      ${(() => { const avail = advAvailable("trucking", false); return `<label class="lbl" style="margin-top:10px">Paid by<select class="field js-src" name="paidBy">
        <option value="cash" data-left="${avail}" selected>Cash on hand${avail > 0 ? " · " + ugx(avail) + " float" : ""}</option>
        <option value="office" data-left="0">Office</option>
        <option value="client" data-left="0">Client</option>
      </select></label><p class="muted js-src-split" style="margin:6px 0 0"></p>`; })()}
      <button class="btn btn-primary wide" style="margin-top:12px">Save fuel</button>
    </form>
    ${logs.length ? `<p class="eyebrow" style="margin-top:16px">Recent fuel</p><div class="card" style="padding:4px 14px;margin-top:8px">${logs.map((l) => `<div class="pay-line"><div><b>${l.litres || 0} L · ${esc(l.station || "Station")}</b><div class="muted">${fmtDay(l.date)}${l.odometerKm ? " · " + Number(l.odometerKm).toLocaleString() + " km" : ""}${l.paidBy === "client" ? " · client fuel" : l.paidBy === "office" ? " · office paid" : l.floatId ? " · from float" : l.notFromAdvance ? " · cash on hand" : ""}</div></div><b class="amt">${l.paidBy === "client" ? "Client" : ugx(l.amountUgx || 0)}</b></div>`).join("")}</div>` : ""}`;
}

// ───────────── Admin payroll ─────────────
function payForm(kind, person, w) {
  const pp = profilePayee(person);
  return `<form data-form="pay-worker" class="pay-form">
    <input type="hidden" name="kind" value="${w.kind}" />
    <input type="hidden" name="personId" value="${esc(person.id)}" />
    <input type="hidden" name="refId" value="${esc(w.refId)}" />
    ${w.trips ? `<input type="hidden" name="trips" value="${w.trips}" />` : ""}
    <div class="grid g2"><label class="lbl">Amount to pay (UGX)<input class="field" name="amountUgx" required inputmode="numeric" value="${w.amount || ""}" placeholder="0" /></label>${dateField("date", "Date paid")}</div>
    <div style="margin-top:10px">${payeeFields("pay", { ...pp, name: pp.name || person.name })}</div>
    <label class="check"><input type="checkbox" name="remember" value="1" checked /> Save these payout details for ${esc(person.name)}</label>
    <button class="btn btn-primary wide" style="margin-top:10px">Confirm payment</button>
  </form>`;
}
function profileForm(kind, person) {
  const who = kind === "driver" ? "driver" : "user";
  const pp = profilePayee(person);
  const plan = driverPlan(person);
  return `<details class="settings"><summary>Pay settings &amp; payout details</summary>
    <form data-form="pay-profile" style="margin-top:10px">
      <input type="hidden" name="who" value="${who}" /><input type="hidden" name="id" value="${esc(person.id)}" />
      ${kind === "driver" ? `<div class="grid g3">
        <label class="lbl">Pay plan<select class="field" name="payPlan">
          <option value="trip" ${plan === "trip" ? "selected" : ""}>Trip allowance (per delivered load)</option>
          <option value="month" ${plan === "month" ? "selected" : ""}>Monthly salary</option>
          <option value="both" ${plan === "both" ? "selected" : ""}>Monthly salary + trip allowance</option>
        </select></label>
        <label class="lbl js-plan-trip">Allowance per load (UGX)<input class="field" name="tripAllowanceUgx" inputmode="numeric" value="${person.tripAllowanceUgx || ""}" placeholder="e.g. 50000" /></label>
        <label class="lbl js-plan-month">Monthly salary (UGX)<input class="field" name="monthRateUgx" inputmode="numeric" value="${person.monthRateUgx || ""}" placeholder="e.g. 900000" /></label>
        <label class="lbl js-plan-month">Pay day each month<input class="field" name="payDay" type="number" min="1" max="31" inputmode="numeric" value="${person.payDay || ""}" placeholder="e.g. 15" /></label>
      </div>` : kind === "cane" ? `<div class="grid g2">
        <label class="lbl">Pay per delivered trip (UGX)<input class="field" name="perTripUgx" inputmode="numeric" value="${person.perTripUgx || ""}" placeholder="e.g. 30000" /></label>
      </div>` : `<div class="grid g2">
        <label class="lbl">Fixed pay per sale (UGX)<input class="field" name="perSaleUgx" inputmode="numeric" value="${person.perSaleUgx || ""}" placeholder="e.g. 20000" /></label>
        <label class="lbl">…or % of each sale<input class="field" name="perSalePct" inputmode="decimal" value="${person.perSalePct || ""}" placeholder="e.g. 5" /></label>
      </div>`}
      <div class="js-payee">
        <div class="grid g2" style="margin-top:10px">
          <label class="lbl">Pay by<select class="field js-method" name="payMethod">${["mtn_momo", "airtel_money", "bank", "cash"].map((k) => `<option value="${k}" ${pp.method === k ? "selected" : ""}>${METHOD_LABEL[k]}</option>`).join("")}</select></label>
          <label class="lbl">Name on account<input class="field" name="accountName" value="${esc(pp.name)}" /></label>
        </div>
        <div class="grid g2 js-if-mobile" style="margin-top:10px">
          <label class="lbl">Mobile money number<input class="field" name="payPhone" inputmode="tel" value="${esc(pp.phone)}" placeholder="07XX XXX XXX" /></label>
        </div>
        <div class="grid g2 js-if-bank" style="margin-top:10px">
          <label class="lbl">Bank<input class="field" name="bankName" value="${esc(pp.bankName)}" /></label>
          <label class="lbl">Account number<input class="field" name="bankAccount" inputmode="numeric" value="${esc(pp.bankAccount)}" /></label>
        </div>
      </div>
      <button class="btn btn-steel wide" style="margin-top:10px">Save pay settings</button>
    </form></details>`;
}
// driver lists: load ID + material only; tap to see the whole load, tap again (or another load) to close
function loadFold(j, right, more) {
  const c = (DATA.contractors || []).find((x) => x.id === j.contractorId);
  const facts = [
    ["Route", esc((j.origin || "") + " → " + (j.destination || ""))],
    j.pickupAt ? ["Pickup", esc(String(j.pickupAt).replace("T", " "))] : null,
    j.dropAt ? ["Drop-off", esc(String(j.dropAt).replace("T", " "))] : null,
    c ? ["Client", esc(c.name)] : j.bookingRef ? ["Client", "Booking " + esc(j.bookingRef)] : null,
    j.km ? ["Distance", j.km + " km"] : null,
    j.tonnesDelivered ? ["Tonnes", j.tonnesDelivered + " t"] : null,
    j.deliveredAt ? ["Delivered", fmtDay(j.deliveredAt)] : null,
    isPaid(j) && DATA.me.role === "admin" ? ["Client paid", (j.paidAt ? fmtDay(j.paidAt) + " · " : "") + ugx(j.paidUgx || j.rateUgx || 0)] : null,
    j.notes ? ["Notes", esc(j.notes)] : null,
  ].filter(Boolean).concat(more || []);
  return `<div class="card load-fold js-fold">
    <button type="button" class="lf-head js-fold-btn" aria-expanded="false"><span class="lf-id">${esc(j.code || "Load")}</span><span class="lf-mat">${esc(j.cargo || "")}</span>${right || ""}<span class="lf-chev" aria-hidden="true">›</span></button>
    <dl class="lf-body bk-facts" hidden>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
  </div>`;
}
function bindFolds() {
  document.querySelectorAll(".js-fold-btn").forEach((b) => { b.onclick = () => {
    const card = b.closest(".js-fold"), body = card.querySelector(".lf-body"), open = body.hidden;
    document.querySelectorAll(".js-fold").forEach((c) => { c.querySelector(".lf-body").hidden = true; c.classList.remove("open"); c.querySelector(".js-fold-btn").setAttribute("aria-expanded", "false"); });
    if (open) { body.hidden = false; card.classList.add("open"); b.setAttribute("aria-expanded", "true"); }
    if (open && body.querySelector(".truck-live")) drawTruckLive(body.querySelector(".truck-live"));
  }; });
}
// one truck's live spot, shown only inside its open card
async function drawTruckLive(box) {
  if (!box || box.closest(".lf-body").hidden) return;
  const id = box.dataset.truck, t = (DATA.trucks || []).find((x) => x.id === id);
  const pings = livePings();
  let reached = false;
  try {
    const res = await fetch("/.netlify/functions/live", { cache: "no-store", headers: { authorization: "Bearer " + Conacrew.token() } });
    if (res.ok) { mergePings(pings, normalizePings(await res.json())); reached = true; }
  } catch (e) {}
  saveLivePings(pings);
  if (!document.body.contains(box) || box.closest(".lf-body").hidden) return;
  const p = pings[id], now = Date.now(), age = p ? now - p.at : Infinity;
  const tone = age < 10 * 60000 ? "green" : age < 24 * 3600000 ? "gold" : "red";
  const badgeEl = box.querySelector(".js-live-badge"), stateEl = box.querySelector(".js-live-state"), mapEl = box.querySelector(".truck-map");
  badgeEl.className = "badge js-live-badge " + (p ? tone : "");
  badgeEl.textContent = !p ? "No signal" : tone === "green" ? "Live" : tone === "gold" ? "Earlier" : "Old";
  stateEl.textContent = !p ? "No location yet" + (reached ? "" : " · offline") : (age < 3 * 60000 && p.moving ? "Moving · " : "Last seen ") + agoText(p.at) + " · " + whenText(p.at);
  if (!p || !window.L || !L.map) { mapEl.style.display = "none"; return; }
  mapEl.style.display = "";
  if (!mapEl._map) {
    mapEl._map = L.map(mapEl, { zoomControl: true }).setView([p.lat, p.lng], 13);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap" }).addTo(mapEl._map);
  }
  const colours = { green: "#3dff7a", gold: "#f5c400", red: "#ff8b7a" };
  if (mapEl._dot) mapEl._dot.remove();
  mapEl._dot = L.circleMarker([p.lat, p.lng], { radius: 10, weight: 2, color: "#0d1b2a", fillColor: colours[tone], fillOpacity: 0.95 }).addTo(mapEl._map).bindTooltip(t ? t.plate : "", { permanent: true, direction: "top", offset: [0, -8] });
  mapEl._map.setView([p.lat, p.lng], mapEl._map.getZoom() || 13);
  setTimeout(() => mapEl._map && mapEl._map.invalidateSize(), 150);
}
function jobOfStub(s) { return (DATA.jobs || []).find((j) => (s.refId && j.id === s.refId) || (s.loadId && j.code === s.loadId)); }
function paidLine(s) {
  const j = DATA.me.role === "driver" ? jobOfStub(s) : null;
  if (j) {
    const how = (METHOD_LABEL[s.method] || "Paid") + (s.reference ? " · Ref " + esc(s.reference) : "");
    return loadFold(j, `<b class="amt">${ugx(s.amountUgx || 0)}</b>`, [["My pay", ugx(s.amountUgx || 0) + " · paid " + fmtDay(s.paidAt) + " · " + how]]);
  }
  const how = s.paidVia === "outside" ? "Paid outside the app" : (METHOD_LABEL[s.method] || "Paid") + (s.payeePhone || s.phone ? " · " + esc(s.payeePhone || s.phone) : s.bankAccount ? " · " + esc(s.bankName || "") + " " + esc(s.bankAccount) : "");
  return `<div class="pay-line paid">
    <div><b>${esc(s.loadId ? "Load " + s.loadId : (s.refLabel || "Pay").replace(/^Trip allowance · /, ""))}</b>
      ${(() => { const k = s.kind === "trip" ? "Trip allowance" : s.kind === "cane_trip" ? "Pay for delivered trip" : s.kind === "sale" ? "Pay for sale" : s.kind === "month" ? "" : s.kind === "extra" ? "Paid without a trip" : (s.refLabel || ""); const line = [k, s.drop].filter(Boolean).join(" · "); return line ? `<div class="muted">${esc(line)}</div>` : ""; })()}
      <div class="muted">Paid ${fmtDay(s.paidAt)} · ${how}${s.reference ? " · Ref " + esc(s.reference) : ""}</div></div>
    <b class="amt">${ugx(s.amountUgx || 0)}</b>
    ${DATA.me.role === "admin" && !DATA.viewingAs ? `<div class="pl-acts"><button type="button" class="btn btn-ghost btn-sm js-editpay" data-id="${esc(s.id)}">Edit</button><button type="button" class="btn btn-ghost btn-sm btn-remove" data-act="delete_pay" data-id="${esc(s.id)}">Delete</button></div>` : ""}
  </div>`;
}
function openEditPay(id) {
  const s = (DATA.payStubs || []).find((x) => x.id === id); if (!s) return;
  openSheet({ title: "Edit payment", sub: esc((s.personName || "") + " · " + (s.refLabel || "Pay")),
    body: `<div class="grid g2">
        <label class="lbl">Amount (UGX)<input class="field" name="amountUgx" inputmode="numeric" required value="${s.amountUgx || ""}" /></label>
        <label class="lbl">Date paid<input class="field" type="date" name="date" value="${esc(String(s.paidAt || "").slice(0, 10))}" /></label>
        <label class="lbl">Paid by<select class="field" name="method">${methodOptions(s.method || "mtn_momo")}</select></label>
        <label class="lbl">Phone<input class="field" name="payeePhone" inputmode="tel" value="${esc(s.payeePhone || s.phone || "")}" /></label>
        <label class="lbl">Reference<input class="field" name="reference" value="${esc(s.reference || "")}" placeholder="Optional" /></label>
        ${s.kind === "extra" ? `<label class="lbl">For<input class="field" name="forWhat" value="${esc(s.refLabel || "")}" /></label>` : ""}
      </div>`,
    submit: "Save changes",
    onSubmit: (fd) => act("update_pay", { ...fd, id: s.id }) });
}
function workerCard(kind, person, src) {
  const o = owedTo(kind, person, DATA.payStubs, src);
  const closeBtn = `<button type="button" class="btn btn-ghost btn-sm js-paydone">Close</button>`;
  const truck = kind === "driver" ? (DATA.trucks || []).find((t) => t.id === person.assignedTruckId) : null;
  const known = o.waiting.filter((w) => w.amount).reduce((s, w) => s + w.amount, 0);
  return `<section class="card worker">
    <div class="worker-head">
      <div class="avatar">${esc((person.name || "?").trim().charAt(0).toUpperCase())}</div>
      <div style="flex:1;min-width:0">
        <b class="wname">${esc(person.name)}</b>
        <div class="muted">${kind === "driver" ? "Driver" + (truck ? " · " + esc(truck.plate) : "") : kind === "cane" ? "Cane manager" : "Passion manager"}${person.phone ? " · " + esc(person.phone) : ""}</div>
        <div class="chip-line">${esc(planText(kind, person))}</div>
        <div class="muted" style="margin-top:4px">Payout: ${payoutText(person)}</div>
      </div>
      ${closeBtn}
    </div>
    <div class="stat-strip">
      <div><span>Waiting</span><b>${ugx(known)}${o.waiting.length ? ` · ${o.waiting.length}` : ""}</b></div>
      <div><span>This week</span><b>${ugx(o.sums.week)}</b></div>
      <div><span>This month</span><b>${ugx(o.sums.month)}</b></div>
      <div><span>YTD</span><b>${ugx(o.sums.ytd)}</b></div>
    </div>
    <details class="card team-row pay-now" style="margin-top:12px">
      <summary><div class="avatar">＋</div><div style="flex:1"><b>Pay ${esc(String(person.name || "").split(" ")[0])}</b></div></summary>
      <form data-form="pay-worker" class="pay-form" style="margin-top:12px">
        <input type="hidden" name="kind" value="extra" /><input type="hidden" name="who" value="${kind}" /><input type="hidden" name="personId" value="${esc(person.id)}" />
        <div class="grid g2">
          <label class="lbl">Amount (UGX)<input class="field" name="amountUgx" required inputmode="numeric" placeholder="0" /></label>
          <label class="lbl">For<input class="field" name="forWhat" placeholder="e.g. October trips" /></label>
        </div>
        <div class="grid g2" style="margin-top:10px">${dateField("date", "Date paid")}</div>
        <div style="margin-top:10px">${payeeFields("payx", { ...profilePayee(person), name: profilePayee(person).name || person.name })}</div>
        <label class="check"><input type="checkbox" name="remember" value="1" checked /> Save these payout details</label>
        <button class="btn btn-primary wide" style="margin-top:10px">Confirm payment</button>
      </form>
    </details>
    ${profileForm(kind, person)}
    <p class="eyebrow" style="margin-top:14px">Waiting to be paid</p>
    ${o.waiting.length || o.upcoming.length ? o.waiting.concat(o.upcoming).map((w) => `<details class="pay-line due${w.early ? " early" : ""}">
      <summary>
        <div><b>${esc(w.title)}</b>${w.early ? ` <span class="badge blue">Due ${esc(fmtDay(w.dueOn))}</span>` : ""}<div class="muted">${esc(w.sub)}${w.date ? " · " + (w.kind === "trip" ? "delivered " : "") + fmtDay(w.date) : ""}</div></div>
        <div class="due-right"><b class="amt">${w.amount ? ugx(w.amount) : "Set amount"}</b><span class="btn ${w.early ? "btn-ghost" : "btn-primary"} btn-sm">${w.early ? "Pay early" : "Pay"}</span></div>
      </summary>
      ${payForm(kind, person, w)}
      ${w.kind === "month" && DATA.me.role === "admin" ? `<button type="button" class="btn btn-ghost btn-sm js-settle" data-person="${esc(person.id)}" data-ref="${esc(w.refId)}" data-title="${esc(w.title)}" style="margin-top:10px">Already paid outside the app</button>` : ""}
    </details>`).join("") : `<p class="muted" style="margin-top:6px">All paid up.</p>`}
    ${o.paid.length ? `<p class="eyebrow" style="margin-top:14px">Recently paid</p>${o.paid.slice(0, 5).map(paidLine).join("")}` : ""}
  </section>`;
}
function viewPayAdmin() {
  const biz = sessionStorage.getItem("payBiz") || "fleet";
  const users = (DATA.users || []).filter((u) => u.active !== false);
  const groups = {
    fleet: { title: "Fleet", kind: "driver", people: (DATA.drivers || []).filter((d) => !d.archived || owedTo("driver", d, DATA.payStubs, DATA).waiting.length), none: "No drivers yet. Add drivers on Fleet › Drivers." },
    cane: { title: "Cane", kind: "cane", people: users.filter((u) => u.role === "cane_manager"), none: "No cane manager login yet." },
    passion: { title: "Passion", kind: "passion", people: users.filter((u) => u.role === "passion_manager"), none: "No passion manager login yet." },
  };
  const counts = {};
  Object.entries(groups).forEach(([k, g]) => { counts[k] = g.people.reduce((n, p) => n + owedTo(g.kind, p, DATA.payStubs, DATA).waiting.length, 0); });
  const g = groups[biz] || groups.fleet;
  const allSums = paySums((DATA.payStubs || []).filter((s) => g.kind === "driver" ? s.role === "driver" : g.kind === "cane" ? s.role === "cane_manager" : s.role === "passion_manager"));
  return `
    <h1>Money</h1>
    ${moneyTabs("money-pay")}
    <div class="row" style="margin-top:16px;align-items:center">
      <div><h2 style="margin:0">Payroll</h2></div>
      <div class="seg">
        ${Object.entries(groups).map(([k, x]) => `<button type="button" class="seg-btn ${biz === k ? "on" : ""}" data-paybiz="${k}">${x.title}${counts[k] ? ` <span class="count">${counts[k]}</span>` : ""}</button>`).join("")}
      </div>
    </div>
    <p class="muted pay-sum">${g.title} paid this month <b>${ugx(allSums.month)}</b> · this year <b>${ugx(allSums.ytd)}</b></p>
    ${payPicker(g)}`;
}
function payPicker(g) {
  if (!g.people.length) return `<div class="card item muted" style="margin-top:12px">${g.none}</div>`;
  const key = "payPerson." + g.kind;
  const pick = sessionStorage.getItem(key) || "";
  const person = g.people.find((p) => p.id === pick);
  const owed = (p) => { const o = owedTo(g.kind, p, DATA.payStubs, DATA); return { n: o.waiting.length, amt: o.waiting.reduce((s, w) => s + (w.amount || 0), 0) }; };
  const who = g.kind === "driver" ? "driver" : "person";
  // what each person is due next, in words: "Salary · December · due 15 Dec", "2 loads"
  const next = (p) => { const o = owedTo(g.kind, p, DATA.payStubs, DATA); const w = o.waiting, u = o.upcoming || [];
    if (w.length) return w.length === 1 ? w[0].title + (w[0].dueOn ? " · due since " + fmtDay(w[0].dueOn) : "") : w.length + " things waiting";
    if (u.length) return u[0].title + " · due " + fmtDay(u[0].dueOn);
    return "Paid up"; };
  return `    ${person ? `<button type="button" class="btn btn-ghost btn-sm js-pickpay" data-id="" data-key="${key}" style="margin-top:12px">‹ All ${who === "driver" ? "drivers" : "people"}</button><div class="list" style="margin-top:10px">${workerCard(g.kind, person, DATA)}</div>` : `<div class="card" style="padding:4px 14px;margin-top:12px">${g.people.map((p) => { const o = owed(p); return `<button type="button" class="pay-line pick-row js-pickpay ${o.n ? "flash" : ""}" data-id="${esc(p.id)}" data-key="${key}"><div><b>${esc(p.name)}</b><div class="muted">${esc(next(p))}</div></div><b class="amt">${o.amt ? ugx(o.amt) : ""}</b></button>`; }).join("")}</div>`}`;
}

// ───────────── Worker "My pay" (driver, cane manager, passion manager) ─────────────
function myPayView(kind) {
  const person = kind === "driver" ? { ...(DATA.driver || {}), id: DATA.me.driverId, name: DATA.me.name } : DATA.me;
  const o = owedTo(kind, person, DATA.payStubs, DATA);
  const byMonth = {};
  o.paid.forEach((s) => { const k = String(s.paidAt || "").slice(0, 7) || "—"; (byMonth[k] = byMonth[k] || []).push(s); });
  return `
    <div class="grid g4 kpi4" style="margin-top:14px">
      <div class="card kpi"><span class="eyebrow">This week</span><b>${ugx(o.sums.week)}</b></div>
      <div class="card kpi"><span class="eyebrow">This month</span><b>${ugx(o.sums.month)}</b></div>
      <div class="card kpi steel"><span class="eyebrow">Year to date</span><b>${ugx(o.sums.ytd)}</b></div>
      <div class="card kpi gold"><span class="eyebrow">Waiting</span><b>${o.waiting.length}</b></div>
    </div>
    <div class="card item" style="margin-top:10px">
      <div class="row"><div><b>Your pay plan</b><p class="muted">${esc(planText(kind, person))}</p></div></div>
      <p class="muted" style="margin-top:4px">Paid to: ${payoutText(person)}</p>
    </div>
    <h2 style="margin:18px 0 0">Waiting to be paid</h2>
    <div class="list" style="margin-top:8px">
      ${o.waiting.length ? o.waiting.map((w) => { const j = kind === "driver" && w.kind === "trip" ? (DATA.jobs || []).find((x) => x.id === w.refId) : null; return j ? loadFold(j, `<span class="badge gold">Waiting</span>`, [["My pay", (w.amount ? ugx(w.amount) + " · " : "") + "waiting"]]) : `<div class="card pay-line due">
        <div><b>${esc(w.title)}</b><div class="muted">${esc(w.sub)}${w.date ? " · " + (w.kind === "trip" ? "delivered " : "") + fmtDay(w.date) : ""}</div></div>
        <div class="due-right"><span class="badge gold">Waiting</span>${w.amount ? `<b class="amt">${ugx(w.amount)}</b>` : ""}</div>
      </div>`; }).join("") : `<div class="card item muted">Nothing waiting. ${kind === "driver" ? "" : kind === "cane" ? "" : ""}</div>`}
    </div>
    <h2 style="margin:18px 0 0">Payments received</h2>
    ${Object.keys(byMonth).length ? Object.entries(byMonth).map(([m, list]) => `
      <div class="month-head"><b>${m === "—" ? "Earlier" : monthName(m)}</b><span>${ugx(list.reduce((s, x) => s + (x.amountUgx || 0), 0))}</span></div>
      ${kind === "driver" ? `<div class="list">${list.map((s) => { const l = paidLine(s); return l.includes("js-fold") ? l : `<div class="card" style="padding:4px 14px">${l}</div>`; }).join("")}</div>` : `<div class="card" style="padding:4px 14px">${list.map(paidLine).join("")}</div>`}`).join("") : `<div class="card item muted" style="margin-top:8px">No payments yet.</div>`}`;
}
function viewCanePay() {
  return `<h1>Cane</h1>${caneTabs("cane-pay")}<h2 style="margin:16px 0 0">My pay</h2>${myPayView("cane")}`;
}
function viewPassionPay() {
  return `<h1>Passion</h1>${farmTabs("passion-pay")}<h2 style="margin:16px 0 0">My pay</h2>${myPayView("passion")}`;
}
function bindMoney() {
  bindDocs();
  bindFlow();
  bindMoney2();
  bindTasks();
  bindSpend();
  bindTeam();
  bindDriverAdvance();
  bindPayee(document.querySelector(".worker") ? document : null);
  document.querySelectorAll("[data-paybiz]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("payBiz", b.dataset.paybiz); route(); }; });
  const pickPay = (key, id) => { if (id) sessionStorage.setItem(key, id); else sessionStorage.removeItem(key); route(); };
  document.querySelectorAll(".js-payperson").forEach((s) => { s.onchange = () => pickPay(s.dataset.key, s.value); });
  document.querySelectorAll(".js-pickpay").forEach((b) => { b.onclick = () => pickPay(b.dataset.key, b.dataset.id); });
  // only the pay amounts that belong to the chosen plan
  document.querySelectorAll("form[data-form=pay-profile] [name=payPlan]").forEach((sel) => {
    const f = sel.form;
    const sync = () => {
      const v = sel.value;
      f.querySelectorAll(".js-plan-trip").forEach((l) => { l.style.display = v === "month" ? "none" : ""; });
      f.querySelectorAll(".js-plan-month").forEach((l) => { l.style.display = v === "trip" ? "none" : ""; });
    };
    sel.addEventListener("change", sync); sync();
  });
  document.querySelectorAll(".js-paydone").forEach((b) => { b.onclick = () => { const s = document.querySelector(".js-payperson"); if (s) pickPay(s.dataset.key, ""); }; });
  // Opening one payment closes the others.
  document.querySelectorAll("details.pay-line").forEach((d) => {
    d.addEventListener("toggle", () => { if (d.open) document.querySelectorAll("details.pay-line").forEach((o) => { if (o !== d) o.open = false; }); });
  });
}

function weekKey(d) {
  const x = new Date(d + "T12:00:00");
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day);
  return x.toISOString().slice(0, 10);
}
function quarterKey(d) {
  const x = new Date(d + "T12:00:00");
  const q = Math.floor(x.getMonth() / 3) + 1;
  return x.getFullYear() + "-Q" + q;
}
function periodKey(d, mode) {
  const x = new Date(d + "T12:00:00");
  if (mode === "day") return d;
  if (mode === "month") return d.slice(0, 7);
  if (mode === "quarter") return quarterKey(d);
  if (mode === "year") return String(x.getFullYear());
  if (mode === "bi") {
    const start = new Date(weekKey(d) + "T12:00:00");
    if (Math.floor(start.getDate() / 14) % 2) start.setDate(start.getDate() - 7);
    return start.toISOString().slice(0, 10);
  }
  return weekKey(d);
}
function plBuckets(mode) {
  const cash = DATA.cash || [];
  const map = {};
  for (const c of cash) {
    if (!c.date) continue;
    const key = periodKey(c.date, mode);
    if (!map[key]) map[key] = { key, in: 0, out: 0, ins: [], outs: [] };
    if (c.direction === "in") { map[key].in += c.amountUgx || 0; map[key].ins.push(c); }
    else { map[key].out += c.amountUgx || 0; map[key].outs.push(c); }
  }
  return Object.values(map).sort((a, b) => a.key.localeCompare(b.key));
}
function plChart(rows) {
  const w = 560, h = 160, pad = 28;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.in, r.out)));
  const n = Math.max(rows.length, 1);
  const bw = (w - pad * 2) / n;
  const bars = rows.map((r, i) => {
    const x = pad + i * bw;
    const hi = Math.round((r.in / max) * (h - pad - 8));
    const ho = Math.round((r.out / max) * (h - pad - 8));
    const label = r.key.startsWith("20") && r.key.includes("Q") ? r.key.slice(2) : r.key.slice(5);
    return `<rect x="${x + 4}" y="${h - pad - hi}" width="${Math.max(6, bw / 2 - 6)}" height="${hi}" rx="3" fill="#163454"/>
      <rect x="${x + bw / 2}" y="${h - pad - ho}" width="${Math.max(6, bw / 2 - 6)}" height="${ho}" rx="3" fill="#f09018"/>
      <text x="${x + bw / 2}" y="${h - 8}" text-anchor="middle" font-size="9" fill="#102840">${label}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="160">${bars}</svg>
    <p class="muted"><span style="color:#163454">■</span> Income &nbsp; <span style="color:#f09018">■</span> Sent / spend</p>`;
}
function viewPL(mode) {
  const label = { day: "Daily", week: "Weekly", bi: "Bi weekly", month: "Monthly", quarter: "Quarterly", year: "Annually" };
  const names = { trucking: "Fleet", sugarcane: "Cane", passion: "Passion" };
  const books = ["trucking", "sugarcane", "passion"];
  const nowKey = periodKey(todayYmd(), mode);
  const rows = (DATA.cash || []).filter((c) => c.date && periodKey(c.date, mode) === nowKey);
  const sum = (list) => {
    const inn = list.filter((c) => c.direction === "in").reduce((s, c) => s + (c.amountUgx || 0), 0);
    const out = list.filter((c) => c.direction === "out").reduce((s, c) => s + (c.amountUgx || 0), 0);
    return { inn, out, net: inn - out };
  };
  const all = sum(rows);
  const block = (title, list) => {
    const s = sum(list);
    return `<p class="eyebrow" style="margin-top:16px">${title}</p>
      <div class="grid g3" style="margin-top:8px">
        <div class="card kpi"><span class="eyebrow">In</span><b>${ugx(s.inn)}</b></div>
        <div class="card kpi"><span class="eyebrow">Out</span><b>${ugx(s.out)}</b></div>
        <div class="card kpi gold"><span class="eyebrow">Net</span><b>${ugx(s.net)}</b></div>
      </div>`;
  };
  return `
    <h1>Period</h1>
    <select class="field" id="periodPick" aria-label="Time" style="max-width:280px">
      ${Object.entries(label).map(([k, v]) => `<option value="${k}" ${mode === k ? "selected" : ""}>${v}</option>`).join("")}
    </select>
    <p class="muted" style="margin-top:8px">${label[mode]} · ${nowKey}</p>
    ${block("All businesses", rows)}
    ${books.map((k) => block(names[k], rows.filter((c) => c.tag === k))).join("")}
    <div class="card" style="margin-top:14px;overflow:auto">
      <table>
        <thead><tr><th>Business</th><th>Date</th><th>Line</th><th></th></tr></thead>
        <tbody>
          ${rows.length ? rows.map((c) => `<tr>
            <td>${names[c.tag] || c.tag}</td>
            <td>${c.date}</td>
            <td>${c.note || c.category || ""}</td>
            <td style="text-align:right"><b>${c.direction === "in" ? "+" : "−"}${ugx(c.amountUgx)}</b></td>
          </tr>`).join("") : `<tr><td colspan="4" class="muted">None in this period</td></tr>`}
        </tbody>
      </table>
    </div>`;
}

function bind() {
  document.querySelectorAll(".js-settle").forEach((b) => { b.onclick = async () => {
    if (!(await askYes(`Mark ${b.dataset.title} as already paid? Nothing is added to money out.`, "Mark as paid"))) return;
    try { await act("settle_pay", { personId: b.dataset.person, refId: b.dataset.ref }); toast("Marked as paid"); } catch (e) {}
  }; });
  document.querySelectorAll("[data-todotab]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("todoTab", b.dataset.todotab); route(); }; });
  const bb = document.getElementById("backBtn"); if (bb) bb.onclick = goBack;
  bindWizard();
  bindDaily();
  document.querySelectorAll(".js-newexpense").forEach((b) => { b.onclick = () => openExpense({ day: b.dataset.day }); });
  document.querySelectorAll("[data-mhview]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("mhView", b.dataset.mhview); route(); }; });
  document.querySelectorAll(".mx-filters").forEach((d) => { d.ontoggle = () => sessionStorage.setItem("mxF", d.open ? "1" : "0"); });
  if (sessionStorage.getItem("openExpense") === "1") { sessionStorage.removeItem("openExpense"); setTimeout(() => openExpense(), 0); }
  bindCal();
  applyCalDate();
  bindBookings();
  bindFolds();
  document.querySelectorAll(".js-fuelok").forEach((b) => { b.onclick = () => act("save_truck", { id: b.dataset.id, fuelCheckedAt: todayYmd() }); });
  document.querySelectorAll(".js-alladv").forEach((l) => { l.onclick = () => { sessionStorage.setItem("advBiz", l.dataset.biz); sessionStorage.setItem("advSt", "all"); }; });
  document.querySelectorAll(".js-advf").forEach((el) => { el.onchange = () => { sessionStorage.setItem(el.dataset.k, el.value); route(); }; });
  document.querySelectorAll(".js-adddriver").forEach((a) => { a.onclick = () => sessionStorage.setItem("openAddLogin", "1"); });
  if (document.querySelector("details.team-row.add[open]")) sessionStorage.removeItem("openAddLogin");
  document.querySelectorAll("[data-owedtab]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("owedTab", b.dataset.owedtab); route(); }; });
  document.querySelectorAll(".js-buyerpaid").forEach((b) => { b.onclick = () => openBuyerPaid(b.dataset.id); });
  document.querySelectorAll(".js-owedpay").forEach((a) => { a.onclick = () => sessionStorage.setItem("owedTab", "pay"); });
  document.querySelectorAll("[data-mprof]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("mprofBiz", b.dataset.mprof); if (b.dataset.mproffleet) sessionStorage.setItem("mprofFleet", b.dataset.mproffleet); route(); }; });
  bindSrcSplit(document);
  document.querySelectorAll(".js-editpay").forEach((b) => { b.onclick = () => openEditPay(b.dataset.id); });
  document.querySelectorAll("[data-insptab]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("inspTab", b.dataset.insptab); route(); }; });
  document.querySelectorAll(".js-torepair").forEach((b) => { b.onclick = async () => { try { await act("report_issue", { truckId: b.dataset.truck, title: b.dataset.title, severity: b.dataset.sev, inspectionId: b.dataset.insp, part: b.dataset.part }); } catch (e) {} }; });
  document.querySelectorAll(".js-reviewed").forEach((b) => { b.onclick = async () => { try { await act("review_inspection", { id: b.dataset.id }); } catch (e) {} }; });
  document.querySelectorAll(".js-norepair").forEach((b) => { b.onclick = async () => { if (!(await askYes("Close this without a repair?"))) return; try { await act("reply_issue", { id: b.dataset.id, text: "No repair needed", close: true }); } catch (e) {} }; });
  bindPartForms();
  document.querySelectorAll(".js-unshop").forEach((b) => { b.onclick = async () => { try { await act("unshop_issue", { id: b.dataset.id }); toast("Moved back to Inspections"); } catch (e) {} }; });
  document.querySelectorAll(".js-partq").forEach((x) => { x.oninput = () => { sessionStorage.setItem("partQ", x.value); const pos = x.selectionStart; route(); const y = document.querySelector(".js-partq"); if (y) { y.focus(); try { y.setSelectionRange(pos, pos); } catch (e) {} } }; });
  document.querySelectorAll("[data-reptab]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("repTab", b.dataset.reptab); route(); }; });
  document.querySelectorAll(".js-basis").forEach((g) => { const f = g.closest("form"); g.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => {
    g.querySelectorAll("[data-v]").forEach((x) => x.classList.toggle("on", x === b)); f.payBasis.value = b.dataset.v;
    const count = b.dataset.v === "count"; f.querySelector(".js-one").hidden = count; f.querySelector(".js-count").hidden = !count;
    f.rateUgx.required = !count; f.ratePerTrip.required = count; f.dispatchEvent(new Event("input")); }; }); });
  document.querySelectorAll(".js-addtrip").forEach((b) => { b.onclick = async () => {
    b.disabled = true; b.textContent = "Saving…";
    const pos = await new Promise((r) => { if (!navigator.geolocation) return r(null); navigator.geolocation.getCurrentPosition((p) => r(p.coords), () => r(null), { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }); });
    try { await act("add_trip", { id: b.dataset.id, lat: pos ? pos.latitude : "", lng: pos ? pos.longitude : "" }); if (navigator.vibrate) navigator.vibrate(60); toast("Trip saved"); } catch (e) { b.disabled = false; b.textContent = "＋1 trip"; }
  }; });
  document.querySelectorAll(".js-addtrips").forEach((b) => { b.onclick = () => { const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16); openSheet({ title: "Add trips", sub: "Trips done that weren't tapped",
    body: `<div class="grid g2"><label class="lbl">How many trips<input class="field" name="count" inputmode="numeric" required value="1" /></label><label class="lbl">When<input class="field" type="datetime-local" name="at" required value="${now}" max="${now}" /></label></div>`,
    submit: "Add trips", onSubmit: async (fd) => { await act("add_trip", { id: b.dataset.id, count: fd.count, at: fd.at }); toast((Number(fd.count) || 1) + " trip" + (Number(fd.count) > 1 ? "s" : "") + " added"); } }); }; });
  document.querySelectorAll(".js-pertrip").forEach((b) => { b.onclick = () => { const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16); openSheet({ title: "Paid per trip", sub: "Client pays for each trip",
    body: `<div class="grid g2"><label class="lbl">Client pays per trip (UGX)<input class="field" name="ratePerTrip" inputmode="numeric" required /></label><label class="lbl">Driver gets per trip (UGX)<input class="field" name="driverPerTrip" inputmode="numeric" /></label><label class="lbl">Trips done<input class="field" name="tripsDone" inputmode="numeric" value="0" /></label><label class="lbl">When<input class="field" type="datetime-local" name="at" value="${now}" max="${now}" /></label></div>
      <label class="check" style="margin-top:10px"><input type="checkbox" name="clientFuel" value="1" checked /> Client gives the fuel</label>
      <label class="lbl" style="margin-top:10px">Fuel the client gave (UGX)<input class="field" name="clientFuelUgx" inputmode="numeric" placeholder="Optional" /></label>`,
    submit: "Save", onSubmit: (fd) => act("make_per_trip", { id: b.dataset.id, ...fd }) }); }; });
  document.querySelectorAll(".js-cfuel").forEach((a) => { a.onclick = (e) => { e.preventDefault(); openSheet({ title: "Fuel the client gave", sub: "For the record · not counted as income or cost",
    body: `<label class="lbl">Amount (UGX)<input class="field" name="clientFuelUgx" inputmode="numeric" value="${esc(a.dataset.v)}" /></label>`,
    submit: "Save", onSubmit: (fd) => act("set_client_fuel", { id: a.dataset.id, clientFuelUgx: fd.clientFuelUgx }) }); }; });
  document.querySelectorAll(".js-undotrip").forEach((b) => { b.onclick = async () => { if (!(await askYes("Remove your last trip?"))) return; try { await act("undo_trip", { id: b.dataset.id }); toast("Last trip removed"); } catch (e) {} }; });
  document.querySelectorAll(".js-endtrips").forEach((b) => { b.onclick = async () => { if (!(await askYes("Close today's trips? No more trips can be added by the driver."))) return; try { await act("end_trips", { id: b.dataset.id }); } catch (e) {} }; });
  document.querySelectorAll(".js-oktrip").forEach((b) => { b.onclick = async () => { try { await act("approve_trip", { id: b.dataset.id, tripId: b.dataset.trip }); } catch (e) {} }; });
  document.querySelectorAll(".js-rmtrip").forEach((b) => { b.onclick = async (e) => { e.preventDefault(); if (!(await askYes("Remove this trip?"))) return; try { await act("remove_trip", { id: b.dataset.id, tripId: b.dataset.trip }); } catch (err) {} }; });
  document.querySelectorAll(".js-misstrip").forEach((b) => { b.onclick = () => openSheet({ title: "Add a trip you forgot", sub: "The office confirms it before it counts for pay",
    body: `<label class="lbl">About what time?<input class="field" type="datetime-local" name="at" required value="${new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}" max="${new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}" /></label>`,
    submit: "Send to office", onSubmit: (fd) => act("add_trip", { id: b.dataset.id, at: fd.at }) }); });
  document.querySelectorAll(".js-editwork").forEach((r) => { r.onclick = () => openEditWork(r.dataset.id); });
  document.querySelectorAll(".js-editsale").forEach((r) => { r.onclick = () => openEditSale(r.dataset.id); });
  document.querySelectorAll(".js-taxm").forEach((el) => { el.onchange = () => { sessionStorage.setItem("taxMonth", el.value); route(); }; });
  document.querySelectorAll(".js-taxcsv").forEach((b) => { b.onclick = taxCsv; });
  document.querySelectorAll(".js-lpf").forEach((el) => { el.onchange = () => { sessionStorage.setItem(el.dataset.k, el.value); route(); }; });
  document.querySelectorAll("[data-lpset]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("lpSt", b.dataset.lpset); route(); }; });
  document.querySelectorAll(".js-lpopen").forEach((a) => { a.onclick = () => { sessionStorage.setItem("lpOpen", a.dataset.id); sessionStorage.setItem("mprofBiz", "fleet"); sessionStorage.setItem("mprofFleet", "load"); sessionStorage.setItem("lpPer", "all"); sessionStorage.setItem("lpTruck", ""); sessionStorage.setItem("lpSt", ""); }; });
  { const id = sessionStorage.getItem("lpOpen"); const h = id && document.querySelector(`.lp-h[data-jid="${CSS.escape(id)}"]`);
    if (h) { sessionStorage.removeItem("lpOpen"); const btn = h.closest(".js-fold-btn"); if (btn && btn.getAttribute("aria-expanded") !== "true") btn.click(); setTimeout(() => btn && btn.scrollIntoView({ block: "start", behavior: "smooth" }), 60); } }
  document.querySelectorAll(".js-matby").forEach((g) => {
    const f = g.closest("form"); if (!f) return;
    g.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => {
      g.querySelectorAll("[data-v]").forEach((x) => x.classList.toggle("on", x === b));
      f.materialBy.value = b.dataset.v; const box = f.querySelector(".js-matcost"); if (box) { box.hidden = b.dataset.v !== "us"; if (!box.hidden) box.querySelector("input").focus(); }
      f.dispatchEvent(new Event("input"));
    }; });
  });
  { const f = document.querySelector("form[data-form=job]"), out = f && f.querySelector(".js-nl-profit");
    if (out) { const calc = () => {
      const fake = { rateUgx: Number(String(f.rateUgx.value).replace(/\D/g, "")) || 0, materialBy: f.materialBy.value, materialCostUgx: Number(String(f.materialCostUgx.value).replace(/\D/g, "")) || 0, fuelCostUgx: Number(String((f.querySelector(".js-fuel") || {}).value || "").replace(/\D/g, "")) || 0, km: Number(f.km.value) || 0, driverId: f.driverId ? f.driverId.value : "", truckId: f.truckId ? f.truckId.value : "", startDate: todayYmd() };
      if (!fake.rateUgx) { out.innerHTML = ""; return; }
      const lp = loadProfit(fake);
      out.innerHTML = `<p class="form-step">Expected profit</p>${profitBreakdown(lp)}`;
    }; f.addEventListener("input", () => setTimeout(calc, 0)); f.addEventListener("change", () => setTimeout(calc, 0)); calc(); } }
  document.querySelectorAll("[data-sendtag]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("advSendTag", b.dataset.sendtag); sessionStorage.setItem("advSendOpen", "1"); sessionStorage.removeItem("advSendTo"); route(); sessionStorage.removeItem("advSendOpen"); }; });
  { const to = sessionStorage.getItem("advSendTo"); const card = document.querySelector(".js-sendcard");
    if (to && card) { const sel = card.querySelector("select[name=driverId], select[name=toUserId]"); if (sel) { sel.value = to; sel.dispatchEvent(new Event("change")); } sessionStorage.removeItem("advSendTo"); setTimeout(() => card.scrollIntoView({ block: "start", behavior: "smooth" }), 50); } }
  document.querySelectorAll(".js-sendto").forEach((l) => { l.onclick = () => { sessionStorage.setItem("advSendTag", l.dataset.tag); sessionStorage.setItem("advSendTo", l.dataset.to); }; });
  document.querySelectorAll(".js-bizmoney").forEach((l) => { l.onclick = () => { sessionStorage.setItem("flowBiz", l.dataset.biz); }; });
  document.querySelectorAll("[data-advset]").forEach((b) => { b.onclick = () => { sessionStorage.setItem(b.dataset.advset, b.dataset.v); route(); }; });
  document.querySelectorAll("[data-bizper]").forEach((b) => { b.onclick = () => { sessionStorage.setItem(b.dataset.key, b.dataset.bizper); route(); }; });
  document.querySelectorAll("[data-profitper]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("profitPer", b.dataset.profitper); route(); }; });
  document.querySelectorAll("[data-jobsrc]").forEach((b) => { b.onclick = () => { sessionStorage.setItem("jobSrc", b.dataset.jobsrc); route(); }; });
  document.querySelectorAll(".js-openbk").forEach((b) => { b.onclick = () => {
    const bk = (DATA.bookings || []).find((x) => x.ref === b.dataset.ref);
    if (bk && bk.jobId) { sessionStorage.setItem("bkOnly", bk.ref); if (location.hash === "#trucks-book") route(); else location.hash = "#trucks-book"; return; }
    sessionStorage.removeItem("bkOnly");
    const tab = bk && ["declined", "client_declined"].includes(bk.status) ? "closed" : "open";
    sessionStorage.setItem("bkTab", tab); sessionStorage.setItem("bkOpen", b.dataset.ref); location.hash = "#trucks-book";
  }; });
  const bkOpen = sessionStorage.getItem("bkOpen");
  if (bkOpen && location.hash === "#trucks-book") { const el = document.getElementById("bk-" + bkOpen); if (el) setTimeout(() => el.scrollIntoView({ block: "start", behavior: "smooth" }), 50); sessionStorage.removeItem("bkOpen"); }
  document.querySelectorAll(".js-tripset").forEach((sel) => { sel.onchange = () => act("update_job", { id: sel.dataset.id, status: sel.value }); });
  bindLoadFromBooking();
  document.querySelectorAll("form[data-form=inspect] .mark").forEach((lab) => {
    lab.onclick = (e) => {
      e.preventDefault();
      const box = lab.closest(".inspect-part");
      const again = lab.classList.contains("on"); // tap the chosen answer again to clear it
      box.querySelectorAll(".mark").forEach((c) => { c.classList.remove("on"); c.querySelector("input").checked = false; });
      const val = again ? "" : lab.querySelector("input").value;
      if (!again) { lab.classList.add("on"); lab.querySelector("input").checked = true; }
      const shot = box.querySelector(".js-shot");
      if (shot) { shot.style.display = (val === "warn" || val === "fail") ? "" : "none"; if (!val || val === "pass") shot.value = ""; }
      showVoiceIfBad(lab.closest("form"));
      inspCount(lab.closest("form"));
    };
  });
  document.querySelectorAll(".js-clear-all").forEach((b) => { b.onclick = async () => {
    const form = b.closest("form");
    if (!(await askYes("Clear every answer and start again?"))) return;
    form.querySelectorAll(".inspect-part").forEach((box) => { box.querySelectorAll(".mark").forEach((c) => { c.classList.remove("on"); c.querySelector("input").checked = false; }); const s = box.querySelector(".js-shot"); if (s) { s.style.display = "none"; s.value = ""; } });
    showVoiceIfBad(form); inspCount(form);
  }; });
  document.querySelectorAll(".js-all-ok").forEach((b) => { b.onclick = async () => {
    const form = b.closest("form");
    if (!(await askYes("Mark every part OK? Only do this after checking the truck."))) return;
    form.querySelectorAll(".inspect-part").forEach((box) => { if (box.querySelector("input[type=radio]:checked")) return; const l = box.querySelector(".mark.pass"); box.querySelectorAll(".mark").forEach((c) => c.classList.remove("on")); l.classList.add("on"); l.querySelector("input").checked = true; });
    showVoiceIfBad(form); inspCount(form);
  }; });
  document.querySelectorAll(".js-paid").forEach((b) => { b.onclick = () => openJobPaid(b.dataset.id); });
  document.querySelectorAll("[data-act-sheet=seller]").forEach((b) => { b.onclick = () => openSellerPaid(b.dataset.id); });
  const ASK = { trash_job: "Move this load to the trash?", purge_job: "Delete this load for good? This can't be undone.", purge_booking: "Delete this booking for good? This can't be undone.", trash_booking: "Move this booking to the trash?", decline_advance: "Decline this request?", remove_device: "Remove this phone? The person will need approval again.", delete_pay: "Delete this payment? It comes off the payroll and Money out. A trip it paid for shows as waiting again.", remove_driver: "Remove this driver? Their login stops working and their truck is freed. Past loads and pay stay in the records.", reject_device: "Reject this phone?" };
  document.querySelectorAll("[data-act]").forEach((btn) => {
    btn.onclick = async () => (ASK[btn.dataset.act] && !(await askYes(ASK[btn.dataset.act]))) ? null : act(btn.dataset.act, { id: btn.dataset.id, status: btn.dataset.status, refId: btn.dataset.ref, kind: btn.dataset.kind, amountUgx: btn.dataset.amount, personId: btn.dataset.person, personName: btn.dataset.name, month: btn.dataset.month, floatId: btn.dataset.float, userId: btn.dataset.user, deviceId: btn.dataset.device, label: btn.dataset.label });
  });
  const cargoSel = document.querySelector(".js-cargo");
  const cargoOther = document.querySelector(".js-cargo-other");
  if (cargoSel && cargoOther) {
    cargoSel.onchange = () => {
      cargoOther.style.display = cargoSel.value === "Other" ? "" : "none";
      if (cargoSel.value !== "Other") cargoOther.value = "";
    };
  }
  const typeAcre = $("#type-acre");
  const typeTrip = $("#type-trip");
  if (typeAcre) {
    const setType = (t) => {
      const form = document.querySelector("[data-form=cane]");
      form.type.value = t;
      document.querySelectorAll(".acre-only").forEach((el) => (el.style.display = t === "acre" ? "grid" : "none"));
      document.querySelectorAll(".trip-only").forEach((el) => (el.style.display = t === "trip" ? "grid" : "none"));
      typeAcre.className = "btn " + (t === "acre" ? "btn-primary" : "btn-ghost");
      typeTrip.className = "btn " + (t === "trip" ? "btn-primary" : "btn-ghost");
    };
    typeAcre.onclick = () => setType("acre");
    typeTrip.onclick = () => setType("trip");
    const hint = () => {
      const form = document.querySelector("[data-form=cane]");
      if (!$("#fuelHint") || !form.transportKm) return; // estimate box not on this form
      const f = fuelOf(Number(form.transportKm.value) || 0, Number(form.kmPerLitre.value) || 0, Number(form.dieselUgxPerLitre.value) || 0);
      const expected = form.type.value === "acre"
        ? Number(form.acres.value || 0) * Number(form.expectedTonnesPerAcre.value || 0)
        : Number(form.tripsAgreed.value || 0) * Number(form.expectedTonnesPerTrip.value || 0);
      $("#fuelHint").textContent = `${f.litres} L · ${ugx(f.fuelUgx)} diesel · about ${expected} t expected`;
    };
    document.querySelector("[data-form=cane]").addEventListener("input", hint);
    hint();
  }
  document.querySelectorAll("[data-block]").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("[data-block]").forEach((b) => b.classList.remove("on"));
      btn.classList.add("on");
      const form = btn.closest("form");
      if (form) form.blockId.value = btn.dataset.block;
    };
  });
  document.querySelectorAll("button[data-tag]:not([data-doctype])").forEach((btn) => {
    const f = btn.closest("form");
    if (!f || !f.tag || f.dataset.form === "advance" || f.dataset.form === "doc") return;
    btn.onclick = () => {
      f.querySelectorAll("button[data-tag]").forEach((b) => b.classList.remove("on"));
      btn.classList.add("on");
      f.tag.value = btn.dataset.tag;
    };
  });
  document.querySelectorAll("form[data-form]").forEach((form) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(form).entries());
      const kind = form.dataset.form;
      if (kind === "pay-driver") {
        if (!fd.amountUgx) { notice("Enter the pay amount"); return; }
        await act("pay_stub", { id: form.dataset.id, jobId: form.dataset.id, amountUgx: fd.amountUgx, phone: fd.phone, status: "paid" });
        location.hash = "#money-pay";
      } else if (kind === "book-quote") {
        await act("quote_booking", fd);
      } else if (kind === "pricing") {
        await act("save_pricing", fd);
      } else if (kind === "move-advance") {
        if (!(await askYes("Move this leftover? It becomes a new float for that person, who confirms receiving it."))) return;
        await act("move_advance", { id: form.dataset.id, to: fd.to, note: fd.note });
      } else if (kind === "payinfo") {
        await act("save_payinfo", fd);
      } else if (kind === "book-decline") {
        await act("decline_booking", fd);
      } else if (kind === "job") {
        await act("create_job", fd);
        const fromBk = !!fd.bookingId;
        sessionStorage.removeItem("jobFromBooking");
        location.hash = "#trucks-jobs";
      } else if (kind === "save-truck") {
        await act("save_truck", fd);
        location.hash = "#trucks";
      } else if (kind === "save-driver") {
        const file = form.querySelector("[name=licensePhoto]") && form.querySelector("[name=licensePhoto]").files[0];
        if (file) fd.licensePhoto = await compressPhoto(file);
        await act("save_driver", fd);
        location.hash = "#trucks-drivers";
      } else if (kind === "driver-load") {
        await act("create_job", fd);
        location.hash = "#drive-jobs";
      } else if (kind === "scale") {
        const file = form.querySelector("[name=ticket]").files[0];
        if (!file) { notice("Add the scale ticket"); return; }
        const scaleTicket = await compressPhoto(file);
        await act("log_scale", { id: form.dataset.id, tonnes: fd.tonnes, scaleTicket });
      } else if (kind === "invoice") {
        const file = form.querySelector("[name=invoice]").files[0];
        if (!file) { notice("Add the invoice"); return; }
        const invoice = await compressPhoto(file);
        await act("log_invoice", { id: form.dataset.id, amountUgx: fd.amountUgx, paidNow: fd.paidNow, invoice });
      } else if (kind === "inspect") {
        const items = {};
        const photos = {};
        form.querySelectorAll(".inspect-part").forEach((box) => {
          const id = box.dataset.part;
          const val = (box.querySelector("input[type=radio]:checked") || {}).value || "";
          items[id] = val;
        });
        const missing = Object.keys(items).filter((k) => !items[k]);
        if (missing.length) { notice("Check every part first. " + missing.length + " not checked yet."); const first = form.querySelector(`.inspect-part[data-part="${missing[0]}"]`); if (first) first.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
        const need = Object.keys(items).filter((k) => items[k] === "warn" || items[k] === "fail");
        const files = [...form.querySelectorAll(".js-shot")];
        for (const inp of files) {
          const id = inp.dataset.part;
          if (!need.includes(id)) continue;
          if (!inp.files || !inp.files[0]) continue; // photos are optional
          photos[id] = await new Promise((res, rej) => {
            compressPhoto(inp.files[0]).then(res, rej); // small photos keep the books light
          });
        }
        const voice = need.length ? fd.voice || "" : "";
        await act("submit_inspect", { truckId: DATA.truck?.id, odometerKm: fd.odometerKm, note: fd.note, items, photos, voice, voiceSec: fd.voiceSec, partNames: Object.fromEntries(need.map((k) => [k, (k.startsWith("tyre_") ? "Tyre " + partName(k).toLowerCase() : partName(k))])) });
        window.__issueMedia = { photos: [], voice: "", sec: 0 };
        location.hash = "#drive-report";
      } else if (kind === "fuel") {
        const rf = form.querySelector(".use-photo") && form.querySelector(".use-photo").files[0];
        const photo = rf ? await compressPhoto(rf) : "";
        try { await act("log_fuel", { ...fd, truckId: DATA.truck?.id, photo }); } catch (err) { return; }
      } else if (kind === "cane") {
        await act("create_cane_buy", fd);
        location.hash = "#cane";
      } else if (kind === "mill") {
        await act("record_mill", { id: form.dataset.id, millTonnes: fd.millTonnes, millPriceUgx: fd.millPriceUgx || undefined });
      } else if (kind === "cane-sale") {
        await act("create_cane_sale", fd);
        location.hash = "#cane-sell";
      } else if (kind === "cane-expense") {
        await act("log_cane_expense", fd);
        location.hash = "#cane-spend";
      } else if (kind === "money-request") {
        const lines = [...form.querySelectorAll(".req-line")].map((row) => ({
          activity: row.querySelector("[name=activity]").value,
          amountUgx: row.querySelector(".req-amt").value,
        }));
        await act("request_money", { tag: fd.tag || "sugarcane", note: fd.note, lines });
        location.hash = "#cane-spend";
      } else if (kind === "harvest") {
        await act("log_farm_work", { ...fd, kind: "harvest" });
      } else if (kind === "field") {
        await act("log_farm_work", fd);
      } else if (kind === "farm-work") {
        await act("log_farm_work", fd);
      } else if (kind === "sale") {
        try { await act("create_fruit_sale", fd); }
        catch (err) { notice(err.message); return; }
      } else if (kind === "capital") {
        try { await act("save_capital", fd); } catch (err) { notice(err.message); return; }
        toast("Capital saved");
      } else if (kind === "cash") {
        await act("add_cash", fd);
      } else if (kind === "spend") {
        if (fd.tag === "trucking" && fd.activity === "to_driver") {
          if (!fd.driverId) { notice("Choose the driver receiving the float"); return; }
          try { await act("send_float", { ...fd, toDriverId: fd.driverId }); } catch (err) { return; }
        } else {
          try { await act("add_cash", { ...fd, direction: "out", category: fd.activity }); } catch (err) { return; }
        }
        location.hash = "#money-spend";
      } else if (kind === "direct-spend") {
        try { await act("log_direct_spend", fd); } catch (err) { return; }
      } else if (kind === "pay-seller") {
        try { await act("pay_seller", { id: form.dataset.id, source: fd.source || "" }); } catch (err) { return; }
      } else if (kind === "doc") {
        const inp = form.querySelector(".js-doc-file");
        let file = inp.dataset.src || "";
        if (!file && inp.files && inp.files[0]) file = await readDocFile(inp.files[0]);
        if (!file) { notice("Attach a photo or PDF of the document"); return; }
        try { await act("save_doc", { ...fd, tag: form.dataset.tag, file, fileName: inp.dataset.name || "", mime: inp.dataset.mime || "" }); } catch (err) { return; }
      } else if (kind === "finalize-request") {
        try { await act("finalize_request", { id: form.dataset.id }); } catch (err) { return; }
      } else if (kind === "taxinfo") {
        try { await act("save_taxinfo", { ...fd, tags: [...form.querySelectorAll("[name=tag]:checked")].map((x) => x.value).join(",") }); } catch (err) { return; }
        toast("Tax details saved");
      } else if (kind === "client-tax") {
        try { await act("save_client_tax", { ...fd, id: form.dataset.id }); } catch (err) { return; }
      } else if (kind === "set-efris") {
        try { await act("set_efris", { ...fd, ref: form.dataset.ref, id: form.dataset.id, floatId: form.dataset.float }); } catch (err) { return; }
        toast("E-receipt added");
      } else if (kind === "load-costs") {
        try { await act("save_load_costs", { ...fd, id: form.dataset.id }); } catch (err) { return; }
        sessionStorage.setItem("lpOpen", form.dataset.id);
      } else if (kind === "advance") {
        try { await act("send_float", { ...fd, toDriverId: fd.driverId }); } catch (err) { return; }
      } else if (kind === "close-advance") {
        try { await act("close_advance", { ...fd, id: form.dataset.id }); } catch (err) { return; }
      } else if (kind === "request-advance") {
        try { await act("request_advance", fd); } catch (err) { return; }
      } else if (kind === "login") {
        if (fd.activeSent) fd.active = fd.active ? "1" : "0";
        try { await act("save_login", fd); } catch (err) { return; }
      } else if (kind === "pay-worker") {
        try { await act("pay_worker", fd); } catch (err) { return; }
      } else if (kind === "pay-profile") {
        await act("save_pay_profile", fd);
      } else if (kind === "worker-spend") {
        const file = form.querySelector(".use-photo") && form.querySelector(".use-photo").files[0];
        const photo = file ? await compressPhoto(file) : "";
        const a = Number(String(fd.amountUgx).replace(/[^\d.]/g, "")) || 0, opt = form.querySelector(".js-src").selectedOptions[0], left = fd.source ? Number(opt && opt.dataset.left) || 0 : 0;
        try { await act("log_spend", { ...fd, photo }); } catch (err) { return; }
        toast(!fd.source ? "Saved · cash on hand" : a > left ? `${ugx(left)} from the float · ${ugx(a - left)} cash on hand` : `Saved · ${ugx(left - a)} left on the float`);
      } else if (kind === "float-use") {
        const file = form.querySelector(".use-photo") && form.querySelector(".use-photo").files[0];
        let photo = "";
        if (file) photo = await compressPhoto(file);
        try { await act("log_float_use", { ...fd, id: form.dataset.id, photo }); } catch (err) { return; }
        location.hash = "#drive-money";
      } else if (kind === "trip-result") {
        await act("log_trip_result", { id: form.dataset.id, tonnesDelivered: fd.tonnesDelivered, payPerTonne: fd.payPerTonne });
      } else if (kind === "fleet-task") {
        const parts = [...form.querySelectorAll("input[name=parts]:checked")].map((i) => i.value);
        const partNames = {}; form.querySelectorAll("input[name=parts]:checked").forEach((i) => { partNames[i.value] = i.dataset.name; });
        if (!parts.length && !String(fd.instructions || "").trim()) { notice("Pick the parts to check or write instructions for the driver"); return; }
        try { await act("create_fleet_task", { ...fd, parts, partNames }); } catch (err) { return; }
        location.hash = "#trucks-work";
      } else if (kind === "task-back") {
        try { await act("review_fleet_task", { id: form.dataset.id, decision: "back", reason: fd.reason }); } catch (err) { return; }
      } else if (kind === "task-reply") {
        const items = {}, photos = {};
        const boxes = [...form.querySelectorAll(".task-part")];
        for (const box of boxes) {
          const p = box.dataset.part;
          const v = (box.querySelector("input[type=radio]:checked") || {}).value;
          if (!v) { notice("Mark " + box.querySelector(".tp-name").textContent + ": OK, needs attention, or not OK"); return; }
          items[p] = v;
        }
        for (const inp of form.querySelectorAll(".js-part-photo")) {
          const p = inp.dataset.part;
          if (p !== "work" && items[p] === "pass") continue;
          let src = inp.dataset.src || "";
          if (!src && inp.files && inp.files[0]) src = await compressPhoto(inp.files[0]);
          if (src) photos[p] = src;
          else if (form.dataset.needphoto === "1") { notice("Add a photo" + (p === "work" ? " of the work" : " for " + (inp.closest(".task-part").querySelector(".tp-name").textContent))); return; }
        }
        const vb = form.querySelector(".js-voice-if-bad"), voiceOn = !vb || !vb.hidden;
        try { await act("complete_fleet_task", { id: form.dataset.id, items, photos, voice: voiceOn ? fd.voice || "" : "", voiceSec: voiceOn ? fd.voiceSec : 0, driverNote: fd.driverNote, odometerKm: fd.odometerKm }); } catch (err) { return; }
        location.hash = "#drive-tasks";
      } else if (kind === "service") {
        await act("log_service", fd);
      } else if (kind === "issue") {
        const media = window.__issueMedia || { photos: [], voice: "", sec: 0 };
        if (!fd.title && !fd.note && !media.voice && !media.photos.length) {
          notice("Add a photo, a voice note, or a short line.");
          return;
        }
        await act("report_issue", {
          ...fd,
          title: fd.title || "Truck report",
          photos: media.photos,
          voice: media.voice,
          voiceSec: media.sec,
        });
        window.__issueMedia = { photos: [], voice: "", sec: 0 };
      } else if (kind === "add-repair") {
        try { await act("report_issue", { truckId: fd.truckId, title: fd.title, note: fd.note, severity: fd.urgent ? "urgent" : "normal" }); } catch (err) { return; }
        sessionStorage.setItem("repTab", "fix"); toast("Added to To fix");
      } else if (kind === "repair") {
        if (form.dataset.busy) return; form.dataset.busy = "1"; const sb = form.querySelector("button.btn-primary"); if (sb) { sb.disabled = true; sb.textContent = "Saving…"; }
        try { await act("repair_issue", { ...fd, id: form.dataset.id, parts: readParts(form) }); } catch (err) { delete form.dataset.busy; if (sb) { sb.disabled = false; sb.textContent = "Save repair"; } return; }
        toast("Repair saved");
      } else if (kind === "repair-edit") {
        try { await act("edit_repair", { ...fd, id: form.dataset.id, parts: readParts(form) }); } catch (err) { return; }
        toast("Repair updated");
      } else if (kind === "reply-issue") {
        await act("reply_issue", { id: form.dataset.id, text: fd.text, close: fd.close === "1" || form.close === form.querySelector("[name=close]") && document.activeElement === form.querySelector("[name=close]") });
      } else if (kind === "complete-task") {
        await act("complete_fleet_task", { id: form.dataset.id, driverNote: fd.driverNote });
      }
    };
  });
  bindMedia();
  bindRouteCalc();
  const flowBiz = document.getElementById("flowBiz");
  if (flowBiz) flowBiz.onchange = () => { location.hash = ({"":"#money",trucking:"#money-fleet",sugarcane:"#money-cane",passion:"#money-passion"})[flowBiz.value] || "#money"; };
  const period = document.getElementById("periodPick");
  if (period) period.onchange = () => { sessionStorage.setItem("period", period.value); route(); };
  const periodScope = document.getElementById("periodScope");
  if (periodScope) periodScope.onchange = () => { sessionStorage.setItem("periodScope", periodScope.value); route(); };
  const saleT = $("#saleT");
  const saleP = $("#saleP");
  const saleSum = $("#saleSum");
  const saleCut = $("#saleCut");
  if (saleCut) saleCut.addEventListener("input", () => { saleCut.dataset.typed = saleCut.value ? "1" : ""; });
  const sumSale = () => {
    if (!saleSum) return;
    const t = Number(saleT && saleT.value) || 0;
    const p = Number(String(saleP && saleP.value).replace(/[^\d.]/g, "")) || 0;
    const cut = Math.round(t * CANE_CUT_T);
    if (saleCut && !saleCut.dataset.typed) saleCut.value = t ? cut : "";
    saleSum.innerHTML = `Total <b>${ugx(Math.round(t * p))}</b>${t ? ` · cutting ${ugx(saleCut && saleCut.value ? Number(saleCut.value) : cut)}` : ""}`;
  };
  if (saleT) saleT.oninput = sumSale;
  if (saleP) saleP.oninput = sumSale;
  const addReq = $("#addReqLine");
  if (addReq) {
    addReq.onclick = () => {
      const box = $("#reqLines");
      const first = box.querySelector(".req-line");
      box.appendChild(first.cloneNode(true));
      bindReqTotal();
    };
    bindReqTotal();
  }
  document.querySelectorAll(".use-photo").forEach((input) => {
    input.onchange = async () => {
      const box = input.parentElement.querySelector(".use-preview") || (input.closest("form") && input.closest("form").querySelector(".use-preview"));
      if (!input.files[0] || !box) return;
      const src = await compressPhoto(input.files[0]);
      box.innerHTML = src ? `<img src="${src}" alt="" />` : "";
    };
  });
  document.querySelectorAll(".js-contractor").forEach((sel) => {
    const box = (sel.form || document).querySelector(".js-new-contractor");
    const sync = () => { if (box) { box.style.display = sel.value === "new" ? "grid" : "none"; const n = box.querySelector("[name=contractorName]"); if (n) n.required = sel.value === "new"; } };
    sel.onchange = () => { sync(); const n = box && box.querySelector("[name=contractorName]"); if (sel.value === "new" && n) n.focus(); };
    sync();
  });
  document.querySelectorAll(".nav-jump:not(#category)").forEach((sel) => {
    sel.onchange = () => { if (sel.value) location.hash = sel.value; };
  });
  const taskKind = document.querySelector("[data-form=fleet-task] select[name=kind]");
  const partBox = document.getElementById("inspectParts");
  if (taskKind && partBox) {
    const syncParts = () => { partBox.style.display = taskKind.value === "inspect" ? "block" : "none"; };
    taskKind.onchange = syncParts;
    syncParts();
  }
  document.querySelectorAll(".js-mill").forEach((sel) => { const box = sel.form.querySelector(".js-new-mill"); const s = () => { box.hidden = sel.value !== "new"; box.querySelector("input").required = sel.value === "new"; }; sel.onchange = s; s(); });
  document.querySelectorAll(".js-seller").forEach((sel) => { const box = sel.form.querySelector(".js-new-seller"); const s = () => { box.hidden = sel.value !== "new"; if (sel.value !== "new") { sel.form.sellerName.value = ""; sel.form.sellerPhone.value = ""; } }; sel.onchange = s; });
  document.querySelectorAll(".js-nl-truck").forEach((sel) => { const dr = sel.form.querySelector(".js-nl-driver"); const s = () => { const o = sel.selectedOptions[0]; if (o && o.dataset.driver && dr) dr.value = o.dataset.driver; }; sel.addEventListener("change", s); s(); });
  document.querySelectorAll(".js-unit").forEach((sel) => {
    const form = sel.form;
    const sync = () => {
      const t = (DATA.trucks || []).find((x) => x.id === sel.value);
      if (!t || !form) return;
      if (form.model) form.model.value = t.model || "";
      if (form.assignedDriverId) form.assignedDriverId.value = t.assignedDriverId || "";
    };
    sel.onchange = sync;
  });
  document.querySelectorAll(".js-driver").forEach((sel) => {
    const form = sel.form;
    const sync = () => {
      const d = (DATA.drivers || []).find((x) => x.id === sel.value);
      if (!d || !form) return;
      if (form.phone) form.phone.value = d.phone || "";
      if (form.assignedTruckId) form.assignedTruckId.value = d.assignedTruckId || "";
      if (form.payType) form.payType.value = d.payType || "trip";
      if (form.monthRateUgx) {
        form.monthRateUgx.value = d.monthRateUgx || "";
        form.monthRateUgx.style.display = form.payType.value === "month" ? "block" : "none";
      }
    };
    sel.onchange = sync;
  });
  document.querySelectorAll(".js-paytype").forEach((sel) => {
    sel.onchange = () => {
      const box = sel.form && sel.form.monthRateUgx;
      if (box) box.style.display = sel.value === "month" ? "block" : "none";
    };
  });
  const workKind = $("#workKind");
  if (workKind) workKind.onchange = () => { location.hash = "field/" + workKind.value; };
  const go = $("#goPage");
  if (go) go.onchange = () => { if (go.value) location.hash = go.value; };
  bindMoney();
  document.querySelectorAll("input[type=date], input[type=datetime-local], input[type=month]").forEach((el) => {
    el.addEventListener("click", () => { if (el.showPicker) el.showPicker(); });
    el.addEventListener("focus", () => { if (el.showPicker) el.showPicker(); });
  });
}

// ───────────── Live GPS ─────────────
// Driver phones send a location when the app opens and then about every 45 s
// (or right away after moving 20 km) while it stays open. The admin map shows each truck's
// last known spot and how long ago it was seen.
const LIVE_EVERY_MS = 45000;
const LIVE_MIN_MOVE_M = 20000; // 20 km
const LIVE = { watch: null, last: null, lastSent: 0, lastOk: 0, status: "off", wake: null };

function livePings() {
  try { return JSON.parse(localStorage.getItem("conacrew-live") || "{}") || {}; } catch (e) { return {}; }
}
function saveLivePings(all) {
  try { localStorage.setItem("conacrew-live", JSON.stringify(all)); } catch (e) {}
}
// Accepts the server reply as { truckId: ping } or [ping, …] or { pings: … }.
function normalizePings(x) {
  const out = {};
  const rows = Array.isArray(x) ? x : x && typeof x === "object" ? Object.values(x.pings || x) : [];
  rows.forEach((p) => {
    if (p && p.truckId && isFinite(p.lat) && isFinite(p.lng)) out[p.truckId] = { ...p, at: Number(p.at) || 0 };
  });
  return out;
}
function mergePings(into, more) {
  Object.keys(more).forEach((k) => { if (!into[k] || (more[k].at || 0) > (into[k].at || 0)) into[k] = more[k]; });
  return into;
}
function metresBetween(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function agoText(at) {
  if (!at) return "never";
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 90) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m + " min ago";
  const h = Math.round(m / 60);
  if (h < 24) return h + " h ago";
  const d = Math.round(h / 24);
  return d + (d === 1 ? " day ago" : " days ago");
}
function whenText(at) {
  return at ? new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
}

function sendPing(pos, force) {
  const truck = DATA && DATA.truck;
  if (!truck) return;
  const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
  const now = Date.now();
  const moved = LIVE.last ? metresBetween(LIVE.last, here) : Infinity;
  if (!force && now - LIVE.lastSent < LIVE_EVERY_MS && moved < LIVE_MIN_MOVE_M) return;
  const speed = pos.coords.speed > 0 ? pos.coords.speed : 0;
  const ping = {
    truckId: truck.id, plate: truck.plate,
    driverId: DATA.me.driverId || "", driverName: DATA.me.name || "",
    lat: here.lat, lng: here.lng, accuracy: Math.round(pos.coords.accuracy || 0),
    speed, moving: speed > 1.5, at: now,
  };
  LIVE.lastSent = now;
  LIVE.last = here;
  const all = livePings();
  all[truck.id] = ping;
  saveLivePings(all);
  fetch("/.netlify/functions/live", { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: "Bearer " + Conacrew.token() }, body: JSON.stringify(ping) })
    .then((res) => { if (res.ok) LIVE.lastOk = now; updateLiveStatus(); })
    .catch(() => updateLiveStatus());
  updateLiveStatus();
}

function keepScreenOn() {
  let want = false;
  try { want = localStorage.getItem("conacrew-live-awake") === "1"; } catch (e) {}
  if (!want || LIVE.status !== "on" || document.hidden || !("wakeLock" in navigator)) return;
  if (LIVE.wake) return;
  navigator.wakeLock.request("screen").then((lock) => {
    LIVE.wake = lock;
    lock.addEventListener("release", () => { LIVE.wake = null; });
  }).catch(() => {});
}

// ---- inside the Android app ----
function native() { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); }
function plugin(name) { return native() && window.Capacitor.Plugins ? window.Capacitor.Plugins[name] : null; }
let BG_WATCH = null, BG_SYNC_AT = 0, NOTE_ID = 1;
function nativeNotify(title, body, url) {
  const LN = plugin("LocalNotifications"); if (!LN) return false;
  LN.schedule({ notifications: [{ id: (Date.now() % 2000000000) + (NOTE_ID++), title, body: body || "", smallIcon: "ic_stat_conacrew", iconColor: "#f5c400", extra: { url: url || "" } }] }).catch(() => {});
  return true;
}
(function nativeSetup() {
  if (!native()) return;
  const LN = plugin("LocalNotifications");
  if (LN) {
    LN.requestPermissions().catch(() => {});
    LN.addListener("localNotificationActionPerformed", (a) => { const u = a && a.notification && a.notification.extra && a.notification.extra.url; if (u) location.hash = u; });
  }
})();
// background tracking for drivers: Android keeps a small "sharing location" notice while it runs
function startNativeWatch(ask) {
  const BG = plugin("BackgroundGeolocation");
  if (!BG || BG_WATCH) return !!BG;
  LIVE.status = "starting"; updateLiveStatus();
  BG.addWatcher({ backgroundTitle: "Conacrew", backgroundMessage: "Sharing your truck's location with the office", requestPermissions: true, stale: false, distanceFilter: 30 }, (loc, err) => {
    if (err) {
      LIVE.status = err.code === "NOT_AUTHORIZED" ? "denied" : "nosignal";
      if (err.code === "NOT_AUTHORIZED" && ask && confirm("Allow location for Conacrew in settings?")) BG.openSettings();
      updateLiveStatus(); return;
    }
    if (!loc) return;
    LIVE.status = "on";
    sendPing({ coords: { latitude: loc.latitude, longitude: loc.longitude, accuracy: loc.accuracy, speed: loc.speed } });
    // the app may be in the background: check for new items about once a minute
    if (Date.now() - BG_SYNC_AT > 60000) { BG_SYNC_AT = Date.now(); try { Conacrew.syncNow(); } catch (e) {} }
  }).then((id) => { BG_WATCH = id; try { localStorage.setItem("conacrew-live-on", "1"); } catch (e) {} }).catch(() => { LIVE.status = "nosignal"; updateLiveStatus(); });
  return true;
}
// Managers and Admin II: their phone's location for the main admin's team map (24/7 unless the main admin sets hours)
const PERSON = { last: null, sentAt: 0, watch: null };
function sendPersonPing(c) {
  const here = { lat: c.latitude, lng: c.longitude }, t = Date.now();
  if (PERSON.last && t - PERSON.sentAt < 120000 && metresBetween(PERSON.last, here) < 150) return;
  PERSON.last = here; PERSON.sentAt = t;
  fetch("/.netlify/functions/live", { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: "Bearer " + Conacrew.token() }, body: JSON.stringify({ kind: "person", lat: here.lat, lng: here.lng, accuracy: Math.round(c.accuracy || 0), speed: c.speed > 0 ? c.speed : 0, app: native() ? "android" : "web" }) }).catch(() => {});
}
const PSTAT = {};
function personStatus(status) {
  if (!DATA || DATA.viewingAs || (DATA.me.role === "admin" && !DATA.me.assistant)) return;
  if (PSTAT[status] && Date.now() - PSTAT[status] < 10 * 60000) return; PSTAT[status] = Date.now();
  fetch("/.netlify/functions/live", { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: "Bearer " + Conacrew.token() }, body: JSON.stringify({ kind: "person", status, app: native() ? "android" : "web" }) }).catch(() => {});
}
// staff whose phone hasn't given location see only an "Allow" button; tapping it asks the phone again
function personAllow(show) {
  let b = document.getElementById("personAllow");
  if (!show) { if (b) b.remove(); return; }
  if (b) return;
  b = document.createElement("button"); b.type = "button"; b.id = "personAllow"; b.className = "btn btn-primary person-allow"; b.textContent = "Allow";
  b.onclick = () => navigator.geolocation.getCurrentPosition((pos) => { personAllow(false); PERSON.sentAt = 0; sendPersonPing(pos.coords); }, () => {}, { enableHighAccuracy: false, maximumAge: 0, timeout: 30000 });
  document.body.appendChild(b);
}
function startPersonWatch() {
  const BG = plugin("BackgroundGeolocation");
  if (BG) {
    if (PERSON.watch) return;
    BG.addWatcher({ backgroundTitle: "Conacrew", backgroundMessage: "Sharing your location with the office", requestPermissions: true, stale: false, distanceFilter: 50 }, (loc, err) => { if (!err && loc) sendPersonPing(loc); }).then((id) => { PERSON.watch = id; }).catch(() => {});
    return;
  }
  if (!navigator.geolocation || PERSON.watch !== null) return;
  // Start straight away: iPhone home-screen apps often report "prompt" even after location was allowed,
  // so waiting for "granted" meant some phones never sent anything after sign-in.
  const opts = { enableHighAccuracy: false, maximumAge: 60000, timeout: 30000 };
  const fail = (err) => { personStatus(err && err.code === 1 ? "denied" : "nosignal"); if (err && err.code === 1) personAllow(true); };
  personStatus("open");
  PERSON.watch = navigator.geolocation.watchPosition((pos) => { personAllow(false); sendPersonPing(pos.coords); }, fail, opts);
  const now = (force) => navigator.geolocation.getCurrentPosition((pos) => { personAllow(false); if (force) PERSON.sentAt = 0; sendPersonPing(pos.coords); }, fail, opts);
  now(true);
  // a fresh spot every time the app comes back to the screen, and every 3 minutes while it is open
  document.addEventListener("visibilitychange", () => { if (!document.hidden) now(true); });
  window.addEventListener("focus", () => now(true));
  setInterval(() => { if (!document.hidden) now(false); }, 180000);
}
function startLiveWatch(ask) {
  if (DATA && DATA.me.role === "driver" && DATA.truck && native() && plugin("BackgroundGeolocation")) {
    let on = false; try { on = localStorage.getItem("conacrew-live-on") === "1"; } catch (e) {}
    if (ask || on) startNativeWatch(ask); else { LIVE.status = LIVE.status || "off"; updateLiveStatus(); }
    return;
  }
  if (!DATA || DATA.me.role !== "driver") return;
  if (!navigator.geolocation || !DATA.truck) { updateLiveStatus(); return; }
  const begin = () => {
    try { localStorage.setItem("conacrew-live-on", "1"); } catch (e) {}
    if (LIVE.watch !== null) return;
    LIVE.status = "starting";
    updateLiveStatus();
    LIVE.watch = navigator.geolocation.watchPosition((pos) => {
      LIVE.status = "on";
      sendPing(pos);
      keepScreenOn();
    }, (err) => {
      if (err.code === 1) {
        LIVE.status = "denied";
        navigator.geolocation.clearWatch(LIVE.watch);
        LIVE.watch = null;
      } else if (LIVE.status !== "on") {
        LIVE.status = "nosignal";
      }
      updateLiveStatus();
    }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 60000 });
  };
  // Start straight after sign-in. iPhone home-screen apps report "prompt" even after location was
  // allowed, so waiting for "granted" left drivers' phones silent until they tapped the button.
  begin();
}

// When the driver comes back to the app, send a fresh position straight away.
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !DATA || DATA.me.role !== "driver") return;
  if (LIVE.watch !== null) {
    navigator.geolocation.getCurrentPosition((pos) => { LIVE.status = "on"; sendPing(pos, true); keepScreenOn(); }, () => {}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  }
});

// The team sees no GPS messages: only an "Allow" button when the phone still needs to give location.
function updateLiveStatus() {
  const box = document.getElementById("liveStatus");
  if (!box || !DATA) return;
  const need = !!navigator.geolocation && !!DATA.truck && (LIVE.status === "denied" || LIVE.status === "off" || !LIVE.status);
  box.hidden = !need;
  box.innerHTML = need ? `<button type="button" class="btn btn-primary wide" id="liveOn">Allow</button>` : "";
  const on = document.getElementById("liveOn");
  if (on) on.onclick = () => startLiveWatch(true);
}

// Admin: Fleet page map + list of each truck's last known location.
let LIVE_MAP_TIMER = null;
function startLiveMap() {
  clearInterval(LIVE_MAP_TIMER);
  LIVE_MAP_TIMER = null;
  if (document.querySelector(".truck-live")) {
    LIVE_MAP_TIMER = setInterval(() => {
      const open = [...document.querySelectorAll(".truck-live")].find((b) => !b.closest(".lf-body").hidden);
      if (!document.querySelector(".truck-live")) { clearInterval(LIVE_MAP_TIMER); LIVE_MAP_TIMER = null; return; }
      if (open && !document.hidden) drawTruckLive(open);
    }, 30000);
    return;
  }
  if (document.getElementById("teamMap")) {
    drawTeamMap();
    const hf = document.getElementById("hoursForm");
    if (hf) hf.onsubmit = async (e) => { e.preventDefault(); try { const r = await fetch("/.netlify/functions/live", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + Conacrew.token() }, body: JSON.stringify({ kind: "hours", from: hf.from.value, to: hf.to.value }) }); toast(r.ok ? "Tracking hours saved" : "Couldn't save"); if (r.ok) drawTeamMap(); } catch (err) { toast("Couldn't reach the office"); } };
    LIVE_MAP_TIMER = setInterval(() => { if (!document.getElementById("teamMap")) { clearInterval(LIVE_MAP_TIMER); LIVE_MAP_TIMER = null; return; } if (!document.hidden) drawTeamMap(); }, 30000);
    return;
  }
  if (!document.getElementById("liveMap")) return;
  drawLiveMap();
  LIVE_MAP_TIMER = setInterval(() => {
    if (!document.getElementById("liveMap")) { clearInterval(LIVE_MAP_TIMER); LIVE_MAP_TIMER = null; return; }
    if (!document.hidden) drawLiveMap();
  }, 30000);
}
const ROLE_SHORT = { driver: "Driver", cane_manager: "Cane", passion_manager: "Passion", admin: "Admin II" };
function viewTeamLive() {
  const people = (DATA.users || []).filter((u) => u.active !== false && !u.removedAt && !(u.role === "admin" && !u.assistant));
  return `
    <h1>Home · Team live</h1>
    <div class="card item tl-map-card"><div id="teamMap" class="tl-map"></div><p class="muted tl-note" id="teamNote">Loading…</p></div>
    <div class="list" id="teamList" style="margin-top:10px">${people.map((u) => `<div class="card item tl-row"><span class="avatar sm">${esc((u.name || "?").charAt(0))}</span><span class="tl-who"><b>${esc(u.name)}</b><span class="muted">${ROLE_SHORT[u.role] || u.role} · …</span></span></div>`).join("") || `<div class="card item muted">No team logins yet.</div>`}</div>
    <details class="settings" style="margin-top:14px"><summary>Tracking hours</summary>
      <form id="hoursForm" class="grid g2" style="margin-top:10px">
        <label class="lbl">From<select class="field" name="from">${Array.from({ length: 24 }, (_, h) => `<option value="${h}">${String(h).padStart(2, "0")}:00</option>`).join("")}</select></label>
        <label class="lbl">To<select class="field" name="to">${Array.from({ length: 24 }, (_, h) => `<option value="${h}">${String(h).padStart(2, "0")}:00</option>`).join("")}</select></label>
        <button class="btn btn-primary wide" style="grid-column:1/-1">Save hours</button>
      </form>
      <p class="muted" style="margin:8px 0 0">Uganda time. Same From and To = 24/7.</p>
    </details>`;
}
async function drawTeamMap() {
  const box = document.getElementById("teamMap"), list = document.getElementById("teamList"), note = document.getElementById("teamNote");
  if (!box) return;
  let data = null;
  try { const res = await fetchSoon("/.netlify/functions/live?people=1", 8000, { cache: "no-store", headers: { authorization: "Bearer " + Conacrew.token() } }); if (res.ok) data = await res.json(); } catch (e) {}
  if (!document.body.contains(box)) return;
  if (!data) { note.textContent = "Can't reach the office right now"; return; }
  const hrs = data.hours || { from: 0, to: 0 }, f = document.getElementById("hoursForm");
  if (f && !f.dataset.set) { f.from.value = hrs.from; f.to.value = hrs.to; f.dataset.set = "1"; }
  const pings = data.people || {}, now = Date.now();
  const people = (DATA.users || []).filter((u) => u.active !== false && !u.removedAt && !(u.role === "admin" && !u.assistant));
  const why = (r) => { const q = r || {}; if (!q.statusAt || (q.at && q.at >= q.statusAt - 60000 && q.status === "ok")) return ""; return q.status === "denied" ? ` · location blocked on their phone (${agoText(q.statusAt)})` : q.status === "nosignal" ? ` · no GPS signal (${agoText(q.statusAt)})` : q.status === "open" && !q.at ? ` · opened the app ${agoText(q.statusAt)}, waiting for location` : ""; };
  const rows = people.map((u) => { const raw = pings[u.id], p = raw && raw.lat != null ? raw : null; const age = p ? now - p.at : Infinity; return { u, p, raw, tone: age < 15 * 60000 ? "green" : age < 12 * 3600000 ? "gold" : "red" }; })
    .sort((a, b) => (b.p ? b.p.at : 0) - (a.p ? a.p.at : 0));
  const hh = (h) => String(h).padStart(2, "0") + ":00";
  note.textContent = `${hrs.from === hrs.to ? "Tracking 24/7" : "Tracking " + hh(hrs.from) + "–" + hh(hrs.to)} · updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  list.innerHTML = rows.map(({ u, p, raw, tone }) => `<div class="card item tl-row"><span class="avatar sm">${esc((u.name || "?").charAt(0))}</span><span class="tl-who"><b>${esc(u.name)}</b><span class="muted">${ROLE_SHORT[u.role] || u.role} · ${p ? "seen " + agoText(p.at) + (p.app === "android" ? " · Android app" : now - p.at > 15 * 60000 ? " · updates when they open the app" : " · app open") : "no location yet"}${why(raw)}</span></span>${p ? `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${p.lat},${p.lng}">Map</a><span class="badge ${tone}">${tone === "green" ? "Live" : tone === "gold" ? "Earlier" : "Old"}</span>` : ""}</div>`).join("") || `<div class="card item muted">No team logins yet.</div>`;
  if (!window.L || !L.map) { box.style.display = "none"; return; }
  if (!box._map) { box._map = L.map(box).setView([0.3476, 32.5825], 7); L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap" }).addTo(box._map); box._layer = L.layerGroup().addTo(box._map); }
  box._layer.clearLayers();
  const col = { green: "#3dff7a", gold: "#f5c400", red: "#ff8b7a" }, pts = [];
  rows.forEach(({ u, p, tone }) => { if (!p) return; L.circleMarker([p.lat, p.lng], { radius: 9, weight: 2, color: "#0d1b2a", fillColor: col[tone], fillOpacity: 0.95 }).addTo(box._layer).bindTooltip(String(u.name || "").split(" ")[0], { permanent: true, direction: "top", offset: [0, -8] }).bindPopup(`<b>${esc(u.name)}</b><br>${ROLE_SHORT[u.role] || ""} · ${agoText(p.at)}`); pts.push([p.lat, p.lng]); });
  if (pts.length && !box._fitted) { box._map.fitBounds(pts, { padding: [30, 30], maxZoom: 14 }); box._fitted = true; }
  setTimeout(() => box._map && box._map.invalidateSize(), 200);
}
async function drawLiveMap() {
  const box = document.getElementById("liveMap");
  const list = document.getElementById("liveList");
  const note = document.getElementById("liveNote");
  if (!box) return;
  const pings = livePings();
  let reached = false;
  try {
    const res = await fetch("/.netlify/functions/live", { cache: "no-store", headers: { authorization: "Bearer " + Conacrew.token() } });
    if (res.ok) { mergePings(pings, normalizePings(await res.json())); reached = true; }
  } catch (e) {}
  saveLivePings(pings);
  if (!document.body.contains(box)) return; // left the page while loading

  const now = Date.now();
  const rows = (DATA.trucks || []).map((t) => {
    const p = pings[t.id];
    const d = (DATA.drivers || []).find((x) => x.id === t.assignedDriverId);
    const age = p ? now - p.at : Infinity;
    const tone = age < 10 * 60000 ? "green" : age < 24 * 3600000 ? "gold" : "red";
    let state = "No location yet";
    if (p) state = (age < 3 * 60000 && p.moving ? "Moving · " : "Last seen ") + agoText(p.at) + " · " + whenText(p.at);
    return { t, p, d, tone, state };
  });

  if (note) note.textContent = (reached ? "Updated " : "Offline · last saved · ") + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (list) list.innerHTML = rows.map(({ t, p, d, tone, state }) =>
    `<div class="card item"><div class="row"><div><b>${t.plate}</b><p class="muted">${(p && p.driverName) || (d ? d.name : "—")} · ${state}</p></div>${p ? `<span class="badge ${tone}">${tone === "green" ? "Live" : tone === "gold" ? "Earlier" : "Old"}</span>` : ""}</div></div>`
  ).join("") || `<p class="muted">No trucks yet.</p>`;

  if (!window.L || !L.map) { box.style.display = "none"; return; } // map library not loaded (offline)
  box.style.display = "";
  if (!box._map) {
    box._map = L.map(box).setView([0.3476, 32.5825], 7);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap" }).addTo(box._map);
    box._layer = L.layerGroup().addTo(box._map);
    box._fitted = false;
  }
  box._layer.clearLayers();
  const colours = { green: "#3dff7a", gold: "#f5c400", red: "#ff8b7a" };
  const pts = [];
  rows.forEach(({ t, p, d, tone, state }) => {
    if (!p) return;
    L.circleMarker([p.lat, p.lng], { radius: 9, weight: 2, color: "#0d1b2a", fillColor: colours[tone], fillOpacity: 0.95 })
      .addTo(box._layer)
      .bindTooltip(t.plate, { permanent: true, direction: "top", offset: [0, -8] })
      .bindPopup(`<b>${t.plate}</b><br>${(p.driverName || (d && d.name) || "")}<br>${state}`);
    pts.push([p.lat, p.lng]);
  });
  if (pts.length && !box._fitted) { box._map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 }); box._fitted = true; }
  setTimeout(() => box._map && box._map.invalidateSize(), 200);
}

function compressPhoto(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 900 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.62));
    };
    img.onerror = () => resolve("");
    img.src = url;
  });
}

function bindMedia() {
  window.__issueMedia = window.__issueMedia || { photos: [], voice: "", sec: 0 };
  const input = $("#issuePhotos");
  const preview = $("#photoPreview");
  if (input) {
    input.onchange = async () => {
      const files = [...input.files].slice(0, 4);
      const photos = [];
      for (const f of files) photos.push(await compressPhoto(f));
      window.__issueMedia.photos = photos.filter(Boolean);
      if (preview) preview.innerHTML = window.__issueMedia.photos.map((src) => `<img src="${src}" alt="" />`).join("");
    };
  }
  const start = $("#recStart");
  const stop = $("#recStop");
  const time = $("#recTime");
  const play = $("#recPlay");
  if (!start || !stop) return;
  let rec = null;
  let chunks = [];
  let tick = null;
  let sec = 0;
  const cap = 180;
  const show = () => {
    if (time) time.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} / 3:00`;
  };
  start.onclick = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        const reader = new FileReader();
        reader.onload = () => {
          window.__issueMedia.voice = reader.result;
          window.__issueMedia.sec = sec;
          if (play) { play.src = reader.result; play.style.display = "block"; }
        };
        reader.readAsDataURL(blob);
      };
      rec.start();
      sec = 0;
      show();
      start.disabled = true;
      stop.disabled = false;
      tick = setInterval(() => {
        sec += 1;
        show();
        if (sec >= cap) stop.click();
      }, 1000);
    } catch (err) {
      notice("Mic not available.");
    }
  };
  stop.onclick = () => {
    if (tick) clearInterval(tick);
    tick = null;
    if (rec && rec.state !== "inactive") rec.stop();
    start.disabled = false;
    stop.disabled = true;
  };
}

window.route = route;
window.addEventListener("hashchange", () => { if (location.hash !== "#trucks-book") sessionStorage.removeItem("bkOnly"); if (DATA) route(); });
document.addEventListener("change", (e) => { const s = e.target.closest && e.target.closest(".js-pagepick"); if (s && s.value) location.hash = s.value; });
// ---- office sync light, and fresh data from other phones ----
function syncLight() {
  const dot = document.getElementById("syncDot");
  if (!dot) return;
  const st = Conacrew.server, ago = Conacrew.lastOk ? agoText(Conacrew.lastOk) : "";
  const [tone, tip] = st === "ok" ? ["green", "Synced with the office" + (ago ? " · " + ago : "")]
    : st === "offline" ? ["gold", "No connection · saved on this phone, will sync when back online"]
    : st === "signin" ? ["red", "Not syncing · sign out and sign in again"]
    : st === "empty" ? ["gold", "Office book not started yet · the main admin's phone starts it"]
    : st === "none" ? ["grey", "Office sync not set up on this site · this phone only"] : ["grey", "Checking…"];
  dot.className = "sync-dot " + tone;
  dot.title = tip;
  const word = document.getElementById("syncWord");
  if (word) word.textContent = st === "ok" ? "Synced" : st === "offline" ? "Offline" : st === "signin" ? "Sign in" : st === "empty" ? "Not started" : st === "none" ? "This phone only" : "…";
  const btn = document.getElementById("refresh");
  if (btn) btn.setAttribute("aria-label", "Refresh · " + tip);
  const bar = document.getElementById("syncBar");
  if (bar) {
    bar.hidden = st !== "signin";
    bar.innerHTML = st === "signin" ? `<span>Not syncing. Sign in again.</span> <button type="button" class="btn btn-primary" onclick="Conacrew.logout(); location.href='./index.html'">Sign in</button>` : "";
  }
}
function busyTyping() {
  const a = document.activeElement;
  if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.closest("#app")) return true;
  if (document.querySelector("#app form.dirty")) return true;
  return !!document.querySelector("#app .recording, #app [data-recording='1']");
}
window.addEventListener("conacrew:sync", syncLight);
window.addEventListener("conacrew:signin", () => { syncLight(); if (!Conacrew.session() && /app\.html/.test(location.pathname)) location.href = "./index.html"; });
window.addEventListener("conacrew:changed", () => {
  syncLight();
  if (!DATA) return;
  if (busyTyping()) { window.__syncPending = true; try { const keep = DATA; DATA = Conacrew.bootstrap(); checkArrivals(true); DATA = keep; } catch (e) {} return; }
  try { const y = window.scrollY; DATA = Conacrew.bootstrap(); window.__fromOthers = true; route(); window.scrollTo(0, y); } catch (e) { if (e.status === 401) location.href = "./index.html"; }
});
document.addEventListener("input", (e) => { const f = e.target.closest && e.target.closest("#app form"); if (f) f.classList.add("dirty"); }, true);
document.addEventListener("focusout", () => { setTimeout(() => { if (window.__syncPending && !busyTyping()) { window.__syncPending = false; window.dispatchEvent(new CustomEvent("conacrew:changed")); } }, 400); });
setInterval(syncLight, 30000);
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[href^='#']");
  if (!a || !DATA) return;
  if (location.hash === a.getAttribute("href")) route();
});
boot();

function bindReqTotal() {
  const box = document.getElementById("reqLines");
  const out = document.getElementById("reqTotal");
  if (!box || !out) return;
  const run = () => {
    const n = [...box.querySelectorAll(".req-amt")].reduce((s, el) => s + (Number(el.value) || 0), 0);
    out.textContent = "Total " + ugx(n);
  };
  box.querySelectorAll(".req-amt").forEach((el) => { el.oninput = run; });
  run();
}

function placeLine(v, t, d) {
  return [v, t, d].map((x) => (x || "").trim()).filter(Boolean).join(", ");
}
// a fetch that gives up after a few seconds, so nothing waits forever on a slow line
async function fetchSoon(url, ms, opts) {
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const t = setTimeout(() => ctl && ctl.abort(), ms || 8000);
  try { return await fetch(url, { ...(opts || {}), ...(ctl ? { signal: ctl.signal } : {}) }); } finally { clearTimeout(t); }
}
async function geoPlace(q) {
  for (const item of [q + ", Uganda", q]) {
    const res = await fetchSoon("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ug&q=" + encodeURIComponent(item), 9000, { headers: { Accept: "application/json" } });
    const rows = await res.json();
    if (rows[0]) return { lat: Number(rows[0].lat), lon: Number(rows[0].lon), label: rows[0].display_name };
  }
  throw new Error("Place not found: " + q);
}
function havKm(a, b) {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
// road distance; if the route service is slow or down, a straight-line estimate (marked "about")
async function roadKm(a, b) {
  try {
    const res = await fetchSoon(`https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false`, 8000);
    const data = await res.json();
    if (data.routes && data.routes[0] && data.routes[0].distance > 0) return { km: data.routes[0].distance / 1000, road: true };
  } catch (e) {}
  return { km: havKm(a, b) * 1.3, road: false };
}
function bindRouteCalc() {
  const box = document.getElementById("routeMap");
  if (!box) return;
  const hint = document.querySelector(".js-route");
  const kmEl = document.querySelector(".js-km");
  const deadEl = document.querySelector(".js-dead");
  const haulEl = document.querySelector(".js-haul");
  const pv = document.querySelector(".js-pv");
  const dv = document.querySelector(".js-dv");
  const say = (html) => { if (hint) hint.innerHTML = html; };
  // the map is a help, not a must: distance still works if the map can't load
  let map = null;
  if (typeof L !== "undefined" && L.map) {
    try {
      map = L.map(box).setView([0.6, 32.6], 7);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18 }).addTo(map);
      setTimeout(() => map.invalidateSize(), 200);
    } catch (e) { map = null; }
  }
  if (!map) box.style.display = "none";
  let now = null, pick = null, drop = null, m0 = null, m1 = null, m2 = null, line = null, nextPin = "pick", run = 0;
  const pinBtns = [...document.querySelectorAll(".js-pinmode")];
  const setMode = (w) => { nextPin = w; pinBtns.forEach((b) => b.classList.toggle("on", b.dataset.pin === w)); };
  pinBtns.forEach((b) => { b.onclick = () => setMode(b.dataset.pin); });
  if (!map) pinBtns.forEach((b) => { b.style.display = "none"; });
  say(map ? "Type the places, or tap the map" : "Type the pickup and drop-off places");
  const det = box.closest("details"); if (det && map) det.addEventListener("toggle", () => { if (det.open) setTimeout(() => map.invalidateSize(), 60); });
  const icon = (cls) => L.divIcon({ className: "", html: `<span class="map-pin ${cls}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
  const fillFuel = () => {
    const diesel = Number(document.querySelector(".js-diesel")?.value) || DATA.dieselDefaultUgx || 7200;
    const truck = DATA.truck || (DATA.trucks || []).find((t) => t.id === document.querySelector("[name=truckId]")?.value) || (DATA.trucks || [])[0] || {};
    const dead = Number(deadEl?.value) || 0;
    const haul = Number(haulEl?.value) || Number(kmEl?.value) || 0;
    if (typeof estimateTripFuel !== "function") return;
    const f = estimateTripFuel(dead + haul, haul, truck, diesel);
    const Lt = document.querySelector(".js-litres"), C = document.querySelector(".js-fuel");
    if (Lt) Lt.value = f.litres;
    if (C) C.value = f.fuelUgx;
  };
  const measure = async () => {
    if (!pick || !drop) return;
    const my = ++run;
    say("Working out the distance…");
    const [d0, d1] = await Promise.all([now ? roadKm(now, pick) : Promise.resolve({ km: 0, road: true }), roadKm(pick, drop)]);
    if (my !== run) return; // pins moved again meanwhile
    const dead = Math.round(d0.km), haul = Math.max(1, Math.round(d1.km)), about = !(d0.road && d1.road);
    if (deadEl) deadEl.value = dead;
    if (haulEl) haulEl.value = haul;
    if (kmEl) kmEl.value = haul;
    fillFuel();
    say(`<b>${about ? "About " : ""}${haul} km</b> ${about ? "(straight line, road route not reached)" : "by road"} · pickup → drop-off${now ? ` · truck to pickup ${dead} km` : ""}`);
    if (map) {
      if (line) map.removeLayer(line);
      const pts = (now ? [[now.lat, now.lon]] : []).concat([[pick.lat, pick.lon], [drop.lat, drop.lon]]);
      line = L.polyline(pts, { color: "#f5c400", weight: 4, dashArray: "6 6" }).addTo(map);
    }
  };
  const placePin = (which, pt) => {
    if (which === "pick") pick = pt; else drop = pt;
    // keep the GPS pins with the load, so the driver gets a map link for pickup and drop-off
    const fm = (pv && pv.form) || (dv && dv.form);
    if (fm) [["Lat", pt.lat], ["Lng", pt.lon]].forEach(([k, v]) => { const name = (which === "pick" ? "pickup" : "drop") + k; let inp = fm.querySelector(`input[name=${name}]`); if (!inp) { inp = document.createElement("input"); inp.type = "hidden"; inp.name = name; fm.appendChild(inp); } inp.value = v; });
    if (map) {
      if (which === "pick") { if (m1) map.removeLayer(m1); m1 = L.marker([pt.lat, pt.lon], { icon: icon("a") }).addTo(map).bindTooltip("Pickup", { permanent: true, direction: "top", offset: [0, -10] }); }
      else { if (m2) map.removeLayer(m2); m2 = L.marker([pt.lat, pt.lon], { icon: icon("b") }).addTo(map).bindTooltip("Drop-off", { permanent: true, direction: "top", offset: [0, -10] }); }
    }
    if (pick && drop) { if (map) map.fitBounds([[pick.lat, pick.lon], [drop.lat, drop.lon]].concat(now ? [[now.lat, now.lon]] : []), { padding: [36, 36], maxZoom: 13 }); measure(); }
    else { if (map) map.setView([pt.lat, pt.lon], 12); setMode(which === "pick" ? "drop" : "pick"); say(which === "pick" ? "Pickup set. Now the drop-off." : "Drop-off set. Now the pickup."); }
  };
  // a typed place: look it up and drop its pin (once per new name)
  const looked = { pick: "", drop: "" };
  const findPlace = async (which) => {
    const el = which === "pick" ? pv : dv;
    const q = ((el && el.value) || "").trim();
    if (!q || q.length < 3 || looked[which] === q) return;
    looked[which] = q;
    say("Finding " + esc(q) + "…");
    try { const g = await geoPlace(q); if (((el && el.value) || "").trim() === q) placePin(which, { lat: g.lat, lon: g.lon }); }
    catch (err) { looked[which] = ""; setMode(which); say(esc(q) + (map ? " not found. Tap it on the map." : " not found. Try a nearby town name.")); }
  };
  if (map) map.on("click", (e) => placePin(nextPin, { lat: e.latlng.lat, lon: e.latlng.lng }));
  if (box.dataset.pick && box.dataset.drop) {
    const [pa, pb] = box.dataset.pick.split(",").map(Number); const [da, db] = box.dataset.drop.split(",").map(Number);
    placePin("pick", { lat: pa, lon: pb }); placePin("drop", { lat: da, lon: db });
  }
  const typed = {};
  [[pv, "pick"], [dv, "drop"]].forEach(([el, w]) => {
    if (!el) return;
    el.addEventListener("blur", () => findPlace(w));
    el.addEventListener("change", () => findPlace(w));
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); findPlace(w); } });
    // also after a short pause in typing, so nobody has to leave the box first
    el.addEventListener("input", () => { clearTimeout(typed[w]); typed[w] = setTimeout(() => findPlace(w), 1400); });
  });
  const jobForm = document.querySelector("[data-form=job], [data-form=driver-load]");
  if (jobForm) jobForm.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName !== "TEXTAREA" && e.target.type !== "submit") e.preventDefault();
  });
  const writePlaces = () => {
    const o = document.querySelector(".js-origin");
    const d = document.querySelector(".js-dest");
    if (o) o.value = (pv && pv.value.trim()) || "Pickup";
    if (d) d.value = (dv && dv.value.trim()) || "Drop";
  };
  if (pv) pv.addEventListener("input", writePlaces);
  if (dv) dv.addEventListener("input", writePlaces);
  writePlaces();
  if (kmEl) kmEl.oninput = () => { if (haulEl) haulEl.value = kmEl.value; fillFuel(); };
  const tSel = document.querySelector("form[data-form=job] [name=truckId]"); if (tSel) tSel.addEventListener("change", fillFuel);
  const dBox = document.querySelector(".js-diesel");
  if (dBox) dBox.oninput = fillFuel;
  const setNow = (pt) => {
    now = pt;
    if (map) { if (m0) map.removeLayer(m0); m0 = L.marker([pt.lat, pt.lon], { icon: icon("t") }).addTo(map).bindTooltip("Truck", { permanent: true, direction: "top", offset: [0, -10] }); }
    if (pick && drop) measure();
    else { if (map) map.setView([pt.lat, pt.lon], 12); say("Truck place added. Now the pickup and drop-off."); }
  };
  const gps = document.getElementById("useGps");
  if (gps) gps.onclick = async () => {
    // office: the chosen truck's last live spot; driver: this phone (it's in the truck)
    if (DATA.me.role === "admin") {
      const tid = document.querySelector("form[data-form=job] [name=truckId]")?.value;
      const pings = livePings();
      try { const res = await fetchSoon("/.netlify/functions/live", 6000, { cache: "no-store", headers: { authorization: "Bearer " + Conacrew.token() } }); if (res.ok) mergePings(pings, normalizePings(await res.json())); } catch (e) {}
      const p = pings[tid];
      if (p) { setNow({ lat: p.lat, lon: p.lng }); return; }
      say("No live location for this truck yet");
      return;
    }
    if (!navigator.geolocation) { notice("GPS not available"); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => setNow({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => notice("Allow location for truck now"),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  };
}
