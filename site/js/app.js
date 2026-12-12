// Hullprint — Star Citizen ship ID trainer (silhouettes / target holograms). No build step, no deps.
import { MODE_NAMES, makeScores, sanitizeName, scoreTable } from "./scores.js";
import { discordText, drawCard, copyText, copyImage, saveImage } from "./share.js";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------- storage (best effort; page works without it) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem("wts:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("wts:" + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const scores = makeScores(store);

let toastTimer = 0;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

// ---------- settings ----------
const DEFAULTS = {
  style: "holo", view: "iso", tint: "red",
  blur: false, tiny: false, spin: false, pixel: false, fragment: false, flash: false,
  lookalikes: "random", choices: "4", timer: "0", variants: "base",
  ground: false, weighted: true, mfrOff: [], tricky: "off",
};
let settings = { ...DEFAULTS, ...store.get("settings", {}) };
const DAILY_SETTINGS = { ...DEFAULTS, view: "random", lookalikes: "similar", weighted: false, tint: settings.tint };

const MOD_MULT = { blur: 1.3, tiny: 1.3, spin: 1.3, pixel: 1.3, fragment: 1.5, flash: 1.5 };
const LOOK_MULT = { random: 1, similar: 1.3, variants: 1.6 };
const CHOICE_MULT = { 4: 1, 6: 1.15, 8: 1.3 };
const SPEED_WINDOW = 10; // s: untimed rounds still pay a speed bonus inside this window
const VIEWS = ["iso", "side", "top", "front", "head", "head_lo", "fq_hi", "fq_lo", "rq", "rq_lo", "rear", "belly",
  "head_hi", "aft", "tail_lo", "rq_hi", "beam_hi", "beam_lo", "dive", "climb"];
const VIEW_LABEL = { iso: "3/4", side: "Side", top: "Top", front: "Front", head: "Head-on", head_lo: "Head-on low",
  fq_hi: "Front high", fq_lo: "Front low", rq: "Rear 3/4", rq_lo: "Rear low", rear: "Rear", belly: "Belly",
  head_hi: "Head-on high", aft: "Astern", tail_lo: "Tail low", rq_hi: "Rear high", beam_hi: "Beam high", beam_lo: "Beam low",
  dive: "Overhead", climb: "Underneath" };
// "radar": a contact closing on you, nose-on; "oblique": off-axis quarters; "chase": from astern; "random": any angle
const VIEW_GROUPS = { radar: ["front", "head", "head_lo", "head_hi"],
  oblique: ["iso", "fq_hi", "fq_lo", "rq", "rq_lo", "rq_hi", "beam_hi", "beam_lo", "dive", "climb"],
  chase: ["rear", "aft", "tail_lo", "rq", "rq_lo", "rq_hi", "climb"], random: VIEWS };
const REVEAL_VIEWS = ["iso", "head", "side", "top", "rq", "belly"];
const pickView = (v) => (VIEW_GROUPS[v] ? pick(VIEW_GROUPS[v]) : v);
const HINTS = ["mfr", "role", "size", "crew", "cs"];
const TINTS = { red: [1, .33, .3], cyan: [.35, .78, 1], green: [.38, .92, .58], white: [1, 1, 1], shadow: [0, 0, 0] };

// ---------- stats ----------
let stats = store.get("stats", {}); // id -> {seen, right}
const missRate = (id) => { const s = stats[id]; return s ? (s.seen - s.right + 1) / (s.seen + 2) : 0.5; };
function record(id, ok) {
  const s = stats[id] || (stats[id] = { seen: 0, right: 0 });
  s.seen++; if (ok) s.right++;
  store.set("stats", stats);
}

// ---------- rng ----------
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
let rng = Math.random;
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
function shuffle(arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const todayUTC = () => new Date().toISOString().slice(0, 10);

// ---------- data ----------
let ALL = [], HULLS = {}, BUILD = "";
const byId = new Map(); // every id, both real ships and collapsed "h:<hull>" entries
const LISTS = {};
// "base": one entry per hull (variants sharing a silhouette collapse to the hull name); "all": every ship.
function listFor(variants) {
  const key = variants === "all" ? "all" : "base";
  if (LISTS[key]) return LISTS[key];
  if (key === "all") return (LISTS.all = ALL);
  const groups = {};
  for (const x of ALL) (groups[x.hull || x.id] ||= []).push(x);
  const out = [];
  for (const [k, g] of Object.entries(groups)) {
    const h = HULLS[k];
    if (!h || g.length < 2) { out.push(...g); continue; }
    const rep = g.find((x) => x.id === h.rep) || g[0];
    const withCap = g.find((x) => x.cap);
    out.push({ ...rep, id: "h:" + k, img: rep.id, capImg: withCap?.id, cap: !!withCap, name: h.name, variants: g.map((x) => x.name), members: g.map((x) => x.id) });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return (LISTS.base = out);
}

function fmtHint(ship, key) {
  switch (key) {
    case "mfr": return ship.mfr || "—";
    case "role": return [ship.career, ship.role].filter(Boolean).join(" / ") || "—";
    case "size": return ship.dims ? `S${ship.size ?? "?"} · ${ship.dims.map((d) => Math.round(d)).join("×")} m` : `S${ship.size ?? "?"}`;
    case "crew": return ship.crew ?? "—";
    case "cs": return ship.cs != null ? ship.cs.toLocaleString() : "—";
  }
}

// ---------- tint ----------
function setTint(t) {
  document.body.dataset.tint = t;
  const c = TINTS[t] || TINTS.red;
  const rows = c.map((v) => { const k = (v * 0.8 + (t === "shadow" ? 0 : 0.2)) * 1.25; return `${.2126 * k} ${.7152 * k} ${.0722 * k} 0 0`; });
  $("#tint-matrix").setAttribute("values", `${rows.join("  ")}  0 0 0 1 0`);
}

// ---------- views ----------
function show(name) {
  $$(".view").forEach((v) => { v.hidden = v.id !== "view-" + name; });
  $$(".top nav button").forEach((b) => b.dataset.nav === name ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  if (name !== "game") stopTimer();
  if (name === "menu") renderMenu();
  if (name === "study") renderStudy();
  if (name === "settings") renderSettings();
  if (name === "scores") renderScores();
  window.scrollTo(0, 0);
}

// ---------- twins (scripts/shape_sim.py): closest outlines per ship, and which ones render as the same image ----------
let TWINS = {};
const TRICKY_P = { off: 0, some: 0.25, often: 0.6 };
const TRICKY_ORDER = ["off", "some", "often"];
const looksSame = (a, b) => (TWINS[a] || []).some(([id, , same]) => id === b && same) || (TWINS[b] || []).some(([id, , same]) => id === a && same);
const shipIdsOf = (e) => e.members || [e.img || e.id];
/** Entries of `list` whose outline is closest to `target`, best first: [{entry, sim, same}] (same = identical render). */
function twinEntries(target, list) {
  const byShip = new Map();
  for (const e of list) for (const id of shipIdsOf(e)) byShip.set(id, e);
  const best = new Map();
  for (const src of shipIdsOf(target)) for (const [id, sim, same] of TWINS[src] || []) {
    const e = byShip.get(id);
    if (!e || e === target) continue;
    const prev = best.get(e);
    if (!prev || sim > prev.sim) best.set(e, { entry: e, sim, same: !!same });
  }
  return [...best.values()].sort((a, b) => b.sim - a.sim);
}
/** A tricky round: a ship with at least one close twin that does NOT render the same; options are those twins. */
function trickyRound(n, s) {
  const all = listFor("all").filter((x) => !x.ground && !s.mfrOff.includes(x.mfr));
  const candidates = all.filter((x) => twinEntries(x, all).some((t) => !t.same && t.sim >= 0.75));
  if (!candidates.length) return null;
  const target = pick(candidates);
  const opts = [target];
  for (const t of twinEntries(target, all)) {
    if (opts.length >= n) break;
    if (t.same || t.sim < 0.6 || opts.some((o) => o === t.entry || looksSame(shipIdsOf(o)[0], shipIdsOf(t.entry)[0]))) continue;
    opts.push(t.entry);
  }
  for (const x of shuffle(all)) {
    if (opts.length >= n) break;
    if (!opts.includes(x) && !opts.some((o) => looksSame(o.id, x.id) || o.family === x.family)) opts.push(x);
  }
  return { target, options: shuffle(opts) };
}

// ---------- pool ----------
function eligible(s = settings) {
  return listFor(s.variants).filter((x) => (s.ground || !x.ground) && !s.mfrOff.includes(x.mfr) && (s.style !== "cap" || x.cap));
}
function poolFor(mode, s) {
  const base = eligible(s);
  if (mode === "misses") return base.filter((x) => stats[x.id] && stats[x.id].seen > stats[x.id].right);
  return base;
}

function imgSrc(ship, style, view) {
  return style === "cap" ? `caps/${ship.capImg || ship.id}.webp` : `ships/${ship.img || ship.id}/${view}_${style}.webp`;
}

// ---------- menu ----------
function describeSettings(s) {
  const mods = Object.keys(MOD_MULT).filter((k) => s[k]);
  const parts = [
    `<b>${$(`select[name=style] option[value=${s.style}]`).textContent}</b>`,
    `<b>${$(`select[name=view] option[value=${s.view}]`).textContent}</b>`,
    `${s.choices} choices`,
    s.lookalikes !== "random" ? `<b>${s.lookalikes}</b> wrong answers` : "random wrong answers",
    s.timer !== "0" ? `${s.timer} s timer` : "no timer",
    mods.length ? `hard: <b>${mods.join(", ")}</b>` : "no hard modifiers",
    s.tricky !== "off" ? `<b>${s.tricky === "often" ? "frequent" : "some"} tricky contacts</b>` : "",
    `×${multiplier(s).toFixed(2)} score`,
  ];
  return parts.filter(Boolean).join(" · ");
}
function renderMenu() {
  const n = eligible().length;
  $("#active-settings").innerHTML = `${n} ${settings.variants === "all" ? "ships (all variants)" : "hulls"} in pool. ${describeSettings(settings)}`;
  const need = +settings.choices;
  $$(".mode").forEach((b) => {
    const m = b.dataset.mode;
    const size = m === "daily" ? poolFor("daily", DAILY_SETTINGS).length : poolFor(m, settings).length;
    b.disabled = m === "misses" ? size === 0 : size < (m === "daily" ? 4 : need);
  });
  // One attempt per UTC day: the daily locks the moment it starts, so quitting mid-run does not buy a retry.
  const d = store.get("daily", {});
  const dailyBtn = $('.mode[data-mode="daily"]');
  if (dailyPlayedToday()) dailyBtn.disabled = true;
  const next = `Next one in ${untilUTCMidnight()}.`;
  dailyBtn.querySelector(".mode-desc").textContent = !dailyPlayedToday() ? "Same ten for everyone today. Fixed settings, shareable. One attempt."
    : d.done ? `Done today: ${d.right}/10, ${(d.score || 0).toLocaleString()} pts. ${next}`
    : `Started today and left after ${d.n || 0}/10 (${d.right || 0} right). ${next}`;
  const missN = poolFor("misses", settings).length;
  $('.mode[data-mode="misses"] .mode-desc').textContent = missN ? `${missN} ships you have missed before.` : "Nothing to drill yet. Play a run first.";
  $$(".mode").forEach((b) => {
    let el = b.querySelector(".mode-best");
    if (!el) { el = document.createElement("span"); el.className = "mode-best"; b.append(el); }
    const top = scores.list(b.dataset.mode)[0];
    el.textContent = top ? `🏆 ${top.s.toLocaleString()} · ${top.name}` : "";
  });
}

// ---------- leaderboard ----------
let boardTab = store.get("boardTab", "endless");
function renderScores() {
  if (!MODE_NAMES[boardTab]) boardTab = "endless";
  $("#score-tabs").replaceChildren(...Object.entries(MODE_NAMES).map(([m, label]) => {
    const b = document.createElement("button");
    b.type = "button"; b.role = "tab"; b.className = "tab"; b.textContent = label;
    b.setAttribute("aria-selected", String(m === boardTab));
    b.onclick = () => { boardTab = m; store.set("boardTab", m); renderScores(); };
    return b;
  }));
  $("#score-board").replaceChildren(scoreTable(scores.list(boardTab)));
  const clr = $("#btn-clear-board");
  delete clr.dataset.armed; clr.textContent = `Clear ${MODE_NAMES[boardTab]} board`;
  clr.disabled = !scores.list(boardTab).length;
}

// ---------- game ----------
let run = null, round = null;
function multiplier(s) {
  let m = LOOK_MULT[s.lookalikes] * CHOICE_MULT[s.choices] * (+s.timer ? 1 + 2 / +s.timer : 1);
  for (const k in MOD_MULT) if (s[k]) m *= MOD_MULT[k];
  return m;
}

// Endless gets harder every 5 hits. Steps stack; each only ever makes the player's own settings harder.
const RAMP = [
  { timer: 20 },
  { timer: 15, lookalikes: "similar" },
  { timer: 12, choices: 6, view: "oblique" },
  { timer: 10, spin: true, tricky: "some" },
  { timer: 8, choices: 8, tiny: true, view: "random" },
  { timer: 7, blur: true },
  { timer: 6, lookalikes: "variants", fragment: true, tricky: "often" },
  { timer: 5, pixel: true },
];
const HITS_PER_LEVEL = 5;
const LOOK_ORDER = ["random", "similar", "variants"];
function ramped(base, level) {
  const s = { ...base };
  for (const step of RAMP.slice(0, level)) {
    if (step.timer) s.timer = String(+s.timer ? Math.min(+s.timer, step.timer) : step.timer);
    if (step.choices) s.choices = String(Math.max(+s.choices, step.choices));
    if (step.tricky && TRICKY_ORDER.indexOf(step.tricky) > TRICKY_ORDER.indexOf(s.tricky)) s.tricky = step.tricky;
    if (step.lookalikes && LOOK_ORDER.indexOf(step.lookalikes) > LOOK_ORDER.indexOf(s.lookalikes)) s.lookalikes = step.lookalikes;
    if (step.view && (s.view === "iso" || s.view === "oblique")) s.view = step.view; // keep a view the player picked on purpose
    for (const k of Object.keys(MOD_MULT)) if (step[k]) s[k] = true;
  }
  return s;
}
function rampNote(prev, cur) {
  const MOD_NAME = { blur: "blur", tiny: "long range", spin: "roll", pixel: "low-res", fragment: "partial contact", flash: "flash" };
  const out = [];
  if (cur.timer !== prev.timer) out.push(`${cur.timer} s timer`);
  if (cur.choices !== prev.choices) out.push(`${cur.choices} choices`);
  if (cur.lookalikes !== prev.lookalikes) out.push(cur.lookalikes === "variants" ? "same-family wrong answers" : "lookalike wrong answers");
  if (cur.tricky !== prev.tricky) out.push(cur.tricky === "often" ? "frequent tricky contacts" : "tricky contacts");
  if (cur.view !== prev.view) out.push(cur.view === "random" ? "any angle" : "off-axis angles");
  for (const k in MOD_NAME) if (cur[k] && !prev[k]) out.push(MOD_NAME[k]);
  return out.join(", ");
}

const dailyPlayedToday = () => store.get("daily", {}).date === todayUTC();
function untilUTCMidnight() {
  const now = new Date(), m = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now) / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}
const saveDaily = (done) => store.set("daily", {
  date: run.day, right: run.log.filter((l) => l.ok).length, score: run.score, n: run.log.length, done,
});

function startRun(mode) {
  const daily = mode === "daily";
  if (daily && dailyPlayedToday()) { show("menu"); return; }
  const s = daily ? DAILY_SETTINGS : { ...settings };
  rng = daily ? mulberry32(hashStr(todayUTC() + "|" + BUILD)) : Math.random;
  const pool = poolFor(mode, s);
  run = {
    mode, s, cur: s, level: 0, pool, used: new Set(), log: [], score: 0, streak: 0, maxStreak: 0, round: 0,
    lives: mode === "endless" ? 3 : Infinity,
    rounds: mode === "sprint" ? 20 : daily ? 10 : mode === "misses" ? Math.min(pool.length, 20) : Infinity,
    day: todayUTC(), // the daily's date is fixed at start, so a run that crosses midnight still counts for its own day
  };
  if (daily) saveDaily(false);
  $("#h-lives-cell").hidden = run.lives === Infinity;
  $("#h-level-cell").hidden = mode !== "endless";
  $("#btn-end").hidden = mode !== "endless";
  $("#h-best").textContent = scores.best(mode);
  show("game");
  nextRound();
}

function chooseTarget() {
  let avail = run.pool.filter((x) => !run.used.has(x.id));
  if (!avail.length) { run.used.clear(); avail = run.pool; }
  if (!run.s.weighted || run.mode === "daily") return pick(avail);
  const w = avail.map((x) => 1 + 4 * missRate(x.id));
  let r = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < avail.length; i++) if ((r -= w[i]) <= 0) return avail[i];
  return avail[avail.length - 1];
}

function similarity(a, b) {
  let d = Math.abs((a.size ?? 3) - (b.size ?? 3)) * 2;
  if (a.career !== b.career) d += 1.5;
  if (a.role !== b.role) d += 1;
  if (a.dims && b.dims) d += Math.abs(Math.log(a.dims[0] / b.dims[0])) * 3;
  if (a.ground !== b.ground) d += 10;
  return d;
}

function chooseDistractors(target, n) {
  const s = run.cur;
  // Wrong answers come from every ship (not just the pool), so small pools still get 4–8 options.
  const all = listFor(s.variants).filter((x) => x.id !== target.id && (s.ground || !x.ground));
  const out = [], fams = new Set([target.family]);
  const take = (x) => { if (out.length < n && !out.includes(x)) { out.push(x); fams.add(x.family); } };
  if (s.lookalikes === "variants") {
    shuffle(all.filter((x) => x.family === target.family)).forEach(take);
  }
  const rest = all.filter((x) => !fams.has(x.family));
  let ordered;
  if (s.lookalikes === "random") ordered = shuffle(rest);
  else {
    // closest 12 by size/career/role/length, shuffled so it is not always the same three
    const shape = twinEntries(target, all).filter((t) => !t.same && !fams.has(t.entry.family) && t.sim >= 0.6).map((t) => t.entry);
    const heur = [...rest].sort((a, b) => similarity(target, a) - similarity(target, b)).filter((x) => !shape.includes(x));
    ordered = [...shuffle(shape.slice(0, 6)), ...shuffle(heur.slice(0, 12)), ...heur.slice(12)];
  }
  for (const x of ordered) { if (out.length >= n) break; if (!fams.has(x.family)) take(x); }
  for (const x of shuffle(all)) take(x); // tiny pools: relax family rule
  return out.slice(0, n);
}

function nextRound() {
  if (run.round >= run.rounds || run.lives <= 0) return endRun();
  run.round++;
  if (run.mode === "endless") {
    const hits = run.log.filter((l) => l.ok).length;
    const level = Math.min(RAMP.length, 1 + Math.floor(hits / HITS_PER_LEVEL));
    if (level !== run.level) {
      const prev = run.cur, next = ramped(run.s, level);
      const note = rampNote(prev, next);
      if (run.level && note) toast(`Level ${level}: ${note}`);
      run.level = level; run.cur = next;
    }
    $("#h-level").textContent = run.level;
  }
  const s = run.cur;
  const n = +s.choices;
  const tr = run.mode !== "daily" && rng() < (TRICKY_P[s.tricky] || 0) ? trickyRound(n, s) : null;
  const target = tr ? tr.target : chooseTarget();
  run.used.add(target.id);
  const options = tr ? tr.options : shuffle([target, ...chooseDistractors(target, n - 1)]);
  let style = s.style;
  if (style === "mixed") style = target.cap && rng() < 0.34 ? "cap" : pick(["sil", "holo"]);
  const view = pickView(s.view);
  round = { target, options, style, view, hints: 0, answered: false, t0: 0, tricky: !!tr };

  $("#h-round").textContent = run.rounds === Infinity ? run.round : `${run.round}/${run.rounds}`;
  updateHud();
  $("#target-label").textContent = tr ? "⚠ TRICKY CONTACT" : "UNKNOWN CONTACT";
  $("#reveal").hidden = true;
  $("#btn-next").hidden = true;
  $("#btn-hint").disabled = false;
  $("#btn-skip").disabled = false;
  $$("#sigs b").forEach((b) => { b.textContent = "???"; b.classList.remove("on"); });

  const box = $("#choices");
  box.replaceChildren(...options.map((o, i) => {
    const b = document.createElement("button");
    b.className = "choice"; b.dataset.id = o.id;
    const k = document.createElement("kbd"); k.textContent = i + 1;
    const t = document.createElement("span"); t.textContent = o.name;
    b.append(k, t);
    b.addEventListener("click", () => answer(o.id));
    return b;
  }));

  loadImage(target, style, view, s);
}

function loadImage(ship, style, view, s) {
  const img = $("#ship-img"), cv = $("#pix"), stage = $("#stage");
  img.hidden = false; cv.hidden = true;
  img.style.transform = ""; img.style.opacity = "0";
  stage.style.filter = ""; stage.style.clipPath = "";
  $("#flash-cover").hidden = true;
  img.classList.toggle("cap", style === "cap");
  const token = {};
  round.token = token;
  img.onload = () => {
    if (round?.token !== token) return;
    const tf = [];
    if (s.spin) tf.push(`rotate(${Math.floor(rng() * 360)}deg)`, `scaleX(${rng() < .5 ? -1 : 1})`);
    if (s.tiny) tf.push("scale(.32)");
    if (s.fragment && style !== "cap") {
      const [u, v] = opaquePoint(img);
      tf.push("scale(2.6)", `translate(${(0.5 - u) * 100}%, ${(0.5 - v) * 100}%)`);
      stage.style.clipPath = "circle(50%)";
    }
    const transform = tf.join(" ");
    if (s.blur) stage.style.filter = "blur(5px)";
    if (s.pixel) {
      const px = s.tiny ? 40 : 56;
      cv.width = cv.height = px;
      const ctx = cv.getContext("2d");
      ctx.imageSmoothingEnabled = true;
      ctx.clearRect(0, 0, px, px);
      const r = Math.min(px / img.naturalWidth, px / img.naturalHeight);
      ctx.drawImage(img, (px - img.naturalWidth * r) / 2, (px - img.naturalHeight * r) / 2, img.naturalWidth * r, img.naturalHeight * r);
      cv.style.transform = transform;
      img.hidden = true; cv.hidden = false;
      cv.classList.toggle("cap", style === "cap");
    } else {
      img.style.transform = transform;
    }
    img.style.opacity = "1";
    round.t0 = performance.now();
    if (s.flash) setTimeout(() => { if (round?.token === token && !round.answered) $("#flash-cover").hidden = false; }, 1200);
    startTimer(+s.timer);
  };
  img.onerror = () => { if (round?.token === token) { console.warn("missing image", img.src); nextRoundSilently(); } };
  img.src = imgSrc(ship, style, view);
}
function nextRoundSilently() { run.round--; nextRound(); }

// random opaque pixel of the loaded image, as [0..1] coords of the square frame
function opaquePoint(img) {
  const N = 48, c = document.createElement("canvas"); c.width = c.height = N;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, N, N);
  const d = ctx.getImageData(0, 0, N, N).data, pts = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (d[(y * N + x) * 4 + 3] > 140) pts.push([(x + .5) / N, (y + .5) / N]);
  return pts.length ? pick(pts) : [.5, .5];
}

// ---------- timer ----------
let raf = 0;
function startTimer(sec) {
  stopTimer();
  const ring = $("#ring-timer");
  if (!sec) return;
  ring.classList.add("run");
  const tick = () => {
    const f = Math.min(1, (performance.now() - round.t0) / (sec * 1000));
    ring.style.strokeDashoffset = String(f * 100);
    if (f >= 1) { answer(null); return; }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
function stopTimer() {
  cancelAnimationFrame(raf);
  const ring = $("#ring-timer"); ring.classList.remove("run"); ring.style.strokeDashoffset = "0";
}

// ---------- hints / answers ----------
function revealHint(key, ship) { const b = $(`#sigs b[data-hint="${key}"]`); b.textContent = fmtHint(ship, key); b.classList.add("on"); }
function hint() {
  if (!round || round.answered || round.hints >= HINTS.length) return;
  revealHint(HINTS[round.hints], round.target);
  round.hints++;
  if (round.hints >= HINTS.length) $("#btn-hint").disabled = true;
}

function answer(id) {
  if (!round || round.answered) return;
  round.answered = true;
  stopTimer();
  const t = round.target, ok = id === t.id, s = run.cur;
  const elapsed = (performance.now() - round.t0) / 1000;
  let pts = 0, fast = 0;
  if (ok) {
    run.streak++;
    run.maxStreak = Math.max(run.maxStreak, run.streak);
    // Speed bonus: up to +50% for an instant answer, fading to 0 at the timer (or SPEED_WINDOW s when untimed).
    const base = 100 * multiplier(s) * (round.tricky ? 1.5 : 1) * Math.max(0.2, 1 - 0.2 * round.hints);
    fast = Math.round(base * 0.5 * Math.max(0, 1 - elapsed / (+s.timer || SPEED_WINDOW)));
    pts = Math.round(base) + fast + Math.min(100, 10 * (run.streak - 1));
    run.score += pts;
  } else {
    run.streak = 0;
    if (run.lives !== Infinity) run.lives--;
  }
  record(t.id, ok);
  run.log.push({ id: t.id, ok, pts, guess: id, hints: round.hints });
  if (run.mode === "daily") saveDaily(false);

  $$("#choices .choice").forEach((b) => {
    b.disabled = true;
    if (b.dataset.id === t.id) b.classList.add("right");
    else if (b.dataset.id === id) b.classList.add("wrong");
  });
  HINTS.forEach((k) => revealHint(k, t));
  $("#flash-cover").hidden = true;
  $("#stage").style.filter = ""; $("#ship-img").style.transform = ""; $("#ship-img").hidden = false; $("#pix").hidden = true;
  $("#stage").style.clipPath = "";
  $("#target-label").textContent = t.name.toUpperCase();

  const v = $("#verdict");
  v.className = "verdict " + (ok ? "good" : "bad");
  v.textContent = ok ? `Correct · +${pts}${fast ? ` (⚡ ${fast} speed)` : ""}` : id === null ? (elapsed >= +s.timer && +s.timer ? "Time out" : "Skipped") : "Wrong";
  $("#reveal-name").textContent = t.name;
  $("#reveal-meta").textContent = [t.mfr, fmtHint(t, "role"), fmtHint(t, "size"), `crew ${fmtHint(t, "crew")}`].join(" · ")
    + (Array.isArray(t.variants) ? `\nVariants: ${t.variants.join(", ")}` : "");
  $("#reveal-views").replaceChildren(...REVEAL_VIEWS.map((vw) => {
    const f = document.createElement("figure");
    const im = document.createElement("img"); im.src = imgSrc(t, "holo", vw); im.alt = `${t.name} ${VIEW_LABEL[vw]}`; im.loading = "lazy";
    const c = document.createElement("figcaption"); c.textContent = VIEW_LABEL[vw];
    f.append(im, c); return f;
  }));
  $("#reveal").hidden = false;
  $("#btn-next").hidden = false;
  $("#btn-hint").disabled = true;
  $("#btn-skip").disabled = true;
  $("#btn-next").textContent = run.round >= run.rounds || run.lives <= 0 ? "Results" : "Next";
  $("#btn-next").focus({ preventScroll: true });
  updateHud();
}

function updateHud() {
  $("#h-score").textContent = run.score;
  $("#h-streak").textContent = run.streak;
  $("#h-lives").textContent = run.lives === Infinity ? "∞" : "▮".repeat(run.lives) || "0";
}

function endRun() {
  stopTimer();
  const right = run.log.filter((l) => l.ok).length;
  const prevBest = scores.best(run.mode);
  const callsign = sanitizeName(store.get("callsign", ""));
  const mult = multiplier(run.cur);
  // a run with no answers is not worth a board slot
  const placed = run.log.length
    ? scores.add(run.mode, { name: callsign, s: run.score, hit: right, n: run.log.length, st: run.maxStreak, x: mult, d: todayUTC() })
    : { rank: 0, id: "" };
  const isBest = placed.rank === 1 && run.score > prevBest;
  if (run.mode === "daily") saveDaily(true);
  $("#btn-again").hidden = run.mode === "daily";

  $("#res-kicker").textContent = MODE_NAMES[run.mode] + (run.mode === "endless" ? ` · reached level ${run.level}` : "");
  $("#res-title").textContent = `${right}/${run.log.length} identified · ${run.score.toLocaleString()} pts`;
  $("#res-sub").textContent = isBest ? "🏆 New high score!" : placed.rank ? `#${placed.rank} on your ${MODE_NAMES[run.mode]} board.` : `Best: ${prevBest.toLocaleString()} pts.`;
  $("#res-sub").classList.toggle("hi", isBest);

  const cs = $("#callsign");
  cs.value = store.get("callsign", "");
  cs.oninput = () => {
    store.set("callsign", cs.value);
    if (placed.id) scores.rename(placed.id, cs.value);
    renderShare(); renderResBoard();
  };

  const MOD_LABEL = { blur: "blur", tiny: "long range", spin: "roll", pixel: "low-res", fragment: "partial", flash: "flash" };
  const lastHit = [...run.log].reverse().find((l) => l.ok) || run.log[run.log.length - 1];
  const ship = lastHit ? byId.get(lastHit.id) : null;
  const spec = () => ({
    name: sanitizeName(store.get("callsign", "")), modeName: MODE_NAMES[run.mode] + (run.mode === "endless" ? ` Lvl ${run.level}` : ""), date: todayUTC(),
    score: run.score, hit: right, n: run.log.length, streak: run.maxStreak, mult,
    mods: [...Object.keys(MOD_LABEL).filter((k) => run.cur[k]).map((k) => MOD_LABEL[k]), ...(run.cur.lookalikes !== "random" ? [run.cur.lookalikes] : [])],
    log: run.log, rank: placed.rank,
    ship: ship ? { name: ship.name, src: imgSrc(ship, "holo", "iso") } : null,
  });
  let drawSeq = 0;
  const renderShare = async () => {
    const sp = spec();
    $("#res-share").textContent = discordText(sp);
    const seq = ++drawSeq, cv = await drawCard(sp);
    if (seq !== drawSeq) return;
    const pv = $("#card-preview");
    pv.getContext("2d").drawImage(cv, 0, 0);
  };
  const renderResBoard = () => {
    $("#res-board-title").textContent = `${MODE_NAMES[run.mode]} high scores`;
    $("#res-board").replaceChildren(scoreTable(scores.list(run.mode), placed.id));
  };
  renderShare(); renderResBoard();

  $("#btn-copy-text").onclick = async () => toast((await copyText(discordText(spec()))) ? "Copied. Paste it in Discord." : "Copy failed. Select the text and copy it.");
  $("#btn-copy-img").onclick = () => copyImage(spec()).then(() => toast("Image copied. Paste it in Discord."), () => { toast("This browser can't copy images, so it was saved instead."); saveImage(spec()); });
  $("#btn-save-img").onclick = () => saveImage(spec());
  const ns = $("#btn-native-share");
  ns.hidden = typeof navigator.share !== "function";
  ns.onclick = () => Promise.resolve(navigator.share({ text: discordText(spec()) })).catch(() => {});
  $("#res-log").replaceChildren(...run.log.map((l) => {
    const li = document.createElement("li");
    const s = byId.get(l.id);
    const tag = document.createElement("span"); tag.className = l.ok ? "ok" : "no"; tag.textContent = l.ok ? "✔ " : "✘ ";
    const nm = document.createTextNode(s.name);
    li.append(tag, nm);
    if (!l.ok) { const sm = document.createElement("small"); sm.textContent = l.guess ? ` — you said ${byId.get(l.guess).name}` : " — no answer"; li.append(sm); }
    return li;
  }));
  show("results");
}

// ---------- study ----------
function renderStudy() {
  const q = $("#study-q").value.trim().toLowerCase();
  const sort = $("#study-sort").value;
  const style = settings.style === "mixed" ? "holo" : settings.style;
  let list = eligible().filter((x) => !q || `${x.name} ${x.mfr} ${x.role} ${x.career}`.toLowerCase().includes(q));
  if (sort === "weak") list.sort((a, b) => missRate(b.id) - missRate(a.id));
  else if (sort === "size") list.sort((a, b) => (a.dims?.[0] ?? 0) - (b.dims?.[0] ?? 0));
  const grid = $("#study-grid");
  grid.classList.toggle("hide-names", $("#study-hide").checked);
  grid.replaceChildren(...list.map((x) => {
    const card = document.createElement("button");
    card.className = "card"; card.type = "button";
    let vi = Math.max(0, VIEWS.indexOf(VIEW_GROUPS[settings.view] ? VIEW_GROUPS[settings.view][0] : settings.view));
    const pic = document.createElement("div"); pic.className = "pic";
    const im = document.createElement("img"); im.loading = "lazy"; im.alt = x.name;
    im.src = imgSrc(x, style, VIEWS[vi]);
    if (style === "cap") im.style.filter = "none";
    pic.append(im);
    const cap = document.createElement("div"); cap.className = "cap-line";
    const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = x.name;
    const st = stats[x.id];
    const sm = document.createElement("small");
    sm.textContent = `${fmtHint(x, "role")}${Array.isArray(x.variants) ? ` · ${x.variants.length} variants` : ""}${st ? ` · ${st.right}/${st.seen}` : ""}`;
    if (Array.isArray(x.variants) && !$("#study-hide").checked) card.title = x.variants.join("\n");
    cap.append(nm, sm);
    card.append(pic, cap);
    if (!card.title) card.title = "Click: next angle / show name";
    card.addEventListener("click", () => {
      card.classList.add("peek");
      if (style === "cap") return;
      vi = (vi + 1) % VIEWS.length; im.src = imgSrc(x, style, VIEWS[vi]);
    });
    return card;
  }));
}

// ---------- settings ----------
function renderSettings() {
  const f = $("#settings");
  for (const el of f.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") el.checked = !!settings[el.name];
    else el.value = settings[el.name];
  }
  const SHIPS = listFor(settings.variants);
  const caps = SHIPS.filter((x) => x.cap).length;
  f.elements.style.querySelector('option[value="cap"]').textContent = `Real in-game caps only (${caps})`;
  const mfrs = [...new Set(SHIPS.map((x) => x.mfr))].sort();
  $("#mfr-list").replaceChildren(...mfrs.map((m) => {
    const l = document.createElement("label"); l.className = "chk";
    const c = document.createElement("input"); c.type = "checkbox"; c.checked = !settings.mfrOff.includes(m); c.dataset.mfr = m;
    c.addEventListener("change", () => {
      settings.mfrOff = c.checked ? settings.mfrOff.filter((x) => x !== m) : [...settings.mfrOff, m];
      saveSettings();
    });
    const n = SHIPS.filter((x) => x.mfr === m).length;
    l.append(c, document.createTextNode(` ${m} (${n})`));
    return l;
  }));
  const seen = Object.values(stats);
  const tot = seen.reduce((a, s) => a + s.seen, 0), ok = seen.reduce((a, s) => a + s.right, 0);
  $("#progress-meta").textContent = tot ? `${seen.length} ships seen · ${ok}/${tot} correct (${Math.round(100 * ok / tot)}%)` : "No answers yet.";
}
function saveSettings() { store.set("settings", settings); setTint(settings.tint); }

function bindSettings() {
  const f = $("#settings");
  f.addEventListener("change", (e) => {
    const el = e.target;
    if (!el.name) return;
    settings[el.name] = el.type === "checkbox" ? el.checked : el.value;
    saveSettings();
  });
  $("#mfr-all").onclick = () => { settings.mfrOff = []; saveSettings(); renderSettings(); };
  $("#mfr-none").onclick = () => { settings.mfrOff = [...new Set(ALL.map((x) => x.mfr))]; saveSettings(); renderSettings(); };
  $("#btn-reset").onclick = () => {
    if (!$("#btn-reset").dataset.armed) { $("#btn-reset").dataset.armed = "1"; $("#btn-reset").textContent = "Click again to wipe"; return; }
    stats = {}; store.set("stats", stats);
    delete $("#btn-reset").dataset.armed; $("#btn-reset").textContent = "Reset stats";
    renderSettings();
  };
}

// ---------- wiring ----------
function bind() {
  document.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-nav]");
    if (nav) { e.preventDefault(); show(nav.dataset.nav); }
    const mode = e.target.closest(".mode");
    if (mode && !mode.disabled) startRun(mode.dataset.mode);
  });
  $("#btn-hint").onclick = hint;
  $("#btn-skip").onclick = () => answer(null);
  // Endless only: bank the score now. An unanswered contact is dropped, not counted as a miss.
  $("#btn-end").onclick = () => { if (run && run.mode === "endless") { stopTimer(); round = null; endRun(); } };
  $("#btn-next").onclick = nextRound;
  $("#btn-again").onclick = () => startRun(run.mode);
  $("#btn-clear-board").onclick = () => {
    const b = $("#btn-clear-board");
    if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Click again to confirm"; return; }
    scores.clear(boardTab); renderScores();
  };
  $("#study-q").addEventListener("input", renderStudy);
  $("#study-sort").addEventListener("change", renderStudy);
  $("#study-hide").addEventListener("change", renderStudy);
  document.addEventListener("keydown", (e) => {
    if ($("#view-game").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.matches("input, select")) return;
    const k = e.key.toLowerCase();
    if (/^[1-8]$/.test(k) && round && !round.answered) { const o = round.options[+k - 1]; if (o) answer(o.id); }
    else if (k === "h") hint();
    else if (k === "s" && round && !round.answered) answer(null);
    else if ((k === "enter" || k === " ") && round?.answered) { e.preventDefault(); nextRound(); }
  });
  bindSettings();
}

