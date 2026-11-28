---
name: uptime-kuma-scenarios
description: The phrases of the Uptime Kuma step pack (@webship-js/uptime-kuma-steps) for webship-js scenarios of an Uptime Kuma monitoring app built in the container-based Webship Workspace (DDEV by default) with cmd-uptime-kuma-project.sh — signing in through the login form, push and HTTP monitors added and read by their badge, pushes, heartbeats and uptime, the dashboard's list, filters, counts, events and toasts, status pages read signed out, maintenance started and ended, and the traps of the two lines, 2.x and 1.23. Use when writing or fixing scenarios for such an app.
---

# Scenarios for an Uptime Kuma app

An Uptime Kuma app draws every page in the browser and fills it over a socket: a monitor is named by its name and read
from its badge (Up, Down, Pending, Maintenance), a change shows a toast that is read by its text, and a pause or a
delete asks first in a Confirm modal, which the steps answer. The steps wait on the app's socket, its checks and its
pushes, never for a fixed time. The workspace is container-based (DDEV by default).

## The book

For any automated functional testing in this work (a Gherkin feature, a step definition, choosing a
step, a test run and its failures), read the book *Automated Functional Testing Recipes* first.

- **Where.** Use the first that exists: `.claude/automated-functional-testing-recipes/` in the project,
  `~/.claude/automated-functional-testing-recipes/` (installed by webship/webship-js-ai-agent,
  webship/webship-js-skills or webship/ai-agents), or
  https://github.com/webship/webship-js-ai-agent/tree/2.0.x/automated-functional-testing-recipes
- **How.** Its `README.md` first, then the chapter that matches the task (one file per chapter,
  named by its subject), not the single complete file.
- **Which wins.** The installed webship-js package and the step pack are the source of truth for
  step phrasing. When they differ from the book, follow them and say so.
- **For Uptime Kuma.** Start with `ch07-waiting-dynamic-content.md` (a state that changes at a check or a push, and
  pages filled over a socket), `ch27-testing-spa.md` (pages drawn in the browser) and
  `ch10-authentication-authorization.md` (the login form, and a session kept by a token).

## Setting it up

`bash cmd-tools-testing.sh <app>` in the app's sites folder adds webship-js, the pack, the account `admin` (its
password from `UPTIME_KUMA_ADMIN_PASSWORD`), the app's address and a first feature.
`bash cmd-tools-testing.sh <app> --list-steps` lists every phrase.

## The phrases

Signing in:

- `When I sign in to the monitoring dashboard as "admin"`: the login form, as a person fills it.
- `Given I am signed in to the monitoring dashboard as "admin"`: with the token of the first sign-in of the run, faster,
  for every other scenario.
- `When I sign out of the monitoring dashboard`, `Then I should be signed out of the monitoring dashboard`.
- `Then the login form should say "Incorrect username or password."`: after a wrong password typed with webship-js's
  fill steps.

Monitors:

- `When I add a push monitor named "Webship test push"`, `When I add an HTTP monitor named "Webship test page" for
  "http://localhost:3001"`: the app's own address in its container is `http://localhost:3001`.
- `Then the "Webship test push" monitor should be up` (or down, pending, under maintenance).
- `When the "Webship test push" monitor gets a push up`, `When the "Webship test push" monitor gets a push down with the
  message "Queue full"`.
- `When I pause the "Webship test push" monitor`, `Then the "Webship test push" monitor should be paused`, `When I resume
  the "Webship test push" monitor`, `When I delete the "Webship test push" monitor`.
- `Then the "Webship test page" monitor should have at least 2 heartbeats`, `Then the 24-hour uptime of the "Webship test
  page" monitor should be "100%"`.

The dashboard:

- `When I search the monitors for "Webship test"`, `When I filter the monitors by "Paused"`.
- `Then the monitor list should show "Webship test push"`, `Then the monitor list should not show "Webship test push"`.
- `Then the dashboard should count 1 monitor up`, `Then the important events should show "Webship test push"`.
- `Then I should see the toast "Added Successfully."`, `When I close the toast "[Webship test push] [DOWN] Queue full"`.

Status pages and maintenance (made in the app first, or by the scenarios of the project):

- `When I open the "shop" status page`: by its slug, signed in or not.
- `Then the status page should say "All Systems Operational"`, `Then the status page should list the "Kuma itself"
  monitor with the uptime "100%"`.
- `When I start the "Database upgrade" maintenance`, `Then the "Database upgrade" maintenance should be active`,
  `Then the status page should show the maintenance "Database upgrade"`, `When I end the "Database upgrade"
  maintenance`.

## The traps

- A monitor's state changes at its next check or at a push: the state steps wait up to its interval and 15 seconds,
  and a maintenance shows on a monitor at its next check.
- A paused monitor keeps the badge of its last state; read `should be paused`, not its badge.
- Toasts of success leave by themselves after about 5 seconds: read one in the step after what it is about. The ones
  of a down event stay until they are closed.
- A status page reads its monitors when it loads: the steps load it again until it says what they wait for.
- Uptime Kuma 2.5 raises "this.$t is not a function" in the browser after it saves a monitor, an error of its own: a
  scenario that adds one carries `@js-warn` with a comment saying why.
- The login button says "Log in" on 2.x and "Login" on 1.23.
- What a scenario adds is test content: monitors named "Webship test …", deleted before the scenario ends. Two monitors
  of one name make the steps refuse.

## Examples

- `examples/sign-in.feature`: the login form, a wrong password, the sign-out.
- `examples/push-monitor.feature`: a push monitor up at a push, down at a failed one with its toast, paused and
  resumed, deleted.
- `examples/http-monitor.feature`: an HTTP monitor of the app itself up at its first check, found by the search and the
  filters, counted on the dashboard, deleted.

Run one with `bash cmd-tools-testing.sh <app> --run --path tests/features/push-monitor.feature`.
