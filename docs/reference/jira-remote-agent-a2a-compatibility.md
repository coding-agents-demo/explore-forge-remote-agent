# Reference: Jira remote-agent A2A compatibility

## Scope

This reference records compatibility behavior observed by this repository's
Jira remote-agent simulator. It describes the interaction of Jira polling, the
A2A SDK server, and this connector's task presentation. It is not a substitute
for the A2A protocol or Forge documentation.

## Live Jira smoke-test evidence

A successful run of the [streaming lifecycle smoke suite](../how-to-guides/run-jira-streaming-lifecycle-smoke-suite.md)
provides site- and environment-specific evidence that:

- Jira invoked `SendStreamingMessage` through the direct Forge-to-remote tunnel
  connection.
- Jira rendered the coding scenario's progress and review artifacts in source
  order.
- Jira resumed the same paused task with `working` before later output.
- Jira ended a canceled task as terminal `canceled`, without a later completion.

These observations apply only to the deployed app, Jira site, Forge environment,
and recorded run. They do not establish a general Jira, Forge, or A2A
compatibility guarantee.

## Automated simulator coverage

The deterministic tests in `apps/remote/test/` verify the remote's A2A behavior
and scenario presentation without Jira rendering, a deployed Forge app, or a
public tunnel. They cover polling and streaming event construction, task
resumption, cancellation, rejection, and failure. This is automated simulator
coverage, not observed live Jira behavior; the Jira-mediated smoke suite is the
boundary test for platform transport and presentation.

## Intentional sample limits

The supported topology is a direct Forge-to-remote tunnel connection. The
sample does not add a relay, custom stream proxy, durable storage, or an event
store to make a failed smoke case pass. It uses in-memory task state, so restart,
tunnel loss, redeployment, and reinstallation continuity are intentionally out
of scope. Capture a failing smoke case as a targeted follow-up instead of
broadening this sample into a durable or relay-based design.

## Compatibility matrix