async function init() {
  setTint(settings.tint);
  bind();
  try {
    const res = await fetch("data/ships.json");
    const data = await res.json();
    ALL = Array.isArray(data.ships) ? data.ships : [];
    HULLS = data.hulls && typeof data.hulls === "object" ? data.hulls : {};
    try { const t = await (await fetch("data/twins.json")).json(); TWINS = t && typeof t.twins === "object" ? t.twins : {}; } catch { TWINS = {}; }
    BUILD = data.build || "";
  } catch (err) {
    console.error(err);
    $("#data-meta").textContent = "Could not load ship data.";
    return;
  }
  [...ALL, ...listFor("base")].forEach((x) => byId.set(x.id, x));
  $("#data-meta").textContent = `${listFor("base").length} hulls · ${ALL.length} ships with variants · game build ${BUILD}`;
  $("#foot-build").textContent = `game build ${BUILD}`;
  show("menu");
}
// headless tests read the live round (?e2e)
if (new URLSearchParams(location.search).has("e2e")) window.__round = () => round && { target: round.target.id, n: round.options.length, timer: run.cur.timer, level: run.level, tricky: round.tricky, opts: round.options.map((o) => o.id) };
if (new URLSearchParams(location.search).has("e2e")) window.__twins = () => TWINS;
init();
