// Hullprint Party client. Inside Discord: Embedded App SDK auth, room = activity instance.
// Outside Discord (plain browser, ?dev=Name&room=x): dev join, for local testing only.
import { DiscordSDK } from "@discord/embedded-app-sdk";

const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
};
const status = (t) => { $("#status").textContent = t; };

const params = new URLSearchParams(location.search);
const inDiscord = params.has("frame_id");
let ws = null, state = null, clockSkew = 0, myPick = null, lastRoundKey = "";

async function connect() {
  let hello;
  if (inDiscord) {
    const clientId = import.meta.env.VITE_DISCORD_CLIENT_ID;
    const sdk = new DiscordSDK(clientId);
    await sdk.ready();
    status("Authorizing…");
    const { code } = await sdk.commands.authorize({
      client_id: clientId, response_type: "code", state: "", prompt: "none", scope: ["identify"],
    });
    const r = await fetch("/api/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
    const { access_token } = await r.json();
    const auth = await sdk.commands.authenticate({ access_token });
    if (!auth) throw new Error("authenticate failed");
    hello = { t: "hello", instanceId: sdk.instanceId, token: access_token };
  } else {
    const name = params.get("dev") || prompt("Dev callsign?") || "Pilot";
    hello = { t: "hello", instanceId: "dev-" + (params.get("room") || "lobby"), dev: { name } };
  }
  open(hello);
}

function open(hello, attempt = 0) {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.onopen = () => { ws.send(JSON.stringify(hello)); status("Connected"); attempt = 0; };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.t !== "state") return;
    clockSkew = msg.now - Date.now();
    state = msg;
    render();
  };
  ws.onclose = (e) => {
    if (e.code >= 4000) { status(`Disconnected: ${e.reason || e.code}`); return; }
    status("Reconnecting…");
    setTimeout(() => open(hello, attempt + 1), Math.min(8000, 500 * 2 ** attempt));
  };
}
const send = (msg) => ws?.readyState === 1 && ws.send(JSON.stringify(msg));
const now = () => Date.now() + clockSkew;
const isHost = () => state && state.host === state.you;

// ---------- render ----------
function render() {
  const app = $("#app");
  const key = state.round ? `${state.round.n}/${state.phase}` : state.phase;
  if (state.phase === "question" && key !== lastRoundKey) myPick = null;
  lastRoundKey = key;
  const view = { lobby: lobby, question: question, reveal: question, over: over }[state.phase]();
  app.replaceChildren(view, roster());
}

function avatar(p) {
  return p.avatar ? h("img", { class: "av", src: p.avatar, alt: "" }) : h("span", { class: "av blank" }, (p.name[0] || "?").toUpperCase());
}

function roster() {
  const r = state.round;
  return h("aside", { class: "roster" },
    h("h3", {}, "Crew"),
    h("ol", {}, state.players.map((p) => h("li", { class: [p.id === state.you ? "me" : "", p.online ? "" : "off"].join(" ") },
      avatar(p),
      h("span", { class: "nm" }, p.name, p.id === state.host ? h("small", {}, " host") : null),
      state.phase === "question" ? h("span", { class: "tick" }, p.answered ? "✓" : "…") : null,
      state.phase === "reveal" && p.last ? h("span", { class: p.last.pts ? "pts ok" : "pts no" }, p.last.pts ? `+${p.last.pts}` : "✘") : null,
      state.phase === "reveal" && r?.first === p.id ? h("span", { class: "first", title: "First correct" }, "⚡") : null,
      h("b", { class: "sc" }, p.score.toLocaleString()),
    ))),
  );
}

const SETTING_UI = [
  ["rounds", "Rounds", [5, 10, 15, 20]],
  ["timer", "Timer", [[20, "20 s"], [15, "15 s"], [10, "10 s"], [6, "6 s"]]],
  ["choices", "Choices", [4, 6, 8]],
  ["view", "Angles", [["iso", "Target cam 3/4"], ["oblique", "Oblique"], ["radar", "Radar ID (head-on)"], ["random", "Any angle"]]],
  ["style", "Image", [["holo", "Hologram"], ["sil", "Silhouette"], ["mixed", "Mixed"]]],
  ["variants", "Variants", [["base", "Base hull only"], ["all", "All variants"]]],
  ["lookalikes", "Wrong answers", [[true, "Lookalikes"], [false, "Random"]]],
];

