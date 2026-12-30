#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
manifest="$root/apps/forge/manifest.yml"
test "$(yq -r '.modules["rovo:agentConnector"][0].protocols.agent2Agent.jsonRpcTransport.streaming' "$manifest")" = true

# Forge limits every module, function, endpoint, remote, and resource key to
# 1-23 characters from [a-zA-Z0-9_-]. Capture the keys first so that a failing
# yq fails the test, and require that keys were found.
keys=$(yq -r '.. | select(tag == "!!map" and has("key")) | .key' "$manifest")
test -n "$keys"
while IFS= read -r key; do
	[[ $key =~ ^[a-zA-Z0-9_-]{1,23}$ ]] || {
		printf 'invalid manifest key: %s\n' "$key" >&2
		exit 1
	}
done <<<"$keys"

# The connector opts in to the Agent Configuration State API, and the admin page
# reports state for the module key that the code targets.
test "$(yq -r '.modules["rovo:agentConnector"][0].configuration.supportsLifecycleState' "$manifest")" = true
test "$(yq -r '.modules["rovo:agentConnector"][0].key' "$manifest")" = "$(sed -n 's/^export const AGENT_MODULE_KEY = "\(.*\)";$/\1/p' "$root/apps/forge/src/configuration-state-api.ts")"

# A second connector opts in to push notifications. It reuses the first
# connector's endpoint and remote, so it needs no scenarios of its own, and its
# name says "Push" so people can tell the two agents apart.
connector='.modules["rovo:agentConnector"][1]'
test "$(yq -r "$connector.name" "$manifest")" = "Agent Simulator Push"
test "$(yq -r "$connector.protocols.agent2Agent.jsonRpcTransport.pushNotifications" "$manifest")" = true
test "$(yq -r "$connector.protocols.agent2Agent.jsonRpcTransport.endpoint" "$manifest")" = "$(yq -r '.modules["rovo:agentConnector"][0].protocols.agent2Agent.jsonRpcTransport.endpoint' "$manifest")"
test "$(yq -r '.modules["rovo:agentConnector"] | length' "$manifest")" = 2
# Only the push agent opts in, so the first agent keeps polling and streaming.
test "$(yq -r '.modules["rovo:agentConnector"][0].protocols.agent2Agent.jsonRpcTransport.pushNotifications' "$manifest")" = null

# The configuration admin page is a UI Kit page backed by a resolver function.
page='.modules["jira:adminPage"][0]'
test "$(yq -r "$page.render" "$manifest")" = native
# Jira uses this page as the agent's configuration screen.
test "$(yq -r "$page.useAsConfig" "$manifest")" = true
resource=$(yq -r "$page.resource" "$manifest")
test "$(yq -r ".resources[] | select(.key == \"$resource\") | .path" "$manifest")" = src/frontend/index.tsx
resolver=$(yq -r "$page.resolver.function" "$manifest")
test "$(yq -r ".modules.function[] | select(.key == \"$resolver\") | .handler" "$manifest")" = resolvers/index.handler

# The resolver stores the configuration in Forge storage.
test "$(yq -r '.permissions.scopes[] | select(. == "storage:app")' "$manifest")" = storage:app
