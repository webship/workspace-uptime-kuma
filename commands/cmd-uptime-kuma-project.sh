#!/usr/bin/env bash

# workspace-name: Uptime Kuma (monitoring)

# Installed by the Uptime Kuma plugin (plugins.sh --install uptime-kuma); __WORKSPACE__ is the workspace it was
# installed into.
#
# Run Uptime Kuma, the self-hosted monitoring tool, from its official image pinned by digest (2.5.12, or 1.23.17 with
# --release) in a container of its own, its data in the project's data/ folder. With --install the app is started, its
# database chosen (SQLite) and checked; with --add-users its one account, the admin, is made through the app's own
# first run. The workspace is container-based (DDEV by default, at https://<name>.ddev.site); --runtime docker, podman
# or kubernetes builds it on Docker Compose, Podman or a Kubernetes cluster instead, at the address that runtime gives.

# Bootstrap.
# Find the workspace tooling from this script, so a fresh clone needs no setup.
WORKSPACE_SCRIPTS="${WORKSPACE_SCRIPTS:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../core/scripts" && pwd)}";
source ${WORKSPACE_SCRIPTS}/bootstrap.sh || exit 1 ;

# Load workspace settings.
eval $(parse_yaml ${WORKSPACE_CONFIG}/workspace.__WORKSPACE__.settings.yml);

# Distribution.
distribution_name="uptimekuma";
distribution_title="Uptime Kuma";
distribution_webroot="data";

ARGPARSE_DESCRIPTION="Build an ${distribution_title} app in __WORKSPACE__"
# The args file comes with the plugin: core/scripts/plugins/uptime-kuma/ is where plugins.sh --install puts it.
source ${WORKSPACE_SCRIPTS}/plugins/uptime-kuma/args/arg-uptime-kuma.sh || exit 1 ;

shift $#;

uptimekuma_build ;
