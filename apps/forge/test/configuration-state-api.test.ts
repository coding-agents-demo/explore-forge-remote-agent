import assert from "node:assert/strict";
import test from "node:test";

import {
  AGENT_MODULE_KEY,
  cloudIdFrom,
  configurationStatePath,
  createStateReporter,
  type RequestAtlassian,
} from "../src/configuration-state-api";

const installation = { installationId: "inst-1", cloudId: "cloud-1" };

function response(status: number, body = "") {
  return { ok: status >= 200 && status < 300, status, text: async () => body };
}

test("targets the agent connector module's configuration-state path", () => {
  assert.equal(
    configurationStatePath("inst-1"),
    `/forge/installation/v1/inst-1/agent/module/${AGENT_MODULE_KEY}/configuration-state`,
  );
});

test("reads the cloud ID from the end of the install context", () => {
  assert.equal(
    cloudIdFrom("ari:cloud:jira::site/0a1b2c3d-0000"),
    "0a1b2c3d-0000",
  );
  assert.equal(cloudIdFrom(undefined), undefined);
  assert.equal(cloudIdFrom(""), undefined);
});

test("PUTs the state with the cloud ID header", async () => {
  const calls: Parameters<RequestAtlassian>[] = [];
  const report = createStateReporter(async (...args) => {
    calls.push(args);
    return response(201);
  }, installation);
  const result = await report("CONFIGURED");
  assert.equal(result.isOk(), true);
  assert.deepEqual(calls, [
    [
      configurationStatePath("inst-1"),
      {
        method: "PUT",
        headers: {
          "x-cloudid": "cloud-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ state: "CONFIGURED" }),
      },
    ],
  ]);
});

test("turns a rejected request into problem details with its status", async () => {
  const report = createStateReporter(
    async () => response(400, "NOT_CONFIGURED is not valid first"),
    installation,
  );
  const result = await report("NOT_CONFIGURED");
  assert.equal(result.isErr() && result.error.status, 400);
  assert.equal(
    result.isErr() && result.error.detail,
    "Failed to set configuration state: 400 NOT_CONFIGURED is not valid first",
  );
});

test("turns a thrown request into problem details", async () => {
  const report = createStateReporter(async () => {
    throw new Error("network down");
  }, installation);
  const result = await report("CONFIGURED");
  assert.equal(
    result.isErr() && result.error.detail,
    "Failed to set configuration state: network down",
  );
});
