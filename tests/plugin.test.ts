import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

import { register, assistantContext, PLUGIN, PLATFORM, COMMANDS, AGENTS } from '../src/index';

// Compiled, these tests run from dist/tests, so the package root is one folder further up.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8');
const manifest = JSON.parse(read('package.json')).workspacePlugin;

test('the manifest names the plugin, and every file it names ships', () => {
  assert.strictEqual(manifest.name, PLUGIN);
  assert.strictEqual(PLATFORM, PLUGIN.replace(/-/g, ''), 'the functions and the claim take the name without its dash');
  const named = [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, ...manifest.scripts.machine,
    ...manifest.ai.agents, ...manifest.ai.skills, ...manifest.ai.commands, ...manifest.ai.prompts, ...manifest.features];
  for (const f of named) assert.ok(fs.existsSync(path.join(PKG, f)), `${f} is in the package`);
  assert.deepStrictEqual(manifest.commands.files.map((f: string) => path.basename(f)), COMMANDS);
  assert.deepStrictEqual(manifest.ai.agents.map((f: string) => path.basename(f, '.md')), AGENTS);
  assert.deepStrictEqual(manifest.commands.types, ['sites'], 'the commands go to sites folders only');
  const files: string[] = JSON.parse(read('package.json')).files;
  for (const f of named) assert.ok(files.includes(f.split('/')[0]), `${f} is published with the package`);
  assert.match(manifest.featuresSite, /^cmd-uptime-kuma-project\.sh ci-uptime-kuma --install --add-users --runtime docker$/, 'CI builds an app on Docker Compose for the features, with its account');
  const machine = manifest.scripts.machine.map((f: string) => path.basename(f));
  assert.strictEqual(new Set(machine).size, machine.length, 'the machine files land in one folder, each by its own name');
  for (const f of ['docker-compose.uptime-kuma.yaml', 'uptime-kuma-setup.js', 'uptime-kuma-db.js', 'site.feature']) assert.ok(machine.includes(f), `${f} is placed for the builder`);
});

