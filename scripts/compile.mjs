import { existsSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));

function python(...args) {
  const interpreter = process.env.PYTHON ? ['--python', process.env.PYTHON] : [];
  const run = spawnSync('uv', ['run', '--locked', ...interpreter, 'python', '-B', ...args], {
    cwd: root,
    stdio: 'inherit',
  });
  if (run.error?.code === 'ENOENT') throw Error('Install uv first. See README.md.');
  if (run.error) throw run.error;
  if (run.status !== 0) throw Error('uv run failed: ' + args.join(' '));
}

export function compile() {
  python('scripts/compile.py');
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  compile();
  if (process.argv.includes('--test')) python('-m', 'unittest', 'discover', '-s', 'tests/design');
}
