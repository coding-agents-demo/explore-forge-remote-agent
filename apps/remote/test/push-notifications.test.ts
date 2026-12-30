import assert from "node:assert/strict";
import test from "node:test";

import { type StreamResponse, TaskState } from "@a2a-js/sdk";
import type { PushNotificationStore } from "@a2a-js/sdk/server";
import {
  createPushNotificationSender,
  createPushNotificationStore,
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
  const sender = createPushNotificationSender(store, {
    pushFetch: async (input) => {
      delivered.push(String(input));
      return new Response(null, { status: 200 });
    },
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
    {
      pushFetch: async (_input, init) => {
        requests.push(init?.headers as Record<string, string>);
        return new Response(null, { status: 200 });
      },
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
      "Content-Type": "application/json",
      Authorization: "Bearer webhook-secret",
      "X-A2A-Notification-Token": "notification-token",
    },
    {
      "Content-Type": "application/json",
      Authorization: "Bearer webhook-secret",
    },
  ]);
});

// What Jira registers for a callback: the scheme names the credential, and the
// credential itself is the app token from the request that started the task.
const forgeTokenStore = {
  load: async () => [
    {
      url: "https://a2a.example.invalid/callback",
      token: "",
      authentication: { scheme: "ForgeToken", credentials: "" },
    },
  ],
} as unknown as PushNotificationStore;

const statusUpdate = {
  payload: {
    $case: "statusUpdate",
    value: { taskId: "task-1", contextId: "context-1" },
  },
} as unknown as StreamResponse;

function callContext(tokens: { system?: string; user?: string }) {
  return {
    user: {
      forgeRemoteContext: {
        forwardedTokens: {
          ...(tokens.system ? { system: { token: tokens.system } } : {}),
          ...(tokens.user ? { user: { token: tokens.user } } : {}),
        },
      },
    },
  } as never;
}

test("authenticates a ForgeToken callback with the app system token", async () => {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const sender = createPushNotificationSender(forgeTokenStore, {
    pushFetch: async (input, init) => {
      requests.push({ url: String(input), init });
      return new Response(null, { status: 202 });
    },
  });

  await sender.send(
    statusUpdate,
    callContext({ system: "system-token", user: "user-token" }),
  );

  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0]?.init?.headers, {
    "Content-Type": "application/json",
    Authorization: "Bearer system-token",
  });
});

test("does not call back without the app system token, and never uses another credential", async () => {
  const requests: string[] = [];
  const sender = createPushNotificationSender(forgeTokenStore, {
    pushFetch: async (input) => {
      requests.push(String(input));
      return new Response(null, { status: 202 });
    },
  });

  await sender.send(statusUpdate, callContext({ user: "user-token" }));

  assert.deepEqual(requests, []);
});

test("retries a transient failure after the time the webhook asks for", async () => {
  const waits: number[] = [];
  const statuses = [429, 503, 502, 202];
  const attempts: number[] = [];
  const sender = createPushNotificationSender(forgeTokenStore, {
    delay: async (milliseconds) => {
      waits.push(milliseconds);
    },
    pushFetch: async () => {
      const status = statuses[attempts.length] ?? 202;
      attempts.push(status);
      return new Response(null, {
        status,
        headers: status === 429 ? { "Retry-After": "7" } : {},
      });
    },
  });

  await sender.send(statusUpdate, callContext({ system: "system-token" }));

  // Three attempts at most: the third failure is not retried.
  assert.deepEqual(attempts, [429, 503, 502]);
  assert.deepEqual(waits, [7000, 5000]);
});

test("does not retry a rejected callback", async () => {
  for (const status of [400, 401, 403, 415]) {
    let attempts = 0;
    const sender = createPushNotificationSender(forgeTokenStore, {
      delay: async () => assert.fail("a rejected callback is not retried"),
      pushFetch: async () => {
        attempts += 1;
        return new Response(null, { status });
      },
    });

    await sender.send(statusUpdate, callContext({ system: "system-token" }));

    assert.equal(attempts, 1, String(status));
  }
});

test("logs each delivered push without the token or the callback path", async (t) => {
  const info = t.mock.method(console, "info", () => {});
  const sender = createPushNotificationSender(forgeTokenStore, {
    pushFetch: async () =>
      new Response(JSON.stringify({ ignored: true }), { status: 202 }),
  });

  await sender.send(
    {
      payload: {
        $case: "statusUpdate",
        value: {
          taskId: "task-1",
          contextId: "context-1",
          status: { state: TaskState.TASK_STATE_COMPLETED },
        },
      },
    } as unknown as StreamResponse,
    callContext({ system: "system-token" }),
  );

  const lines = info.mock.calls.map((entry) => String(entry.arguments[0]));
  const sent = lines.find((line) =>
    line.includes("[remote → webhook] push notification sent"),
  );
  assert.ok(sent, lines.join("\n"));
  for (const expected of [
    "taskId=task-1",
    "event=statusUpdate",
    "state=TASK_STATE_COMPLETED",
    "status=202",
    "ignored=true",
    "webhookHost=a2a.example.invalid",
  ])
    assert.ok(sent.includes(expected), `${expected} in ${sent}`);
  assert.ok(!sent.includes("system-token"));
  assert.ok(!sent.includes("/callback"));
});

test("logs a registered push callback without the token or the callback path", async (t) => {
  const info = t.mock.method(console, "info", () => {});
  const store = createPushNotificationStore();

  await store.save(
    "task-1",
    { user: { userName: "user", isAuthenticated: true } } as never,
    {
      tenant: "",
      id: "push-config-789",
      taskId: "task-1",
      url: "https://hooks.example.invalid/secret/path?sig=abc",
      token: "notification-token",
      authentication: { scheme: "ForgeToken", credentials: "" },
    },
  );

  const lines = info.mock.calls.map((entry) => String(entry.arguments[0]));
  const registered = lines.find((line) =>
    line.includes("[Jira → remote] push notification callback registered"),
  );
  assert.ok(registered, lines.join("\n"));
  for (const expected of [
    "taskId=task-1",
    "webhookHost=hooks.example.invalid",
    "authScheme=ForgeToken",
  ])
    assert.ok(registered.includes(expected), `${expected} in ${registered}`);
  for (const secret of ["notification-token", "secret/path", "sig=abc"])
    assert.ok(!registered.includes(secret), secret);
});
