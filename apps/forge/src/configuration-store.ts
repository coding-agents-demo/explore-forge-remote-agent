import {
  type Configuration,
  DEFAULT_CONFIGURATION,
  type Result,
  validateConfiguration,
} from "./configuration-state";

export const CONFIGURATION_KEY = "configuration";

export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export async function loadConfiguration(
  store: KeyValueStore,
): Promise<Configuration> {
  const stored = await store.get(CONFIGURATION_KEY);
  // Only saveConfiguration writes this key, and it stores validated values.
  return (stored as Configuration | undefined) ?? DEFAULT_CONFIGURATION;
}

export async function saveConfiguration(
  store: KeyValueStore,
  input: unknown,
): Promise<Result<Configuration>> {
  const current = await loadConfiguration(store);
  const result = validateConfiguration(current.state, input);
  if (result.ok) await store.set(CONFIGURATION_KEY, result.value);
  return result;
}
