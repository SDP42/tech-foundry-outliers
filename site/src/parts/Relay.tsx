import { useRef, useState } from 'react';
import { reducedMotion } from '../router';

const D = { main: 'M60 130 H230 C330 130 340 50 440 50 H560 C660 50 670 130 770 130 H940', backup: 'M60 130 H230 C330 130 340 210 440 210 H560 C660 210 670 130 770 130 H940' };
type Track = keyof typeof D;

/** A request is a train. A failed model throws the switch and the train takes the other track. */
export function Relay() {
  const rails = useRef<HTMLDivElement>(null), train = useRef<HTMLSpanElement>(null);
  const paths = { main: useRef<SVGPathElement>(null), backup: useRef<SVGPathElement>(null) };
  const [broken, setBroken] = useState(false), [busy, setBusy] = useState(false);
  const [log, setLog] = useState('Ready. The times shown come from our real test runs.');
  const [marks, setMarks] = useState<{ main?: string; backup?: string; end?: string; live?: Track }>({});

  const ride = (track: Track, from: number, to: number, ms: number) => {
    const path = paths[track].current!, total = path.getTotalLength();
    const put = (p: number) => {
      if (!rails.current || !train.current) return false;
      const sx = rails.current.clientWidth / 1000, sy = rails.current.clientHeight / 260;
      const at = Math.min(total - 1, total * p), a = path.getPointAtLength(at), b = path.getPointAtLength(at + 1);
      const turn = Math.atan2((b.y - a.y) * sy, (b.x - a.x) * sx) * 180 / Math.PI + (to < from ? 180 : 0);
      train.current.style.transform = `translate(${a.x * sx}px, ${a.y * sy}px) rotate(${turn}deg)`;
      train.current.style.opacity = '1';
      return true;
    };
    if (reducedMotion()) { put(to); return Promise.resolve(); }
    return new Promise<void>(done => {
      const t0 = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, now - t0) / ms);
        put(from + (to - from) * t * t * (3 - 2 * t)) && t < 1 ? requestAnimationFrame(step) : done();
      };
      requestAnimationFrame(step);
    });
  };
  const toggle = () => {
    setBroken(!broken); setMarks({}); if (train.current) train.current.style.opacity = '0';
    setLog(broken ? 'The main model is working again.' : 'The main model now has a bad key. Send the request to see what happens.');
  };
  const send = async () => {
    setBusy(true); setMarks({}); setLog('Asking the main model…');
    await ride('main', 0, .5, 900);
    if (broken) {
      setMarks({ main: 'bad' }); setLog('API key not valid. Cartograph tries once more, then switches.');
      if (!reducedMotion()) await new Promise(r => setTimeout(r, 900));
      await ride('main', .5, .19, 700);
      await ride('backup', .19, .5, 700);
      setMarks({ main: 'bad', backup: 'good' });
      await ride('backup', .5, 1, 800);
      setMarks({ main: 'bad', backup: 'good', end: 'good', live: 'backup' });
      setLog('The backup model finished the job. In our test the edit was ready in 3.5 seconds, and no files had changed.');
    } else {
      setMarks({ main: 'good' });
      await ride('main', .5, 1, 800);
      setMarks({ main: 'good', end: 'good', live: 'main' });
      setLog('The main model answered. In our test the edit was ready in 2.4 seconds.');
    }
    setBusy(false);
  };
  return <section className="wrap" id="relay">
    <div className="relay-top">
      <div>
        <h2>Break the model. The work goes on.</h2>
        <p>Give the main model a bad key and send the request again. The line switches to the backup by itself.</p>
      </div>
      <div className="controls">
        <button className="switch" type="button" role="switch" aria-checked={broken} disabled={busy} onClick={toggle}><i aria-hidden="true" />Bad key on the main model</button>
        <button className="btn" type="button" disabled={busy} onClick={send}>Send request</button>
      </div>
    </div>
    <div className="rails" ref={rails}>
      <svg viewBox="0 0 1000 260" preserveAspectRatio="none" aria-hidden="true">
        {(['main', 'backup'] as Track[]).sort((a, b) => +(marks.live === a) - +(marks.live === b)).map(t => <path key={t} ref={paths[t]} className={`rail ${marks.live === t ? 'live' : ''}`} d={D[t]} />)}
      </svg>
      <span className="stop" style={{ left: '6%', top: '50%' }}><i />Request</span>
      <span className={`stop ${marks.main ?? ''}`} style={{ left: '50%', top: '19.2%' }}><i />Main model</span>
      <span className={`stop ${marks.backup ?? ''}`} style={{ left: '50%', top: '80.8%' }}><i />Backup model</span>
      <span className={`stop ${marks.end ?? ''}`} style={{ left: '94%', top: '50%' }}><i />Review</span>
      <span className="train" ref={train} aria-hidden="true" />
    </div>
    <p className="log" role="status">{log}</p>
  </section>;
}
