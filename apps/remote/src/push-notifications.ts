import type {
  StreamResponse,
  Task,
  TaskPushNotificationConfig,
} from "@a2a-js/sdk";
import { RequestMalformedError } from "@a2a-js/sdk/errors";
import {
  InMemoryPushNotificationStore,
  type PushNotificationSender,
  type PushNotificationStore,
  V1PushNotificationSerializer,
} from "@a2a-js/sdk/server";
import { log } from "./logger.js";

const PUSH_TIMEOUT_MILLISECONDS = 5000;

// Hosts that name a machine or network the remote must not call, even before
// DNS: reserved suffixes for local and internal names.
const INTERNAL_HOST_SUFFIXES = [".localhost", ".local", ".internal"];

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  const [a = 0, b = 0] = parts;
  return (
    a === 0 || // "this" network, including 0.0.0.0
    a === 10 ||
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, including cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

// `host` is the bracket-free, lower-case form that WHATWG URL produces, so
// "::ffff:127.0.0.1" arrives as "::ffff:7f00:1".
function expandIpv6(host: string): number[] {
  const [head = "", tail] = host.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const missing =
    tail === undefined ? 0 : 8 - headGroups.length - tailGroups.length;
  return [
    ...headGroups,
    ...Array<string>(missing).fill("0"),
    ...tailGroups,
  ].map((group) => Number.parseInt(group, 16));
}

function isPrivateIpv6(host: string): boolean {
  const groups = expandIpv6(host);
  const [first = 0] = groups;
  const isMappedIpv4 =
    groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (isMappedIpv4) {
    const [high = 0, low = 0] = groups.slice(6);
    return isPrivateIpv4(
      [high >> 8, high & 0xff, low >> 8, low & 0xff].join("."),
    );
  }
  return (
    groups.every((group) => group === 0) || // unspecified
    groups.slice(0, 7).every((group) => group === 0) || // loopback
    (first & 0xfe00) === 0xfc00 || // unique local
    (first & 0xffc0) === 0xfe80 // link-local
  );
}

// A push notification webhook comes from the request, so it is untrusted. The
// remote only calls public https URLs. This checks the host as written, not
// what a name resolves to; a production remote must also block private
// addresses at connect time.
export function isAllowedPushUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  // A trailing dot names the same host, so drop it before comparing names.
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    host === "localhost" ||
    INTERNAL_HOST_SUFFIXES.some((s) => host.endsWith(s))
  )
    return false;
  if (host.includes(":")) return !isPrivateIpv6(host);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return !isPrivateIpv4(host);
  return true;
}

// The SDK's in-memory store, but it refuses a webhook URL that is not allowed.
// Both SendMessage and CreateTaskPushNotificationConfig save through it, so
// the check covers every way a webhook is registered.
export function createPushNotificationStore(): PushNotificationStore {
  const store = new InMemoryPushNotificationStore();
  return {
    save: async (taskId, context, config) => {
      if (!isAllowedPushUrl(config.url))
        throw new RequestMalformedError(
          "Push notification URL must be a public https URL.",
        );
      // Host and scheme only: the URL's path or query can be a secret.
      log.info(
        {
          taskId,
          webhookHost: new URL(config.url).host,
          authScheme: config.authentication?.scheme || "none",
        },
        "[Jira → remote] push notification callback registered",
      );
      await store.save(taskId, context, config);
    },
    load: (taskId, context) => store.load(taskId, context),
    loadWithMetadata: (taskId, context) =>
      store.loadWithMetadata(taskId, context),
    delete: (taskId, context, configId) =>
      store.delete(taskId, context, configId),
  };
}

function taskIdOf(response: StreamResponse): string | undefined {
  const payload = response.payload;
  if (!payload) return undefined;
  return payload.$case === "task" ? payload.value.id : payload.value.taskId;
}

// The kind of event and the task state in a serialized StreamResponse, for the
// log: `{"statusUpdate":{"status":{"state":"TASK_STATE_WORKING"}}}`.
function describePush(body: string): { event?: string; state?: string } {
  try {
    const [event, payload] = Object.entries(JSON.parse(body))[0] ?? [];
    const state = (payload as { status?: { state?: unknown } })?.status?.state;
    return {
      ...(event ? { event } : {}),
      ...(typeof state === "string" ? { state } : {}),
    };
  } catch {
    return {};
  }
}

// Jira answers 202 with `"ignored": true` when it took no action.
async function ignoredByJira(result: Response): Promise<{ ignored?: true }> {
  try {
    const body: unknown = await result.json();
    return (body as { ignored?: unknown })?.ignored === true
      ? { ignored: true }
      : {};
  } catch {
    return {};
  }
}

type CallContext = Parameters<PushNotificationStore["load"]>[1];

