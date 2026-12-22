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

const topPressed = report.slice();
topPressed[1] = 0x04;
const shiftPressed = report.slice();
shiftPressed[2] = 0x08;

const fxLeft = "[QuickEffectRack1_[Channel1]]";
const fxRight = "[QuickEffectRack1_[Channel2]]";

function connect({ settings = {}, snapshot = report, playingDeck, presetCounts = [] } = {}) {
  let timerId = 0;
  const timers = new Map();
  function pending(ms) {
    return [...timers.values()].filter((timer) => timer.ms === ms && timer.once);
  }
  function fireOnce(ms) {
    const matches = pending(ms);
    assert.equal(matches.length, 1, `Expected one pending ${ms} ms timer`);
    const [{ id, callback, once }] = matches;
    assert.equal(once, true);
    timers.delete(id);
    callback();
  }
  let refreshLights;
  let lights;
  const center = new Uint8Array(128 * 8).fill(0xff);
  const centerText = [];
  const writes = [];
  const reads = [];
  const values = new Map([["[App],num_decks", 4]]);
  presetCounts.forEach((count, i) => {
    values.set(`[QuickEffectRack1_[Channel${i + 1}]],num_chain_presets`, count);
  });
  if (playingDeck) values.set(`[Channel${playingDeck}],play`, 1);
  const engine = {
    getSetting: (key) => settings[key],
    getValue: (group, key) => values.get(`${group},${key}`) ?? 0,
    setValue(group, key, value) {
      // Loading a preset can reset the Quick Effect knob in Mixxx.
      if (key === "loaded_chain_preset") values.set(`${group},super1`, 0);
      values.set(`${group},${key}`, value);
      writes.push(`${group},${key}`);
    },
    beginTimer(ms, callback, once) {
      if (ms === 25 && !once) refreshLights = callback;
      if (ms === 20 && once) callback(); // Finish the OLED send cooldown.
      const id = ++timerId;
      if (ms !== 20) timers.set(id, { id, ms, callback, once });
      return id;
    },
    stopTimer(id) { timers.delete(id); },
  };
  const controller = {
    getInputReport(id) {
      reads.push(id);
      if (snapshot instanceof Error) throw snapshot;
      return snapshot.buffer;
    },
    sendOutputReport(id, data) {
      if (id === 0x80) lights = new Uint8Array(data).slice();
      if (id === 0xe1) {
        const packet = new Uint8Array(data);
        center.set(packet.subarray(8, 264), packet[2] * 128);
      }
    },
  };
  const mapping = runInNewContext(bundle + "\nTraktorZ1MK2", { engine, controller, console });
  const main = mapping.screens.main;
  const { clear, writeText } = main;
  main.clear = () => {
    centerText.length = 0;
    clear.call(main);
  };
  main.writeText = (options) => {
    centerText.push(options);
    writeText.call(main, options);
  };
  mapping.init("Z1", false);
  const send = (data = report) => mapping.incomingData(data.slice(), data.length);
  function tick(count = 1) {
    for (let i = 0; i < count; i++) refreshLights();
    return lights;
  }
  return { send, writes, reads, values, tick, center, centerText, pending, fireOnce,
    shutdown: () => mapping.shutdown() };
}

test("the default top button toggles Auto DJ immediately without arming a hold", () => {
  const { send, writes, pending, centerText } = connect({ playingDeck: 1 });
  send(topPressed);
  assert.deepEqual(writes, ["[AutoDJ],enabled"]);
  assert.equal(pending(2000).length, 0);
  assert.ok(centerText.some(({ text }) => text === "ON"));
  send();
  assert.deepEqual(writes, ["[AutoDJ],enabled"]);
});

test("releasing Shift early cancels sync without writing", () => {
  const { send, writes, pending } = connect({ playingDeck: 1 });
  send(shiftPressed);
  assert.equal(pending(2000).length, 1);
  send();
  assert.equal(pending(2000).length, 0);
  assert.deepEqual(writes, []);
});