test('the builder finds the workspace by itself, names its folder, and sources its args from where the installer puts them', () => {
  for (const f of manifest.commands.files) {
    const src = read(f);
    assert.match(src, /^#!\/usr\/bin\/env bash/, `${f} is a bash script`);
    assert.match(src, /WORKSPACE_SCRIPTS="\$\{WORKSPACE_SCRIPTS:-\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\.\/core\/scripts" && pwd\)\}"/, `${f} locates the tooling from its own path`);
    assert.match(src, /workspace\.__WORKSPACE__\.settings\.yml/, `${f} loads the settings of the folder it is installed into`);
    assert.match(src, /source \$\{WORKSPACE_SCRIPTS\}\/plugins\/uptime-kuma\/args\/arg-[a-z-]+\.sh \|\| exit 1 ;/, `${f} reads its arguments from the plugin's args`);
    const last = src.trim().split('\n').pop() as string;
    assert.match(read('scripts/functions/fun-uptime-kuma.sh'), new RegExp(`^function ${last.replace(/ ;$/, '')}\\(\\)`, 'm'), `${f} ends by calling a function the plugin defines`);
  }
  const builder = read('commands/cmd-uptime-kuma-project.sh');
  assert.match(builder, /^# workspace-name: Uptime Kuma/m, 'the builder carries the name the Build list shows');
  assert.match(builder, /^distribution_name="uptimekuma";$/m, 'the users tools find set_uptimekuma_users by it');
});

test('every shell script parses, and the scripts run in the app\'s container parse with node', () => {
  for (const f of [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, 'tests/fixtures/stand-ins.sh']) {
    const r = spawnSync('bash', ['-n', path.join(PKG, f)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${f}: ${r.stderr}`);
  }
  for (const f of ['scripts/uptime-kuma-setup.js', 'scripts/uptime-kuma-db.js']) {
    const r = spawnSync(process.execPath, ['--check', path.join(PKG, f)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${f}: ${r.stderr}`);
  }
});

test('the scripts run in the app\'s container take only what its image has: node, fs, and its own socket.io-client and SQLite', () => {
  const requires = (f: string) => [...read(f).matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual(requires('scripts/uptime-kuma-setup.js'), ['/app/node_modules/socket.io-client', 'fs']);
  assert.deepStrictEqual(requires('scripts/uptime-kuma-db.js'), ['/app/node_modules/@louislam/sqlite3', 'fs']);
  const setup = read('scripts/uptime-kuma-setup.js');
  assert.match(setup, /readFileSync\(0, 'utf8'\)/, 'the account comes on the input');
  assert.doesNotMatch(setup, /process\.argv\[3\]|console\.log\([^)]*password/, 'the password is neither an argument nor printed');
  for (const event of ['needSetup', 'setup', 'login', 'getSettings', 'setSettings']) assert.ok(setup.includes(`'${event}'`), `the first run uses the app's own ${event}`);
  assert.match(setup, /dbConfig: \{ type: 'sqlite' \}/, 'SQLite, on 2.x');
  const db = read('scripts/uptime-kuma-db.js');
  assert.match(db, /'VACUUM INTO \?'/, 'a consistent copy of the live database');
  assert.match(db, /PRAGMA integrity_check/, 'a copy is checked whole before a restore');
  assert.match(db, /knex_migrations/, 'and never a 2.x database into 1.23');
});

test('the functions carry the names the core\'s tools look for, and run the releases\' images by digest', () => {
  const src = read('scripts/functions/fun-uptime-kuma.sh');
  for (const fn of ['set_uptimekuma_users', 'add_uptimekuma_users', 'cancel_uptimekuma_users', 'testing_configure_uptimekuma', 'uptimekuma_build',
    'uptimekuma_is_project', 'uptimekuma_export_db', 'uptimekuma_import_db', 'uptimekuma_db_extension']) {
    assert.match(src, new RegExp(`^function ${fn}\\(\\) \\{`, 'm'), `${fn} is defined`);
  }
  assert.doesNotMatch(src, /^function build_uptimekuma\(\)/m, 'the core\'s own example function is not redefined');
  assert.match(src, /--project-type=generic --webserver-type=generic --docroot=""/, 'the app serves itself');
  assert.match(src, /--omit-containers=db/, 'DDEV\'s db is omitted: the app\'s database is its own SQLite');
  assert.match(src, /^readonly UPTIME_KUMA_RELEASE='2\.5\.12';$/m, 'the latest stable by default');
  for (const v of ['2_5_12', '1_23_17']) assert.match(src, new RegExp(`^readonly UPTIME_KUMA_IMAGE_${v}='docker\\.io/louislam/uptime-kuma@sha256:[0-9a-f]{64}';$`, 'm'), `${v.replace(/_/g, '.')} pinned by digest, by its whole name (Podman resolves no short name)`);
  assert.doesNotMatch(src + read('scripts/docker-compose.uptime-kuma.yaml'), /:latest\b|uptime-kuma:[0-9]/, 'nothing at a moving tag');
  assert.match(src, /^readonly UPTIME_KUMA_STEPS_VERSION='\^2\.0\.\d+';$/m, 'the testing setup takes the pack\'s release line');
  assert.doesNotMatch(src, /ddev stop -y/, 'ddev stop takes no -y');
  for (const line of src.split('\n')) {
    if (/^\s*(npm|npx|node|sqlite3) /.test(line)) assert.fail(`a tool of the app runs on the host: ${line.trim()}`);
  }
  assert.match(src, /UPTIME_KUMA_SETUP_PASSWORD="\$\{user_admin_password\}" python3 -c '[^']*os\.environ\["UPTIME_KUMA_SETUP_PASSWORD"\]/, 'the password reaches the first run from an environment, on its input, never as an argument');
});

test('register() adds the assistant context and nothing else', () => {
  const calls: string[] = [];
  const api: any = { name: 'uptime-kuma', addAssistantContext: (fn: () => string) => calls.push(fn()) };
  register(api);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0], assistantContext());
  for (const c of COMMANDS) assert.ok(calls[0].includes(c), `the assistant is told about ${c}`);
  for (const a of AGENTS) assert.ok(calls[0].includes(a), `the assistant is told about ${a}`);
  assert.ok(calls[0].includes('cmd-tools-testing.sh <name>'), 'and how an app gets the step pack');
  assert.ok(calls[0].includes('--release 1.23.17'), 'and the other line');
  assert.ok(calls[0].includes('VACUUM INTO'), 'and how its database is backed up');
});

test('the docs say container-based, name only what ships, and carry no personal value', () => {
  const docs = ['README.md', ...manifest.ai.agents, 'scripts/functions/fun-uptime-kuma.sh'];
  for (const f of docs) {
    const src = read(f);
    assert.doesNotMatch(src, /DDEV-only/i, `${f}: the workspace is container-based, DDEV by default`);
    assert.doesNotMatch(src, /\/home\/(?!YOUR_USER)[a-z]/, `${f} carries no personal path`);
    const mails = src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/g) || [];
    for (const m of mails) assert.match(m, /@example\.(com|org)$/, `${f}: ${m} is not an example address`);
  }
  for (const c of COMMANDS) assert.ok(read('README.md').includes(c), `the README lists ${c}`);
});
