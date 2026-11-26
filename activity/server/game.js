// Hullprint Party game logic: pure, no I/O, so it is unit-testable.
// The server holds the answer for each round; clients only ever see the image and the options.

export const VIEW_GROUPS = {
  iso: ["iso"],
  radar: ["front", "head", "head_lo"],
  oblique: ["iso", "fq_hi", "fq_lo", "rq", "rq_lo"],
  random: ["iso", "side", "top", "front", "head", "head_lo", "fq_hi", "fq_lo", "rq", "rq_lo", "rear", "belly"],
};
export const DEFAULT_SETTINGS = { rounds: 10, timer: 15, choices: 4, view: "oblique", style: "holo", variants: "base", lookalikes: true };
const LIMITS = { rounds: [3, 30], timer: [5, 30], choices: [2, 8] };

export function cleanSettings(raw = {}) {
  const s = { ...DEFAULT_SETTINGS };
  for (const k of ["rounds", "timer", "choices"]) {
    const v = Math.round(Number(raw[k]));
    if (Number.isFinite(v)) s[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v));
  }
  if (raw.view in VIEW_GROUPS) s.view = raw.view;
  if (["holo", "sil", "mixed"].includes(raw.style)) s.style = raw.style;
  if (["base", "all"].includes(raw.variants)) s.variants = raw.variants;
  if (typeof raw.lookalikes === "boolean") s.lookalikes = raw.lookalikes;
  return s;
}

export function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const shuffle = (arr, rng) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

/** Same collapse as site/js/app.js listFor(): one entry per hull line in "base" mode. Spaceships only. */
export function buildList(data, variants) {
  const all = (data.ships || []).filter((x) => !x.ground);
  if (variants === "all") return all.map((x) => ({ ...x, img: x.id }));
  const hulls = data.hulls || {};
  const groups = new Map();
  for (const x of all) { const k = x.hull || x.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const out = [];
  for (const [k, g] of groups) {
    const h = hulls[k];
    if (!h || g.length < 2) { out.push(...g.map((x) => ({ ...x, img: x.id }))); continue; }
    const rep = g.find((x) => x.id === h.rep) || g[0];
    out.push({ ...rep, id: "h:" + k, img: rep.id, name: h.name, variants: g.map((x) => x.name) });
  }
  return out;
}

function similarity(a, b) {
  let d = Math.abs((a.size ?? 3) - (b.size ?? 3)) * 2;
  if (a.career !== b.career) d += 1.5;
  if (a.role !== b.role) d += 1;
  if (a.dims && b.dims) d += Math.abs(Math.log(a.dims[0] / b.dims[0])) * 3;
  return d;
}

/** Build every round up front from a seed, so a game is reproducible and the server never improvises. */
export function planGame(list, settings, seed) {
  const rng = mulberry32(seed);
  const targets = shuffle(list, rng).slice(0, settings.rounds);
  return targets.map((target) => {
    const others = list.filter((x) => x.family !== target.family);
    let pool;
    if (settings.lookalikes) {
      const sorted = [...others].sort((a, b) => similarity(target, a) - similarity(target, b));
      pool = shuffle(sorted.slice(0, 12), rng);
    } else pool = shuffle(others, rng);
    const wrong = [];
    const fams = new Set();
    for (const x of pool) { if (wrong.length >= settings.choices - 1) break; if (!fams.has(x.family)) { wrong.push(x); fams.add(x.family); } }
    const options = shuffle([target, ...wrong], rng).map((x) => ({ id: x.id, name: x.name }));
    const style = settings.style === "mixed" ? pick(["holo", "sil"], rng) : settings.style;
    const view = pick(VIEW_GROUPS[settings.view], rng);
    return {
      answer: { id: target.id, name: target.name, mfr: target.mfr, role: [target.career, target.role].filter(Boolean).join(" / "), variants: target.variants || null },
      img: `ships/${target.img}/${view}_${style}.webp`,
      reveal: `ships/${target.img}/iso_holo.webp`,
      options,
    };
  });
}

/** Points for a correct answer: base 100, up to +100 for speed, +50 for the first correct answer in the room. */
export function scoreAnswer({ correct, msLeft, msTotal, first }) {
  if (!correct) return 0;
  const speed = Math.max(0, Math.min(1, msLeft / msTotal));
  return 100 + Math.round(100 * speed) + (first ? 50 : 0);
}
