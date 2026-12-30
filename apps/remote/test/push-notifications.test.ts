import assert from "node:assert/strict";
import test from "node:test";

import type { StreamResponse } from "@a2a-js/sdk";
import type { PushNotificationStore } from "@a2a-js/sdk/server";
import {
  createPushNotificationSender,
  isAllowedPushUrl,
} from "../src/push-notifications.js";

test("allows https webhooks on public hosts", () => {
  for (const url of [
    "https://hooks.example.com/push",
    "https://hooks.example.com:8443/a?b=1",
    "https://8.8.8.8/push",
    "https://172.32.0.1/push",
    "https://[2001:4860:4860::8888]/push",
  ])
    assert.equal(isAllowedPushUrl(url), true, url);
});

test("rejects URLs that are not https or not well formed", () => {
  for (const url of [
    "http://hooks.example.com/push",
    "ftp://hooks.example.com/push",
    "https://user:secret@hooks.example.com/push",
    "not a url",
    "",
  ])
    assert.equal(isAllowedPushUrl(url), false, url);
});

test("rejects loopback, private, link-local, and internal hosts", () => {
  for (const url of [
    "https://localhost/push",
    "https://app.localhost/push",
    "https://metadata.google.internal/push",
    "https://printer.local/push",
    // A trailing dot names the same host.
    "https://localhost./push",
    "https://app.localhost./push",
    "https://printer.local./push",
    "https://metadata.google.internal./push",
    "https://127.0.0.1./push",
    "https://127.0.0.1/push",
    "https://127.1/push",
    "https://0x7f.0.0.1/push",
    "https://2130706433/push",
    "https://0.0.0.0/push",
    "https://10.0.0.5/push",
    "https://172.16.0.1/push",
    "https://172.31.255.255/push",
    "https://192.168.1.1/push",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1/push",
    "https://[::1]/push",
    "https://[::]/push",
    "https://[fc00::1]/push",
    "https://[fd12:3456::1]/push",
    "https://[fe80::1]/push",
    "https://[::ffff:127.0.0.1]/push",
    "https://[::ffff:10.0.0.1]/push",
  ])
    assert.equal(isAllowedPushUrl(url), false, url);
});

test("keeps delivering a task's updates after one of them fails", async () => {
  let loads = 0;
  const store = {
    load: async () => {
      loads += 1;
      if (loads === 1) throw new Error("store unavailable");
      return [{ url: "https://hooks.example.invalid/push", token: "t" }];
    },
  } as unknown as PushNotificationStore;
  const delivered: string[] = [];
  const sender = createPushNotificationSender(store, async (input) => {
    delivered.push(String(input));
    return new Response(null, { status: 200 });
  });
  const update = {
    payload: {
      $case: "statusUpdate",
      value: { taskId: "task-1", contextId: "context-1" },
    },
  } as unknown as StreamResponse;

  // Both updates are queued before the first one fails.
  const results = await Promise.allSettled([
    sender.send(update, {} as never),
    sender.send(update, {} as never),
  ]);

  assert.deepEqual(
    results.map((result) => result.status),
    ["fulfilled", "fulfilled"],
  );
  assert.deepEqual(delivered, ["https://hooks.example.invalid/push"]);
});

test("sends both the notification token and the authentication credentials", async () => {
  const requests: Record<string, string>[] = [];
  const sender = createPushNotificationSender(
    {
      load: async () => [
        {
          url: "https://hooks.example.invalid/both",
          token: "notification-token",
          authentication: { scheme: "Bearer", credentials: "webhook-secret" },
        },
        {
          url: "https://hooks.example.invalid/auth-only",
          token: "",
          authentication: { scheme: "Bearer", credentials: "webhook-secret" },
        },
      ],
    } as unknown as PushNotificationStore,
    async (_input, init) => {
      requests.push(init?.headers as Record<string, string>);
      return new Response(null, { status: 200 });
    },
  );

  await sender.send(
    {
      payload: {
        $case: "statusUpdate",
        value: { taskId: "task-1", contextId: "context-1" },
      },
    } as unknown as StreamResponse,
    {} as never,
  );

  assert.deepEqual(requests, [
    {
      "Content-Type": "application/a2a+json",
      Authorization: "Bearer webhook-secret",
      "X-A2A-Notification-Token": "notification-token",
    },
    {
      "Content-Type": "application/a2a+json",
      Authorization: "Bearer webhook-secret",
    },
  ]);
});
