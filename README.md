# Cartograph

> An editor-native coding agent that **maps your repo before it touches it**, shows you **exactly what it read and why**, and **never writes to disk without you**.
> Built on [TrueForge](https://github.com/truefoundry/trueforge) for the TrueFoundry Forge-a-thon (Techfest 2026-27, IIT Bombay) by **Team Outliers**.

🚧 Work in progress. Read the design first:

1. [Problem, decoded](docs/01-PROBLEM.md): requirements, the three fixed tasks, and the scoring map
2. [The idea](docs/02-IDEA.md): what makes Cartograph different
3. [Architecture](docs/03-ARCHITECTURE.md): how the extension, TrueForge and the MCP tools fit together
4. [Roadmap](docs/04-ROADMAP.md): the plan to the 20 Nov deadline
5. [Feature map](docs/05-FEATURES.md): every PDF requirement mapped to a feature, plus our differentiators
6. [How we use TrueForge](docs/06-TRUEFORGE.md): endpoints, harness features, and the gotchas we fixed running it live
7. [Challenge answers](docs/07-CHALLENGE-ANSWERS.md): our answer to each part of the challenge question

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Agent loop ("backend") | **TrueForge** in local mode (Node, SQLite) | Required by the rules. It runs the model calls, tools, subagents, approvals and sessions |
| Editor client | **VS Code extension in TypeScript** (esbuild) | VS Code extensions run in Node, so TypeScript is the native language |
| Harness client | `@truefoundry/trueforge-sdk` | Sessions, streamed turns, approvals and cancel |
| Editor tools | Local **MCP server** (`@modelcontextprotocol/sdk`, streamable HTTP) inside the extension | The rules require editor capabilities to be exposed as MCP tools |
| Retrieval | Repo Atlas in TypeScript (symbols, BM25, git co-change) | Offline, works with any model, no extra service |
| Landing page | Static HTML/CSS/JS in [`site/`](site/) | No build step; deployable to GitHub Pages |

## Quickstart (dev)

Prerequisites: Node ≥ 22.14 and VS Code ≥ 1.95.

```bash
npm install
```

```bash
./scripts/start-trueforge.sh
```

```bash
cp cartograph.config.example.json cartograph.config.json
```

Fill in your model keys in `cartograph.config.json` (it is gitignored), then build the extension:

```bash
npm run build
```

Open `extension/` in VS Code and press F5 to launch an Extension Development Host. On activation, the extension registers its MCP server and the agents in [`agent/`](agent/) with TrueForge.

## Agent definitions

- [`agent/cartograph-agent.json`](agent/cartograph-agent.json): agent mode (subagents, deferred tools, compaction, approval-gated `submit_changeset`)
- [`agent/cartograph-inline.json`](agent/cartograph-inline.json): inline edit (lean, scope-locked, approval-gated `propose_edit`)

## Starting point

Built from scratch. No upstream agent loop is used: the agent loop is TrueForge.

## License

MIT. See [LICENSE](LICENSE).