// Jira registers a callback with the authentication scheme `ForgeToken` and no
// credentials: the callback authenticates with an app token that Forge
// forwarded on the request that started the task. Jira accepts either the user
// or the system token. The remote uses the system token, because it does not
// depend on a user session, and never falls back to the other one.
const FORGE_TOKEN_SCHEME = "ForgeToken";

function forwardedSystemToken(context: CallContext): string | undefined {
  const user: unknown = context.user;
  const forwarded = (user as ForwardedTokens | undefined)?.forgeRemoteContext
    ?.forwardedTokens;
  const token = forwarded?.system?.token;
  return typeof token === "string" && token ? token : undefined;
}

type ForwardedTokens = {
  forgeRemoteContext?: {
    forwardedTokens?: { system?: { token?: unknown } };
  };
};

const MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_SECONDS = 5;
// A transient failure: the webhook asks the sender to try again.
const RETRYABLE_STATUSES = new Set([429, 502, 503]);

// Like the SDK's DefaultPushNotificationSender (same payload, updates for one
// task delivered in order), except that it
// - does not follow redirects, so an allowed webhook cannot send the remote to
//   an address that the store would have refused;
// - sends the body as `application/json`, which Jira's callback requires;
// - authenticates a `ForgeToken` callback with the app system token; and
// - retries 429, 502 and 503, and nothing else, as Jira asks.
export function createPushNotificationSender(
  store: PushNotificationStore,
  {
    delay = (milliseconds) =>
      new Promise((resolve) => setTimeout(resolve, milliseconds)),
    pushFetch = fetch,
  }: {
    delay?: (milliseconds: number) => Promise<void>;
    pushFetch?: typeof fetch;
  } = {},
): PushNotificationSender {
  const serializer = new V1PushNotificationSerializer();
  const chains = new Map<string, Promise<void>>();

  function headersFor(
    config: TaskPushNotificationConfig,
    context: CallContext,
  ): Record<string, string> | undefined {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    // The token and the credentials are independent: the webhook may check
    // either or both, so send whatever the caller registered.
    if (config.token) headers["X-A2A-Notification-Token"] = config.token;
    const { scheme, credentials } = config.authentication ?? {};
    if (scheme === FORGE_TOKEN_SCHEME) {
      const token = forwardedSystemToken(context);
      if (!token) return undefined;
      headers.Authorization = `Bearer ${token}`;
    } else if (scheme && credentials) {
      headers.Authorization = `${scheme} ${credentials}`;
    }
    return headers;
  }

  // Never rejects: a failed delivery is logged, and the next update for the
  // task still goes out.
  async function deliver(
    response: StreamResponse,
    taskId: string,
    context: CallContext,
    task: Task | undefined,
  ): Promise<void> {
    const warn = (error: string, webhookHost?: string) =>
      log.warn(
        { taskId, ...(webhookHost ? { webhookHost } : {}), error },
        "[remote → webhook] push notification failed",
      );
    try {
      const { body } = serializer.serialize(response, task);
      for (const config of await store.load(taskId, context)) {
        const webhookHost = new URL(config.url).host;
        const headers = headersFor(config, context);
        if (!headers) {
          warn("no app system token was forwarded for this task", webhookHost);
          continue;
        }
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
          let retryAfter: number | undefined;
          try {
            const result = await pushFetch(config.url, {
              method: "POST",
              headers,
              body,
              redirect: "error",
              signal: AbortSignal.timeout(PUSH_TIMEOUT_MILLISECONDS),
            });
            if (result.ok) {
              log.info(
                {
                  taskId,
                  ...describePush(body),
                  status: result.status,
                  ...(await ignoredByJira(result)),
                  webhookHost,
                },
                "[remote → webhook] push notification sent",
              );
              break;
            }
            // Which headers went out (never their values) helps to diagnose a
            // 401 or 403 from the webhook.
            warn(
              `HTTP ${result.status} (sent: ${Object.keys(headers).join(", ")}; www-authenticate: ${result.headers.get("www-authenticate") ?? "none"})`,
              webhookHost,
            );
            if (!RETRYABLE_STATUSES.has(result.status)) break;
            retryAfter =
              Number(result.headers.get("retry-after")) ||
              DEFAULT_RETRY_SECONDS;
          } catch (error) {
            warn(
              error instanceof Error ? error.message : String(error),
              webhookHost,
            );
            break;
          }
          if (attempt < MAX_ATTEMPTS) await delay(retryAfter * 1000);
        }
      }
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error));
    }
  }

  return {
    async send(response, context, task) {
      const taskId = taskIdOf(response);
      if (!taskId) return;
      const previous = chains.get(taskId) ?? Promise.resolve();
      const next = previous.then(() =>
        deliver(response, taskId, context, task),
      );
      chains.set(taskId, next);
      try {
        await next;
      } finally {
        if (chains.get(taskId) === next) chains.delete(taskId);
      }
    },
  };
}
