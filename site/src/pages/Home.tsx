import { Journey, Panel } from '../parts/Scene';
import { Twin } from '../parts/Twin';
import CardSwap, { Card } from '../reactbits/CardSwap';
import FlowingMenu from '../reactbits/FlowingMenu';

const problems = [
  ['It misses files', 'You ask for a new command. The code changes, but the test and the docs are forgotten.', 'Cartograph reads the git history. It knows that cli.py, its test and its docs change together, so it finds all three.'],
  ['You cannot see what it read', 'The answer looks confident, and you have no idea which files it is based on.', 'The Context Ledger lists every file it used, the reason, the cost in tokens, and what it left out.'],
  ['It writes first and asks later', 'Half-finished edits land in your project, and you clean them up by hand.', 'Edits stay in memory. Tests run on a copy. Nothing is saved until you accept it.'],
  ['One bad model stops everything', 'A quota runs out or a key expires, and the work is lost.', 'The next model on your list takes over by itself and your files stay as they were.'],
];
const abilities = [
  ['Edit in place', 'Select code, press ⌘⇧I and say what you want. The change appears as a diff you accept or reject part by part.'],
  ['Build across files', 'Describe a feature in the side panel. The agent searches, plans, edits and tests until it has something to show you.'],
  ['Point at files', 'Type @ and a file name to make sure it gets read. Everything else is found for you.'],
  ['Test before review', 'Tests for the changed files run on a copy. If they fail, the agent has to fix them before you are asked to review.'],
  ['Stop at any time', 'Press Esc. The run ends and no half-applied edits are left behind.'],
  ['Undo in one step', 'A whole change across many files goes back with a single command.'],
];
const questions = [
  ['Where does my code go?', 'Cartograph and TrueForge run on your computer. The parts of your code picked for a request go to the model provider you chose. With a local Ollama model, they stay on your machine.'],
  ['What does it cost?', 'Cartograph is free and open source. We ran all our tests on free model tiers, so they cost nothing.'],
  ['Which models can I use?', 'Gemini, or any service that offers an OpenAI-compatible API, such as Groq or a local Ollama. You choose the order in one settings file.'],
  ['Does it only work with Python?', 'It can edit any text file. Python gets the most: functions and classes are indexed, and matching tests are found and run for you.'],
  ['Can the agent run any command?', 'No. Simple test and read commands run by themselves on the copy. Anything else waits for your approval.'],
];

export function Home() {
  return <>
    <Journey>
      <section className="scene hero"><div>
        <h1>The coding agent that shows its map.</h1>
        <p className="lede">Cartograph works inside VS Code. It finds the files a change needs, tells you why it picked each one, and writes nothing until you approve it.</p>
        <div className="cta"><a className="btn" href="#/setup">Get started</a><a className="btn plain" href="#/results">See the results</a></div>
        <p className="tip" hidden>Drag the map to turn it, or scroll to follow a change.</p>
      </div></section>
      <Panel><h2>Your repo is the terrain</h2><p>Each light stands for one of Flask's 173 files. The Repo Atlas maps all of them, plus 4,000 commits of history, in about 0.4 seconds.</p></Panel>
      <Panel><h2>It finds the three that matter</h2><p>You ask for a <code>flask config</code> command and name no files. Cartograph picks them from the code itself and from what people usually change together. Every choice comes with its reason.</p></Panel>
      <Panel><h2>The work happens on a copy</h2><p>The agent edits and tests a separate copy of your repo. If a test fails, it gets the output and has to fix the problem before you see anything.</p></Panel>
      <Panel><h2>It lands when you say so</h2><p>You accept or reject each part of the change. What you keep goes in as one step, and one undo takes it all back out.</p></Panel>
    </Journey>

    <section className="wrap">
      <h2>Where coding agents go wrong</h2>
      <div className="problems">{problems.map(([h, bad, good]) => <article key={h}><h3>{h}</h3><p>{bad}</p><p className="fix">{good}</p></article>)}</div>
    </section>

    <Twin />

    <section className="wrap two sticky">
      <div><h2>What you can do with it</h2><p>It is a normal VS Code extension, so you keep your editor, your theme and your shortcuts.</p></div>
      <dl className="abilities">{abilities.map(([h, p]) => <div key={h}><dt>{h}</dt><dd>{p}</dd></div>)}</dl>
    </section>

    <section className="wrap two proof">
      <div>
        <h2>Three tasks, run for real</h2>
        <p>We gave Cartograph the three Forge-a-thon tasks on Flask 3.1.3. It edited one function, built a whole command, and kept going when its main model failed.</p>
        <p>Drag a card to see the next one.</p>
        <div className="cta"><a className="btn" href="#/results">See the results</a></div>
      </div>
      <div className="deck">
        <CardSwap width={440} height={290} cardDistance={46} verticalDistance={50} delay={5000} pauseOnHover cardRadius={10} theme="dark">
          <Card customClass="sheet"><b>Inline edit</b><pre>{`+ in {"0", "false", "no", "off", "n"}`}</pre><p>Ready in 2.4 seconds</p></Card>
          <Card customClass="sheet"><b>Agent mode</b><pre>{`+ src/flask/cli.py\n+ tests/test_cli.py\n+ docs/cli.rst`}</pre><p>56 tests passed, 3 skipped</p></Card>
          <Card customClass="sheet"><b>Model failure</b><pre>{`  API key not valid\n  switched to the backup model\n+ edit ready for review`}</pre><p>Finished without any help</p></Card>
        </CardSwap>
      </div>
    </section>

    <section className="band"><div className="wrap two sticky">
      <h2>Questions people ask</h2>
      <div className="faq">{questions.map(([q, a]) => <details key={q} name="faq"><summary>{q}</summary><p>{a}</p></details>)}</div>
    </div></section>

    <section className="next" aria-label="More pages">
      <FlowingMenu align="left" showArrow textColor="var(--ink)" bgColor="transparent" marqueeBgColor="#ff8a4c" marqueeTextColor="#241004" borderColor="var(--line)" ariaLabel="More pages"
        items={[
          { text: 'How it works', link: '#/how', marquee: 'Four layers, eleven tools' },
          { text: 'Results', link: '#/results', marquee: 'Reject a part, break the model' },
          { text: 'Set up', link: '#/setup', marquee: 'Five steps to your first edit' },
        ]} />
    </section>
  </>;
}
