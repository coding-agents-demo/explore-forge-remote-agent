import {
  ok,
  type ProblemDetails,
  type Result,
  StandardError,
} from "@forge-ahead/errors";

export const CONFIGURATION_STATES = [
  "NEVER_CONFIGURED",
  "NOT_CONFIGURED",
  "CONFIGURED",
  "CONFIGURED_WITH_WARNINGS",
] as const;

export type ConfigurationState = (typeof CONFIGURATION_STATES)[number];

const NOT_CONFIGURED_REASONS = [
  "MISSING_CREDENTIALS",
  "NO_REPOSITORY_CONNECTED",
  "INVALID_PLAN_TIER",
  "PARTNER_OUT_OF_CREDITS",
  "SERVICE_DEGRADED",
  "DATA_SOURCE_UNREACHABLE",
] as const;

const WARNING_REASONS = [
  "DATA_SOURCE_UNREACHABLE",
  "NO_REPOSITORY_CONNECTED",
] as const;

type ConfigurationStateReason = (typeof NOT_CONFIGURED_REASONS)[number];

const REASONS_BY_STATE: Record<
  ConfigurationState,
  readonly ConfigurationStateReason[]
> = {
  NEVER_CONFIGURED: [],
  NOT_CONFIGURED: NOT_CONFIGURED_REASONS,
  CONFIGURED: [],
  CONFIGURED_WITH_WARNINGS: WARNING_REASONS,
};

export interface Configuration {
  state: ConfigurationState;
  reasons: ConfigurationStateReason[];
  details: string;
}

export const MAX_DETAILS_LENGTH = 500;

export const DEFAULT_CONFIGURATION: Configuration = {
  state: "NEVER_CONFIGURED",
  reasons: [],
  details: "",
};

export function reasonsFor(
  state: ConfigurationState,
): readonly ConfigurationStateReason[] {
  return REASONS_BY_STATE[state];
}

// NEVER_CONFIGURED is the initial state, set by Atlassian: it can only move to
// a configured state, and nobody can report it. NOT_CONFIGURED always means
// the agent worked before, so it is not accepted as the first state.
export function reachableStates(
  from: ConfigurationState,
): ConfigurationState[] {
  if (from === "NEVER_CONFIGURED") {
    return ["CONFIGURED", "CONFIGURED_WITH_WARNINGS"];
  }
  return ["NOT_CONFIGURED", "CONFIGURED", "CONFIGURED_WITH_WARNINGS"];
}

function invalid(message: string): Result<never, ProblemDetails> {
  return StandardError.getOrDefault(400).error(message);
}

function isState(value: unknown): value is ConfigurationState {
  return CONFIGURATION_STATES.some((state) => state === value);
}

export function validateConfiguration(
  current: ConfigurationState,
  input: unknown,
): Result<Configuration, ProblemDetails> {
  if (
    typeof input !== "object" ||
    input === null ||
    !("state" in input) ||
    !("reasons" in input) ||
    !("details" in input) ||
    !Array.isArray(input.reasons) ||
    typeof input.details !== "string"
  ) {
    return invalid("Configuration must have a state, reasons, and details.");
  }
  const { state, reasons, details } = input;
  if (!isState(state)) {
    return invalid(`Unknown state: ${String(state)}.`);
  }
  if (state === "NEVER_CONFIGURED") {
    return invalid(
      "NEVER_CONFIGURED is set by Atlassian and cannot be reported.",
    );
  }
  if (!reachableStates(current).includes(state)) {
    return invalid(`Cannot change from ${current} to ${state}.`);
  }
  const allowed: readonly unknown[] = reasonsFor(state);
  for (const reason of reasons) {
    if (!allowed.includes(reason)) {
      return invalid(`Reason ${String(reason)} is not valid for ${state}.`);
    }
  }
  const trimmed = details.trim();
  if (trimmed.length > MAX_DETAILS_LENGTH) {
    return invalid(`Details must be at most ${MAX_DETAILS_LENGTH} characters.`);
  }
  return ok({
    state,
    reasons: reasonsFor(state).filter((reason) => reasons.includes(reason)),
    details: trimmed,
  });
}

// A stored value can predate a schema change or a rename of a reason, so it is
// validated rather than trusted. An invalid value reads as never configured.
export function parseConfiguration(input: unknown): Configuration {
  const state =
    typeof input === "object" && input !== null && "state" in input
      ? input.state
      : undefined;
  if (!isState(state)) return DEFAULT_CONFIGURATION;
  const result = validateConfiguration(state, input);
  return result.isOk() ? result.value : DEFAULT_CONFIGURATION;
}
