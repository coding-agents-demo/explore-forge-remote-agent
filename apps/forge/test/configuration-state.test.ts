import assert from "node:assert/strict";
import test from "node:test";

import {
  CONFIGURATION_STATES,
  DEFAULT_CONFIGURATION,
  MAX_DETAILS_LENGTH,
  reachableStates,
  reasonsFor,
  validateConfiguration,
} from "../src/configuration-state";

test("offers all four configuration states", () => {
  assert.deepEqual(
    [...CONFIGURATION_STATES],
    [
      "NEVER_CONFIGURED",
      "NOT_CONFIGURED",
      "CONFIGURED",
      "CONFIGURED_WITH_WARNINGS",
    ],
  );
});

test("starts as NEVER_CONFIGURED with no reasons or details", () => {
  assert.deepEqual(DEFAULT_CONFIGURATION, {
    state: "NEVER_CONFIGURED",
    reasons: [],
    details: "",
  });
});

test("lists the reasons each state accepts", () => {
  assert.deepEqual(reasonsFor("NEVER_CONFIGURED"), []);
  assert.deepEqual(reasonsFor("CONFIGURED"), []);
  assert.deepEqual(reasonsFor("NOT_CONFIGURED"), [
    "MISSING_CREDENTIALS",
    "NO_REPOSITORY_CONNECTED",
    "INVALID_PLAN_TIER",
    "PARTNER_OUT_OF_CREDITS",
    "SERVICE_DEGRADED",
    "DATA_SOURCE_UNREACHABLE",
  ]);
  assert.deepEqual(reasonsFor("CONFIGURED_WITH_WARNINGS"), [
    "DATA_SOURCE_UNREACHABLE",
    "NO_REPOSITORY_CONNECTED",
  ]);
});

test("a never-configured agent can only become configured", () => {
  assert.deepEqual(reachableStates("NEVER_CONFIGURED"), [
    "NEVER_CONFIGURED",
    "CONFIGURED",
    "CONFIGURED_WITH_WARNINGS",
  ]);
});

test("a configured agent can never return to NEVER_CONFIGURED", () => {
  for (const from of [
    "NOT_CONFIGURED",
    "CONFIGURED",
    "CONFIGURED_WITH_WARNINGS",
  ] as const) {
    assert.deepEqual(reachableStates(from), [
      "NOT_CONFIGURED",
      "CONFIGURED",
      "CONFIGURED_WITH_WARNINGS",
    ]);
  }
});

test("accepts a valid change and trims the details", () => {
  assert.deepEqual(
    validateConfiguration("NEVER_CONFIGURED", {
      state: "CONFIGURED_WITH_WARNINGS",
      reasons: ["NO_REPOSITORY_CONNECTED"],
      details: "  Repo step skipped  ",
    }),
    {
      ok: true,
      value: {
        state: "CONFIGURED_WITH_WARNINGS",
        reasons: ["NO_REPOSITORY_CONNECTED"],
        details: "Repo step skipped",
      },
    },
  );
});

test("accepts more than one reason for a state", () => {
  const result = validateConfiguration("CONFIGURED", {
    state: "NOT_CONFIGURED",
    reasons: ["MISSING_CREDENTIALS", "SERVICE_DEGRADED"],
    details: "",
  });
  assert.equal(result.ok, true);
});

test("rejects NOT_CONFIGURED before the first setup", () => {
  const result = validateConfiguration("NEVER_CONFIGURED", {
    state: "NOT_CONFIGURED",
    reasons: [],
    details: "",
  });
  assert.deepEqual(result, {
    ok: false,
    error: "Cannot change from NEVER_CONFIGURED to NOT_CONFIGURED.",
  });
});

test("rejects a return to NEVER_CONFIGURED", () => {
  const result = validateConfiguration("CONFIGURED", {
    state: "NEVER_CONFIGURED",
    reasons: [],
    details: "",
  });
  assert.deepEqual(result, {
    ok: false,
    error: "Cannot change from CONFIGURED to NEVER_CONFIGURED.",
  });
});

test("rejects an unknown state", () => {
  const result = validateConfiguration("CONFIGURED", {
    state: "BROKEN",
    reasons: [],
    details: "",
  });
  assert.deepEqual(result, { ok: false, error: "Unknown state: BROKEN." });
});

test("rejects a reason the state does not accept", () => {
  const result = validateConfiguration("CONFIGURED", {
    state: "CONFIGURED_WITH_WARNINGS",
    reasons: ["MISSING_CREDENTIALS"],
    details: "",
  });
  assert.deepEqual(result, {
    ok: false,
    error:
      "Reason MISSING_CREDENTIALS is not valid for CONFIGURED_WITH_WARNINGS.",
  });
});

test("rejects reasons on a state that takes none", () => {
  const result = validateConfiguration("NOT_CONFIGURED", {
    state: "CONFIGURED",
    reasons: ["SERVICE_DEGRADED"],
    details: "",
  });
  assert.equal(result.ok, false);
});

test("rejects details that are too long", () => {
  const result = validateConfiguration("CONFIGURED", {
    state: "CONFIGURED",
    reasons: [],
    details: "x".repeat(MAX_DETAILS_LENGTH + 1),
  });
  assert.deepEqual(result, {
    ok: false,
    error: `Details must be at most ${MAX_DETAILS_LENGTH} characters.`,
  });
});

test("rejects input that is not a configuration", () => {
  for (const input of [null, "CONFIGURED", { state: "CONFIGURED" }]) {
    assert.deepEqual(validateConfiguration("CONFIGURED", input), {
      ok: false,
      error: "Configuration must have a state, reasons, and details.",
    });
  }
});

test("deduplicates repeated reasons", () => {
  const result = validateConfiguration("CONFIGURED", {
    state: "NOT_CONFIGURED",
    reasons: ["SERVICE_DEGRADED", "SERVICE_DEGRADED"],
    details: "",
  });
  assert.deepEqual(result.ok && result.value.reasons, ["SERVICE_DEGRADED"]);
});
