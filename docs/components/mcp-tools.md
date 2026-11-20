# Editor MCP tools (`cartograph-editor`)

**Code:** `extension/src/mcp/server.ts` (schemas), `extension/src/mcp/tools.ts` (handlers)

A streamable-HTTP MCP server inside the extension on `127.0.0.1:<random port>`, protected by a per-launch bearer token and registered with TrueForge on activation. The handlers are pure Node (no VS Code API), so the same tools run in the editor and in the headless test runners.

| Tool | Annotations | Preloaded | Approval | What it does |
| --- | --- | --- | --- | --- |
| `context_pack(query, budget_tokens?)` | read-only | ✓ | – | Repo Atlas retrieval, capped under TrueForge's 24,000-char tool limit |
| `read_file(path, start_line?, end_line?)` | read-only | ✓ | – | Reads through the overlay, 200 lines by default |
| `search_code(query, mode)` | read-only | ✓ | – | lexical, regex or symbol search |
| `declare_plan(steps[])` | read-only | ✓ | – | Live checklist in the panel |
| `propose_edit(path, old_text, new_text)` | write | ✓ | inline agent | Anchored replace in the overlay; nearest-line hints on misses |
| `create_file(path, content)` | write | – | – | New file in the overlay |
| `find_symbol(name)` | read-only | – | – | Definitions and references, or similar names |
| `co_changed_files(path)` | read-only | – | – | Git co-change partners with confidence |
| `list_dir(path)` | read-only | – | – | Directory listing |
| `run_command(command)` | write | – | by name (allow-listed auto) | Runs in a shadow copy with the overlay applied |
| `submit_changeset(summary)` | write | ✓ | **by name** | Opens per-hunk review; result reports applied/rejected hunks |

"Preloaded" refers to TrueForge's deferred tool loading (`preload_tools`): only the core tools' schemas are sent up front.
