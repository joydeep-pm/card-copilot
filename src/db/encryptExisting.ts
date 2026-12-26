import { File } from 'expo-file-system';
import { defaultDatabaseDirectory, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * Builds before 25 December 2026 shipped without SQLCipher, so their database is a plain SQLite file.
 * This converts it once. The original is kept until the encrypted copy has been checked and opened,
 * and every step can be interrupted: the next launch carries on or starts again.
 *
 * 1. Export into TEMP and check it.   2. Rename the original to ORIGINAL.
 * 3. Rename TEMP to DATABASE.         4. After a successful open, delete ORIGINAL.
 */
export const DATABASE_NAME = 'cardcopilot.db';
const TEMP = 'cardcopilot-encrypting.db';
const ORIGINAL = 'cardcopilot-unencrypted.db';
const PLAIN_HEADER = 'SQLite format 3\u0000';

const file = (name: string) => new File(`file://${defaultDatabaseDirectory}`, name);
const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

function remove(name: string) {
  for (const part of [name, `${name}-wal`, `${name}-shm`, `${name}-journal`]) {
    const target = file(part);
    if (target.exists) target.delete();
  }
}

function isPlainDatabase(name: string): boolean {
  const target = file(name);
  if (!target.exists) return false;
  const handle = target.open();
  try {
    return String.fromCharCode(...handle.readBytes(PLAIN_HEADER.length)) === PLAIN_HEADER;
  } finally {
    handle.close();
  }
}

function countRows(database: SQLiteDatabase): Record<string, number> {
  const tables = database.getAllSync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );
  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      database.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM "${name.replace(/"/g, '""')}"`)!.n,
    ])
  );
}

function withDatabase<T>(name: string, work: (database: SQLiteDatabase) => T): T {
  const database = openDatabaseSync(name, { useNewConnection: true });
  try {
    return work(database);
  } finally {
    database.closeSync();
  }
}

/** Repairs an interrupted conversion, then says whether the database still needs converting. */
export function needsEncryption(): boolean {
  // Stopped between the two renames: put the original back and convert again.
  if (file(ORIGINAL).exists && !file(DATABASE_NAME).exists) file(ORIGINAL).rename(DATABASE_NAME);
  return isPlainDatabase(DATABASE_NAME);
}

export function encryptDatabase(key: string): void {
  if (file(ORIGINAL).exists) throw new Error('An earlier original is still present');
  remove(TEMP);

  const expected = withDatabase(DATABASE_NAME, (database) => {
    if (!database.getFirstSync<{ cipher_version: string }>('PRAGMA cipher_version')?.cipher_version) {
      throw new Error('This build has no encryption');
    }
    // Fold recent writes into the main file so that renaming it moves everything.
    database.execSync('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
    const rows = countRows(database);
    const version = database.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
    database.execSync(`ATTACH DATABASE ${quote(`${defaultDatabaseDirectory}/${TEMP}`)} AS encrypted KEY ${quote(key)};`);
    database.getFirstSync("SELECT sqlcipher_export('encrypted')");
    database.execSync(`PRAGMA encrypted.user_version = ${Number(version)}; DETACH DATABASE encrypted;`);
    return rows;
  });

  if (isPlainDatabase(TEMP)) throw new Error('The copy is not encrypted');
  withDatabase(TEMP, (database) => {
    database.execSync(`PRAGMA key = ${quote(key)};`);
    const damaged = database.getAllSync('PRAGMA cipher_integrity_check').length > 0;
    const healthy = database.getFirstSync<{ integrity_check: string }>('PRAGMA integrity_check')?.integrity_check === 'ok';
    if (damaged || !healthy || JSON.stringify(countRows(database)) !== JSON.stringify(expected)) {
      throw new Error('The encrypted copy does not match');
    }
  });

  file(DATABASE_NAME).rename(ORIGINAL);
  // A leftover write-ahead log would belong to the old file.
  for (const suffix of ['-wal', '-shm', '-journal']) remove(`${DATABASE_NAME}${suffix}`);
  file(TEMP).rename(DATABASE_NAME);
}

/** Call only after the encrypted database has opened with its key. */
export function finishEncryption(): void {
  remove(ORIGINAL);
  remove(TEMP);
}