function lobby() {
  const s = state.settings;
  const host = isHost();
  return h("section", { class: "panel" },
    h("p", { class: "kicker" }, "Briefing"),
    h("h1", {}, "Call the contact first."),
    h("p", { class: "lede" }, "Everyone sees the same ship. Faster correct answers score more, and the first correct answer gets a ⚡ bonus."),
    h("div", { class: "settings" }, SETTING_UI.map(([k, label, opts]) =>
      h("label", {}, label,
        h("select", { disabled: !host, onchange: (e) => send({ t: "settings", settings: { [k]: parse(e.target.value) } }) },
          opts.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h("option", { value: String(v), selected: String(s[k]) === String(v) }, t); }))))),
    host ? h("button", { class: "primary", onclick: () => send({ t: "start" }) }, "Launch") : h("p", { class: "wait" }, "Waiting for the host to launch…"),
  );
}
const parse = (v) => (v === "true" ? true : v === "false" ? false : /^\d+$/.test(v) ? Number(v) : v);

let raf = 0;
function question() {
  const r = state.round, reveal = state.phase === "reveal";
  const img = h("img", { class: "ship", src: reveal ? r.reveal : r.img, alt: "Mystery ship", draggable: "false" });
  const bar = h("div", { class: "timebar" }, h("i"));
  cancelAnimationFrame(raf);
  if (!reveal) {
    const tick = () => {
      const left = Math.max(0, r.endsAt - now());
      bar.firstChild.style.transform = `scaleX(${left / (r.timer * 1000)})`;
      if (left > 0) raf = requestAnimationFrame(tick);
    };
    tick();
  }
  const me = state.players.find((p) => p.id === state.you);
  return h("section", { class: "panel game" },
    h("div", { class: "head" }, h("span", { class: "kicker" }, `Contact ${r.n}/${r.total}`), reveal ? null : bar),
    h("div", { class: "reticle" }, h("div", { class: "label" }, reveal ? r.answer.name.toUpperCase() : "UNKNOWN CONTACT"), h("div", { class: "stage" }, img)),
    reveal ? h("p", { class: "meta" }, [r.answer.mfr, r.answer.role].filter(Boolean).join(" · "), r.answer.variants ? h("small", {}, `Variants: ${r.answer.variants.join(", ")}`) : null) : null,
    h("div", { class: "choices" }, r.options.map((o, i) => {
      const cls = ["choice"];
      if (myPick === o.id || me?.last?.choice === o.id) cls.push("picked");
      if (reveal && o.id === r.answer.id) cls.push("right");
      else if (reveal && (me?.last?.choice === o.id)) cls.push("wrong");
      return h("button", {
        class: cls.join(" "), disabled: reveal || !!myPick || me?.answered,
        onclick: () => { myPick = o.id; send({ t: "answer", id: o.id }); render(); },
      }, h("kbd", {}, i + 1), o.name);
    })),
    !reveal && (myPick || me?.answered) ? h("p", { class: "wait" }, "Locked in. Waiting for the crew…") : null,
  );
}

function over() {
  const top = state.players.filter((p) => p.online || p.score > 0);
  const medals = ["🥇", "🥈", "🥉"];
  return h("section", { class: "panel" },
    h("p", { class: "kicker" }, "Debrief"),
    h("h1", {}, top[0] ? `${top[0].name} wins` : "Game over"),
    h("ol", { class: "podium" }, top.slice(0, 3).map((p, i) => h("li", {}, h("span", { class: "medal" }, medals[i]), avatar(p), h("span", {}, p.name), h("b", {}, p.score.toLocaleString())))),
    isHost() ? h("button", { class: "primary", onclick: () => send({ t: "start" }) }, "Play again") : h("p", { class: "wait" }, "Waiting for the host…"),
  );
}

document.addEventListener("keydown", (e) => {
  if (state?.phase !== "question" || myPick || !/^[1-8]$/.test(e.key)) return;
  const o = state.round.options[+e.key - 1];
  if (o) { myPick = o.id; send({ t: "answer", id: o.id }); render(); }
});

connect().catch((err) => { console.error(err); status("Could not connect: " + (err?.message || err)); });
