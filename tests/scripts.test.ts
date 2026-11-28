import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { spawnSync } from 'child_process';

// Compiled, these tests run from dist/tests, so the package root is one folder further up.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const FUNCTIONS = path.join(PKG, 'scripts', 'functions', 'fun-uptime-kuma.sh');
const STAND_INS = path.join(PKG, 'tests', 'fixtures', 'stand-ins.sh');
const read = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8');
const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `uptime-kuma-${name}-`));
const IMAGE_2 = 'docker.io/louislam/uptime-kuma@sha256:8e4b6bef96417ec98a35dc103c99cc64fc229a01e584e56d95d9004d2003c02a';
const IMAGE_1 = 'docker.io/louislam/uptime-kuma@sha256:3d632903e6af34139a37f18055c4f1bfd9b7205ae1138f1e5e8940ddc1d176f9';
const MACHINE = ['docker-compose.uptime-kuma.yaml', 'uptime-kuma-setup.js', 'uptime-kuma-db.js'];

// The cucumber.js webship-js 2.0.20 scaffolds (bin/init-webship.js), as far as the testing hook reads it.
const SCAFFOLD = `module.exports = {
  default: {
    timeout: 30000,
    requireModule: ['tsx/cjs'],
    require: [
      'node_modules/webship-js/tests/step-definitions/**/*.js',          // Webship-js core step definitions.
      'tests/step-definitions/**/*.js',                                  // Your custom step definitions.
    ],
    paths: ['tests/features/**/*.feature'],
    worldParameters: {
      launchUrl: process.env.LAUNCH_URL || 'http://localhost:8080',
    },
  },
};
`;

/** Run bash with the stand-ins and the plugin's functions sourced; every call of a stand-in is written to LOG. */
function bash(script: string, env: Record<string, string> = {}) {
  const dir = tmp('run');
  const log = path.join(dir, 'calls.log');
  const r = spawnSync('bash', ['-c', `source ${STAND_INS}\nsource ${FUNCTIONS}\n${script}`], { encoding: 'utf8', cwd: env.CWD || dir, env: { ...process.env, LOG: log, ...env } });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls, dir };
}

/** The tooling folder the installer would have filled: the plugin's machine files in core/scripts/plugins/uptime-kuma. */
function tooling(root: string) {
  const scripts = path.join(root, 'core', 'scripts');
  fs.mkdirSync(path.join(scripts, 'plugins', 'uptime-kuma'), { recursive: true });
  for (const f of MACHINE) fs.copyFileSync(path.join(PKG, 'scripts', f), path.join(scripts, 'plugins', 'uptime-kuma', f));
  fs.copyFileSync(path.join(PKG, 'testing', 'site.feature'), path.join(scripts, 'plugins', 'uptime-kuma', 'site.feature'));
  return scripts;
}

/** A project folder with the testing stack scaffolded. */
function project(kind: 'app' | 'drupal', webship = '^2.0.19') {
  const root = tmp('plugin');
  const dir = path.join(root, 'dev', 'monitors');
  fs.mkdirSync(path.join(dir, '.ddev'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.ddev', 'config.yaml'), `name: monitors\ntype: ${kind === 'drupal' ? 'drupal11' : 'generic'}\n`);
  if (kind === 'app') fs.writeFileSync(path.join(dir, '.ddev', 'config.uptime-kuma.yaml'), '# An Uptime Kuma app in this project.\n');
  fs.writeFileSync(path.join(dir, 'cucumber.js'), SCAFFOLD);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'monitors', devDependencies: { 'webship-js': webship } }, null, 2));
  return { root, dir, scripts: tooling(root) };
}

/** An app's folder as the builder leaves it: data/ with its database, and the builder's own folder. */
function appFolder(release = '2.5.12') {
  const root = tmp('app');
  const dir = path.join(root, 'dev', 'monitors');
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.webship-uptime-kuma'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.webship-uptime-kuma', 'release'), `${release}\n`);
  fs.writeFileSync(path.join(dir, 'data', 'kuma.db'), 'SQLite format 3\u0000 the live database\n');
  fs.writeFileSync(path.join(dir, 'data', 'kuma.db-wal'), 'the live wal\n');
  fs.writeFileSync(path.join(dir, 'data', 'kuma.db-shm'), 'the live shm\n');
  return { root, dir, scripts: tooling(root) };
}

