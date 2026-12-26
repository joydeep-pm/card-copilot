import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadRuntimeQaArtifactInputsFromDirectory } from '@/qa/runtimeQaSmokeLoader';

describe('qa/runtimeQaSmokeLoader', () => {
  it('loads runtime qa report and related artifact text files', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardcopilot-runtime-qa-'));

    fs.writeFileSync(
      path.join(outDir, 'report.json'),
      JSON.stringify(
        {
          appId: 'com.cardcopilot.app',
          deviceSerial: 'SERIAL',
          outDir,
          capturedAt: '2026-02-24T13:00:00Z',
          artifacts: ['01-home.png', '01-home-focus.txt', '01-home-ui.xml', 'logcat-errors.txt'],
        },
        null,
        2
      )
    );
    fs.writeFileSync(
      path.join(outDir, '01-home-focus.txt'),
      'mCurrentFocus=Window{123 u0 com.cardcopilot.app/com.cardcopilot.app.MainActivity}'
    );
    fs.writeFileSync(path.join(outDir, 'logcat-errors.txt'), 'E ReactNativeJS: Something happened');

    const loaded = loadRuntimeQaArtifactInputsFromDirectory(outDir);
    expect(loaded.report.appId).toBe('com.cardcopilot.app');
    expect(loaded.focusFiles?.['01-home-focus.txt']).toMatch(/mCurrentFocus/);
    expect(loaded.logcatErrorsText).toMatch(/ReactNativeJS/);
  });
});

