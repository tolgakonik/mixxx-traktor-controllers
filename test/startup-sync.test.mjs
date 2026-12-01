import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const bundle = readFileSync(new URL("../dist/Traktor-Z1-MK2.script.js", import.meta.url), "utf8");
const report = new Uint8Array(35);
report[0] = 0x01;
// Distinct positions for each of the 16 physical controls, including both endpoints.
for (let index = 0; index < 16; index++) {
  new DataView(report.buffer).setUint16(3 + 2 * index, index * 273, true);
}

function connect({ settings = {}, snapshot = report, playingDeck } = {}) {
  const writes = [];
  const reads = [];
  const values = new Map([["[App],num_decks", 4]]);
  if (playingDeck) values.set(`[Channel${playingDeck}],play`, 1);
  const engine = {
    getSetting: (key) => settings[key],
    getValue: (group, key) => values.get(`${group},${key}`) ?? 0,
    setValue(group, key, value) {
      values.set(`${group},${key}`, value);
      writes.push(`${group},${key}`);
    },
    beginTimer: () => 1,
    stopTimer() {},
  };
  const controller = {
    getInputReport(id) {
      reads.push(id);
      if (snapshot instanceof Error) throw snapshot;
      return snapshot.buffer;
    },
    sendOutputReport() {},
  };
  const mapping = runInNewContext(bundle + "\nTraktorZ1MK2", { engine, controller, console });
  mapping.init("Z1", false);
  const send = (data = report) => mapping.incomingData(data.slice(), data.length);
  return { send, writes, reads, values };
}

const optIn = { syncPositionsOnConnect: true };

test("the default uses pickup and does not request positions", () => {
  const { send, reads, writes } = connect();
  send();
  assert.deepEqual(reads, []);
  assert.deepEqual(writes, []);
  const moved = report.slice();
  moved[33] = 127; // Crossfader is still far from the software center.
  send(moved);
  assert.deepEqual(writes, []);
});

test("startup applies each mapped position once and then resumes pickup", () => {
  const held = report.slice();
  held[1] = 0x04; // A snapshot of a held button isn't a press.
  const { send, reads, writes, values } = connect({
    settings: { ...optIn, topButtonPush: "toggleAutoDJ" },
    snapshot: held,
  });
  assert.deepEqual(reads, [1]);
  assert.equal(writes.length, 14);
  assert.equal(new Set(writes).size, 14);
  assert.equal(values.get("[Master],crossfader"), 1);
  assert.equal(values.get("[Channel1],volume"), 13 / 15);
  assert.equal(values.get("[Channel2],volume"), 14 / 15);
  assert.equal(values.get("[Channel1],pregain"), 0);
  assert.equal(values.get("[EqualizerRack1_[Channel1]_Effect1],parameter3"), 2 / 15);
  assert.equal(values.get("[QuickEffectRack1_[Channel2]],super1"), 9 / 15);
  assert.equal(values.get("[Master],headMix"), (10 / 15) * 2 - 1);
  assert.equal(values.has("[Master],gain"), false);
  assert.equal(values.has("[Master],headGain"), false);
  writes.length = 0;
  values.set("[Master],crossfader", -1);
  send(held);
  const moved = held.slice();
  moved[33] = 127;
  send(moved);
  assert.deepEqual(writes, []);
  moved[33] = moved[34] = 0;
  send(moved);
  assert.deepEqual(writes, ["[Master],crossfader"]);
  send(report);
  send(held);
  assert.equal(values.get("[AutoDJ],enabled"), 1);
});

test("startup also accepts a payload-only read and respects mapping options", () => {
  const { values } = connect({
    settings: { ...optIn, mapMainGain: true, mapHeadphoneGain: true, disableCrossfader: true },
    snapshot: report.slice(1),
  });
  assert.equal(values.has("[Master],crossfader"), false);
  assert.equal(values.get("[Master],gain"), (11 / 15 - 0.5) * 6 + 1);
  assert.equal(values.get("[Master],headGain"), (12 / 15 - 0.5) * 6 + 1);
});

test("switching decks keeps the newly selected deck's fader in pickup", () => {
  const { send, writes, values } = connect({ settings: optIn });
  writes.length = 0;
  values.set("[Channel3],volume", 0);
  const toggle = report.slice();
  toggle[1] = 0x04;
  send(toggle);
  send(report);
  const moved = report.slice();
  moved[29] += 1; // Left fader is still near the top.
  send(moved);
  assert.deepEqual(writes, []);
  moved[29] = moved[30] = 0;
  send(moved);
  assert.deepEqual(writes, ["[Channel3],volume"]);
});

test("an unavailable or malformed startup read falls back to the first incoming report", () => {
  for (const snapshot of [new Error("unsupported"), new Uint8Array(), report.slice(0, 6), new Uint8Array(35)]) {
    const { send, writes } = connect({ settings: optIn, snapshot });
    assert.deepEqual(writes, []);
    send();
    assert.equal(writes.length, 14);
    writes.length = 0;
    send();
    assert.deepEqual(writes, []);
  }
});

test("connecting during playback skips the sync for the entire connection", () => {
  const { send, reads, writes, values } = connect({ settings: optIn, playingDeck: 4 });
  assert.deepEqual(reads, []);
  values.set("[Channel4],play", 0);
  send();
  assert.deepEqual(writes, []);
});

test("playback starting before the fallback report cancels the sync", () => {
  const { send, writes, values } = connect({ settings: optIn, snapshot: new Uint8Array() });
  values.set("[Channel2],play", 1);
  send();
  values.set("[Channel2],play", 0);
  send();
  assert.deepEqual(writes, []);
});
