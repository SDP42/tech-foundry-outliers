import { useEffect, useRef } from 'react';
import { REPO, usePath } from './router';
import { Home } from './pages/Home';
import { How } from './pages/How';
import { Results } from './pages/Results';
import { Setup } from './pages/Setup';

const pages: Record<string, { name: string; view: () => React.ReactNode }> = {
  '/': { name: 'The coding agent that shows its map', view: Home },
  '/how': { name: 'How it works', view: How },
  '/results': { name: 'Results', view: Results },
  '/setup': { name: 'Set up', view: Setup },
};

export function App() {
  const path = usePath();
  const page = pages[path] ?? pages['/'];
  const main = useRef<HTMLElement>(null), first = useRef(true);
  useEffect(() => {
    document.title = path === '/' ? 'Cartograph: the coding agent that shows its map' : `${page.name} · Cartograph`;
    // Keyboard and screen-reader users land on the new page, not on the link they left.
    if (!first.current) main.current?.focus({ preventScroll: true });
    first.current = false;
  }, [path]);
  const View = page.view;
  return <>
    <header className="nav">
      <div className="wrap">
        <a className="brand" href="#/">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15" /></svg>
          Cartograph
        </a>
        <nav aria-label="Main">
          {['/how', '/results', '/setup'].map(p => <a key={p} href={`#${p}`} aria-current={p === path ? 'page' : undefined}>{pages[p].name}</a>)}
          <a href={REPO}>GitHub</a>
        </nav>
      </div>
    </header>
    <main ref={main} tabIndex={-1} key={path}><View /></main>
    <footer className="wrap">
      <span>Built by Team Outliers for the TrueFoundry Forge-a-thon, Techfest 2026-27.</span>
      <span>MIT licence. The agent loop runs on <a href="https://github.com/truefoundry/trueforge">TrueForge</a>.</span>
    </footer>
  </>;
}
