#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const migrationDir = path.join(rootDir, 'src', 'db', 'migrations');
const journalPath = path.join(migrationDir, 'meta', '_journal.json');
const bundlePath = path.join(migrationDir, 'migrations.js');
const clientPath = path.join(rootDir, 'src', 'db', 'client.ts');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readSqlMigrationTags() {
  return fs
    .readdirSync(migrationDir)
    .filter((fileName) => fileName.endsWith('.sql'))
    .sort()
    .map((fileName) => fileName.replace(/\.sql$/, ''));
}

function verifyMigrationBundle() {
  if (!fs.existsSync(bundlePath)) {
    fail(`Missing Expo migration bundle: ${path.relative(rootDir, bundlePath)}`);
  }

  if (!fs.existsSync(journalPath)) {
    fail(`Missing Drizzle journal: ${path.relative(rootDir, journalPath)}`);
  }

  const sqlTags = readSqlMigrationTags();
  if (sqlTags.length === 0) {
    fail('No SQL migration files found under src/db/migrations.');
  }

  const bundleSource = fs.readFileSync(bundlePath, 'utf8');
  for (const tag of sqlTags) {
    const match = tag.match(/^(\d+)_/);
    const importName = match ? `m${match[1]}` : null;
    if (
      !importName ||
      !bundleSource.includes(`import ${importName} from './${tag}.sql';`) ||
      !new RegExp(`\\b${importName}\\b`).test(bundleSource)
    ) {
      fail(`Migration bundle is out of sync with SQL file ${tag}.sql`);
    }
  }

  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const journalTags = Array.isArray(journal.entries) ? journal.entries.map((entry) => entry.tag) : [];
  if (journalTags.length !== sqlTags.length) {
    fail(
      `Drizzle journal count (${journalTags.length}) does not match SQL migration count (${sqlTags.length}).`
    );
  }

  for (const tag of sqlTags) {
    if (!journalTags.includes(tag)) {
      fail(`Drizzle journal is missing migration entry ${tag}.`);
    }
  }

  const clientSource = fs.readFileSync(clientPath, 'utf8');
  if (!clientSource.includes('await migrate(db, migrations);')) {
    fail('Expo runtime migration hook missing from src/db/client.ts.');
  }

  const snapshotDir = path.join(migrationDir, 'meta');
  const snapshotIds = fs
    .readdirSync(snapshotDir)
    .filter((fileName) => /^\d+_snapshot\.json$/.test(fileName))
    .map((fileName) => fileName.replace(/_snapshot\.json$/, ''));
  const journalIds = journalTags.map((tag) => tag.split('_')[0]);
  const missingSnapshots = journalIds.filter((id) => !snapshotIds.includes(id));

  return { missingSnapshots, sqlTags };
}

const { missingSnapshots, sqlTags } = verifyMigrationBundle();

console.log('');
console.log(`Migration bundle verified: ${sqlTags.length} SQL file(s) under src/db/migrations.`);
console.log('Expo SQLite applies these migrations at runtime via initializeDatabase() in src/db/client.ts.');
if (missingSnapshots.length > 0) {
  console.log(
    `Warning: missing Drizzle snapshot metadata for migration id(s): ${missingSnapshots.join(', ')}.`
  );
  console.log('Keep using the committed migration bundle as-is. If schema work resumes, repair meta snapshots before running db:generate.');
}
console.log('Next step: launch the app so the bundled migrations run against the device database.');
