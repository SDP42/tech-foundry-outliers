import * as esbuild from 'esbuild';

const watch = process.argv.includes('--watch');
const ctx = await esbuild.context({
  entryPoints: { extension: 'src/extension.ts', smoke: 'src/dev/smoke.ts', 'atlas-cli': 'src/dev/atlas-cli.ts', 'inline-smoke': 'src/dev/inline-smoke.ts', 'agent-smoke': 'src/dev/agent-smoke.ts' },
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outdir: 'dist',
  external: ['vscode'],
  sourcemap: true,
  logLevel: 'info',
});
if (watch) await ctx.watch();
else { await ctx.rebuild(); await ctx.dispose(); }
