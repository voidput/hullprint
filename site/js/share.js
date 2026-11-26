// Discord share: markdown text + a PNG score card drawn on canvas (no deps).
// Text drawn on canvas needs no escaping; Discord markdown in the callsign is escaped and @ is defused.
import { sanitizeName } from "./scores.js";

export const SITE_URL = "https://hullprint.starorg.tools";
const escMd = (s) => String(s).replace(/([\\*_~`|>#\[\]()-])/g, "\\$1").replace(/@/g, "@\u200b");
const squares = (log) => log.map((l) => (l.ok ? (l.hints ? "🟨" : "🟩") : "🟥")).join("");

/** spec: {name, modeName, date, score, hit, n, streak, mult, mods[], log[], rank, ship:{name, src}} */
export function discordText(sp) {
  const lines = [
    `**${escMd(sanitizeName(sp.name))}** ID'd **${sp.hit}/${sp.n}** hulls for **${sp.score.toLocaleString()}** pts in Hullprint 🛰️`,
    [sp.modeName, sp.date, sp.streak ? `best streak ${sp.streak}` : "", `×${sp.mult.toFixed(2)}`, sp.mods.length ? `hard: ${sp.mods.join(", ")}` : "", sp.rank === 1 ? "🏆 new high score" : sp.rank ? `#${sp.rank} on my board` : ""].filter(Boolean).join(" · "),
  ];
  if (sp.log.length) lines.push(squares(sp.log.slice(0, 40)) + (sp.log.length > 40 ? "…" : ""));
  lines.push(SITE_URL);
  return lines.join("\n");
}

function loadImg(src) {
  return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}
// grey/white render -> tinted, alpha kept
function tinted(img, color, size) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0, size, size);
  x.globalCompositeOperation = "multiply"; x.fillStyle = color; x.fillRect(0, 0, size, size);
  x.globalCompositeOperation = "screen"; x.globalAlpha = .18; x.fillStyle = "#fff"; x.fillRect(0, 0, size, size);
  x.globalAlpha = 1; x.globalCompositeOperation = "destination-in"; x.drawImage(img, 0, 0, size, size);
  return c;
}

export async function drawCard(sp) {
  const W = 1200, H = 630;
  const cs = getComputedStyle(document.body);
  const accent = cs.getPropertyValue("--accent").trim() || "#ff5a52";
  const font = (w, px, fam = "Oxanium") => `${w} ${px}px "${fam}", system-ui, sans-serif`;
  await document.fonts?.ready;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const g = cv.getContext("2d");

  // background + glow
  g.fillStyle = "#0b0d10"; g.fillRect(0, 0, W, H);
  const cx = 880, cy = 330, R = 250;
  const rg = g.createRadialGradient(cx, cy, 10, cx, cy, R + 60);
  rg.addColorStop(0, accent + "40"); rg.addColorStop(.6, accent + "12"); rg.addColorStop(1, "transparent");
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  // scanlines
  g.fillStyle = "rgba(0,0,0,.18)"; for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 2);

  // reticle
  g.strokeStyle = accent; g.lineWidth = 4; g.globalAlpha = .6; g.setLineDash([90, 22, 6, 22]);
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]); g.lineWidth = 1; g.globalAlpha = .25;
  g.beginPath(); g.arc(cx, cy, R - 18, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;

  if (sp.ship?.src) {
    const img = await loadImg(sp.ship.src);
    if (img) {
      const s = 330;
      g.shadowColor = accent; g.shadowBlur = 18;
      g.drawImage(tinted(img, accent, 512), cx - s / 2, cy - s / 2 + 10, s, s);
      g.shadowBlur = 0;
    }
    g.fillStyle = "#dfe6ee"; g.font = font(700, 20); g.textAlign = "center";
    g.fillText(sp.ship.name.toUpperCase().slice(0, 34), cx, cy - R + 70);
    g.textAlign = "left";
  }

  // left column
  const L = 64;
  g.font = font(700, 34); g.fillStyle = "#dfe6ee"; g.fillText("HULL", L, 86);
  const hw = g.measureText("HULL").width; g.fillStyle = accent; g.fillText("PRINT", L + hw, 86);
  g.font = font(600, 15); g.fillStyle = "#8794a3"; g.fillText("STAR CITIZEN SHIP ID", L, 112);

  g.font = font(600, 18); g.fillStyle = accent; g.fillText(`${sp.modeName.toUpperCase()} · ${sp.date}`, L, 180);
  g.font = font(700, 30); g.fillStyle = "#dfe6ee"; g.fillText(sanitizeName(sp.name).slice(0, 18), L, 222);

  g.font = font(700, 108, "JetBrains Mono"); g.fillStyle = "#ffffff"; g.fillText(sp.score.toLocaleString(), L - 4, 340);
  g.font = font(600, 18); g.fillStyle = "#8794a3"; g.fillText("POINTS", L, 370);

  const stat = (label, val, x) => {
    g.font = font(600, 14); g.fillStyle = "#8794a3"; g.fillText(label, x, 418);
    g.font = font(600, 30, "JetBrains Mono"); g.fillStyle = "#dfe6ee"; g.fillText(val, x, 452);
  };
  stat("HITS", `${sp.hit}/${sp.n}`, L); stat("STREAK", String(sp.streak), L + 150); stat("MULT", `×${sp.mult.toFixed(2)}`, L + 290);

  // result squares
  const sq = 22, gap = 6, perRow = 20;
  sp.log.slice(0, 40).forEach((l, i) => {
    g.fillStyle = l.ok ? (l.hints ? "#e8c547" : "#4fd08a") : "#ff5a52";
    g.fillRect(L + (i % perRow) * (sq + gap), 488 + Math.floor(i / perRow) * (sq + gap), sq, sq);
  });

  if (sp.rank === 1) { g.font = font(700, 18); g.fillStyle = "#e8c547"; g.fillText("🏆 NEW HIGH SCORE", L, 580); }
  else if (sp.mods.length) { g.font = font(600, 15); g.fillStyle = "#8794a3"; g.fillText(`HARD: ${sp.mods.join(" · ").toUpperCase()}`.slice(0, 60), L, 580); }
  g.font = font(600, 16); g.fillStyle = "#8794a3"; g.textAlign = "right"; g.fillText(SITE_URL.replace("https://", ""), W - 40, H - 28);
  return cv;
}

export async function cardBlob(sp) {
  const cv = await drawCard(sp);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/png"));
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0"; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove(); return ok;
  }
}
export async function copyImage(sp) {
  const blob = await cardBlob(sp);
  if (!(navigator.clipboard?.write && window.ClipboardItem)) throw new Error("noclip");
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}
export async function saveImage(sp) {
  const blob = await cardBlob(sp);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `hullprint-${sp.date}-${sp.score}.png`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
