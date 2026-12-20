import { Title } from '../parts/Title';
import { Review } from '../parts/Review';
import { Relay } from '../parts/Relay';
import CountUp from '../reactbits/CountUp';

const tasks = [
  { name: 'Inline edit', n: 2.4, unit: 'seconds to a proposal', text: 'Select a function and describe the change. The edit stays inside your selection.', cmd: 'FLASK_DEBUG=off python check.py', out: 'False' },
  { name: 'Agent mode', n: 3, unit: 'files found and edited', text: 'One request adds a command, its test and its documentation. The request names no files.', cmd: 'pytest tests/test_cli.py -q', out: '56 passed, 3 skipped' },
  { name: 'Model failure', n: 5.2, unit: 'seconds, including the switch', text: 'The main model gets an invalid key. Cartograph retries, then moves to the next model.', cmd: 'git status', out: 'nothing to commit, working tree clean' },
];

export function Results() {
  return <>
    <section className="wrap">
      <Title text="Results on Flask 3.1.3" />
      <p className="lede">The three Forge-a-thon tasks, run on 20 December 2026 with Gemini models on the free tier.</p>
      <div className="tasks">
        {tasks.map(t => <article key={t.name}>
          <div><h2>{t.name}</h2><p>{t.text}</p></div>
          <p className="big"><CountUp to={t.n} duration={1.2} mode="roll" /><span>{t.unit}</span></p>
          <pre tabIndex={0} aria-label={`Check for ${t.name}`}><code><i>$</i> {t.cmd}{'\n'}<b>{t.out}</b></code></pre>
        </article>)}
      </div>
    </section>
    <Review />
    <Relay />
  </>;
}
