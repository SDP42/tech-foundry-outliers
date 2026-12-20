import { useRef, useState, type CSSProperties } from 'react';

const hunks = [
  { file: 'src/flask/cli.py', code: `+ @click.command("config", short_help="Show the app's configuration.")\n+ @with_appcontext\n+ def config_command() -> None:` },
  { file: 'tests/test_cli.py', code: `+ data = json.loads(result.output)\n+ assert data["SECRET_KEY"] == "***"\n+ assert data["NON_SENSITIVE"] == "hello"` },
  { file: 'docs/cli.rst', code: `+ Show Configuration\n+ ------------------\n+ To print the loaded application's configuration as JSON…` },
];

/** Accept or reject sheets of a real change. Applying stacks the kept sheets into one. */
export function Review() {
  const [kept, setKept] = useState([true, true, true]);
  const [applied, setApplied] = useState(false), [undone, setUndone] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const n = kept.filter(Boolean).length, parts = `${n} of ${kept.length} parts`;
  const status = applied ? `Applied ${parts} in one step.` : undone ? 'Undone. The files are back to how they were.' : n ? `${parts} will be applied.` : 'You rejected everything, so nothing will change.';
  const stack = (i: number): CSSProperties | undefined => {
    const el = box.current?.children; if (!applied || !el) return;
    const place = kept.slice(0, i).filter(Boolean).length;
    return { '--stack': `${(el[0] as HTMLElement).offsetTop - (el[i] as HTMLElement).offsetTop + place * 18}px`, zIndex: place + 1 } as CSSProperties;
  };
  return <section className="band" id="review"><div className="wrap two">
    <div>
      <h2>You decide what lands</h2>
      <p>Try it: accept or reject each part of this change, then apply it. These lines come from a real Cartograph run.</p>
      <p className="status" role="status">{status}</p>
      <div className="cta">
        <button className="btn" type="button" disabled={applied || !n} onClick={() => { setApplied(true); setUndone(false); }}>Apply</button>
        <button className="btn plain" type="button" disabled={!applied} onClick={() => { setApplied(false); setUndone(true); }}>Undo</button>
      </div>
    </div>
    <div className={`hunks ${applied ? 'applied' : ''}`} ref={box}>
      {hunks.map((h, i) => <article key={h.file} className={`hunk ${kept[i] ? '' : 'off'}`} style={stack(i)}>
        <header><span className="mono">{h.file}</span>
          <button type="button" aria-pressed={kept[i]} aria-label={`Accept the change to ${h.file}`} disabled={applied}
            onClick={() => { setUndone(false); setKept(kept.map((k, j) => j === i ? !k : k)); }}>{kept[i] ? 'Accepted' : 'Rejected'}</button></header>
        <pre tabIndex={0} aria-label={`Change to ${h.file}`}><code>{h.code}</code></pre>
      </article>)}
    </div>
  </div></section>;
}