test("Shift combinations cancel sync until release, including simultaneous presses", () => {
  const combo = shiftPressed.slice();
  combo[1] = 0x80; // FX1
  for (const simultaneous of [false, true]) {
    const { send, writes, pending } = connect({
      playingDeck: 1,
      settings: { fxButton1ShiftPush: "toggleRecording" },
    });
    if (!simultaneous) send(shiftPressed);
    send(combo);
    assert.equal(pending(2000).length, 0);
    assert.deepEqual(writes, ["[Recording],toggle_recording"]);
    send(simultaneous ? report : shiftPressed);
    assert.equal(writes.length, 2); // Release the same shifted action.
    assert.equal(pending(2000).length, 0);
    send();
    send(shiftPressed);
    assert.equal(pending(2000).length, 1);
  }
});

test("large movement cancels Shift sync until release", () => {
  const { send, pending } = connect({ playingDeck: 1 });
  send(shiftPressed);
  assert.equal(pending(2000).length, 1);
  const moved = shiftPressed.slice();
  moved[33] = moved[34] = 0;
  send(moved);
  assert.equal(pending(2000).length, 0);
  send(shiftPressed);
  assert.equal(pending(2000).length, 0);
});

test("legacy Shift and FX5 assignments never arm sync", () => {
  for (const filterButtonPush of ["shift", "fx5"]) {
    const { send, pending, values } = connect({ playingDeck: 1, settings: { filterButtonPush } });
    values.set("[QuickEffectRack1_[Channel1]],num_chain_presets", 6);
    send(shiftPressed);
    assert.equal(pending(2000).length, 0);
  }
});

function connectFx5() {
  return connect({
    playingDeck: 1,
    settings: { filterButtonPush: "fx5" },
    presetCounts: [6, 6, 6, 6],
  });
}

for (const delayed of [true, false]) {
  test(`one FX5 press restores both knobs after ${delayed ? "delayed selection" : "a late reset"}`, () => {
    const { send, values, fireOnce, writes } = connectFx5();
    send(shiftPressed);
    send();
    for (const rack of [fxLeft, fxRight]) {
      assert.equal(values.get(`${rack},loaded_chain_preset`), 5);
      if (delayed) values.set(`${rack},loaded_chain_preset`, 0);
    }
    fireOnce(1);
    if (!delayed) {
      assert.equal(values.get(`${fxLeft},super1`), 4 / 15);
      assert.equal(values.get(`${fxRight},super1`), 9 / 15);
    }
    for (const rack of [fxLeft, fxRight]) {
      values.set(`${rack},loaded_chain_preset`, 5);
      values.set(`${rack},super1`, 0);
      assert.equal(writes.filter((key) => key === `${rack},loaded_chain_preset`).length, 1);
    }
    fireOnce(25);
    assert.equal(values.get(`${fxLeft},super1`), 4 / 15);
    assert.equal(values.get(`${fxRight},super1`), 9 / 15);
  });
}

test("FX5 skips reloading an already selected preset", () => {
  const { send, values, writes } = connectFx5();
  for (let deck = 1; deck <= 4; deck++) {
    values.set(`[QuickEffectRack1_[Channel${deck}]],loaded_chain_preset`, 5);
  }
  send(shiftPressed);
  assert.ok(!writes.some((key) => key.endsWith(",loaded_chain_preset")));
});

test("shutdown cancels the FX5 follow-up", () => {
  const { send, fireOnce, pending, shutdown } = connectFx5();
  send(shiftPressed);
  fireOnce(1);
  assert.equal(pending(25).length, 1);
  shutdown();
  assert.equal(pending(25).length, 0);
});

test("holding Shift for two seconds during playback syncs once without toggling Auto DJ", () => {
  const { send, values, writes, pending, fireOnce, centerText } = connect({ playingDeck: 1 });
  values.set("[AutoDJ],enabled", 1);
  send(shiftPressed);
  send(shiftPressed);
  assert.deepEqual(writes, []);
  fireOnce(2000);
  assert.equal(writes.length, 14);
  assert.equal(new Set(writes).size, 14);
  assert.equal(values.get("[Master],crossfader"), 1);
  assert.equal(values.get("[Channel1],volume"), 13 / 15);
  assert.ok(!writes.includes("[AutoDJ],enabled"));
  writes.length = 0;
  send(shiftPressed);
  send();
  assert.equal(pending(2000).length, 0);
  assert.deepEqual(writes, []);
  assert.ok(centerText.some(({ text }) => text === "SYNCED"));
  fireOnce(5000);
  assert.deepEqual(centerText.map(({ text }) => text), ["AUTO DJ", "ON"]);
});