function loadConfig(file: string, env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(require(process.argv[1])))', file], { encoding: 'utf8', env: { ...process.env, ...env } });
  assert.strictEqual(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('the one account: the admin, with the workspace\'s password', () => {
  const r = bash('set_uptimekuma_users ; echo "${users[*]}|${user_admin_name}|${user_admin_role}|${user_admin_password}"');
  assert.strictEqual(r.stdout.trim(), 'admin|admin|admin|dD.123123ddd');
});

test('the plugin\'s own settings: the update check off unless its settings file says otherwise', () => {
  const config = tmp('config');
  const ask = () => bash('uptimekuma_setting check_update off', { WORKSPACE_CONFIG: config }).stdout.trim();
  assert.strictEqual(ask(), 'off', 'with no settings file, the default');
  fs.copyFileSync(path.join(PKG, 'config', 'plugin.uptime-kuma.settings.yml'), path.join(config, 'plugin.uptime-kuma.settings.yml'));
  assert.strictEqual(ask(), 'off', 'the template says the same');
  fs.writeFileSync(path.join(config, 'plugin.uptime-kuma.settings.yml'), 'uptime_kuma:\n  check_update: "on"   # Uptime Kuma\'s default\n');
  assert.strictEqual(ask(), 'on');
});

test('the testing hook adds the step pack, the webship-js it needs, the account, the app\'s address and a first feature, once', () => {
  const p = project('app');
  const run = () => bash(`PROJECT_NAME=monitors testing_configure_uptimekuma ${p.dir}`, { WORKSPACE_SCRIPTS: p.scripts });
  const r = run();
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const pkg = JSON.parse(fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.devDependencies['@webship-js/uptime-kuma-steps'], '^2.0.0');
  assert.strictEqual(pkg.devDependencies['webship-js'], '^2.0.20', 'the scaffold\'s older webship-js raised to the one the pack needs');
  assert.match(r.stdout, /webship-js \^2\.0\.20 \(the pack needs it; it was \^2\.0\.19\)/);
  const src = fs.readFileSync(path.join(p.dir, 'cucumber.js'), 'utf8');
  assert.ok(src.indexOf("'node_modules/@webship-js/uptime-kuma-steps/tests/step-definitions/**/*.js',") > src.indexOf("'node_modules/webship-js/tests/step-definitions/**/*.js'"), 'the pack\'s steps after webship-js\'s own');
  const wp = loadConfig(path.join(p.dir, 'cucumber.js')).default.worldParameters;
  assert.deepStrictEqual(wp.users, { admin: { username: 'admin', password: 'dD.123123ddd' } });
  assert.strictEqual(loadConfig(path.join(p.dir, 'cucumber.js'), { UPTIME_KUMA_ADMIN_PASSWORD: 'another' }).default.worldParameters.users.admin.password, 'another');
  assert.strictEqual(wp.launchUrl, 'https://monitors.ddev.site', 'the app\'s address where the scaffold had its placeholder');
  assert.strictEqual(loadConfig(path.join(p.dir, 'cucumber.js'), { LAUNCH_URL: 'http://127.0.0.1:43210' }).default.worldParameters.launchUrl, 'http://127.0.0.1:43210', 'LAUNCH_URL still wins');
  assert.strictEqual(fs.readFileSync(path.join(p.dir, 'tests', 'features', 'site.feature'), 'utf8'), read('testing/site.feature'));
  const before = fs.readFileSync(path.join(p.dir, 'cucumber.js'), 'utf8') + fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8');
  const again = run();
  assert.strictEqual(again.status, 0, again.stderr);
  assert.strictEqual(fs.readFileSync(path.join(p.dir, 'cucumber.js'), 'utf8') + fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8'), before, 'a second run changes nothing');
  const newer = project('app', '^2.0.21');
  bash(`PROJECT_NAME=monitors testing_configure_uptimekuma ${newer.dir}`, { WORKSPACE_SCRIPTS: newer.scripts });
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(newer.dir, 'package.json'), 'utf8')).devDependencies['webship-js'], '^2.0.21', 'a newer webship-js is kept');
});

test('the testing hook waits for the testing stack, and leaves any other project alone', () => {
  const p = project('app');
  fs.rmSync(path.join(p.dir, 'cucumber.js'));
  const r = bash(`testing_configure_uptimekuma ${p.dir}`, { WORKSPACE_SCRIPTS: p.scripts });
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /cucumber\.js is not here yet — run the testing setup again once webship-js is scaffolded/);
  const d = project('drupal');
  const before = fs.readFileSync(path.join(d.dir, 'cucumber.js'), 'utf8') + fs.readFileSync(path.join(d.dir, 'package.json'), 'utf8');
  const other = bash(`testing_configure_uptimekuma ${d.dir}`, { WORKSPACE_SCRIPTS: d.scripts });
  assert.strictEqual(other.status, 0);
  assert.strictEqual(other.stdout, '');
  assert.strictEqual(fs.readFileSync(path.join(d.dir, 'cucumber.js'), 'utf8') + fs.readFileSync(path.join(d.dir, 'package.json'), 'utf8'), before);
});

