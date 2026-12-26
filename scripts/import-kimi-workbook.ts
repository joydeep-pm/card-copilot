import { spawnSync } from 'node:child_process';
import path from 'node:path';

const pythonScript = path.join(process.cwd(), 'scripts', 'import-kimi-workbook.py');

const result = spawnSync('python3', [pythonScript], {
  stdio: 'inherit',
  cwd: process.cwd(),
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
