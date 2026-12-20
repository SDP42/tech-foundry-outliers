#!/usr/bin/env bash
# Runs Tasks A, B and C for real in a terminal, with the same agents, MCP tools and relay as the editor.
# Usage: video/terminal-demo.sh <clean flask 3.1.3 checkout with .venv>     (TrueForge must be running)
# Record it with: python3 video/record_terminal.py <flask>
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"; FLASK="$(cd "$1" && pwd)"; cd "$FLASK" || exit 1
[ -z "$(git status --porcelain)" ] || { echo "Flask checkout has changes; commit or stash them first."; exit 1; }
export PATH="$FLASK/.venv/bin:$PATH" GIT_PAGER=cat PYTHONDONTWRITEBYTECODE=1
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"; git checkout -q .' EXIT

title() { printf '\e]2;%s\a\e[2J\e[H\e[1;33m%s\e[0m\n\n' "$1" "$1"; hold 2; }
hold() { printf '\e]777;%s\a' "$1"; }                       # reading time, added by the recorder
say() { printf '\e[36m# %s\e[0m\n' "$1"; hold 1.5; }
run() { printf '\e[32m$\e[0m '; local i; for ((i = 0; i < ${#1}; i++)); do printf '%s' "${1:i:1}"; sleep 0.012; done; echo; eval "$1"; local s=$?; hold "${2:-2}"; return $s; }
need() { "$@" || { echo "DEMO CHECK FAILED: $*"; exit 1; }; }

inline() { node "$REPO/extension/dist/inline-smoke.js" "$FLASK" src/flask/helpers.py get_debug_flag "$@"; }
agent() { node "$REPO/extension/dist/agent-smoke.js" "$FLASK" "$@" --apply; }
TASK_A="Treat the values 'off' and 'n' as false as well, case-insensitively, and update the docstring to list every value that is treated as false."
TASK_B='Add a new built-in CLI command flask config that prints the loaded application'"'"'s configuration as JSON, masking the values of any key containing SECRET, PASSWORD, TOKEN or KEY as "***". It must appear in flask --help, be covered by a test, and be documented alongside the other built-in commands.'
CHECK='FLASK_DEBUG=off python -c "from flask.helpers import get_debug_flag; print(get_debug_flag())"'

title "Task A: inline edit"
run 'git describe --tags && git status --short'
say "Before the edit, 'off' counts as true:"
run "$CHECK"
say "Instruction: $TASK_A"
run 'inline "$TASK_A" --apply' 5; [ $? -eq 0 ] || exit 1
say "Check: 'off' must now be False"
run "$CHECK" 3
need test "$(eval "$CHECK")" = False
run 'git diff --stat' 3
git checkout -q .

title "Task B: agent mode, no files named"
say "Instruction: $TASK_B"
run 'agent "$TASK_B" 2>&1 | tee "$TMP/b.log"' 5; [ "${PIPESTATUS[0]}" -eq 0 ] || exit 1
run 'git diff --stat' 4
need test "$(git diff --name-only | wc -l)" -ge 3
run 'git diff --color src/flask/cli.py | head -60' 4
say "Check: tests, help text and masked output"
run 'python -m pytest tests/test_cli.py -q -p no:cacheprovider' 3 || exit 1
run 'flask --app examples/tutorial/flaskr --help | grep -A6 Commands' 3
run 'flask --app examples/tutorial/flaskr config' 4
need grep -q '"SECRET_KEY": "\*\*\*"' <(flask --app examples/tutorial/flaskr config)
say "The TrueForge session for this run: turns and tool calls"
SID="$(grep -oE 'sessions/[0-9a-z]+' "$TMP/b.log" | tail -1 | cut -d/ -f2)"
run 'python3 "$REPO/video/show_session.py" "$SID"' 5 || exit 1
git checkout -q .

title "Task C: the main model has an invalid key"
python3 - "$REPO/cartograph.config.json" "$TMP/broken.json" <<'PY'
import json, os, sys
c = json.load(open(sys.argv[1])); first = c['chain'][0].split('/')[0]
for p in c['providers']:
    if p.get('name', p['type']) == first: p['auth']['api_key'] = 'invalid-key'
with os.fdopen(os.open(sys.argv[2], os.O_CREAT | os.O_WRONLY, 0o600), 'w') as f: json.dump(c, f)
PY
say "Same instruction as Task A, but the first model's API key is now invalid."
export CARTOGRAPH_CONFIG="$TMP/broken.json"
run 'inline "$TASK_A"' 5; [ $? -eq 0 ] || exit 1
say "The next model took over by itself. The proposal was not applied, so nothing changed on disk:"
run 'git status' 4
need test -z "$(git status --porcelain)"
say "All three tasks finished."
hold 3