| Interaction | Request mode | Initial presentation | Expected behavior | Presentation policy | Evidence |
| --- | --- | --- | --- | --- | --- |
| Normal active task | Polling (`SendMessage`) | `working`, followed by updates | The request completes and Jira can poll task state. | Preserve the initial task event. | `apps/remote/test/server.test.ts` exercises normal polling tasks. |
| Active work followed by input | Polling (`SendMessage`) | `working("Progress")`, then `input-required("Continue")` | The request completes when the initial working event is retained. | Show the initial `working`; merge its text into the following input prompt if desired. | Regression coverage in `apps/remote/test/scenario-presentation.test.ts` and `apps/remote/test/scenario-runner.test.ts`. |
| Active work followed by authentication | Polling (`SendMessage`) | `working`, then `auth-required` | Treat as the same lifecycle shape as a pause until proven otherwise. | Preserve the initial working event; do not compact it away. | Conservative compatibility policy; add an SDK integration test before changing it. |
| Immediate clarification | Polling (`SendMessage`) with immediate return semantics | Initial `input-required` | Supported as a distinct immediate paused response. | Do not invent a working event solely for presentation. | `apps/scenarios/input-resume.yaml`. |
| Immediate authentication | Polling (`SendMessage`) with immediate return semantics | Initial `auth-required` | Supported as a distinct immediate paused response. | Do not invent a working event solely for presentation. | `apps/scenarios/auth-resume.yaml`. |
| Incremental progress | Streaming (`SendStreamingMessage`) | Full event sequence | Jira receives each event on the open stream. | Preserve events; do not apply polling compaction. | `apps/remote/test/scenario-transport.test.ts`. |
| Later polling update | Polling (`GetTask`) | Current persisted task state | Jira receives the latest meaningful status on its next poll. | Keep task state separate from request transport. | `apps/remote/test/server.test.ts` delayed-progress coverage. |
| Push notification | Push (`SendMessage` with `returnImmediately` and a registered callback) | Every task event the remote publishes: the initial task, each status update, and each artifact update | The remote POSTs each event to the callback URL, in order per task, as `application/json`. Jira acts only on terminal, `input-required`, and `auth-required` states, and then reads the result with `GetTask`, never from the callback body. See [Push notifications](#push-notifications). | Keep task state separate from request transport. | `apps/remote/test/server.test.ts` push coverage and `apps/remote/test/push-notifications.test.ts`. |

## Push notifications

The Forge manifest declares two agents that share this remote and its Agent Card.
**Agent Simulator Push** opts in to push notifications with
`jsonRpcTransport.pushNotifications: true`.
Jira then uses push instead of streaming for that agent.
**Agent Simulator** does not opt in,
so Jira never registers a callback for it,
even though the shared Agent Card advertises `pushNotifications: true`.

For the push agent, Jira's `SendMessage` carries
`configuration.returnImmediately: true` and a
`taskPushNotificationConfig` with the callback `url` and
`authentication: { "scheme": "ForgeToken" }`.
The scheme names the credential; it carries no credentials of its own.
The remote behaves as follows,
following Atlassian's
[Remote agents in Jira](https://developer.atlassian.com/platform/forge/remote-agents-in-jira/#push-notifications)
guide:

- **Authentication.**
  A `ForgeToken` callback sends `Authorization: Bearer` with the app system token
  that Forge forwarded in `x-forge-oauth-system`
  on the request that started the task.
  This needs `auth.appSystemToken.enabled: true` on the endpoint
  and the `read:app-system-token` scope, which the manifest has.
  The remote never uses the Forge Invocation Token,
  and never falls back to the user token.
  If the system token is missing, it sends no callback and logs a warning.
  Credentials that a caller registers explicitly are sent as given,
  and a registered `token` goes in `X-A2A-Notification-Token`.
- **Content type.**
  The body is `application/json`; Jira answers `415` to anything else.
- **Retries.**
  The remote retries `429`, `502`, and `503`, up to three attempts in all,
  after `Retry-After` seconds or 5 seconds.
  It does not retry `400`, `401`, `403`, or `415`.
  A `403` can also mean the task's one-hour response window has expired.
- **Result.**
  Jira reads the result with `GetTask` after a callback,
  and about every 10 minutes while a task runs.
  The in-memory task store serves it,
  so a remote restart loses tasks, as for the other delivery models.
- **Webhook URL.**
  The remote accepts only public `https` URLs and does not follow redirects.
  It checks each URL as written and does not resolve host names,
  so a name that points to a private address is not caught.
  A production remote must also block private addresses at connect time.

### Telling the delivery models apart in the logs

The remote logs how Jira receives each task's updates
in a `delivery` field on its task and status lines
and on the `SendMessage response` line:

| `delivery` | Request that started it | How Jira gets updates |
| --- | --- | --- |
| `streaming` | `SendStreamingMessage` | Over the open SSE response. |
| `polling` | `SendMessage` without a callback | Jira calls `GetTask`. |
| `push` | `SendMessage` with `taskPushNotificationConfig` | The remote POSTs to the callback URL. |

For `push`, three more lines show the callback itself.
`[Jira → remote] push notification callback registered`
names the callback host and the authentication scheme.
`[remote → webhook] push notification sent`
names the event, the task state, and the HTTP status Jira answered with,
plus `ignored=true` when Jira took no action.
`[remote → webhook] push notification failed` names the status or error.
None of them log the token or the URL path.
A task that shows `delivery=push` but no `sent` lines did not reach Jira.

## Required invariants

- A normal active polling task retains the event that establishes the task
  before reporting an input or authentication pause.
- Streaming event order is preserved.
- Task state is independent of the HTTP request or SSE connection. Production
  services that need restart or reconnection continuity must use durable storage.
- Compaction may merge user-visible text but must not mutate source events,
  task identifiers, context identifiers, artifacts, or terminal-state
  semantics.
- An allowed state transition does not by itself prove that a Jira
  request/response interaction completes correctly.

## Observed failure signature

If the initial task event is removed from a normal active polling flow, Jira
may surface a generic technical error. The Jira backend can show an A2A client
HTTP 500 stack trace rooted at `JSONRPCTransport.sendPostRequest`.

The remote-side symptom is a `SendMessage` request that is dispatched but does
not complete. The compatible sequence restores an initial `working` task event
before the pause update.

## Related material

- [Why Jira polling tasks need an initial task event](../explanation/jira-polling-task-start.md)
- [Polling vs Streaming](../explanation/polling-vs-streaming.md)
- [How a Jira Remote Agent Connector Works](../explanation/rovo-agent-connector.md)
- [Forge remote agents in Jira](https://developer.atlassian.com/platform/forge/remote-agents-in-jira/)
