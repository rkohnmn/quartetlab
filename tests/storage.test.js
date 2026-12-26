import test from "node:test";
import assert from "node:assert/strict";
import {
  saveActiveSession,
  loadActiveSession,
  saveSnapshot,
  loadSnapshots
} from "../js/storage.js";

function installMemoryStorage() {
  const data = new Map();
  globalThis.window = {
    localStorage: {
      setItem(key, value) {
        data.set(String(key), String(value));
      },
      getItem(key) {
        return data.has(String(key)) ? data.get(String(key)) : null;
      },
      removeItem(key) {
        data.delete(String(key));
      }
    }
  };
  return data;
}

const validPoints = [
  { id: "p1", label: "A", x: 1, y: 2 },
  { id: "p2", label: "B", x: 2, y: 3 },
  { id: "p3", label: "C", x: 3, y: 5 }
];

test("loadActiveSession rejects null, blank, and non-finite coordinates", () => {
  const store = installMemoryStorage();
  saveActiveSession({ title: "ok", points: validPoints });
  assert.equal(loadActiveSession().points.length, 3);

  store.set("quartetlab_active_session_v1", JSON.stringify({
    points: [{ x: null, y: 1 }, { x: 2, y: 3 }, { x: 4, y: 5 }]
  }));
  assert.equal(loadActiveSession(), null);

  store.set("quartetlab_active_session_v1", JSON.stringify({
    points: [{ x: "", y: 1 }, { x: 2, y: 3 }, { x: 4, y: 5 }]
  }));
  assert.equal(loadActiveSession(), null);

  store.set("quartetlab_active_session_v1", JSON.stringify({
    points: [{ x: "NaN", y: 1 }, { x: 2, y: 3 }, { x: 4, y: 5 }]
  }));
  assert.equal(loadActiveSession(), null);
});

test("loadSnapshots drops malformed entries instead of returning crashy records", () => {
  const store = installMemoryStorage();
  saveSnapshot("good", { title: "Good", points: validPoints });
  const saved = loadSnapshots();
  assert.equal(saved.length, 1);

  store.set("quartetlab_saved_snapshots_v1", JSON.stringify([
    saved[0],
    { id: "bad", name: "Broken", savedAt: "nope" },
    { id: "empty", name: "Empty", state: { points: [] } }
  ]));
  const loaded = loadSnapshots();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].name, "good");
});
