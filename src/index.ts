/**
 * Uptime Kuma for Webship Workspace: a plugin for Uptime Kuma, the self-hosted monitoring tool.
 *
 * What the package carries is placed by the installer from the manifest: the builder in the sites folders, its
 * functions, argparse and machine files (the app's compose service on DDEV, the two scripts the builder runs in the
 * app's own container, a first feature) under core/scripts/plugins/uptime-kuma/, its settings template in
 * core/config/, its AI items (ai/) in the AI folders. The builder runs Uptime Kuma from its official image, pinned by
 * digest (2.5.12, or 1.23.17 with --release), in a container of its own, its data in the project's data/ folder, and
 * does the app's first run itself (SQLite, then its admin). The app's SQLite database is the plugin's to copy and put
 * back (the core's database hook). The step pack (@webship-js/uptime-kuma-steps) goes into the testing setup of such
 * an app with the core's `cmd-tools-testing.sh <project>`. The dashboard needs nothing drawn for it: the builder is in
 * the Build list because it is a cmd-*-project.sh, the row menus are the core's, the AI items are listed like any
 * other. What register() adds is what the assistant is told.
 *
 * Everything the dashboard is asked for goes through `api`; this package requires nothing from the dashboard's own
 * files, so it can be installed from npm and removed without a trace.
 */

import type { PluginApi } from '@webship.co/workspace-plugin-api';

/** The plugin's name, as the installer and the manifest know it. */
export const PLUGIN = 'uptime-kuma';

/** The name its functions and its claim on a project carry (a bash function takes no dash): uptimekuma_*. */
export const PLATFORM = 'uptimekuma';

/** The commands the installer places in every sites folder. */
export const COMMANDS = ['cmd-uptime-kuma-project.sh'];

/** The agents the installer places in the AI Agents folder. */
export const AGENTS = ['uptime-kuma-app-builder', 'uptime-kuma-tester'];

/** The skill the installer places in the AI Skills folder (a folder each, with its SKILL.md). */
export const SKILLS = ['uptime-kuma-scenarios'];

/** The slash command the installer places in the AI Commands folder. */
export const AI_COMMANDS = ['uptime-kuma-test'];

/** The prompts the installer places in the AI Prompts folder: whole launch commands for a new session. */
export const PROMPTS = ['uptime-kuma-build-and-test', 'uptime-kuma-scenarios-for-an-app'];

/** What the assistant is told about Uptime Kuma in this workspace. */
export function assistantContext(): string {
  return [
    'Uptime Kuma (a plugin, @webship.co/workspace-uptime-kuma): its builder runs Uptime Kuma, the self-hosted monitoring tool, from its',
    'official image in a container of its own, with `bash cmd-uptime-kuma-project.sh <name> --install --add-users` from a sites folder',
    '(dev, test, sandboxes, demos): Uptime Kuma 2.5.12 pinned by digest (`--release 1.23.17` for the 1.x line), at https://<name>.ddev.site.',
    'The builder does the app\'s first run itself: SQLite as its database, then its one account, the admin "admin" with the workspace\'s',
    'password (never printed); the update check is off unless core/config/plugin.uptime-kuma.settings.yml keeps it. The app\'s data is the',
    'project\'s <name>/data/ folder, so the row\'s Backup archives it; beside the archive the plugin writes a consistent copy of the SQLite',
    'database (<archive>-db.db.gz, taken by the app\'s own SQLite with VACUUM INTO), which a Restore puts back over the archive\'s copy, after',
    'checking it (never a 2.x database into 1.23). `--runtime docker`, `podman` or `kubernetes` builds it on Docker Compose, Podman or a',
    'Kubernetes cluster instead of DDEV, at the address that runtime gives (the build prints it).',
    '`bash cmd-tools-testing.sh <name>` sets up webship-js with the step pack @webship-js/uptime-kuma-steps on such an app: its steps sign in',
    'through the login form, add push and HTTP monitors and read their states, push to a push monitor, read the dashboard, its toasts,',
    'its status pages and its maintenance, and wait on the app\'s socket, never for a fixed time.',
    `For building or fixing an Uptime Kuma app (its container, its data, its database, its admin), hand over to the agent \`${AGENTS[0]}\`; for testing one, to \`${AGENTS[1]}\`.`,
    `The plugin also places the skill ${SKILLS.map((a) => `\`${a}\``).join(', ')} (the step pack's phrases) in ai-skills/,`,
    `the command ${AI_COMMANDS.map((a) => `\`/${a} <app>\``).join(', ')} in ai-commands/ and the prompts ${PROMPTS.map((a) => `\`${a}\``).join(' and ')} in ai-prompts/.`,
    'Never run node, npm or sqlite3 on the host for a project: the builder runs what it needs in the app\'s own container.',
  ].join(' ');
}

export function register(api: PluginApi): void {
  api.addAssistantContext(assistantContext);
}
