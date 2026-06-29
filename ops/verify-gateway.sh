#!/usr/bin/env bash
#
# End-to-end smoke test for the LLM gateway (claude-code-proxy). Spins up the
# built binary on a throwaway port with an ephemeral token, then exercises:
#   1. /health
#   2. auth rejection (401 without the bearer token)
#   3. a non-streaming /v1/chat/completions
#   4. an SSE-streaming /v1/chat/completions
# and tears the proxy down on exit.
#
# Requires: ops/build-gateway.sh has been run, and `claude` is logged in
# (the proxy shells out to `claude --print`).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="$REPO_ROOT/ops/bin/claude-code-proxy"
PORT="${VERIFY_PORT:-8799}"          # a test port, distinct from the 8787 agent
BASE="http://127.0.0.1:$PORT"
TOKEN="$(openssl rand -hex 24)"

[[ -x "$BIN" ]] || { echo "error: $BIN missing — run: bash ops/build-gateway.sh" >&2; exit 1; }
command -v claude >/dev/null || { echo "error: \`claude\` not on PATH" >&2; exit 1; }

echo "› Starting gateway on $BASE …"
PROXY_API_KEY="$TOKEN" HOST=127.0.0.1 PORT="$PORT" "$BIN" >/tmp/portyx-verify-gateway.log 2>&1 &
PROXY_PID=$!
trap 'kill "$PROXY_PID" 2>/dev/null || true' EXIT

# Wait for the listener (up to ~5s).
for _ in $(seq 1 50); do
  curl -fsS -o /dev/null "$BASE/health" 2>/dev/null && break
  sleep 0.1
done

fail() { echo "✗ $1" >&2; echo "--- gateway log ---" >&2; cat /tmp/portyx-verify-gateway.log >&2; exit 1; }

echo "› 1/4 health"
curl -fsS -o /dev/null "$BASE/health" || fail "health check failed"

echo "› 2/4 auth rejection (no token → 401)"
code="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/v1/chat/completions" \
  -H 'Content-Type: application/json' \
  -d '{"model":"haiku","messages":[{"role":"user","content":"hi"}]}')"
[[ "$code" == "401" ]] || fail "expected 401 without token, got $code"

echo "› 3/4 non-streaming chat completion"
body="$(curl -fsS -X POST "$BASE/v1/chat/completions" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"model":"haiku","messages":[{"role":"user","content":"Reply with exactly: pong"}]}')"
echo "$body" | grep -q '"content"' || fail "no content in completion: $body"

echo "› 4/4 SSE streaming chat completion"
stream="$(curl -fsS -N -X POST "$BASE/v1/chat/completions" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"model":"haiku","messages":[{"role":"user","content":"Reply with exactly: pong"}],"stream":true}')"
echo "$stream" | grep -q '^data:' || fail "no SSE data frames: $stream"
echo "$stream" | grep -q 'data: \[DONE\]' || fail "stream did not terminate with [DONE]"

echo "✓ gateway verified end-to-end (health, auth, non-stream, SSE)"
