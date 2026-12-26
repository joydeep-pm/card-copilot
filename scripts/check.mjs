// npm run check            type check, lint and tests at the same time
// npm run check -- --quick same, but only tests related to uncommitted changes
// Prints a short summary, keeps full logs on disk and returns a failing exit code if anything fails.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const quick = process.argv.includes('--quick');
const logs = path.resolve('node_modules/.cache/check');
mkdirSync(logs, { recursive: true });
const bin = (name) => path.resolve('node_modules/.bin', name);

const tasks = {
  types: [bin('tsc'), '--noEmit', '--incremental', '--tsBuildInfoFile', path.join(logs, 'tsc.tsbuildinfo')],
  lint: [bin('expo'), 'lint'],
  tests: [bin('jest'), ...(quick ? ['--onlyChanged'] : process.env.CI ? ['--runInBand'] : [])],
};

const run = async ([name, [command, ...args]]) => {
  const start = Date.now();
  const log = path.join(logs, `${name}.log`);
  const code = await new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0' } });
    const out = createWriteStream(log);
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    child.on('error', () => resolve(1));
    child.on('close', (status) => out.end(() => resolve(status ?? 1)));
  });
  return { name, code, seconds: ((Date.now() - start) / 1000).toFixed(1), log };
};

const runTask = async (task) => {
  const result = await run(task);
  // The lint cache does not notice files being added or removed, so confirm a failure without it.
  if (result.name === 'lint' && result.code !== 0) return run(['lint', [...task[1], '--', '--no-cache']]);
  return result;
};

const results = await Promise.all(Object.entries(tasks).map(runTask));
for (const { name, code, seconds, log } of results) {
  console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name.padEnd(6)} ${seconds}s  ${path.relative('.', log)}`);
  const lines = readFileSync(log, 'utf8').split('\n');
  const wanted = code === 0 ? /^(Tests:|✖ )/ : /^(Tests:|✖ )|error|●.*›|✕/;
  lines.filter((line) => wanted.test(line)).slice(0, 15).forEach((line) => console.log(`       ${line.trim().slice(0, 160)}`));
}
process.exitCode = results.some((r) => r.code !== 0) ? 1 : 0;
