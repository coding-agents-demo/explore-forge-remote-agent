import { kvs } from "@forge/kvs";
import Resolver from "@forge/resolver";

import { loadConfiguration, saveConfiguration } from "../configuration-store";

const resolver = new Resolver();

resolver.define("getConfiguration", () => loadConfiguration(kvs));

resolver.define("saveConfiguration", ({ payload }) =>
  saveConfiguration(kvs, payload),
);

export const handler = resolver.getDefinitions();
