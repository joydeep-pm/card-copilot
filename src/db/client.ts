import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { eq } from 'drizzle-orm';
import * as SecureStore from 'expo-secure-store';
import { getRandomValues } from 'expo-crypto';
import { DATABASE_NAME, encryptDatabase, finishEncryption, needsEncryption } from './encryptExisting';
import * as schema from './schema';
import { checkAndReseedIfNeeded } from './seed';
import migrations from './migrations/migrations';
import { isSupabaseConfigured } from '@/remote/supabase';
import { queueSupabaseReferenceSync } from '@/remote/sync';

const DB_ENCRYPTION_KEY_STORE_KEY = 'db_encryption_key_v1';

function saveKey(key: string) {
  SecureStore.setItem(DB_ENCRYPTION_KEY_STORE_KEY, key);
  if (SecureStore.getItem(DB_ENCRYPTION_KEY_STORE_KEY) !== key) throw new Error();
}

function openEncryptedDatabase() {
  let connection: SQLiteDatabase | undefined;
  try {
    const existing = SecureStore.getItem(DB_ENCRYPTION_KEY_STORE_KEY);
    if (existing !== null && existing.length < 32) throw new Error();

    const key = existing ?? Array.from(getRandomValues(new Uint8Array(32)),
      (byte) => byte.toString(16).padStart(2, '0')).join('');
    let keySaved = existing !== null;
    if (needsEncryption()) {
      // The key must be safe on disk before anything depends on it.
      if (!keySaved) saveKey(key);
      keySaved = true;
      encryptDatabase(key);
    }

    connection = openDatabaseSync(DATABASE_NAME);
    connection.execSync(`PRAGMA key = '${key.replace(/'/g, "''")}';`);
    if (!connection.getFirstSync<{ cipher_version: string }>('PRAGMA cipher_version')?.cipher_version) {
      throw new Error();
    }
    connection.execSync('PRAGMA cipher_memory_security = ON;');
    // Validate the key before saving it. A missing key must not replace one for an existing database.
    connection.getFirstSync('SELECT count(*) FROM sqlite_master');
    if (!keySaved) saveKey(key);
    connection.execSync('PRAGMA journal_mode = WAL');
    finishEncryption();
    return connection;
  } catch {
    // Native errors can include the full PRAGMA and key.
    connection?.closeSync();
    throw new Error('Unable to open the encrypted database.');
  }
}

function createDatabase() {
  return drizzle(openEncryptedDatabase(), { schema });
}

// Open during bootstrap so the root error boundary can handle a locked key store.
export let db: ReturnType<typeof createDatabase>;

let isInitialized = false;

export async function initializeDatabase() {
  if (isInitialized) {
    console.log('Database already initialized');
    return;
  }

  try {
    console.log('Initializing database...');
    db ??= createDatabase();
    
    // Run migrations
    await migrate(db, migrations);
    
    // Check if database is already set up
    const result = await db.select().from(schema.metadata).where(
      eq(schema.metadata.key, 'db_initialized')
    ).limit(1);
    
    if (result.length === 0) {
      // Mark database as initialized
      await db.insert(schema.metadata).values({
        key: 'db_initialized',
        value: new Date().toISOString(),
      });
      
      console.log('Database initialized successfully');
    } else {
      console.log('Database already set up');
    }

    // Seed bundled data (cards, merchants, categories)
    await checkAndReseedIfNeeded();

    // Mirror static/reference data to Supabase when configured.
    if (isSupabaseConfigured) {
      queueSupabaseReferenceSync();
    }

    isInitialized = true;
  } catch (error) {
    console.error('Failed to initialize database:', error);
    throw error;
  }
}
