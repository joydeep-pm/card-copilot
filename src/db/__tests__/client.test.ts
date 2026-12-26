const mockStore = { getItem: jest.fn(), setItem: jest.fn() };
const mockConnection = { execSync: jest.fn(), getFirstSync: jest.fn(), closeSync: jest.fn() };
const mockRandom = jest.fn();

jest.mock('expo-secure-store', () => mockStore);
jest.mock('expo-crypto', () => ({ getRandomValues: mockRandom }));
jest.mock('expo-sqlite', () => ({ openDatabaseSync: () => mockConnection }));
const mockEncrypt = { needsEncryption: jest.fn(), encryptDatabase: jest.fn(), finishEncryption: jest.fn() };
jest.mock('@/db/encryptExisting', () => ({ DATABASE_NAME: 'cardcopilot.db', ...mockEncrypt }));
jest.mock('@/db/migrations/migrations', () => ({}));
jest.mock('@/remote/supabase', () => ({}));
jest.mock('@/remote/sync', () => ({}));

jest.mock('drizzle-orm/expo-sqlite', () => ({
  drizzle: () => ({ select: () => ({ from: () => ({ where: () => ({ limit: () => [{}] }) }) }) }),
}));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: jest.fn() }));
jest.mock('@/db/seed', () => ({ checkAndReseedIfNeeded: jest.fn() }));

const open = () => jest.isolateModulesAsync(async () => {
  const client = require('@/db/client');
  expect(mockConnection.execSync).not.toHaveBeenCalled();
  await client.initializeDatabase();
  expect(require('@/db/client').db).toBeDefined();
});
const existing = 'a'.repeat(64);
beforeEach(() => {
  jest.resetAllMocks();
  mockConnection.getFirstSync.mockReturnValue({ cipher_version: '4' });
  mockStore.getItem.mockReturnValue(existing);
  mockRandom.mockImplementation((bytes: Uint8Array) => bytes.fill(10));
});

it('reuses the stored key without generating or overwriting it', async () => {
  await open();
  expect(mockRandom).not.toHaveBeenCalled();
  expect(mockStore.setItem).not.toHaveBeenCalled();
  expect(mockConnection.execSync).toHaveBeenCalledWith(`PRAGMA key = '${existing}';`);
});

it('requires durable storage for a new secure key', async () => {
  mockStore.getItem.mockReturnValueOnce(null).mockReturnValue('0a'.repeat(32));
  await open();
  expect(mockStore.setItem).toHaveBeenCalledWith('db_encryption_key_v1', '0a'.repeat(32));
});

it.each(['read', 'rng', 'write', 'readback', 'cipher', 'pragma', 'invalid'])(
  'fails closed on %s errors without leaking the key',
  async (failure) => {
    const fail = () => { throw new Error(existing); };
    if (failure === 'read') mockStore.getItem.mockImplementation(fail);
    if (failure === 'invalid') mockStore.getItem.mockReturnValue('bad');
    if (['rng', 'write', 'readback'].includes(failure)) mockStore.getItem.mockReturnValue(null);
    if (failure === 'rng') mockRandom.mockImplementation(fail);
    if (failure === 'write') mockStore.setItem.mockImplementation(fail);
    if (failure === 'cipher') mockConnection.getFirstSync.mockReturnValue(null);
    if (failure === 'pragma') mockConnection.execSync.mockImplementation(fail);
    await expect(open()).rejects.toThrow(/^Unable to open the encrypted database\.$/);
    if (['cipher', 'pragma'].includes(failure)) expect(mockConnection.closeSync).toHaveBeenCalled();
    expect(mockEncrypt.finishEncryption).not.toHaveBeenCalled();
    if (!['write', 'readback'].includes(failure)) expect(mockStore.setItem).not.toHaveBeenCalled();
  }
);

it('does not save a replacement key when the existing database cannot be read', async () => {
  mockStore.getItem.mockReturnValue(null);
  mockConnection.getFirstSync.mockReturnValueOnce({ cipher_version: '4' }).mockImplementationOnce(() => {
    throw new Error('file is not a database');
  });
  await expect(open()).rejects.toThrow('Unable to open the encrypted database.');
  expect(mockStore.setItem).not.toHaveBeenCalled();
});