for (const external of [false, true]) {
  test(`Auto DJ cancels SYNCED ${external ? "on the next tick after an external change" : "on top button press"}`, () => {
    const { send, fireOnce, pending, values, tick, centerText } = connect({ playingDeck: 1 });
    send(shiftPressed);
    fireOnce(2000);
    send();
    assert.ok(centerText.some(({ text }) => text === "SYNCED"));
    assert.equal(pending(5000).length, 1);
    if (external) {
      values.set("[AutoDJ],enabled", 1);
      tick();
    } else {
      send(topPressed);
    }
    assert.equal(pending(5000).length, 0);
    assert.deepEqual(centerText.map(({ text }) => text), ["AUTO DJ", "ON"]);
  });
}

test("startup and a Shift tap do not recall a configured Quick Effect preset", () => {
  const { send, writes, values } = connect({
    settings: { resyncQuickEffectPreset: 3 },
    presetCounts: [6, 6],
  });
  assert.ok(!writes.some((key) => key.endsWith(",loaded_chain_preset")));
  assert.equal(values.get(`${fxLeft},super1`), 4 / 15);
  assert.equal(values.get(`${fxRight},super1`), 9 / 15);
  writes.length = 0;
  send(shiftPressed);
  send();
  assert.deepEqual(writes, []);
});

test("a Shift hold recalls presets only on assigned decks before applying their FX knobs", () => {
  const { send, fireOnce, writes, values, pending } = connect({
    playingDeck: 1,
    settings: { resyncQuickEffectPreset: 3 },
    presetCounts: [6, 6, 6, 6],
  });
  send(shiftPressed);
  assert.deepEqual(writes, []);
  fireOnce(2000);
  fireOnce(1);
  const presets = writes.filter((key) => key.endsWith(",loaded_chain_preset"));
  assert.deepEqual(presets.sort(), [`${fxLeft},loaded_chain_preset`, `${fxRight},loaded_chain_preset`]);
  for (const [rack, position] of [[fxLeft, 4 / 15], [fxRight, 9 / 15]]) {
    assert.equal(values.get(`${rack},loaded_chain_preset`), 3);
    assert.ok(writes.indexOf(`${rack},super1`) > writes.indexOf(`${rack},loaded_chain_preset`));
    assert.equal(values.get(`${rack},super1`), position);
  }

  send();
  values.set(`${fxRight},loaded_chain_preset`, 1);
  writes.length = 0;
  send(shiftPressed);
  fireOnce(2000);
  fireOnce(1);
  assert.deepEqual(writes.filter((key) => key.endsWith(",loaded_chain_preset")), [`${fxRight},loaded_chain_preset`]);
  assert.ok(writes.includes(`${fxLeft},super1`));

  send();
  writes.length = 0;
  send(shiftPressed);
  fireOnce(2000);
  assert.equal(pending(1).length, 0);
  assert.ok(!writes.some((key) => key.endsWith(",loaded_chain_preset")));
  assert.ok(writes.includes(`${fxLeft},super1`));
  assert.ok(writes.includes(`${fxRight},super1`));
});

test("the built Shift default restores physical positions after a late preset reset", () => {
  const xml = readFileSync(new URL("../dist/Traktor Z1 MK2.hid.xml", import.meta.url), "utf8");
  const preset = Number(xml.match(/variable="resyncQuickEffectPreset"[^>]*default="(\d+)"/)[1]);
  const { send, values, fireOnce, centerText } = connect({
    settings: { resyncQuickEffectPreset: preset },
    playingDeck: 1,
    presetCounts: [preset + 1, preset + 1],
  });
  send(shiftPressed);
  fireOnce(2000);
  if (preset) {
    fireOnce(1);
    values.set(`${fxLeft},super1`, 0);
    fireOnce(25);
    fireOnce(25);
    assert.equal(values.get(`${fxLeft},loaded_chain_preset`), preset);
    assert.equal(values.get(`${fxRight},loaded_chain_preset`), preset);
  }
  assert.equal(values.get(`${fxLeft},super1`), 4 / 15);
  assert.equal(values.get(`${fxRight},super1`), 9 / 15);
  assert.ok(centerText.some(({ text }) => text === "SYNCED"));
});

