#!/usr/bin/env bash
# Start TrueForge in local mode for Cartograph.
# Loopback must be allow-listed: Cartograph's editor MCP server (and any local
# Ollama/vLLM model) listens on 127.0.0.1, which TrueForge's SSRF guard blocks by default.
set -euo pipefail
export OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1","localhost"]'
export PORT="${PORT:-8790}"
# Local models (Ollama/vLLM) can take well over TrueForge's 5 s default to send the first
# response header while loading weights or prefilling a long prompt with tool definitions.
export OUTBOUND_HTTP_HEADERS_TIMEOUT_MS="${OUTBOUND_HTTP_HEADERS_TIMEOUT_MS:-120000}"
export OUTBOUND_HTTP_BODY_TIMEOUT_MS="${OUTBOUND_HTTP_BODY_TIMEOUT_MS:-300000}"
# Model calls have their own timeouts (default 20 s to first header). Thinking models such as
# Gemini Flash, and local models prefilling a long prompt, can take longer before streaming starts.
export MODEL_HTTP_HEADERS_TIMEOUT_MS="${MODEL_HTTP_HEADERS_TIMEOUT_MS:-120000}"
export MODEL_HTTP_BODY_TIMEOUT_MS="${MODEL_HTTP_BODY_TIMEOUT_MS:-300000}"
echo "▶ TrueForge on http://localhost:${PORT} (loopback allowed for the Cartograph MCP server)"
exec npx -y @truefoundry/trueforge@latest "$@"
