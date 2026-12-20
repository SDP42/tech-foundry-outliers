import { useState } from 'react';

export function Copy({ code }: { code: string }) {
  const [done, setDone] = useState('Copy');
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setDone('Copied'); } catch { setDone('Select the text to copy'); }
    setTimeout(() => setDone('Copy'), 1600);
  };
  return <div className="copy"><code tabIndex={0}>{code}</code><button type="button" onClick={copy} aria-label={`${done}: ${code}`}>{done}</button></div>;
}
