import assert from "node:assert/strict";
import test from "node:test";

import {
  CONFIGURATION_KEY,
  type KeyValueStore,
  loadConfiguration,
  saveConfiguration,
} from "../src/configuration-store";

function memoryStore(initial?: unknown): KeyValueStore & {
  data: Map<string, unknown>;
} {
  const data = new Map<string, unknown>();
  if (initial !== undefined) data.set(CONFIGURATION_KEY, initial);
  return {
    data,
    get: async (key) => data.get(key),
    set: async (key, value) => {
      data.set(key, value);
    },
  };
}

test("loads NEVER_CONFIGURED when nothing is stored", async () => {
  assert.deepEqual(await loadConfiguration(memoryStore()), {
    state: "NEVER_CONFIGURED",
    reasons: [],
    details: "",
  });
});

test("loads the stored configuration", async () => {
  const stored = {
    state: "CONFIGURED",
    reasons: [],
    details: "Ready",
  };
  assert.deepEqual(await loadConfiguration(memoryStore(stored)), stored);
});

test("loads a stored NOT_CONFIGURED configuration", async () => {
  const stored = {
    state: "NOT_CONFIGURED",
    reasons: ["MISSING_CREDENTIALS"],
    details: "API key expired",
  };
  assert.deepEqual(await loadConfiguration(memoryStore(stored)), stored);
});

test("saves a valid change and returns it", async () => {
  const store = memoryStore();
  const result = await saveConfiguration(store, {
    state: "CONFIGURED",
    reasons: [],
    details: "Ready",
  });
  assert.deepEqual(result, {
    ok: true,
    value: { state: "CONFIGURED", reasons: [], details: "Ready" },
  });
  assert.deepEqual(store.data.get(CONFIGURATION_KEY), {
    state: "CONFIGURED",
    reasons: [],
    details: "Ready",
  });
});

test("validates against the stored state, not the submitted one", async () => {
  const store = memoryStore();
  const result = await saveConfiguration(store, {
    state: "NOT_CONFIGURED",
    reasons: ["MISSING_CREDENTIALS"],
    details: "",
  });
  assert.equal(result.ok, false);
  assert.equal(store.data.has(CONFIGURATION_KEY), false);
});

test("moves a configured agent to NOT_CONFIGURED with reasons", async () => {
  const store = memoryStore({
    state: "CONFIGURED",
    reasons: [],
    details: "",
  });
  const result = await saveConfiguration(store, {
    state: "NOT_CONFIGURED",
    reasons: ["MISSING_CREDENTIALS", "PARTNER_OUT_OF_CREDITS"],
    details: "API key expired",
  });
  assert.equal(result.ok, true);
  assert.deepEqual(store.data.get(CONFIGURATION_KEY), {
    state: "NOT_CONFIGURED",
    reasons: ["MISSING_CREDENTIALS", "PARTNER_OUT_OF_CREDITS"],
    details: "API key expired",
  });
});
