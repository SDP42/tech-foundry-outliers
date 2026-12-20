import { useEffect, useRef, type ReactNode } from 'react';

/** The pinned 3D map with text scenes scrolling over it. */
export function Journey({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stop: (() => void) | undefined, gone = false;
    import('../three/map.js').then(m => { if (!gone && root.current) stop = m.mountMap(root.current); });
    return () => { gone = true; stop?.(); };
  }, []);
  return <div className="journey" ref={root}>
    <div className="stage">
      <canvas aria-hidden="true" />
      <div className="flags" aria-hidden="true">
        <div className="flag"><b>src/flask/cli.py</b><span>defines the commands</span></div>
        <div className="flag"><b>tests/test_cli.py</b><span>changes with cli.py</span></div>
        <div className="flag"><b>docs/cli.rst</b><span>documents cli.py</span></div>
      </div>
    </div>
    <div className="scenes">{children}</div>
  </div>;
}
export const Panel = ({ children }: { children: ReactNode }) => <section className="scene"><div>{children}</div></section>;
