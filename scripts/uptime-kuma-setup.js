#!/usr/bin/env node
'use strict';

// The first run of an Uptime Kuma app, run by the Uptime Kuma builder of the Webship Workspace in the app's own
// container, with the image's own node and socket.io-client, through the app's own ways in: its first-run request for
// its database (2.x only: SQLite), then its socket, the events its own pages send (needSetup, setup, login,
// getSettings, setSettings). Both lines, 1.23 and 2.x, take the same events.
//
//   node uptime-kuma-setup.js database|admin|check|ready     (in the app's container; its account on the input)
//
// On its input, one line of JSON: {"username": "admin", "password": "…", "checkUpdate": false}. The password comes
// on the input only, never on a command line, and is never printed.
//   database  waits until the app answers, then chooses its database (SQLite) when it asks for one (2.x).
//   admin     database, then its one account: made when the app has none (setup), else signed in to with the
//             password; then the update check as the plugin's settings say.
//   check     the account signs in.
//   ready     the app answers on its socket: a connection that handles events (no account needed).
// Exits 0 when done, 1 on a failure, 3 when the app has its one account already and the password does not sign it in.

const fs = require('fs');
const { io } = require('/app/node_modules/socket.io-client');

const what = process.argv[2] || '';
const port = /^[0-9]+$/.test(process.env.UPTIME_KUMA_PORT || '') ? process.env.UPTIME_KUMA_PORT : '3001';
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const say = (m) => console.log(`  ${m}`);

class Refused extends Error {}

function account() {
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { /* nothing on the input */ }
  if (!input.username || !input.password) throw new Error('No account on the input: {"username": …, "password": …}.');
  return input;
}

async function get(path) {
  const res = await fetch(base + path, { redirect: 'manual' });
  return { status: res.status, location: res.headers.get('location') || '', body: await res.text().catch(() => '') };
}

// The app answers when its first page does: a page, or a redirect to one of its own (/setup-database on a 2.x that
// has no database yet, /dashboard otherwise).
async function answering(seconds) {
  for (let i = 0; i < seconds / 2; i += 1) {
    const res = await get('/').catch(() => null);
    if (res && res.status < 500) return res;
    await sleep(2000);
  }
  throw new Error(`The app does not answer at ${base}/ (${seconds} s).`);
}

// 2.x asks for its database on its first run; 1.23 has no such page (it answers every address with its app's page).
async function database() {
  await answering(300);
  const info = await get('/setup-database-info');
  let data = null;
  try { data = JSON.parse(info.body); } catch { /* the app's page: the 1.x line */ }
  if (info.status !== 200 || !data || typeof data !== 'object') return;
  if (!data.needSetup) return;
  const res = await fetch(`${base}/setup-database`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dbConfig: { type: 'sqlite' } }) });
  if (res.status >= 400) throw new Error(`The app did not take its database: /setup-database answered ${res.status}.`);
  say('its database: SQLite, in data/kuma.db; the app starts again on it');
  // The app itself is up when its first page sends to its own pages (/setup, /dashboard), not to the database page.
  for (let i = 0; i < 90; i += 1) {
    await sleep(2000);
    const page = await get('/').catch(() => null);
    if (page && page.status >= 300 && page.status < 400 && !/setup-database/.test(page.location)) return;
  }
  throw new Error('The app did not start again after its database was chosen (180 s).');
}

function connect() {
  return new Promise((resolve, reject) => {
    const socket = io(base, { transports: ['websocket'], reconnection: false, timeout: 20000 });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (e) => { socket.close(); reject(new Error(`The app's socket did not connect: ${e.message}`)); });
  });
}

function emitWithin(ms, socket, event, ...args) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event}: no answer in ${ms / 1000} s`)), ms);
    socket.emit(event, ...args, (res) => { clearTimeout(timer); resolve(res); });
  });
}
const emit = (socket, event, ...args) => emitWithin(30000, socket, event, ...args);

// A socket the app answers on: just after a start the app can take a connection before it handles events, so a
// connection that does not answer needSetup in 10 s is closed and made again (18 times at most, about four minutes).
async function connectAnswering(tries = 18) {
  for (let i = 1; ; i += 1) {
    let socket;
    try {
      socket = await connect();
      const need = await emitWithin(10000, socket, 'needSetup');
      return { socket, need };
    } catch (e) {
      if (socket) socket.close();
      if (i >= tries) throw new Error(`The app answers its pages, and its socket does not handle events: ${e.message}`);
      await sleep(3000);
    }
  }
}

async function signIn(socket, who) {
  const res = await emit(socket, 'login', { username: who.username, password: who.password, token: '', remember: false });
  return Boolean(res && res.ok);
}

async function admin(who) {
  await database();
  const { socket, need } = await connectAnswering();
  try {
    if (need === true) {
      const res = await emit(socket, 'setup', who.username, who.password);
      if (!res || !res.ok) throw new Error(`The app did not make its account: ${(res && res.msg) || 'no answer'}.`);
      say(`${who.username}: made, the app's one account`);
    } else {
      say(`${who.username}: the app has its one account already`);
    }
    if (!(await signIn(socket, who))) {
      throw new Refused(`The app has its one account already, and the workspace's password does not sign "${who.username}" in. Uptime Kuma keeps a single account: nothing was changed. Its name and password are changed in the app (Settings, Security).`);
    }
    if (need !== true) say(`${who.username}: signs in with the workspace's password`);
    const settings = await emit(socket, 'getSettings');
    if (!settings || !settings.ok || !settings.data) throw new Error('The app did not give its settings.');
    const checkUpdate = Boolean(who.checkUpdate);
    if (settings.data.checkUpdate !== checkUpdate) {
      const res = await emit(socket, 'setSettings', { ...settings.data, checkUpdate }, who.password);
      if (!res || !res.ok) throw new Error(`The app did not take its settings: ${(res && res.msg) || 'no answer'}.`);
    }
    say(`the update check ${checkUpdate ? 'on' : 'off'} (core/config/plugin.uptime-kuma.settings.yml)`);
  } finally {
    socket.close();
  }
}

async function check(who) {
  await answering(60);
  const { socket } = await connectAnswering();
  try {
    if (!(await signIn(socket, who))) throw new Refused(`"${who.username}" does not sign in with the workspace's password.`);
    say(`${who.username}: signs in`);
  } finally {
    socket.close();
  }
}

async function ready() {
  await answering(300);
  const { socket } = await connectAnswering();
  socket.close();
}

(async () => {
  if (what === 'database') await database();
  else if (what === 'ready') await ready();
  else if (what === 'admin') await admin(account());
  else if (what === 'check') await check(account());
  else throw new Error('Usage: node uptime-kuma-setup.js database|admin|check|ready   (the account on the input, as JSON)');
})().then(() => process.exit(0), (e) => {
  console.error(`  ${e.message}`);
  process.exit(e instanceof Refused ? 3 : 1);
});
