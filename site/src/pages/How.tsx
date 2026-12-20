import { useEffect, useRef, useState } from 'react';
import { Title } from '../parts/Title';
import SpotlightCard from '../reactbits/SpotlightCard';

const layers = [
  { name: 'VS Code extension', text: 'Where you ask, read and approve. It shows the chosen files, the diffs and the Apply button. It never talks to a model itself.' },
  { name: 'Editor tools', text: 'Eleven tools the agent can call, such as search_code and propose_edit. They only answer on this computer, and need a new secret token at every launch.' },
  { name: 'TrueForge', text: 'Runs the agent loop. It sends your request to the model, calls the tools and stores every turn, so you can open the session later and check it.' },
  { name: 'Models', text: 'You list them in order. The first one does the work. If it fails or runs out of quota, the next takes over. A model on your own laptop can be in the list too.' },
];
const tools: [string, string][] = [
  ['context_pack', 'Picks the most useful code for a request'], ['search_code', 'Searches by words, pattern or symbol'], ['read_file', 'Reads part of a file'], ['find_symbol', 'Finds where a name is defined and used'],
  ['co_changed_files', 'Lists files that usually change together'], ['list_dir', 'Lists a folder'], ['declare_plan', 'Shows its steps as a checklist'], ['propose_edit', 'Edits the copy in memory'],
  ['create_file', 'Adds a file to the copy'], ['run_command', 'Runs tests on a separate copy'], ['submit_changeset', 'Asks you to review everything'],
];

export function How() {
  const [active, setActive] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<{ select(i: number): void; stop(): void } | undefined>(undefined), now = useRef(0);
  useEffect(() => {
    let gone = false;
    import('../three/layers.js').then(m => { if (!gone && canvas.current) { scene.current = m.mountLayers(canvas.current, setActive); scene.current?.select(now.current); } });
    return () => { gone = true; scene.current?.stop(); };
  }, []);
  useEffect(() => { now.current = active; scene.current?.select(active); }, [active]);

  return <>
    <section className="wrap layers">
      <div>
        <Title text="Four layers, one request" />
        <p className="lede">Pick a layer to pull it out of the stack.</p>
        <ul className="layer-list">
          {layers.map((l, i) => <li key={l.name} className={i === active ? 'on' : ''}>
            <button type="button" aria-expanded={i === active} aria-controls={`layer-${i}`} onClick={() => setActive(i)}>{l.name}</button>
            <div id={`layer-${i}`} inert={i !== active}><p>{l.text}</p></div>
          </li>)}
        </ul>
      </div>
      <canvas ref={canvas} aria-hidden="true" />
    </section>

    <section className="band"><div className="wrap">
      <h2>The agent's eleven tools</h2>
      <p>Everything it can do goes through one of these. Only the last one can lead to a change on disk, and it waits for you.</p>
      <ul className="tools">{tools.map(([n, t]) => <li key={n} className={n === 'submit_changeset' ? 'gate' : ''}><code>{n}</code><span>{t}</span></li>)}</ul>
    </div></section>

    <section className="wrap">
      <h2>What keeps your files safe</h2>
      <div className="safety">
        {[['Your files', 'Nothing is written until you apply it. Paths that lead outside your project, or into .git, are refused.'],
          ['Your terminal', 'Simple test and read commands run by themselves, on the copy. Anything else asks you first.'],
          ['Your keys', 'The agent cannot open your key file, and the commands it runs do not receive your secrets.']].map(([h, p]) =>
          <SpotlightCard key={h} className="safe" spotlightColor="rgba(255, 138, 76, 0.22)"><h3>{h}</h3><p>{p}</p></SpotlightCard>)}
      </div>
      <p className="note">One limit to know: the copy is not a sandbox. Tests the agent writes run with your permissions before you review them, so use Cartograph on projects you trust.</p>
    </section>
  </>;
}
