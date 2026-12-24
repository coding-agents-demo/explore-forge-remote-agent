import assert from "node:assert/strict";
import test from "node:test";

import {
  CONFIGURATION_KEY,
  type KeyValueStore,
  loadConfiguration,
  saveConfiguration,
  toSaveResponse,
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
  assert.deepEqual(result.isOk() && result.value, {
    state: "CONFIGURED",
    reasons: [],
    details: "Ready",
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
  assert.equal(result.isErr(), true);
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
  assert.equal(result.isOk(), true);
  assert.deepEqual(store.data.get(CONFIGURATION_KEY), {
    state: "NOT_CONFIGURED",
    reasons: ["MISSING_CREDENTIALS", "PARTNER_OUT_OF_CREDITS"],
    details: "API key expired",
  });
});

test("loads NEVER_CONFIGURED when the stored value is not valid", async () => {
  const store = memoryStore({ state: "BROKEN", reasons: [], details: "" });
  assert.deepEqual(await loadConfiguration(store), {
    state: "NEVER_CONFIGURED",
    reasons: [],
    details: "",
  });
});

test("answers a saved configuration as plain data", async () => {
  const response = toSaveResponse(
    await saveConfiguration(memoryStore(), {
      state: "CONFIGURED",
      reasons: [],
      details: "Ready",
    }),
  );
  assert.deepEqual(JSON.parse(JSON.stringify(response)), {
    configuration: { state: "CONFIGURED", reasons: [], details: "Ready" },
  });
});

test("answers a rejected change as plain problem details", async () => {
  const response = toSaveResponse(
    await saveConfiguration(memoryStore(), {
      state: "NOT_CONFIGURED",
      reasons: [],
      details: "",
    }),
  );
  const plain = JSON.parse(JSON.stringify(response));
  assert.equal(
    plain.problem.detail,
    "Cannot change from NEVER_CONFIGURED to NOT_CONFIGURED.",
  );
});
