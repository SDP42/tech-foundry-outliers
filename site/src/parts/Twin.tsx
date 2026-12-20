import { useEffect, useRef, useState } from 'react';
import raw from '../twin.json';

interface TwinData {
  stats: { files: number; chunks: number; commits: number };
  files: { p: string; s: number; c: number; w: [number, number][] }[];
  requests: { title: string; used: number; budget: number; picks: { f: number; t: number; why: string[] }[] }[];
}
const data = raw as unknown as TwinData;
const groups = [['Framework code', '#ff8a4c'], ['Tests', '#6fcf97'], ['Docs', '#62b6d9'], ['Examples', '#e6cf9a']];

/** The index's own labels, in plain words. */
const plain = (why: string) => {
  const m = why.match(/^bm25: (.*)/); if (m) return `mentions ${m[1]}`;
  if (why === 'symbol match') return 'defines a matching name';
  const c = why.match(/^co-change ([\d.]+) with (.*)/); if (c) return `${Math.round(+c[1] * 100)}% of the time changes with ${c[2]}`;
  return why.replace(/^tests /, 'is the test for ').replace(/^documents /, 'is the documentation for ');
};

export function Twin() {
  const canvas = useRef<HTMLCanvasElement>(null), labels = useRef<HTMLDivElement>(null);
  const api = useRef<{ set(p: number, r: number): void; turn(n: number): void; zoom(n: number): void; stop(): void } | undefined>(undefined);
  const [view, setView] = useState({ file: -1, request: 0 }), now = useRef(view), [find, setFind] = useState('');
  useEffect(() => {
    let gone = false;
    import('../three/twin.js').then(m => {
      if (gone || !canvas.current || !labels.current) return;
      api.current = m.mountTwin(canvas.current, labels.current, data, { onPick: (i: number) => setView(v => ({ ...v, file: i })), onHover: undefined });
      api.current?.set(now.current.file, now.current.request);
    });
    return () => { gone = true; api.current?.stop(); };
  }, []);
  useEffect(() => { now.current = view; api.current?.set(view.file, view.file >= 0 ? -1 : view.request); }, [view]);

  const file = data.files[view.file], req = data.requests[view.request];
  const search = (text: string) => { setFind(text); const i = data.files.findIndex(f => f.p === text); if (i >= 0) setView(v => ({ ...v, file: i })); };
  return <section className="twin" id="twin">
    <div className="wrap twin-head">
      <div>
        <h2>A digital twin of Flask</h2>
        <p>Every tower is a real file. Tall ones change often, wide ones have more functions or sections. This is the map Cartograph searches before it edits anything.</p>
      </div>
      <dl><div><dt>files</dt><dd>{data.stats.files}</dd></div><div><dt>code and doc sections</dt><dd>{data.stats.chunks.toLocaleString('en')}</dd></div><div><dt>commits read</dt><dd>{data.stats.commits.toLocaleString('en')}</dd></div></dl>
    </div>
    <div className="twin-stage">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="twin-labels" ref={labels} aria-hidden="true">{groups.map(([n, c]) => <span key={n} style={{ color: c }}>{n}</span>)}<span className="tag" /></div>
      <div className="twin-side">
        <h3>Ask for a change</h3>
        <div className="asks">{data.requests.map((r, i) => <button key={r.title} type="button" aria-pressed={!file && i === view.request} onClick={() => { setFind(''); setView({ file: -1, request: i }); }}>{r.title}</button>)}</div>
        <label className="find">Or find a file<input list="flask-files" value={find} onChange={e => search(e.target.value)} placeholder="src/flask/app.py" spellCheck={false} /></label>
        <datalist id="flask-files">{data.files.map(f => <option key={f.p} value={f.p} />)}</datalist>
      </div>
      <div className="twin-info" aria-live="polite">
        {file ? <>
          <h3 className="mono">{file.p}</h3>
          <p>Changed in {file.c.toLocaleString('en')} {file.c === 1 ? 'commit' : 'commits'}. It has {file.s} {file.s === 1 ? 'section' : 'sections'} in the index.</p>
          {file.w.length > 0 ? <><h4>Usually changes with</h4><ul>{file.w.map(([j, pct]) => <li key={j}><button type="button" onClick={() => setView(v => ({ ...v, file: j }))}>{data.files[j].p}</button><i>{pct}%</i></li>)}</ul></> : <p>It has no regular partners in the history.</p>}
          <button className="btn plain small" type="button" onClick={() => { setFind(''); setView(v => ({ ...v, file: -1 })); }}>Back to the request</button>
        </> : <>
          <h3>Cartograph picks {req.picks.length} files</h3>
          <p>{req.used.toLocaleString('en')} of {req.budget.toLocaleString('en')} tokens used.</p>
          <ul>{req.picks.map(p => <li key={p.f}><button type="button" onClick={() => setView(v => ({ ...v, file: p.f }))}>{data.files[p.f].p}</button><i>{p.t.toLocaleString('en')}</i><small>{p.why.map(plain).join('; ')}</small></li>)}</ul>
        </>}
      </div>
      <div className="twin-tools">
        <button type="button" aria-label="Turn left" onClick={() => api.current?.turn(-.5)}>↺</button><button type="button" aria-label="Turn right" onClick={() => api.current?.turn(.5)}>↻</button>
        <button type="button" aria-label="Zoom in" onClick={() => api.current?.zoom(.8)}>+</button><button type="button" aria-label="Zoom out" onClick={() => api.current?.zoom(1.25)}>−</button>
      </div>
    </div>
  </section>;
}
