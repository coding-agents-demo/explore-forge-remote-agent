import { err, type ProblemDetails, type Result } from "@forge-ahead/errors";
import type { ReportState } from "./configuration-state-api";
import {
  type Configuration,
  parseConfiguration,
  validateConfiguration,
} from "./configuration-state";

export const CONFIGURATION_KEY = "configuration";

export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export type SaveConfigurationResponse =
  | { configuration: Configuration }
  | { problem: ProblemDetails };

// The resolver answers over the Forge bridge, which carries plain data only,
// so a Result is unwrapped into one of two plain shapes.
export function toSaveResponse(
  result: Result<Configuration, ProblemDetails>,
): SaveConfigurationResponse {
  return result.isOk()
    ? { configuration: result.value }
    : { problem: result.error };
}

export async function loadConfiguration(
  store: KeyValueStore,
): Promise<Configuration> {
  return parseConfiguration(await store.get(CONFIGURATION_KEY));
}

export async function saveConfiguration(
  store: KeyValueStore,
  report: ReportState,
  input: unknown,
): Promise<Result<Configuration, ProblemDetails>> {
  const current = await loadConfiguration(store);
  const result = validateConfiguration(current.state, input);
  if (result.isErr()) return result;
  // Report first: the stored state must not run ahead of what Jira knows.
  const reported = await report(result.value.state);
  if (reported.isErr()) return err(reported.error);
  await store.set(CONFIGURATION_KEY, result.value);
  return result;
}