test("unconfirmed selection skips both FX positions and reports FX ERR", () => {
  const { send, fireOnce, writes, values, centerText } = connect({
    playingDeck: 1,
    settings: { resyncQuickEffectPreset: 3 },
    presetCounts: [6, 6],
  });
  values.set(`${fxRight},loaded_chain_preset`, 1);
  send(shiftPressed);
  fireOnce(2000);
  values.set(`${fxRight},loaded_chain_preset`, 2);
  fireOnce(1);
  assert.ok(!writes.some(key => key.endsWith(",super1")));
  assert.ok(centerText.some(({ text }) => text === "FX ERR"));
});

test("preset zero preserves both selected effects while syncing the FX knobs", () => {
  const { send, fireOnce, writes, values } = connect({
    playingDeck: 1,
    settings: { resyncQuickEffectPreset: 0 },
    presetCounts: [6, 6],
  });
  values.set(`${fxLeft},loaded_chain_preset`, 2);
  values.set(`${fxRight},loaded_chain_preset`, 4);
  send(shiftPressed);
  fireOnce(2000);
  assert.ok(!writes.some((key) => key.endsWith(",loaded_chain_preset")));
  assert.equal(values.get(`${fxLeft},super1`), 4 / 15);
  assert.equal(values.get(`${fxRight},super1`), 9 / 15);
});

test("invalid preset on either deck protects both FX racks but syncs other controls", () => {
  for (const [resyncQuickEffectPreset, presetCounts] of [
    [3, [3, 6]], [3, [6, 3]], [-1, [6, 6]], [1.5, [6, 6]],
  ]) {
    const { send, fireOnce, writes, values, centerText, pending } = connect({
      playingDeck: 1,
      settings: { resyncQuickEffectPreset },
      presetCounts,
    });
    send(shiftPressed);
    fireOnce(2000);
    assert.equal(pending(1).length, 0);
    assert.deepEqual(writes.filter((key) => key.startsWith("[QuickEffectRack")), []);
    assert.equal(writes.length, 12);
    assert.equal(values.get("[Master],crossfader"), 1);
    assert.equal(values.get("[Channel1],volume"), 13 / 15);
    assert.ok(centerText.some(({ text }) => text === "FX ERR"));
  }
});

test("manual resync uses the latest report even with startup off, then restores pickup", () => {
  const { send, values, writes, fireOnce } = connect({
    settings: { syncPositionsOnConnect: false },
  });
  send(shiftPressed);
  const moved = shiftPressed.slice();
  moved[33] -= 64;
  send(moved);
  assert.deepEqual(writes, []);
  fireOnce(2000);
  assert.equal(values.get("[Master],crossfader"), ((4095 - 64) / 4095) * 2 - 1);
  writes.length = 0;
  moved[2] = 0;
  send(moved);
  values.set("[Master],crossfader", -1);
  moved[33] = 127;
  send(moved);
  assert.deepEqual(writes, []);
});

test("shutdown cancels a pending Shift hold", () => {
  const { send, pending, shutdown, writes } = connect({ playingDeck: 1 });
  send(shiftPressed);
  assert.equal(pending(2000).length, 1);
  shutdown();
  assert.equal(pending(2000).length, 0);
  assert.deepEqual(writes, []);
});

test("Auto DJ replaces deck and FX labels on the center OLED and preserves Recording", () => {
  const { values, tick, writes, send, center, centerText } = connect({
    settings: { topButtonPush: "toggleAutoDJ", syncPositionsOnConnect: false },
  });
  const display = center.subarray(128 * 2);
  function checkStatus(status) {
    assert.deepEqual(
      centerText.filter(({ y }) => y >= 16).map(({ text, y, scale }) => [text, y, scale]),
      [["AUTO DJ", 16, 1], [status, 32, 2]],
    );
  }
  checkStatus("OFF");
  const inactive = display.slice();
  assert.ok(inactive.some((byte) => byte !== 0xff));
  values.set("[Recording],status", 2);
  values.set("[QuickEffectRack1_[Channel1]],loaded_chain_preset", 3);
  values.set("[AutoDJ],enabled", 1);
  tick();
  checkStatus("ON");
  const active = display.slice();
  assert.notDeepEqual(active, inactive);
  assert.ok(centerText.some(({ text, y }) => text === "Recording" && y === 0));
  const recording = center.slice(0, 128 * 2);
  values.set("[AutoDJ],enabled", 0);
  tick();
  checkStatus("OFF");
  assert.deepEqual(display, inactive);
  assert.deepEqual(center.slice(0, 128 * 2), recording);
  assert.deepEqual(writes, []);

  send(topPressed);
  assert.deepEqual(writes, ["[AutoDJ],enabled"]);
  send();
  tick();
  assert.deepEqual(display, active);
  send(topPressed);
  send();
  tick();
  assert.deepEqual(display, inactive);
  assert.deepEqual(writes, ["[AutoDJ],enabled", "[AutoDJ],enabled"]);
});

