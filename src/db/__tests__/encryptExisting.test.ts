import * as mockFs from 'node:fs';
import os from 'node:os';
import * as mockPath from 'node:path';
import { DatabaseSync as MockDatabase } from 'node:sqlite';
import { DATABASE_NAME, encryptDatabase, finishEncryption, needsEncryption } from '@/db/encryptExisting';
import journal from '@/db/migrations/meta/_journal.json';

// Real files and real SQLite. Only the cipher is simulated: a converted file is remembered by inode,
// hides its header and refuses to be read without its key.
const mockDir = mockFs.mkdtempSync(mockPath.join(os.tmpdir(), 'encrypt-'));
const mockKeys = new Map<number, string>();
const mockState = { step: 0, failAt: 0, dropRow: false, cipher: true };
const mockStep = () => {
  mockState.step += 1;
  if (mockState.step === mockState.failAt) throw new Error('app stopped');
};

jest.mock('expo-file-system', () => ({
  File: class {
    target: string;
    constructor(directory: string, name: string) {
      this.target = mockPath.join(directory.replace('file://', ''), name);
    }
    get exists() { return mockFs.existsSync(this.target); }
    delete() { mockStep(); mockFs.unlinkSync(this.target); }
    rename(name: string) { mockStep(); mockFs.renameSync(this.target, mockPath.join(mockDir, name)); }
    open() {
      return {
        readBytes: (n: number) => (mockKeys.has(mockFs.statSync(this.target).ino) ? new Uint8Array(n).fill(7) : new Uint8Array(mockFs.readFileSync(this.target).subarray(0, n))),
        close: () => undefined,
      };
    }
  },
}));

jest.mock('expo-sqlite', () => ({
  get defaultDatabaseDirectory() { return mockDir; },
  openDatabaseSync: (name: string) => {
    const target = mockPath.join(mockDir, name);
    // The real sqlcipher_export also copies with foreign keys off.
    const database = new MockDatabase(target, { enableForeignKeyConstraints: false });
    let key: string | null = null;
    let attached: { path: string; key: string } | null = null;
    const read = (sql: string) => {
      if (sql === 'PRAGMA cipher_version') return mockState.cipher ? [{ cipher_version: '4' }] : [];
      if (sql === 'PRAGMA cipher_integrity_check') return [];
      const needed = mockKeys.get(mockFs.statSync(target).ino);
      if (needed && needed !== key) throw new Error('file is not a database');
      if (sql.includes('sqlcipher_export')) {
        mockStep();
        const objects = database.prepare("SELECT type, name, sql FROM main.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type = 'index'").all();
        for (const { type, name: item, sql: ddl } of objects as { type: string; name: string; sql: string }[]) {
          database.exec(ddl.replace(/^CREATE (TABLE|UNIQUE INDEX|INDEX)\s+/, 'CREATE $1 encrypted.'));
          if (type === 'table') database.exec(`INSERT INTO encrypted."${item}" SELECT * FROM main."${item}"`);
        }
        if (mockState.dropRow) database.exec('DELETE FROM encrypted.users');
        return [{}];
      }
      return database.prepare(sql).all();
    };
    return {
      getAllSync: read,
      getFirstSync: (sql: string) => read(sql)[0] ?? null,
      execSync: (sql: string) => {
        const pragma = sql.match(/^PRAGMA key = '(.*)';$/);
        if (pragma) { key = pragma[1]; return; }
        mockStep();
        const attach = sql.match(/^ATTACH DATABASE '(.*)' AS encrypted KEY '(.*)';$/);
        if (attach) attached = { path: attach[1], key: attach[2] };
        database.exec(attach ? `ATTACH DATABASE '${attach[1]}' AS encrypted` : sql);
        if (sql.includes('DETACH') && attached) mockKeys.set(mockFs.statSync(attached.path).ino, attached.key);
      },
      closeSync: () => database.close(),
    };
  },
}));

