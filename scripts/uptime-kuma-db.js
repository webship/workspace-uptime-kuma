#!/usr/bin/env node
'use strict';

// The database of an Uptime Kuma app, copied and checked by the Uptime Kuma builder of the Webship Workspace in the
// app's own container, with the image's own SQLite (@louislam/sqlite3, SQLite 3.41 in 2.5.12 and in 1.23.17).
//
//   node uptime-kuma-db.js copy <database> <copy>       a consistent copy of the live database, while the app runs:
//                                                       VACUUM INTO, which reads it in one transaction
//   node uptime-kuma-db.js check <file> <release>       is <file> a whole Uptime Kuma database that this release opens?
//                                                       Prints what it holds (monitors, accounts); exits 1 when not.
//
// 1.23 keeps its schema with SQL patches of its own; 2.x moved to knex migrations (its table knex_migrations) and
// takes a database of 1.23, which it migrates when it starts. 1.23 cannot open a database of 2.x.

const fs = require('fs');
const sqlite3 = require('/app/node_modules/@louislam/sqlite3');

const [, , what, file, arg] = process.argv;

function open(path, mode) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(path, mode, (e) => (e ? reject(e) : resolve(db)));
  });
}
const all = (db, sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (e, rows) => (e ? reject(e) : resolve(rows))));
const run = (db, sql, params = []) => new Promise((resolve, reject) => db.run(sql, params, (e) => (e ? reject(e) : resolve())));
const close = (db) => new Promise((resolve) => db.close(() => resolve()));

async function copy(source, target) {
  if (!fs.existsSync(source)) throw new Error(`There is no database at ${source}.`);
  if (fs.existsSync(target)) throw new Error(`${target} is there already.`);
  const db = await open(source, sqlite3.OPEN_READWRITE);
  try {
    db.configure('busyTimeout', 30000);
    await run(db, 'VACUUM INTO ?', [target]);
  } finally {
    await close(db);
  }
}

async function check(path, release) {
  const db = await open(path, sqlite3.OPEN_READONLY);
  try {
    const integrity = await all(db, 'PRAGMA integrity_check');
    const verdict = integrity.map((r) => Object.values(r)[0]).join('; ');
    if (verdict !== 'ok') throw new Error(`The database is not whole: ${verdict.slice(0, 300)}`);
    const tables = (await all(db, "SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
    const missing = ['monitor', 'heartbeat', 'user', 'setting'].filter((t) => !tables.includes(t));
    if (missing.length) throw new Error(`It is not a database of Uptime Kuma: it has no table ${missing.join(', ')}.`);
    if (/^1\./.test(release || '') && tables.includes('knex_migrations')) {
      throw new Error(`It is a database of Uptime Kuma 2 (its table knex_migrations), which Uptime Kuma ${release} cannot open.`);
    }
    const [monitors] = await all(db, 'SELECT count(*) AS n FROM monitor');
    const [accounts] = await all(db, 'SELECT count(*) AS n FROM user');
    const line = tables.includes('knex_migrations') ? '2.x' : '1.x';
    console.log(`a database of Uptime Kuma ${line}: ${monitors.n} monitor${monitors.n === 1 ? '' : 's'}, ${accounts.n} account${accounts.n === 1 ? '' : 's'}`);
  } finally {
    await close(db);
  }
}

(async () => {
  if (what === 'copy' && file && arg) await copy(file, arg);
  else if (what === 'check' && file) await check(file, arg);
  else throw new Error('Usage: node uptime-kuma-db.js copy <database> <copy> | check <file> <release>');
})().then(() => process.exit(0), (e) => {
  console.error(`  ${e.message}`);
  process.exit(1);
});