test("other top assignments retain deck and FX labels when Auto DJ is enabled", () => {
  const { centerText, values, send, tick } = connect({ settings: { topButtonPush: "toggleDecks" } });
  values.set("[AutoDJ],enabled", 1);
  values.set("[QuickEffectRack1_[Channel1]],loaded_chain_preset", 3);
  send();
  tick();
  assert.deepEqual(centerText.filter(({ y }) => y >= 32).map(({ text }) => text), ["A", "B", "#3"]);
});

const playSettings = { stemModeButtonPush: "play", colorStemsSwitch: "red" };
const dim = 0x04;
const bright = 0x06;

function pausedDecks(settings = playSettings) {
  const { tick, values, writes } = connect({ settings: { ...settings, syncPositionsOnConnect: false } });
  for (const deck of [1, 2]) {
    values.set(`[Channel${deck}],track_loaded`, 1);
    values.set(`[Channel${deck}],duration`, 180);
    values.set(`[Channel${deck}],volume`, 0.5);
    values.set(`[Channel${deck}],orientation`, deck === 1 ? 0 : 2);
  }
  function stems(count) {
    const lights = tick(count);
    return [lights[21], lights[24]];
  }
  return { stems, values, writes };
}

test("paused Stem Play lights pulse together every 60 ticks and follow routing", () => {
  const { stems, values, writes } = pausedDecks();
  assert.deepEqual(stems(29), [dim, dim]);
  assert.deepEqual(stems(), [bright, bright]);
  assert.deepEqual(stems(29), [bright, bright]);
  assert.deepEqual(stems(), [dim, dim]);
  values.set("[Master],crossfader", -1);
  assert.deepEqual(stems(30), [bright, dim]);
  values.set("[Master],crossfader", 1);
  assert.deepEqual(stems(), [dim, bright]);
  values.set("[Master],crossfader", 0.9);
  assert.deepEqual(stems(), [bright, bright]);
  values.set("[Master],crossfader", 1);
  values.set("[Mixer Profile],xFaderReverse", 1);
  assert.deepEqual(stems(), [bright, dim]);
  values.set("[Channel2],orientation", 1);
  assert.deepEqual(stems(), [bright, bright]);
  assert.deepEqual(writes, []);
});

test("the last Auto DJ track stays dim at the end until cued back", () => {
  const { stems, values, writes } = pausedDecks();
  values.set("[Master],crossfader", -1);
  values.set("[AutoDJ],enabled", 1);
  values.set("[Channel1],play", 1);
  assert.deepEqual(stems(30), [bright, dim]);

  values.set("[AutoDJ],enabled", 0);
  values.set("[Channel1],play", 0);
  // Mixxx may still report the finished track as loaded.
  for (const position of [1, 1.01, 0.9999]) {
    values.set("[Channel1],playposition", position);
    for (let tick = 0; tick < 60; tick++) assert.deepEqual(stems(), [dim, dim]);
  }
  values.set("[Channel1],playposition", 0.98);
  values.set("[Channel1],end_of_track", 1); // Warning with music remaining
  assert.deepEqual(stems(), [bright, dim]);
  values.set("[Channel1],duration", 0);
  assert.deepEqual(stems(), [dim, dim]);
  values.set("[Channel1],track_loaded", 0);
  assert.deepEqual(stems(), [dim, dim]);
  assert.deepEqual(writes, []);
});

