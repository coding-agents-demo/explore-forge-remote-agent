import assert from "node:assert/strict";
import test from "node:test";

import {
  currentScenarioDelivery,
  currentScenarioTransport,
  deliveryForJsonRpcRequest,
  runWithScenarioTransport,
  transportForJsonRpcMethod,
} from "../src/scenario-transport.js";

test("maps A2A message methods to their presentation transports", () => {
  assert.equal(transportForJsonRpcMethod("SendMessage"), "polling");
  assert.equal(transportForJsonRpcMethod("SendStreamingMessage"), "streaming");
});

test("keeps the request transport available across async work", async () => {
  await runWithScenarioTransport("streaming", async () => {
    await Promise.resolve();
    assert.equal(currentScenarioTransport(), "streaming");
  });
});

test("tells streaming, polling, and push delivery apart", () => {
  const message = { role: "ROLE_USER", messageId: "m", parts: [] };
  assert.equal(
    deliveryForJsonRpcRequest({
      method: "SendStreamingMessage",
      params: { message },
    }),
    "streaming",
  );
  assert.equal(
    deliveryForJsonRpcRequest({ method: "SendMessage", params: { message } }),
    "polling",
  );
  assert.equal(
    deliveryForJsonRpcRequest({
      method: "SendMessage",
      params: {
        message,
        configuration: {
          returnImmediately: true,
          taskPushNotificationConfig: { url: "https://hooks.example.invalid" },
        },
      },
    }),
    "push",
  );
  assert.equal(deliveryForJsonRpcRequest("not a request"), "polling");
});

test("keeps the delivery available across async work, defaulting to the transport", async () => {
  await runWithScenarioTransport(
    "polling",
    async () => {
      await Promise.resolve();
      assert.equal(currentScenarioDelivery(), "push");
    },
    "push",
  );
  await runWithScenarioTransport("streaming", async () => {
    await Promise.resolve();
    assert.equal(currentScenarioDelivery(), "streaming");
  });
});
