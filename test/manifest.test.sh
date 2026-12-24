#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
manifest="$root/apps/forge/manifest.yml"
test "$(yq -r '.modules["rovo:agentConnector"][0].protocols.agent2Agent.jsonRpcTransport.streaming' "$manifest")" = true

# The configuration admin page is a UI Kit page backed by a resolver function.
page='.modules["jira:adminPage"][0]'
test "$(yq -r "$page.render" "$manifest")" = native
resource=$(yq -r "$page.resource" "$manifest")
test "$(yq -r ".resources[] | select(.key == \"$resource\") | .path" "$manifest")" = src/frontend/index.tsx
resolver=$(yq -r "$page.resolver.function" "$manifest")
test "$(yq -r ".modules.function[] | select(.key == \"$resolver\") | .handler" "$manifest")" = resolvers/index.handler

# The resolver stores the configuration in Forge storage.
test "$(yq -r '.permissions.scopes[] | select(. == "storage:app")' "$manifest")" = storage:app
