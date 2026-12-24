# Forge app for the remote agent

This workspace contains the installable Forge component of the reference
implementation. Its [`manifest.yml`](manifest.yml) declares the Jira
`rovo:agentConnector` module and points its A2A 1.0 JSON-RPC transport at the
remote backend.

The Forge app is middleware, not the agent runtime. The remote service owns
A2A task handling and agent work; this app makes that remote available to Jira.

## What the manifest declares

- a Jira-only agent named **Agent Simulator**;
- A2A protocol version `1.0`;
- a JSON-RPC endpoint at `/a2a/json-rpc` forwarded to the configured remote;
- streaming support, so Jira can use `SendStreamingMessage`; and
- the `read:jira-work` scope used by the sample.

`REMOTE_BASE_URL` supplies the remote's public HTTPS base URL at deployment
time. The local development workflow writes it after creating a Cloudflare
Quick Tunnel; see [DEVELOPMENT.md](../../DEVELOPMENT.md).

## Configuration admin page

The manifest also declares a `jira:adminPage` module, **Agent Simulator
configuration**, that Jira administrators open from Jira settings. It is a UI
Kit page, defined in [`src/frontend/index.tsx`](src/frontend/index.tsx), backed
by a resolver in [`src/resolvers/index.ts`](src/resolvers/index.ts).
The configuration is kept in Forge storage (the `storage:app` scope).

The page edits three values:

- `configurationState`, chosen across all four states;
- `configurationStateReason`, zero or more reasons the chosen state accepts; and
- free-text details (up to 500 characters) that explain the state.

| State | Accepted reasons |
| --- | --- |
| `NEVER_CONFIGURED` | none |
| `NOT_CONFIGURED` | `MISSING_CREDENTIALS`, `NO_REPOSITORY_CONNECTED`, `INVALID_PLAN_TIER`, `PARTNER_OUT_OF_CREDITS`, `SERVICE_DEGRADED`, `DATA_SOURCE_UNREACHABLE` |
| `CONFIGURED` | none |
| `CONFIGURED_WITH_WARNINGS` | `DATA_SOURCE_UNREACHABLE`, `NO_REPOSITORY_CONNECTED` |

A new installation starts as `NEVER_CONFIGURED`.
That state can only move to `CONFIGURED` or `CONFIGURED_WITH_WARNINGS`,
and nothing moves back to it,
so `NOT_CONFIGURED` always means the agent worked before.
The page lists every state
and disables the ones that the current state cannot reach;
the resolver enforces the same rules.
The state names and reasons are provisional, as in the Agent Platform proposal.

This page only stores the configuration.
The remote does not read or report it to Jira yet.
The tests for the state rules run with `npm test --workspace=rovo-agent-connector`.

## Architecture role

```text
Jira Cloud
  │ invokes the installed connector
  ▼
Forge app
  │ forwards A2A JSON-RPC to the Forge remote endpoint
  ▼
Remote A2A service
```

The remote validates the Forge Invocation Token attached to each request before
it dispatches the request to its A2A handler. This manifest does **not** request
app-system or app-user access-token forwarding; add and document those remote
authentication settings only if your agent needs to call Jira APIs.

## Transport selection

The manifest sets `protocols.agent2Agent.jsonRpcTransport.streaming: true`.
That opts this connector into streaming, allowing Jira to send
`SendStreamingMessage` and receive SSE updates. The remote Agent Card also
advertises streaming support. Both declarations are needed to represent the
sample's streaming capability.

For delivery-model guidance, see [Polling vs Streaming](../../docs/explanation/polling-vs-streaming.md).
