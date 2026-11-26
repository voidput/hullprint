// Local high scores: top 10 per mode, kept in localStorage (no server).
// Entries come back from storage, so every field is re-validated before it reaches the page.
export const MODE_NAMES = { endless: "Endless", sprint: "Sprint 20", daily: "Daily 10", misses: "Drill misses" };
const MAX = 10;

export const safeInt = (v, lo, hi, d) => (Number.isFinite(v) && v >= lo ? Math.min(hi, Math.floor(v)) : d);
export function sanitizeName(n) {
  const s = String(n ?? "").replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, "").replace(/\s+/g, " ").trim().slice(0, 18);
  return s || "Pilot";
}
function clean(e) {
  if (!e || typeof e !== "object") return null;
  return {
    id: String(e.id || "").slice(0, 16),
    name: sanitizeName(e.name),
    s: safeInt(e.s, 0, 1e9, 0),
    hit: safeInt(e.hit, 0, 9999, 0),
    n: safeInt(e.n, 0, 9999, 0),
    st: safeInt(e.st, 0, 9999, 0),
    x: Number.isFinite(e.x) ? Math.min(99, Math.max(1, e.x)) : 1,
    d: /^\d{4}-\d{2}-\d{2}$/.test(e.d) ? e.d : "",
  };
}

export function makeScores(store) {
  const all = () => {
    const raw = store.get("scores", {});
    const out = {};
    for (const m of Object.keys(MODE_NAMES)) out[m] = (Array.isArray(raw[m]) ? raw[m] : []).map(clean).filter(Boolean).slice(0, MAX);
    return out;
  };
  return {
    list: (mode) => all()[mode] || [],
    best: (mode) => (all()[mode]?.[0]?.s ?? 0),
    /** Insert; returns 1-based rank, or 0 when it did not make the top 10. */
    add(mode, entry) {
      const a = all();
      const e = clean({ ...entry, id: Math.random().toString(36).slice(2, 10) });
      const l = [...(a[mode] || []), e].sort((p, q) => q.s - p.s || q.hit - p.hit);
      a[mode] = l.slice(0, MAX);
      store.set("scores", a);
      const rank = a[mode].findIndex((x) => x.id === e.id) + 1;
      return { rank, id: e.id };
    },
    rename(id, name) {
      const a = all();
      for (const m in a) for (const e of a[m]) if (e.id === id) e.name = sanitizeName(name);
      store.set("scores", a);
    },
    clear(mode) { const a = all(); a[mode] = []; store.set("scores", a); },
  };
}

/** Table of entries; highlights the row whose id === hi. */
export function scoreTable(list, hi) {
  const t = document.createElement("table");
  t.className = "scores";
  const head = t.createTHead().insertRow();
  ["#", "Callsign", "Score", "Hits", "Streak", "Mult", "Date"].forEach((h) => { const th = document.createElement("th"); th.textContent = h; head.append(th); });
  const body = t.createTBody();
  if (!list.length) {
    const td = body.insertRow().insertCell(); td.colSpan = 7; td.className = "empty"; td.textContent = "No scores yet. Fly a run.";
    return t;
  }
  list.forEach((e, i) => {
    const r = body.insertRow();
    if (e.id && e.id === hi) r.className = "me";
    [`#${i + 1}`, e.name, e.s.toLocaleString(), `${e.hit}/${e.n}`, String(e.st), `×${e.x.toFixed(2)}`, e.d].forEach((v, j) => {
      const c = r.insertCell(); c.textContent = v; if (j >= 2 && j <= 5) c.className = "n";
    });
  });
  return t;
}
