import { link, lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

async function requireUnused(path: string) {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    try {
      await lstat(path + suffix);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    throw new Error('Destination or SQLite sidecar already exists: ' + path + suffix);
  }
}

async function copyDatabase(source: string, destination: string) {
  await requireUnused(destination);
  const folder = dirname(destination);
  await mkdir(folder, { recursive: true });
  const staging = await mkdtemp(join(folder, '.home-database-'));
  const snapshot = join(staging, 'snapshot.sqlite');
  try {
    const database = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
    try {
      await backup(database, snapshot);
    } finally {
      database.close();
    }
    const check = new DatabaseSync(snapshot, { readOnly: true });
    try {
      const rows = check.prepare('PRAGMA integrity_check').all();
      if (rows.length !== 1 || rows[0].integrity_check !== 'ok') {
        throw new Error('SQLite integrity check failed.');
      }
    } finally {
      check.close();
    }
    await requireUnused(destination);
    // Publish the checked file on the same volume without replacing a destination
    // that appeared while the backup was running.
    await link(snapshot, destination);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

const [action, source, destination, ...extra] = process.argv.slice(2);
if ((action !== 'backup' && action !== 'restore') || !source || !destination || extra.length) {
  console.error('Usage: node src/server/database-copy.ts <backup|restore> <source.sqlite> <new-destination.sqlite>');
  process.exitCode = 1;
} else {
  try {
    await copyDatabase(resolve(source), resolve(destination));
    console.log(`${action === 'backup' ? 'Backed up' : 'Restored'} SQLite database to ${resolve(destination)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
