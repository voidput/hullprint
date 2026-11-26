// Hullprint Party server: Discord OAuth token exchange + WebSocket game rooms (one per Activity instance).
// Env: VITE_DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, PORT (3001), ALLOW_DEV=1 (lets ?dev browsers join without Discord).
import express from "express";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { WebSocketServer } from "ws";
import { buildList, cleanSettings, planGame, scoreAnswer, DEFAULT_SETTINGS } from "./game.js";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const CLIENT_ID = process.env.VITE_DISCORD_CLIENT_ID || "";
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || "";
const ALLOW_DEV = process.env.ALLOW_DEV === "1";
const DATA = JSON.parse(readFileSync(join(here, "../../site/data/ships.json"), "utf8"));
const LISTS = { base: buildList(DATA, "base"), all: buildList(DATA, "all") };
const REVEAL_MS = 5000;
const MAX_PLAYERS = 25;

const app = express();
app.use(express.json({ limit: "8kb" }));

app.post("/api/token", async (req, res) => {
  const code = typeof req.body?.code === "string" ? req.body.code : "";
  if (!code || !CLIENT_ID || !CLIENT_SECRET) return res.status(400).json({ error: "bad_request" });
  try {
    const r = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: "authorization_code", code }),
    });
    const j = await r.json();
    if (!r.ok || !j.access_token) return res.status(401).json({ error: "exchange_failed" });
    res.json({ access_token: j.access_token });
  } catch {
    res.status(502).json({ error: "discord_unreachable" });
  }
});
app.get("/api/health", (_req, res) => res.json({ ok: true, rooms: rooms.size, ships: LISTS.base.length }));

const dist = join(here, "../dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) app.use(express.static(dist, { maxAge: "1h" }));

// ---------- rooms ----------
const rooms = new Map(); // instanceId -> Room

class Room {
  constructor(id) {
    this.id = id;
    this.players = new Map(); // userId -> {id, name, avatar, score, ws, online}
    this.host = null;
    this.phase = "lobby";
    this.settings = { ...DEFAULT_SETTINGS };
    this.plan = [];
    this.idx = -1;
    this.answers = new Map(); // userId -> {choice, at, pts}
    this.timer = null;
    this.endsAt = 0;
    this.startedAt = 0;
    this.firstCorrect = null;
    this.reaper = null;
  }
  online() { return [...this.players.values()].filter((p) => p.online); }
  join(user, ws) {
    clearTimeout(this.reaper);
    const prev = this.players.get(user.id);
    if (prev?.ws && prev.ws !== ws) prev.ws.close(4000, "joined elsewhere");
    this.players.set(user.id, { ...user, score: prev?.score ?? 0, ws, online: true });
    if (!this.host || !this.players.get(this.host)?.online) this.host = user.id;
    this.broadcast();
  }
  leave(userId, ws) {
    const p = this.players.get(userId);
    if (!p || p.ws !== ws) return;
    p.online = false; p.ws = null;
    if (this.phase === "lobby") this.players.delete(userId);
    if (this.host === userId) this.host = this.online()[0]?.id ?? null;
    if (!this.online().length) {
      clearTimeout(this.timer);
      this.reaper = setTimeout(() => rooms.delete(this.id), 60_000);
      return;
    }
    if (this.phase === "question") this.maybeEndQuestion();
    this.broadcast();
  }
  setSettings(userId, raw) {
    if (userId !== this.host || this.phase !== "lobby") return;
    this.settings = cleanSettings({ ...this.settings, ...raw });
    this.broadcast();
  }
  start(userId) {
    if (userId !== this.host || !["lobby", "over"].includes(this.phase)) return;
    const list = LISTS[this.settings.variants] || LISTS.base;
    this.plan = planGame(list, this.settings, (Math.random() * 2 ** 32) >>> 0);
    for (const p of this.players.values()) p.score = 0;
    for (const [id, p] of this.players) if (!p.online) this.players.delete(id);
    this.idx = -1;
    this.next();
  }
  next() {
    clearTimeout(this.timer);
    this.idx++;
    if (this.idx >= this.plan.length) { this.phase = "over"; this.broadcast(); return; }
    this.phase = "question";
    this.answers = new Map();
    this.firstCorrect = null;
    this.startedAt = Date.now();
    this.endsAt = this.startedAt + this.settings.timer * 1000;
    this.timer = setTimeout(() => this.endQuestion(), this.settings.timer * 1000 + 250);
    this.broadcast();
  }
  answer(userId, choice) {
    if (this.phase !== "question" || this.answers.has(userId) || !this.players.get(userId)?.online) return;
    const round = this.plan[this.idx];
    if (!round.options.some((o) => o.id === choice)) return;
    const now = Date.now();
    if (now > this.endsAt) return;
    const correct = choice === round.answer.id;
    const first = correct && !this.firstCorrect;
    if (first) this.firstCorrect = userId;
    const pts = scoreAnswer({ correct, msLeft: this.endsAt - now, msTotal: this.settings.timer * 1000, first });
    this.answers.set(userId, { choice, at: now - this.startedAt, pts });
    this.maybeEndQuestion();
    this.broadcast();
  }
  maybeEndQuestion() {
    if (this.phase === "question" && this.online().every((p) => this.answers.has(p.id))) this.endQuestion();
  }
  endQuestion() {
    if (this.phase !== "question") return;
    clearTimeout(this.timer);
    for (const [id, a] of this.answers) { const p = this.players.get(id); if (p) p.score += a.pts; }
    this.phase = "reveal";
    this.timer = setTimeout(() => this.next(), REVEAL_MS);
    this.broadcast();
  }
  view(forId) {
    const round = this.plan[this.idx];
    const showAnswers = this.phase === "reveal" || this.phase === "over";
    return {
      t: "state",
      now: Date.now(),
      you: forId,
      host: this.host,
      phase: this.phase,
      settings: this.settings,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar, score: p.score, online: p.online,
        answered: this.answers.has(p.id),
        last: showAnswers && this.phase === "reveal" ? this.answers.get(p.id) ?? null : null,
      })).sort((a, b) => b.score - a.score),
      round: round && this.phase !== "lobby" ? {
        n: this.idx + 1, total: this.plan.length, img: round.img, options: round.options,
        endsAt: this.endsAt, timer: this.settings.timer,
        ...(this.phase === "reveal" ? { answer: round.answer, reveal: round.reveal, first: this.firstCorrect } : {}),
      } : null,
    };
  }
  broadcast() {
    for (const p of this.players.values()) if (p.ws?.readyState === 1) p.ws.send(JSON.stringify(this.view(p.id)));
  }
}