test("empty, muted and closed channels stay dim while playing stays bright", () => {
  const { stems, values } = pausedDecks();
  values.set("[Channel1],track_loaded", 0);
  values.set("[Channel2],volume", 0);
  assert.deepEqual(stems(30), [dim, dim]);
  values.set("[Channel1],track_loaded", 1);
  values.set("[Channel1],mute", 1);
  values.set("[Channel2],play", 1);
  assert.deepEqual(stems(), [dim, bright]);
  assert.deepEqual(stems(30), [dim, bright]);
  const other = pausedDecks({ colorStemsSwitch: "red" });
  assert.deepEqual(other.stems(30), [dim, dim]);
});

test("opting out uses pickup and does not request positions", () => {
  const { send, reads, writes } = connect({ settings: { syncPositionsOnConnect: false } });
  send();
  assert.deepEqual(reads, []);
  assert.deepEqual(writes, []);
  const moved = report.slice();
  moved[33] = 127; // Crossfader is still far from the software center.
  send(moved);
  assert.deepEqual(writes, []);
});

test("by default, startup applies each mapped position once and then resumes pickup", () => {
  const held = report.slice();
  held[1] = 0x04; // A snapshot of a held button isn't a press.
  const { send, reads, writes, values } = connect({
    settings: { topButtonPush: "toggleAutoDJ" },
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
    settings: { mapMainGain: true, mapHeadphoneGain: true, disableCrossfader: true },
    snapshot: report.slice(1),
  });
  assert.equal(values.has("[Master],crossfader"), false);
  assert.equal(values.get("[Master],gain"), (11 / 15 - 0.5) * 6 + 1);
  assert.equal(values.get("[Master],headGain"), (12 / 15 - 0.5) * 6 + 1);
});

test("switching decks keeps the newly selected deck's fader in pickup", () => {
  const { send, writes, values } = connect({ settings: { topButtonPush: "toggleDecks" } });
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
    const { send, writes } = connect({ snapshot });
    assert.deepEqual(writes, []);
    send();
    assert.equal(writes.length, 14);
    writes.length = 0;
    send();
    assert.deepEqual(writes, []);
  }
});

test("connecting during playback skips the sync for the entire connection", () => {
  const { send, reads, writes, values } = connect({ playingDeck: 4 });
  assert.deepEqual(reads, []);
  values.set("[Channel4],play", 0);
  send();
  assert.deepEqual(writes, []);
});

test("playback starting before the fallback report cancels the sync", () => {
  const { send, writes, values } = connect({ snapshot: new Uint8Array() });
  values.set("[Channel2],play", 1);
  send();
  values.set("[Channel2],play", 0);
  send();
  assert.deepEqual(writes, []);
});

test("deck gain and volume share a two-second center readout from the last movement", () => {
  const data = report.slice();
  const view = new DataView(data.buffer);
  const levels = [[3, "Gain 1"], [13, "Gain 2"], [29, "Vol 1"], [31, "Vol 2"]];
  for (const [offset] of levels) view.setUint16(offset, 2048, true);
  const { send, pending, fireOnce, centerText, values } = connect({ snapshot: data.slice() });
  const text = () => centerText.map(item => item.text);
  assert.deepEqual(text(), ["AUTO DJ", "OFF"]);
  let last;
  for (const [offset, label] of levels) {
    view.setUint16(offset, 2130, true);
    send(data);
    assert.deepEqual(text(), [label, "52%"]);
    assert.equal(pending(2000).length, 1);
    assert.notEqual(pending(2000)[0].id, last);
    last = pending(2000)[0].id;
  }
  send(data);
  assert.equal(pending(2000)[0].id, last);
  values.set("[AutoDJ],enabled", 1);
  fireOnce(2000);
  assert.deepEqual(text(), ["AUTO DJ", "ON"]);
});

test("the center shows physical position during pickup without moving Mixxx volume", () => {
  const { send, values, centerText, writes } = connect();
  const data = report.slice();
  const before = values.get("[Channel1],volume");
  writes.length = 0;
  data[29] = data[30] = 0;
  send(data);
  assert.deepEqual(centerText.map(item => item.text), ["Vol 1", "0%"]);
  assert.equal(values.get("[Channel1],volume"), before);
  assert.deepEqual(writes, []);
});
