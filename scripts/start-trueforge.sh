#!/usr/bin/env bash
# Start TrueForge in local mode for Cartograph.
# Loopback must be allow-listed: Cartograph's editor MCP server (and any local
# Ollama/vLLM model) listens on 127.0.0.1, which TrueForge's SSRF guard blocks by default.
set -euo pipefail
export OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1","localhost"]'
export PORT="${PORT:-8790}"
echo "▶ TrueForge on http://localhost:${PORT} (loopback allowed for the Cartograph MCP server)"
exec npx -y @truefoundry/trueforge@latest "$@"
