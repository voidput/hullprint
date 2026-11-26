import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildList, cleanSettings, planGame, scoreAnswer } from "./game.js";

const data = JSON.parse(readFileSync(new URL("../../site/data/ships.json", import.meta.url), "utf8"));

test("base list collapses variants, spaceships only", () => {
  const base = buildList(data, "base"), all = buildList(data, "all");
  assert.ok(base.length < all.length);
  assert.ok(base.every((x) => !x.ground));
  assert.ok(base.some((x) => x.name === "Aegis Avenger" && x.variants.length >= 4));
});

test("plan: right size, answer among options, no duplicate families, deterministic", () => {
  const list = buildList(data, "base");
  const s = cleanSettings({ rounds: 12, choices: 6, view: "radar" });
  const a = planGame(list, s, 42), b = planGame(list, s, 42);
  assert.deepEqual(a, b);
  assert.equal(a.length, 12);
  for (const r of a) {
    assert.equal(r.options.length, 6);
    assert.ok(r.options.some((o) => o.id === r.answer.id));
    assert.match(r.img, /\/(front|head|head_lo)_holo\.webp$/);
    const fams = r.options.map((o) => list.find((x) => x.id === o.id).family);
    assert.equal(new Set(fams).size, fams.length);
  }
  assert.equal(new Set(a.map((r) => r.answer.id)).size, 12);
});

test("settings are clamped and whitelisted", () => {
  const s = cleanSettings({ rounds: 999, timer: 1, choices: "6", view: "nope", style: "<x>", lookalikes: "yes" });
  assert.equal(s.rounds, 30); assert.equal(s.timer, 5); assert.equal(s.choices, 6);
  assert.equal(s.view, "oblique"); assert.equal(s.style, "holo"); assert.equal(s.lookalikes, true);
});

test("scoring", () => {
  assert.equal(scoreAnswer({ correct: false, msLeft: 9000, msTotal: 10000, first: true }), 0);
  assert.equal(scoreAnswer({ correct: true, msLeft: 10000, msTotal: 10000, first: true }), 250);
  assert.equal(scoreAnswer({ correct: true, msLeft: 0, msTotal: 10000, first: false }), 100);
});
