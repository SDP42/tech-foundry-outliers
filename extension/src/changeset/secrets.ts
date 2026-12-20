import * as path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * Files whose contents must not reach a model: Cartograph's own key file, and .env files that are not
 * committed (a tracked .env, like Flask's test fixture, is already public to anyone with the repo).
 */
export async function isSecretFile(root: string, rel: string): Promise<boolean> {
  const name = path.basename(rel).toLowerCase();
  if (name === 'cartograph.config.json') return true;
  if (!/^\.env(\..+)?$/.test(name) || /\.(example|sample|template)$/.test(name)) return false;
  return run('git', ['ls-files', '--error-unmatch', '--', rel], { cwd: root }).then(() => false, () => true);
}

const SECRET_VAR = /(^|_)(API_?KEY|ACCESS_KEY|PRIVATE_KEY|KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)(_ID)?$|^SSH_AUTH_SOCK$/i;

/** The editor's environment without credentials, for commands that execute agent-written code. */
export function withoutSecrets(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !SECRET_VAR.test(k)));
}
