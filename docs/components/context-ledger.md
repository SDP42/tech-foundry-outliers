# Context Ledger

**Code:** `extension/media/panel.js` (`ledger` handler), `extension/src/mcp/tools.ts` (`onLedger`)

Every time the agent calls `context_pack`, the panel shows a Ledger card: the evidence for criterion B1 ("the agent shows which files it chose and why").

- **Header:** tokens used / budget, with a bar.
- **Query line:** the query, plus files searched, commits mined and milliseconds taken.
- **Rows** (top 5 visible, the rest behind "Show N more"): tier icon (■ full code, ◧ signatures, □ path stub), file path, token cost, reason chips. Co-change and pairing chips are highlighted, since they are the signals that find files nobody named.
- **Left out:** the near misses, struck through, so the user can see what was *not* sent.

The card is rendered from the same `ContextPack` object the model receives, so what the user sees is exactly what the model saw.
