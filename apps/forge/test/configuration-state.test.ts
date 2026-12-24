import assert from "node:assert/strict";
import test from "node:test";

import type { ProblemDetails, Result } from "@forge-ahead/errors";

import {
  CONFIGURATION_STATES,
  type Configuration,
  DEFAULT_CONFIGURATION,
  MAX_DETAILS_LENGTH,
  parseConfiguration,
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

function configurationOf(result: Result<Configuration, ProblemDetails>) {
  if (result.isErr()) return assert.fail(result.error.detail);
  return result.value;
}

function problemOf(result: Result<Configuration, ProblemDetails>) {
  if (result.isOk()) return assert.fail("expected a problem");
  return result.error;
}

test("accepts a valid change and trims the details", () => {
  assert.deepEqual(
    configurationOf(
      validateConfiguration("NEVER_CONFIGURED", {
        state: "CONFIGURED_WITH_WARNINGS",
        reasons: ["NO_REPOSITORY_CONNECTED"],
        details: "  Repo step skipped  ",
      }),
    ),
    {
      state: "CONFIGURED_WITH_WARNINGS",
      reasons: ["NO_REPOSITORY_CONNECTED"],
      details: "Repo step skipped",
    },
  );
});

test("accepts more than one reason for a state", () => {
  const result = validateConfiguration("CONFIGURED", {
    state: "NOT_CONFIGURED",
    reasons: ["MISSING_CREDENTIALS", "SERVICE_DEGRADED"],
    details: "",
  });
  assert.deepEqual(configurationOf(result).reasons, [
    "MISSING_CREDENTIALS",
    "SERVICE_DEGRADED",
  ]);
});

test("rejects NOT_CONFIGURED before the first setup", () => {
  const problem = problemOf(
    validateConfiguration("NEVER_CONFIGURED", {
      state: "NOT_CONFIGURED",
      reasons: [],
      details: "",
    }),
  );
  assert.equal(problem.status, 400);
  assert.equal(
    problem.detail,
    "Cannot change from NEVER_CONFIGURED to NOT_CONFIGURED.",
  );
});

test("never accepts NEVER_CONFIGURED, which only Atlassian sets", () => {
  for (const current of CONFIGURATION_STATES) {
    const problem = problemOf(
      validateConfiguration(current, {
        state: "NEVER_CONFIGURED",
        reasons: [],
        details: "",
      }),
    );
    assert.equal(
      problem.detail,
      "NEVER_CONFIGURED is set by Atlassian and cannot be reported.",
    );
  }
});

test("rejects an unknown state", () => {
  const problem = problemOf(
    validateConfiguration("CONFIGURED", {
      state: "BROKEN",
      reasons: [],
      details: "",
    }),
  );
  assert.equal(problem.detail, "Unknown state: BROKEN.");
});

test("rejects a reason the state does not accept", () => {
  const problem = problemOf(
    validateConfiguration("CONFIGURED", {
      state: "CONFIGURED_WITH_WARNINGS",
      reasons: ["MISSING_CREDENTIALS"],
      details: "",
    }),
  );
  assert.equal(
    problem.detail,
    "Reason MISSING_CREDENTIALS is not valid for CONFIGURED_WITH_WARNINGS.",
  );
});

test("rejects reasons on a state that takes none", () => {
  const result = validateConfiguration("NOT_CONFIGURED", {
    state: "CONFIGURED",
    reasons: ["SERVICE_DEGRADED"],
    details: "",
  });
  assert.equal(result.isErr(), true);
});

test("rejects details that are too long", () => {
  const problem = problemOf(
    validateConfiguration("CONFIGURED", {
      state: "CONFIGURED",
      reasons: [],
      details: "x".repeat(MAX_DETAILS_LENGTH + 1),
    }),
  );
  assert.equal(
    problem.detail,
    `Details must be at most ${MAX_DETAILS_LENGTH} characters.`,
  );
});

test("rejects input that is not a configuration", () => {
  for (const input of [null, "CONFIGURED", { state: "CONFIGURED" }]) {
    assert.equal(
      problemOf(validateConfiguration("CONFIGURED", input)).detail,
      "Configuration must have a state, reasons, and details.",
    );
  }
});

test("deduplicates repeated reasons", () => {
  const result = validateConfiguration("CONFIGURED", {
    state: "NOT_CONFIGURED",
    reasons: ["SERVICE_DEGRADED", "SERVICE_DEGRADED"],
    details: "",
  });
  assert.deepEqual(configurationOf(result).reasons, ["SERVICE_DEGRADED"]);
});

test("parses a stored configuration in any state", () => {
  for (const stored of [
    { state: "NEVER_CONFIGURED", reasons: [], details: "" },
    {
      state: "NOT_CONFIGURED",
      reasons: ["MISSING_CREDENTIALS"],
      details: "API key expired",
    },
    { state: "CONFIGURED", reasons: [], details: "Ready" },
    {
      state: "CONFIGURED_WITH_WARNINGS",
      reasons: ["DATA_SOURCE_UNREACHABLE"],
      details: "",
    },
  ]) {
    assert.deepEqual(parseConfiguration(stored), stored);
  }
});

test("falls back to the default for a stored value that is not valid", () => {
  for (const stored of [
    undefined,
    null,
    "CONFIGURED",
    { state: "BROKEN", reasons: [], details: "" },
    { state: "CONFIGURED" },
    { state: "CONFIGURED", reasons: ["RENAMED_REASON"], details: "" },
    { state: "CONFIGURED", reasons: [], details: 42 },
  ]) {
    assert.deepEqual(parseConfiguration(stored), DEFAULT_CONFIGURATION);
  }
});
