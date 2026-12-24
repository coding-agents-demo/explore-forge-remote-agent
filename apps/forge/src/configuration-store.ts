import type { ProblemDetails, Result } from "@forge-ahead/errors";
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
  input: unknown,
): Promise<Result<Configuration, ProblemDetails>> {
  const current = await loadConfiguration(store);
  const result = validateConfiguration(current.state, input);
  if (result.isOk()) await store.set(CONFIGURATION_KEY, result.value);
  return result;
}