test('on DDEV: the app\'s service from the plugin\'s compose file, its image by digest, and the builder\'s mark', () => {
  const root = tmp('ddev');
  const scripts = path.join(root, 'scripts');
  fs.mkdirSync(path.join(scripts, 'plugins', 'uptime-kuma'), { recursive: true });
  const missing = bash(`uptimekuma_write_ddev_config ${root}/p ${IMAGE_2} 2.5.12`, { WORKSPACE_SCRIPTS: scripts });
  assert.strictEqual(missing.status, 1);
  assert.match(missing.stdout, /docker-compose\.uptime-kuma\.yaml is not in .*: install the plugin \(plugins\.sh --install uptime-kuma\)\./);
  fs.copyFileSync(path.join(PKG, 'scripts', 'docker-compose.uptime-kuma.yaml'), path.join(scripts, 'plugins', 'uptime-kuma', 'docker-compose.uptime-kuma.yaml'));
  const r = bash(`uptimekuma_write_ddev_config ${root}/p ${IMAGE_2} 2.5.12`, { WORKSPACE_SCRIPTS: scripts });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const ddev = path.join(root, 'p', '.ddev');
  assert.strictEqual(fs.readFileSync(path.join(ddev, 'docker-compose.uptime-kuma.yaml'), 'utf8'), read('scripts/docker-compose.uptime-kuma.yaml'));
  assert.strictEqual(fs.readFileSync(path.join(ddev, '.env'), 'utf8'), `UPTIME_KUMA_IMAGE=${IMAGE_2}\n`);
  assert.match(fs.readFileSync(path.join(ddev, 'config.uptime-kuma.yaml'), 'utf8'), /^# An Uptime Kuma app in this project \(Uptime Kuma 2\.5\.12\)/m);
});

test('the compose file: the app as the project\'s user with its data in the project, the address sent to it, its own check', () => {
  const y = read('scripts/docker-compose.uptime-kuma.yaml');
  assert.match(y, /^ {2}uptime-kuma:\n {4}image: "\$\{UPTIME_KUMA_IMAGE\}"$/m);
  assert.match(y, /^ {4}user: "\$\{DDEV_UID\}:\$\{DDEV_GID\}"$/m, 'the data it writes are the project\'s own files');
  assert.match(y, /^ {6}- \$\{DDEV_APPROOT\}:\/var\/www\/html$/m, 'the project where the web container has it on every runtime');
  assert.match(y, /^ {6}DATA_DIR: \/var\/www\/html\/data\/$/m, 'the data in the project\'s data/ folder');
  assert.match(y, /^ {4}entrypoint: \["\/usr\/bin\/dumb-init", "--"\]\n {4}command: \["node", "server\/server\.js"\]$/m, 'the image\'s own init, without 1.23\'s entrypoint.sh');
  assert.match(y, /VIRTUAL_HOST: \$\{DDEV_HOSTNAME\}\n {6}HTTP_EXPOSE: "80:3001"\n {6}HTTPS_EXPOSE: "443:3001"/);
  assert.match(y, /test: \["CMD-SHELL", "\/app\/extra\/healthcheck"\]/, 'the image\'s own check');
  assert.match(y, /- HTTP_EXPOSE=8093:80,8025:8025\n {6}- HTTPS_EXPOSE=8457:80,8026:8025/, 'the web container leaves 80 and 443 to the app, and keeps the mail catcher');
  assert.doesNotMatch(y, /^volumes:/m, 'no volume of its own: the data is the project\'s');
  assert.doesNotMatch(y, /:latest\b/, 'nothing by a moving tag');
});

/** The core's runtime layer, as far as the builder asks it. */
const layer = (rt: string, url: string) => [
  `runtime_of() { echo ${rt} ; }`,
  `rt_url() { echo ${url} ; }`,
  'rt_is_platform() { [ "$2" = uptimekuma ] ; }',
  'rt_claim() { echo "rt_claim $*" >> "${LOG}" ; }',
  'rt_stack() { echo "rt_stack $*" >> "${LOG}" ; }',
  'rt_web_build() { echo "rt_web_build $1: $(grep -v \'^#\' | tr \'\\n\' \' \')" >> "${LOG}" ; }',
  'rt_serve() { echo "rt_serve $1" >> "${LOG}" ; printf "%s\\n" "$2" > "${LOG%/*}/serve.txt" ; }',
].join('\n');

/** A build of "monitors" in a fresh workspace folder with the stand-ins; `layer` stands for the core's runtime layer. */
function build(opts: { layer?: string; env?: Record<string, string> } = {}) {
  const root = tmp('build');
  fs.mkdirSync(path.join(root, 'dev'), { recursive: true });
  const scripts = tooling(root);
  const r = bash(`${opts.layer || ''}\nPROJECT_NAME=\${NAME:-monitors}\nuptimekuma_build`, { WORKSPACE_ROOT: root, WORKSPACE_SCRIPTS: scripts, WORKSPACE_CONFIG: path.join(root, 'core', 'config'), doc_name: 'dev', RUNTIME: '_none_', RELEASE: '2.5.12', INSTALL: 'yes', ADD_USERS: 'yes', LAUNCH: '', ...(opts.env || {}) });
  const serve = path.join(r.dir, 'serve.txt');
  return { ...r, root, project: path.join(root, 'dev', 'monitors'), serve: fs.existsSync(serve) ? fs.readFileSync(serve, 'utf8') : '' };
}

test('a new app on DDEV: its service, its data folder, started and checked, SQLite chosen, its admin made, the update check off', () => {
  const b = build();
  assert.strictEqual(b.status, 0, b.stderr + b.stdout);
  assert.ok(fs.statSync(path.join(b.project, 'data')).isDirectory(), 'the data folder is the project\'s');
  assert.match(b.calls, /^ddev config --project-type=generic --webserver-type=generic --docroot= --project-name=monitors --omit-containers=db --auto$/m);
  assert.ok(fs.existsSync(path.join(b.project, '.ddev', 'docker-compose.uptime-kuma.yaml')));
  assert.strictEqual(fs.readFileSync(path.join(b.project, '.ddev', '.env'), 'utf8'), `UPTIME_KUMA_IMAGE=${IMAGE_2}\n`);
  const own = path.join(b.project, '.webship-uptime-kuma');
  assert.strictEqual(fs.statSync(own).mode & 0o777, 0o700, 'the builder\'s own folder is only yours to read');
  assert.strictEqual(fs.readFileSync(path.join(own, 'release'), 'utf8'), '2.5.12\n');
  for (const f of ['uptime-kuma-setup.js', 'uptime-kuma-db.js']) assert.strictEqual(fs.readFileSync(path.join(own, f), 'utf8'), read(`scripts/${f}`), `${f} in the project, where its container has it`);
  assert.match(b.calls, /^ddev start -y$/m);
  assert.match(b.calls, /^ddev exec -s uptime-kuma -d \/app curl -s -o \/dev\/null -w '%\{http_code\}' http:\/\/127\.0\.0\.1:3001\/$/m);
  assert.match(b.calls, /^ddev exec -s uptime-kuma -d \/app node \/var\/www\/html\/\.webship-uptime-kuma\/uptime-kuma-setup\.js database$/m);
  assert.match(b.calls, /^ddev exec -s uptime-kuma -d \/app node \/var\/www\/html\/\.webship-uptime-kuma\/uptime-kuma-setup\.js admin$/m);
  assert.match(b.calls, /^setup admin \{"username": "admin", "password": "dD\.123123ddd", "checkUpdate": false\}$/m, 'the account on the script\'s input');
  assert.doesNotMatch(b.calls, /^ddev [^\n]*dD\.123123ddd/m, 'never on a command line');
  assert.doesNotMatch(b.stdout + b.stderr, /dD\.123123ddd/, 'and never printed');
  assert.match(b.stdout, /^  admin: made, the app's one account$/m);
  assert.match(b.stdout, /^  the update check off \(core\/config\/plugin\.uptime-kuma\.settings\.yml\)$/m);
  const order = ['drop_database', 'ddev config', 'ddev start -y', 'http_code', 'setup.js database', 'setup.js admin'].map((s) => b.calls.indexOf(s));
  assert.ok(order.every((i) => i >= 0), b.calls);
  assert.deepStrictEqual([...order].sort((x, y) => x - y), order, 'in order');
  assert.match(b.stdout, /^dev monitors is served: Uptime Kuma 2\.5\.12, its data in data\/\.$/m);
  assert.match(b.stdout, /^Go to https:\/\/monitors\.ddev\.site$/m);
});

test('--release 1.23.17 runs the last of the 1.x line, from its own image by digest', () => {
  const b = build({ env: { RELEASE: '1.23.17' } });
  assert.strictEqual(b.status, 0, b.stderr + b.stdout);
  assert.strictEqual(fs.readFileSync(path.join(b.project, '.ddev', '.env'), 'utf8'), `UPTIME_KUMA_IMAGE=${IMAGE_1}\n`);
  assert.strictEqual(fs.readFileSync(path.join(b.project, '.webship-uptime-kuma', 'release'), 'utf8'), '1.23.17\n');
  assert.match(b.stdout, /is served: Uptime Kuma 1\.23\.17/);
});

test('an app whose account is there: it says so; one whose password differs fails; without --add-users or --install less is done', () => {
  const there = build({ env: { SETUP: 'there' } });
  assert.strictEqual(there.status, 0, there.stderr + there.stdout);
  assert.match(there.stdout, /admin: the app has its one account already\n {2}admin: signs in with the workspace's password/);
  const refused = build({ env: { SETUP: 'refused' } });
  assert.strictEqual(refused.status, 1, 'an app whose one account the workspace\'s password does not sign in fails the build');
  assert.match(refused.stderr, /does not sign "admin" in/);
  const install = build({ env: { ADD_USERS: '' } });
  assert.strictEqual(install.status, 0, install.stderr + install.stdout);
  assert.match(install.calls, /setup\.js database/);
  assert.doesNotMatch(install.calls, /setup\.js admin/, 'no account is made');
  assert.match(install.stdout, /Its one account is made on its first page, or with: bash cmd-tools-add-users\.sh monitors uptimekuma/);
  const b = build({ env: { INSTALL: '', ADD_USERS: '' } });
  assert.strictEqual(b.status, 0, b.stderr + b.stdout);
  assert.doesNotMatch(b.calls, /^ddev start|ddev exec/m, 'nothing is started');
  assert.match(b.stdout, /Serve it with: cd monitors && ddev start/);
});

test('a bad name, a release it does not run, an unproven runtime, a workspace without the runtimes or the database hook stop the build first', () => {
  for (const [env, layerOf, message] of [
    [{ NAME: 'Monitors_1' }, '', /The project name Monitors_1 must be small letters, digits and dashes/],
    [{ RELEASE: '2.0.0' }, '', /Uptime Kuma 2\.0\.0 is not a release this builder runs: --release 2\.5\.12 or 1\.23\.17\. Nothing was changed\./],
    [{ RUNTIME: 'docker' }, '', /--runtime docker needs a Webship Workspace with the container runtimes \(webship\/workspace#694\)/],
    [{}, layer('lando', 'http://127.0.0.1:43212'), /builds on DDEV, Docker Compose, Podman and Kubernetes for now \(--runtime ddev, docker, podman or kubernetes\), not on lando/],
    [{}, 'runtime_of() { echo docker ; }', /Uptime Kuma on docker needs a Webship Workspace whose runtimes take an application's own image \(webship\/workspace#841\)/],
    [{}, 'unset -f export_project_db', /it needs Webship Workspace 1\.0\.42 or newer \(webship\/workspace#937\)\. Update the workspace\. Nothing was changed\./],
  ] as Array<[Record<string, string>, string, RegExp]>) {
    const b = build({ env, layer: layerOf });
    assert.strictEqual(b.status, 1, JSON.stringify(env) + b.stdout);
    assert.match(b.stdout, message);
    assert.strictEqual(b.calls, '', `nothing ran: ${JSON.stringify(env)}`);
    assert.ok(!fs.existsSync(b.project), 'no project folder was made');
  }
});

for (const [rt, url] of [['docker', 'http://127.0.0.1:43210'], ['podman', 'http://127.0.0.1:43211'], ['kubernetes', 'http://172.18.0.2:30080']]) {
  test(`on ${rt}: the app's image as the stack, its own init and check, the app as the web container's server; never a ddev.site`, () => {
    const b = build({ layer: layer(rt, url), env: { RUNTIME: rt } });
    assert.strictEqual(b.status, 0, b.stderr + b.stdout);
    assert.match(b.calls, /^rt_claim uptimekuma$/m);
    assert.ok(b.calls.includes(`\nrt_stack image ${IMAGE_2}\n`), b.calls);
    assert.match(b.calls, /^rt_web_build uptime-kuma: ENTRYPOINT \["\/usr\/bin\/dumb-init", "--"\] HEALTHCHECK --start-period=300s --interval=10s --timeout=10s --retries=3 CMD \/app\/extra\/healthcheck $/m,
      'the image\'s own init kept without 1.23\'s entrypoint.sh, its check by its path, given time to start');
    assert.ok(b.calls.indexOf('rt_stack image') < b.calls.indexOf('rt_web_build'), 'after the stack');
    assert.match(b.calls, /^rt_serve 3001$/m);
    assert.strictEqual(b.serve, 'cd /app && export DATA_DIR=/var/www/html/data/ UPTIME_KUMA_PORT=3001 TZ=Etc/UTC && exec node server/server.js\n');
    assert.ok(b.calls.indexOf('ddev config') < b.calls.indexOf('rt_claim'), 'the claim after the runtime\'s files are written');
    assert.match(b.calls, /^ddev exec -s web -d \/app node \/var\/www\/html\/\.webship-uptime-kuma\/uptime-kuma-setup\.js admin$/m, 'the first run in the web container');
    assert.ok(!fs.existsSync(path.join(b.project, '.ddev', 'docker-compose.uptime-kuma.yaml')), 'no DDEV file');
    assert.match(b.stdout, new RegExp(`^Go to ${url.replace(/[.:/]/g, '\\$&')}$`, 'm'));
    assert.doesNotMatch(b.stdout, /ddev\.site/);
  });
}

test('a project of the builder is known by DDEV\'s file, else by the core\'s rt_is_platform', () => {
  const p = project('app');
  assert.strictEqual(bash(`uptimekuma_is_project ${p.dir}`).status, 0);
  fs.rmSync(path.join(p.dir, '.ddev', 'config.uptime-kuma.yaml'));
  assert.strictEqual(bash(`uptimekuma_is_project ${p.dir}`).status, 1);
  assert.strictEqual(bash(`rt_is_platform() { [ "$1" = ${p.dir} ] && [ "$2" = uptimekuma ] ; } ; uptimekuma_is_project ${p.dir}`).status, 0);
});

test('the users tools: add-users makes the one account or says it is there; cancel-users changes nothing', () => {
  const a = appFolder();
  fs.mkdirSync(path.join(a.dir, '.ddev'), { recursive: true });
  fs.writeFileSync(path.join(a.dir, '.ddev', 'config.uptime-kuma.yaml'), '#\n');
  const env = { WORKSPACE_ROOT: a.root, WORKSPACE_SCRIPTS: a.scripts, doc_name: 'dev' };
  const add = bash('PROJECT_NAME=monitors ; add_uptimekuma_users', { ...env, SETUP: 'there' });
  assert.strictEqual(add.status, 0, add.stderr + add.stdout);
  assert.match(add.stdout, /User name: admin\n.*User role: admin \(the app's one account\)\n.*User password: the workspace's \(set_uptimekuma_users\), not printed/);
  assert.doesNotMatch(add.stdout, /dD\.123123ddd/);
  const refused = bash('PROJECT_NAME=monitors ; add_uptimekuma_users', { ...env, SETUP: 'refused' });
  assert.notStrictEqual(refused.status, 0);
  const cancel = bash('PROJECT_NAME=monitors ; cancel_uptimekuma_users', env);
  assert.strictEqual(cancel.status, 0);
  assert.match(cancel.stdout, /admin: Uptime Kuma keeps one account, its admin, which can be neither removed nor kept from signing in\. Nothing was changed\./);
  assert.strictEqual(cancel.calls, '', 'nothing ran');
});

test('Backup: a copy by the app\'s own SQLite while it runs (VACUUM INTO), gzipped, the copy in data/ removed; under any name', () => {
  const a = appFolder();
  for (const name of ['a.db.gz', 'before-remove.sql.gz']) {
    const r = bash(`uptimekuma_export_db ${a.root}/${name}`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts });
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    const copy = zlib.gunzipSync(fs.readFileSync(path.join(a.root, name))).toString();
    assert.match(copy, /^SQLite format 3\u0000 a copy of data\/kuma\.db$/m, 'the app\'s copy of its live database');
    assert.match(r.calls, /^ddev exec -s uptime-kuma -d \/app node \/var\/www\/html\/\.webship-uptime-kuma\/uptime-kuma-db\.js copy \/var\/www\/html\/data\/kuma\.db \/var\/www\/html\/data\/\.webship-copy-\d+\.db$/m);
    assert.doesNotMatch(r.calls, /^ddev (start|stop)/m, 'a running app is left running');
    assert.deepStrictEqual(fs.readdirSync(path.join(a.dir, 'data')).sort(), ['kuma.db', 'kuma.db-shm', 'kuma.db-wal'], 'the copy taken in data/ is gone, the live files are as they were');
    assert.match(r.stdout, new RegExp(`The database of monitors \\(Uptime Kuma 2\\.5\\.12, kuma\\.db\\) is in ${a.root}/${name.replace('.', '\\.')}: a copy by its own SQLite \\(VACUUM INTO\\), gzipped\\.`));
  }
  assert.strictEqual(bash('uptimekuma_db_extension').stdout.trim(), '.db.gz');
});

test('Backup of a stopped app starts it for the copy and stops it again; a copy that fails leaves no file', () => {
  const a = appFolder();
  let r = bash(`uptimekuma_export_db ${a.root}/s.db.gz`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts, STOPPED: 'yes' });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /The app of monitors is not running: it is started for its database, and stopped again after\./);
  const at = ['ddev start -y', 'uptime-kuma-db.js copy', 'ddev stop'].map((s) => r.calls.indexOf(s));
  assert.ok(at.every((i) => i >= 0) && at[0] < at[1] && at[1] < at[2], r.calls);
  r = bash(`uptimekuma_export_db ${a.root}/f.db.gz`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts, FAIL: 'copy' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /The database of monitors could not be copied to f\.db\.gz\./);
  assert.ok(!fs.existsSync(path.join(a.root, 'f.db.gz')), 'no file is left');
  fs.rmSync(path.join(a.dir, 'data', 'kuma.db'));
  r = bash(`uptimekuma_export_db ${a.root}/n.db.gz`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /monitors has no database yet \(data\/kuma\.db\)/);
});

const dump = (text: string) => zlib.gzipSync(`SQLite format 3\u0000 ${text}\n`);

test('Restore: the copy checked by the app\'s SQLite, the app stopped, the old files aside, the copy in place, the app on it, the old files gone', () => {
  const a = appFolder();
  fs.writeFileSync(path.join(a.root, 'b.db.gz'), dump('the dump of the backup'));
  const r = bash(`uptimekuma_import_db ${a.root}/b.db.gz`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.strictEqual(fs.readFileSync(path.join(a.dir, 'data', 'kuma.db'), 'utf8'), 'SQLite format 3\u0000 the dump of the backup\n', 'the dump\'s database, not the live one');
  assert.deepStrictEqual(fs.readdirSync(path.join(a.dir, 'data')), ['kuma.db'], 'no -wal or -shm of the old database beside it, and the old files gone');
  const steps = ['uptime-kuma-db.js check /var/www/html/data/.webship-restore-', 'ddev stop', 'ddev start -y', 'http_code', 'uptime-kuma-setup.js ready'];
  const at = steps.map((s) => r.calls.indexOf(s));
  assert.ok(at.every((i) => i >= 0), `${JSON.stringify(steps.filter((s, i) => at[i] < 0))}\n${r.calls}`);
  assert.deepStrictEqual([...at].sort((x, y) => x - y), at, 'in order');
  assert.match(r.calls, /uptime-kuma-db\.js check \/var\/www\/html\/data\/\.webship-restore-\d+\.db 2\.5\.12$/m, 'checked for the app\'s release');
  assert.match(r.stdout, /This replaces the database of monitors \(Uptime Kuma 2\.5\.12, kuma\.db\) with b\.db\.gz, a database of Uptime Kuma 2\.x: 2 monitors, 1 account; the rest of data\/ stays as it is\./);
  assert.match(r.stdout, /The database of monitors is now b\.db\.gz\./);
});

test('Restore refuses what is not a whole SQLite copy, or one the app\'s SQLite refuses; an app that does not answer on it gets its old files back', () => {
  const a = appFolder('1.23.17');
  const live = () => ['kuma.db', 'kuma.db-wal', 'kuma.db-shm'].map((f) => fs.readFileSync(path.join(a.dir, 'data', f), 'utf8')).join('|');
  const before = live();
  fs.writeFileSync(path.join(a.root, 'cut.db.gz'), dump('x').subarray(0, 20));
  fs.writeFileSync(path.join(a.root, 'notes.db.gz'), 'not gzipped');
  fs.writeFileSync(path.join(a.root, 'sql.sql.gz'), zlib.gzipSync('-- a dump of SQL\nCREATE TABLE x ();\n'));
  for (const file of ['cut.db.gz', 'notes.db.gz', 'sql.sql.gz']) {
    const r = bash(`uptimekuma_import_db ${a.root}/${file}`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts });
    assert.strictEqual(r.status, 1, file);
    assert.match(r.stderr, /is not a copy of an Uptime Kuma database \(a gzipped SQLite database, as the plugin's Backup writes it\)\. Nothing was changed\./);
    assert.strictEqual(r.calls, '', `nothing ran: ${file}`);
  }
  fs.writeFileSync(path.join(a.root, 'v2.db.gz'), dump('the dump of a 2.x app'));
  let r = bash(`uptimekuma_import_db ${a.root}/v2.db.gz`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts, FAIL: 'check' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /which Uptime Kuma 1\.23\.17 cannot open\.\nv2\.db\.gz cannot be put back into monitors \(Uptime Kuma 1\.23\.17\)\. Nothing was changed\./);
  assert.doesNotMatch(r.calls, /ddev stop/, 'the app was not stopped');
  assert.strictEqual(live(), before, 'the live files as they were');
  assert.deepStrictEqual(fs.readdirSync(path.join(a.dir, 'data')).sort(), ['kuma.db', 'kuma.db-shm', 'kuma.db-wal'], 'no copy left in data/');
  fs.writeFileSync(path.join(a.root, 'bad.db.gz'), dump('the dump the app does not start on'));
  r = bash(`uptimekuma_import_db ${a.root}/bad.db.gz`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts, FAIL: 'newdb' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /The app did not start on bad\.db\.gz: the database of monitors is as it was\./);
  assert.strictEqual(live(), before, 'the old files back, as they were');
  assert.deepStrictEqual(fs.readdirSync(path.join(a.dir, 'data')).sort(), ['kuma.db', 'kuma.db-shm', 'kuma.db-wal']);
  assert.match(r.calls, /ddev start -y\n(?:.*\n)*ddev stop\n(?:.*\n)*ddev start -y/, 'stopped, and started again on the old files');
});

test('the builder takes the releases and the runtimes it is proven on, and the flags of every builder', () => {
  const args = read('scripts/args/arg-uptime-kuma.sh');
  const parser = args.slice(args.indexOf('\n', args.indexOf('<<ARGEOF')) + 1, args.lastIndexOf('\nARGEOF')).replace(/\$\{[a-z_]+\}/g, '');
  const py = `import argparse, json, sys\nparser = argparse.ArgumentParser()\n${parser}\nprint(json.dumps(vars(parser.parse_args(sys.argv[1:]))))`;
  const parse = (...argv: string[]) => spawnSync('python3', ['-I', '-c', py, ...argv], { encoding: 'utf8' });
  const ok = parse('monitors', '--release', '1.23.17', '--runtime', 'kubernetes', '-i', '-a', '-l');
  assert.strictEqual(ok.status, 0, ok.stderr);
  assert.deepStrictEqual(JSON.parse(ok.stdout), { PROJECT_NAME: 'monitors', RELEASE: '1.23.17', RUNTIME: 'kubernetes', install: true, add_users: true, launch: true });
  assert.deepStrictEqual([JSON.parse(parse('monitors').stdout).RUNTIME, JSON.parse(parse('monitors').stdout).RELEASE], ['_none_', '2.5.12']);
  assert.notStrictEqual(parse('monitors', '--runtime', 'lando').status, 0, 'a runtime it is not proven on');
  assert.notStrictEqual(parse('monitors', '--release', '2.0.0').status, 0, 'a release it does not run');
  assert.match(read('scripts/functions/fun-uptime-kuma.sh'), /^readonly UPTIME_KUMA_RUNTIMES='ddev docker podman kubernetes';$/m);
  assert.match(read('scripts/functions/fun-uptime-kuma.sh'), /^readonly UPTIME_KUMA_RELEASES='2\.5\.12 1\.23\.17';$/m);
});

test('the first feature names no product or platform in the words of a step, and deletes what it adds', () => {
  const feature = read('testing/site.feature');
  const steps = feature.split('\n').filter((l) => /^\s*(Given|When|Then|And|But) /.test(l));
  assert.ok(steps.length >= 12);
  for (const s of steps) assert.doesNotMatch(s.replace(/"[^"]*"/g, '""'), /kuma|drupal|wordpress|joomla|python|node/i, s);
  const added = [...feature.matchAll(/add a push monitor named "([^"]+)"/g)].map((m) => m[1]);
  for (const name of added) assert.ok(feature.includes(`delete the "${name}" monitor`), `${name} is deleted by its scenario`);
});
