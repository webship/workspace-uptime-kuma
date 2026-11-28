#!/usr/bin/env bash

argparse "$@" <<ARGEOF || exit 1
parser.add_argument('PROJECT_NAME',
                    help='The name of the project: its folder, and its project on the container runtime.')
parser.add_argument('--release',
                    dest='RELEASE',
                    default='2.5.12',
                    choices=['2.5.12', '1.23.17'],
                    help='The release of Uptime Kuma to run: 2.5.12 (the default, the latest stable) or 1.23.17 (the last of the 1.x line), each from its official image pinned by digest.')
parser.add_argument('--runtime',
                    dest='RUNTIME',
                    default="_none_",
                    choices=['ddev', 'docker', 'podman', 'kubernetes'],
                    help='The container runtime to build on: ddev (the default, or container.runtime of settings.yml), docker (Docker Compose), podman or kubernetes.')
parser.add_argument('-i', '--install',
                    action='store_true',
                    default=False,
                    help="Start the app, choose its database (SQLite, on 2.x) and check that it answers at its address: https://<name>.ddev.site on DDEV, a port of this machine on Docker Compose and Podman, a port of the node on Kubernetes.")
parser.add_argument('-a', '--add-users',
                    action='store_true',
                    default=False,
                    help="Make its one account too, through the app's own first run: the admin \"admin\" with the workspace's password, which is never printed (cmd-tools-add-users.sh <name> uptimekuma does it later).")
parser.add_argument('-l', '--launch',
                    action='store_true',
                    default=False,
                    help='Open the app in a browser when it is ready.')
ARGEOF
