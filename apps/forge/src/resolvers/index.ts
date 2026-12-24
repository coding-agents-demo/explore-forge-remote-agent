import { kvs } from "@forge/kvs";
import Resolver from "@forge/resolver";

import {
  loadConfiguration,
  saveConfiguration,
  toSaveResponse,
} from "../configuration-store";

const resolver = new Resolver();

resolver.define("getConfiguration", () => loadConfiguration(kvs));

resolver.define("saveConfiguration", async ({ payload }) =>
  toSaveResponse(await saveConfiguration(kvs, payload)),
);

export const handler = resolver.getDefinitions();