// ---------- websocket ----------
async function whoIs(msg) {
  if (typeof msg.token === "string" && msg.token) {
    const r = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: `Bearer ${msg.token}` } });
    if (!r.ok) return null;
    const u = await r.json();
    const avatar = u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : null;
    return { id: String(u.id), name: String(u.global_name || u.username || "Pilot").slice(0, 32), avatar };
  }
  if (ALLOW_DEV && msg.dev && typeof msg.dev.name === "string") {
    const name = msg.dev.name.replace(/[^\w .'-]/g, "").slice(0, 20) || "Pilot";
    return { id: "dev:" + name.toLowerCase(), name, avatar: null };
  }
  return null;
}

const server = createServer(app);
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096 });
wss.on("connection", (ws) => {
  let room = null, user = null;
  const helloTimeout = setTimeout(() => { if (!user) ws.close(4001, "no hello"); }, 10_000);
  ws.on("message", async (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString()); } catch { return; }
    if (!user) {
      if (msg.t !== "hello" || typeof msg.instanceId !== "string" || msg.instanceId.length > 128) return ws.close(4002, "bad hello");
      const u = await whoIs(msg).catch(() => null);
      if (!u) return ws.close(4003, "unauthorized");
      room = rooms.get(msg.instanceId) || new Room(msg.instanceId);
      rooms.set(msg.instanceId, room);
      if (room.online().length >= MAX_PLAYERS && !room.players.has(u.id)) return ws.close(4004, "room full");
      user = u;
      clearTimeout(helloTimeout);
      room.join(user, ws);
      return;
    }
    if (msg.t === "settings") room.setSettings(user.id, msg.settings || {});
    else if (msg.t === "start") room.start(user.id);
    else if (msg.t === "answer" && typeof msg.id === "string") room.answer(user.id, msg.id);
  });
  ws.on("close", () => { clearTimeout(helloTimeout); if (room && user) room.leave(user.id, ws); });
});

server.listen(PORT, () => console.log(`hullprint-party server on :${PORT} (dev joins ${ALLOW_DEV ? "on" : "off"})`));
