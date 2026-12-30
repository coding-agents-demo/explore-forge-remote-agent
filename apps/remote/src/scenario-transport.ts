import { AsyncLocalStorage } from "node:async_hooks";

import type { ScenarioTransport } from "./scenario-presentation.js";

// How Jira receives a task's updates. Streaming and polling are presentation
// transports; push is polling's presentation with callbacks to Jira.
export type ScenarioDelivery = ScenarioTransport | "push";

type RequestMode = { transport: ScenarioTransport; delivery: ScenarioDelivery };

const transportStorage = new AsyncLocalStorage<RequestMode>();

export function transportForJsonRpcMethod(
  method: string | undefined,
): ScenarioTransport {
  return method === "SendStreamingMessage" ? "streaming" : "polling";
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

// A message that registers a callback URL is a push request.
export function deliveryForJsonRpcRequest(body: unknown): ScenarioDelivery {
  const { method, params } = record(body);
  const transport = transportForJsonRpcMethod(
    typeof method === "string" ? method : undefined,
  );
  const registersCallback =
    record(record(params).configuration).taskPushNotificationConfig !==
    undefined;
  return transport === "polling" &&
    method === "SendMessage" &&
    registersCallback
    ? "push"
    : transport;
}

export function runWithScenarioTransport<Result>(
  transport: ScenarioTransport,
  callback: () => Result,
  delivery: ScenarioDelivery = transport,
): Result {
  return transportStorage.run({ transport, delivery }, callback);
}

export function currentScenarioTransport(): ScenarioTransport {
  return transportStorage.getStore()?.transport ?? "polling";
}

export function currentScenarioDelivery(): ScenarioDelivery {
  return transportStorage.getStore()?.delivery ?? "polling";
}
