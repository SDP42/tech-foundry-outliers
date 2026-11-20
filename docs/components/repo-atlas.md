# Repo Atlas

**Code:** `extension/src/atlas/` · **Tests:** `atlas.test.ts`, `bm25.test.ts`, `symbols.test.ts`, `cochange.test.ts`

The Atlas answers one question for the agent: *which code matters for this request?* It is built inside the editor, offline, with no embeddings service, so it works with any model.

## Build (on activation, ~0.3 s for Flask)

1. `git ls-files` lists the files (honours `.gitignore`); code and docs extensions are indexed.
2. Each file is split into **chunks**: Python functions/classes/methods (decorators included, methods get `Class.method` qualnames), module-level code, rst/md sections, and a light outline for other languages.
3. **BM25** is built over chunk tokens. Tokens come from an identifier-aware tokenizer (`get_debug_flag` → `get_debug_flag`, `debug`, `flag`) with a small stemmer.
4. **Git co-change** is mined from up to 4,000 commits with renames followed, so history survives moves like Flask's `flask/` → `src/flask/`. Commits touching more than 20 files are ignored.

## Query: `pack(query, budget, mentions)`

Five ranked lists are fused with Reciprocal Rank Fusion (k = 60):

| Signal | Weight | Reason chip |
| --- | --- | --- |
| `@file` / `@symbol` mentions | 4 | `@mention` |
| BM25 best chunk per file | 1 | `bm25: …terms` |
| Symbol-name overlap | 1 | `symbol match` |
| Anchors (top 2 source files) | 1.5 | `anchor` |
| Co-change partners of anchors (confidence ≥ 0.08) | 1.2 | `co-change 0.29 with cli.py` |
| Test / doc pairing of anchors | 1.2 | `tests cli.py`, `documents cli.py` |

The fused ranking is packed down a **granularity ladder** until the budget is spent: up to 4 files with full matching symbol bodies, up to 8 with signatures + docstrings, the rest as path stubs (max 40). The three best files not packed are reported as near misses.

## Keeping it fresh

Saves in the editor, staged overlay edits, and on-disk changes (a file-system watcher catches `git checkout` and other tools) re-chunk only the changed file.

## Measured on Flask 3.1.3

173 files, 2,173 chunks, 4,000 commits in ~0.3 s; a pack in ~10 ms. For the Task B request the top three are `tests/test_cli.py`, `src/flask/cli.py`, `docs/cli.rst`.