const KEY = 'k'.repeat(64);
const main = mockPath.join(mockDir, DATABASE_NAME);
const files = () => mockFs.readdirSync(mockDir).sort();
const readBack = () => {
  const database = new MockDatabase(main);
  const rows = database.prepare('SELECT email FROM users ORDER BY id').all().map((row) => row.email);
  const version = database.prepare('PRAGMA user_version').get()?.user_version;
  const indexes = database.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").get()?.n;
  database.close();
  return { rows, version, indexes };
};
const launch = () => {
  if (needsEncryption()) encryptDatabase(KEY);
  finishEncryption();
};

let before: ReturnType<typeof readBack>;
beforeEach(() => {
  for (const name of files()) mockFs.unlinkSync(mockPath.join(mockDir, name));
  mockKeys.clear();
  Object.assign(mockState, { step: 0, failAt: 0, dropRow: false, cipher: true });
  const database = new MockDatabase(main);
  database.exec('PRAGMA journal_mode = WAL');
  for (const { tag } of journal.entries) database.exec(mockFs.readFileSync(mockPath.join(__dirname, '../migrations', `${tag}.sql`), 'utf8'));
  database.exec("INSERT INTO users (google_id,email) VALUES ('a','a@example.invalid'),('b','b@example.invalid'); PRAGMA user_version = 5;");
  database.close();
  before = readBack();
});
afterAll(() => mockFs.rmSync(mockDir, { recursive: true }));

it('converts everything, then removes the unencrypted original', () => {
  expect(needsEncryption()).toBe(true);
  encryptDatabase(KEY);
  expect(files()).toContain('cardcopilot-unencrypted.db');
  finishEncryption();
  expect(files()).toEqual([DATABASE_NAME]);
  expect(mockKeys.get(mockFs.statSync(main).ino)).toBe(KEY);
  expect(readBack()).toEqual(before);
  expect(before).toMatchObject({ rows: ['a@example.invalid', 'b@example.invalid'], version: 5 });
  expect(needsEncryption()).toBe(false);
});

it('loses nothing when the app stops at any step', () => {
  launch();
  const steps = mockState.step;
  expect(steps).toBeGreaterThan(5);
  for (let failAt = 1; failAt <= steps; failAt += 1) {
    for (const name of files()) mockFs.unlinkSync(mockPath.join(mockDir, name));
    mockKeys.clear();
    const database = new MockDatabase(main);
    for (const { tag } of journal.entries) database.exec(mockFs.readFileSync(mockPath.join(__dirname, '../migrations', `${tag}.sql`), 'utf8'));
    database.exec("INSERT INTO users (google_id,email) VALUES ('a','a@example.invalid'),('b','b@example.invalid'); PRAGMA user_version = 5;");
    database.close();
    Object.assign(mockState, { step: 0, failAt });
    try { launch(); } catch { /* the app stopped here */ }
    mockState.failAt = 0;
    launch();
    expect({ failAt, ...readBack() }).toEqual({ failAt, ...before });
    expect(mockKeys.get(mockFs.statSync(main).ino)).toBe(KEY);
    expect(files()).toEqual([DATABASE_NAME]);
  }
});

it.each([
  ['the copy is missing rows', { dropRow: true }],
  ['the build has no encryption', { cipher: false }],
])('leaves the original alone when %s', (_name, state) => {
  Object.assign(mockState, state);
  expect(() => encryptDatabase(KEY)).toThrow();
  expect(readBack()).toEqual(before);
  expect(needsEncryption()).toBe(true);
});

it('does nothing on a new install', () => {
  mockFs.unlinkSync(main);
  expect(needsEncryption()).toBe(false);
});

it('builds both native projects with the encryption app.json asks for', () => {
  const root = mockPath.join(__dirname, '../../..');
  const plugins = JSON.parse(mockFs.readFileSync(mockPath.join(root, 'app.json'), 'utf8')).expo.plugins as unknown[];
  const sqlite = plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-sqlite') as [string, { useSQLCipher: boolean }];
  expect(sqlite[1].useSQLCipher).toBe(true);
  expect(mockFs.readFileSync(mockPath.join(root, 'android/gradle.properties'), 'utf8')).toMatch(/^expo\.sqlite\.useSQLCipher=true$/m);
  expect(JSON.parse(mockFs.readFileSync(mockPath.join(root, 'ios/Podfile.properties.json'), 'utf8'))['expo.sqlite.useSQLCipher']).toBe('true');
});
