import fs from 'node:fs';
import path from 'node:path';
import { transformSync } from '@babel/core';

const root = path.join(__dirname, '../../..');
const run = (code: string) =>
  transformSync(code, { configFile: false, babelrc: false, plugins: [path.join(root, 'scripts/babel/direct-imports.js')] })!.code!;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('direct imports', () => {
  it('loads one file per name and keeps renames', () => {
    expect(run("import { Star, X as Close } from 'phosphor-react-native';")).toBe(
      'import { Star } from "phosphor-react-native/src/icons/Star";\nimport { X as Close } from "phosphor-react-native/src/icons/X";'
    );
    expect(run("import { addDays } from 'date-fns';")).toBe('import { addDays } from "date-fns/addDays";');
  });

  it('leaves other packages and namespace imports alone', () => {
    for (const code of ['import { View } from "react-native";', 'import * as Icons from "phosphor-react-native";']) {
      expect(run(code)).toBe(code);
    }
  });

  it('finds a file for every name the app imports', () => {
    const missing: string[] = [];
    for (const file of [...sourceFiles(path.join(root, 'src')), ...sourceFiles(path.join(root, 'app'))]) {
      const text = fs.readFileSync(file, 'utf8');
      for (const [, names, source] of text.matchAll(/import\s*\{([^}]*)\}\s*from '(phosphor-react-native|date-fns)'/g)) {
        for (const name of names.split(',').map((part) => part.trim().split(' as ')[0]).filter(Boolean)) {
          const target = source === 'date-fns' ? `date-fns/${name}.js` : `phosphor-react-native/src/icons/${name}.tsx`;
          if (!fs.existsSync(path.join(root, 'node_modules', target))) missing.push(`${name} in ${file}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
