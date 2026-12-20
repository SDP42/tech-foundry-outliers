import { useState, type CSSProperties } from 'react';
import { Title } from '../parts/Title';
import { Copy } from '../parts/Copy';
import { REPO } from '../router';
import Stepper, { Step } from '../reactbits/Stepper';

const names = ['Get the code', 'Start TrueForge', 'Add a model', 'Get Flask', 'Open it'];

/** A paper map with one panel per step. Each finished step folds the next panel open. */
function FoldMap({ step }: { step: number }) {
  const panel = (i: number): React.ReactNode => i < names.length &&
    <div className={`fold ${i < step ? 'open' : ''}`} style={{ '--i': i } as CSSProperties}>
      <div className="face"><svg viewBox={`${i * 100} 0 100 260`} preserveAspectRatio="none">
        {[0, 1, 2, 3, 4, 5].map(k => <ellipse key={k} cx="130" cy="80" rx={28 + k * 24} ry={18 + k * 19} />)}
        {[0, 1, 2, 3, 4, 5].map(k => <ellipse key={k} cx="390" cy="190" rx={22 + k * 25} ry={14 + k * 20} />)}
        <path d="M-20 200 C60 230 90 120 150 130 S260 220 310 150 S420 60 450 70" />
      </svg><span>{names[i]}</span></div>
      {panel(i + 1)}
    </div>;
  return <div className="foldmap" aria-hidden="true">{panel(0)}</div>;
}

export function Setup() {
  const [step, setStep] = useState(1);
  return <section className="wrap setup">
    <div>
      <Title text="Set up in five steps" />
      <p className="lede">You need Node 22.14 or newer, VS Code, git and Python 3. Each step unfolds the next part of the map.</p>
    </div>
    <FoldMap step={step} />
    <Stepper indicator="bars" onStepChange={setStep} width="100%" radius={12} accentColor="#ff8a4c" theme="dark" completeButtonText="Finish" frame={false}
      completedContent={<div className="step"><h2>You're ready</h2><p>Select some code and press <kbd>⌘⇧I</kbd> (<kbd>Ctrl+Shift+I</kbd> on Windows and Linux), or open the Cartograph panel and describe a change.</p></div>}>
      <Step title={names[0]}><div className="step"><h2>Get the code and build it</h2><Copy code="git clone https://github.com/SDP42/tech-foundry-outliers.git" /><Copy code="cd tech-foundry-outliers && npm install && npm run build" /></div></Step>
      <Step title={names[1]}><div className="step"><h2>Start TrueForge</h2><p>It runs the agent loop on your computer, at localhost:8790. Leave this terminal open.</p><Copy code="./scripts/start-trueforge.sh" /></div></Step>
      <Step title={names[2]}><div className="step"><h2>Add a model</h2><p>In a second terminal, copy the example settings. Then open the new file and put your key in it. A free Gemini key works, and so does a local Ollama model.</p><Copy code="mkdir -p ~/.cartograph && cp cartograph.config.example.json ~/.cartograph/config.json" /></div></Step>
      <Step title={names[3]}><div className="step"><h2>Get Flask to try it on</h2><Copy code="git clone https://github.com/pallets/flask.git ~/flask && git -C ~/flask checkout 3.1.3" /><Copy code="cd ~/flask && python3 -m venv .venv && .venv/bin/pip install -e . 'pytest<9'" /></div></Step>
      <Step title={names[4]}><div className="step"><h2>Open it in VS Code</h2><p>Run this from the tech-foundry-outliers folder.</p><Copy code={'code --extensionDevelopmentPath="$PWD/extension" ~/flask'} /><p>The <a href={`${REPO}#setup-from-a-clean-clone`}>README</a> explains every option.</p></div></Step>
    </Stepper>
  </section>;
}
