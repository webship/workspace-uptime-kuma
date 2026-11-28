#!/usr/bin/env bash

# Uptime Kuma for the Webship Workspace: run Uptime Kuma, the self-hosted monitoring tool, from its official image
# pinned by digest in a container of its own, its data in the project's data/ folder; do its first run (SQLite, then
# its one account); copy its SQLite database and put a copy back; and wire the Uptime Kuma step pack into the testing
# setup of that app.
#
# Placed by `plugins.sh --install uptime-kuma` in core/scripts/plugins/uptime-kuma/functions/, where bootstrap sources
# it after the core's own functions. Everything runs in containers, never on the host: what the builder asks of the
# app (its first run, a copy of its database, a check of one) runs in the app's own container, with the image's own
# node, socket.io-client and SQLite (uptime-kuma-setup.js and uptime-kuma-db.js, beside this folder).
#
# The data is the project's: <project>/data is the app's DATA_DIR (/var/www/html/data in its container, on every
# runtime), as Uptime Kuma's own compose.yaml keeps it (./data:/app/data). The row's Backup, which archives the
# project's folder, holds it: the SQLite database (kuma.db, with the -wal and -shm the app has open) and the images
# uploaded to it. The archive's database files are the live ones, taken as they were mid-write. So the plugin declares
# the core's database hook (webship/workspace#937, core 1.0.42): uptimekuma_export_db writes a consistent copy beside
# the archive (VACUUM INTO, by the app's own SQLite, gzipped), and uptimekuma_import_db puts one back after checking it;
# a Restore from the backups list takes that copy over the archive's database files.
#
# The runtimes:
#   - DDEV (the default): a generic project whose web container keeps the mail catcher; the app is a service of the
#     project (.ddev/docker-compose.uptime-kuma.yaml) that runs as the project's user, and the router sends the
#     project's address to it.
#   - Docker Compose, Podman and Kubernetes (--runtime docker, podman, kubernetes): the core's runtime layer
#     (webship/workspace#694, #841): the app's image as the stack (rt_stack image), the app as the web container's own
#     server (rt_serve), run as the host user under the image's own init.
# Lando and Docksal are not proven for it yet: asked for one, the builder says so and changes nothing.
#
# The names the core's tools look for:
#   set_uptimekuma_users          the one account                       (cmd-tools-add-users.sh <project> uptimekuma)
#   add_uptimekuma_users          make it through the app's first run    (the same tool, and --add-users)
#   cancel_uptimekuma_users       says that the one account stays        (cmd-tools-cancel-users.sh <project> uptimekuma)
#   testing_configure_uptimekuma  the step pack in the testing stack     (cmd-tools-testing.sh <project>)
#   uptimekuma_is_project, uptimekuma_export_db, uptimekuma_import_db, uptimekuma_db_extension
#                                 the database hook                      (the row's Backup and Restore)

# The step pack an app is tested with, the release line it is required at, and the webship-js it needs (2.0.20 fills
# the one field shown when a label names several, as on Uptime Kuma's monitor form).
readonly UPTIME_KUMA_STEPS_PACKAGE='@webship-js/uptime-kuma-steps';
readonly UPTIME_KUMA_STEPS_VERSION='^2.0.0';
readonly UPTIME_KUMA_WEBSHIP_JS_VERSION='^2.0.20';

# The releases the builder runs, each from its official image, pinned by digest, by its whole name (Podman resolves no
# short name without a terminal to ask at): the latest stable, the default, and the last of the 1.x line.
readonly UPTIME_KUMA_RELEASE='2.5.12';
readonly UPTIME_KUMA_RELEASES='2.5.12 1.23.17';
readonly UPTIME_KUMA_IMAGE_2_5_12='docker.io/louislam/uptime-kuma@sha256:8e4b6bef96417ec98a35dc103c99cc64fc229a01e584e56d95d9004d2003c02a';
readonly UPTIME_KUMA_IMAGE_1_23_17='docker.io/louislam/uptime-kuma@sha256:3d632903e6af34139a37f18055c4f1bfd9b7205ae1138f1e5e8940ddc1d176f9';

# The port the app listens on in its container, the project's folder of its data, the builder's own folder, and where
# a container of the app has the project, on every runtime.
readonly UPTIME_KUMA_PORT='3001';
readonly UPTIME_KUMA_DATA='data';
readonly UPTIME_KUMA_OWN='.webship-uptime-kuma';
readonly UPTIME_KUMA_IN='/var/www/html';

# The extension of the plugin's own dumps: the app's SQLite database, gzipped.
readonly UPTIME_KUMA_DB_EXTENSION='.db.gz';

# The runtimes an app is built on.
readonly UPTIME_KUMA_RUNTIMES='ddev docker podman kubernetes';

# The one account, the one a scenario signs in as: Uptime Kuma keeps a single account, its admin, made at its first run
# (it has no mail). Accounts are configuration, made once on the app; a test suite never creates or deletes one.
function set_uptimekuma_users() {
  users=(admin);
  user_admin_name='admin' ; user_admin_mail='' ; user_admin_password='dD.123123ddd' ; user_admin_role='admin' ;
}

# The image of a release, pinned by digest; nothing for a release the builder does not run.
function uptimekuma_image() {
  case "${1:-}" in
    2.5.12) echo "${UPTIME_KUMA_IMAGE_2_5_12}" ;;
    1.23.17) echo "${UPTIME_KUMA_IMAGE_1_23_17}" ;;
    *) return 1 ;;
  esac
}

# The release of the app in this folder, as the builder wrote it.
function uptimekuma_release() {
  local release ;
  release="$(cat "${1:-.}/${UPTIME_KUMA_OWN}/release" 2> /dev/null)" ;
  echo "${release:-${UPTIME_KUMA_RELEASE}}" ;
}

# The plugin's own settings (core/config/plugin.uptime-kuma.settings.yml): whether an app it makes keeps Uptime Kuma's
# update check ("off" by default here).
function uptimekuma_setting() {
  local key="$1" default="$2" file="${WORKSPACE_CONFIG:-}/plugin.uptime-kuma.settings.yml" value="" ;
  [ -f "${file}" ] && value="$(sed -n "s/^[[:space:]]*${key}:[[:space:]]*[\"']\{0,1\}\([A-Za-z]*\)[\"']\{0,1\}[[:space:]]*\(#.*\)\{0,1\}$/\1/p" "${file}" | head -1)" ;
  echo "${value:-${default}}" ;
}

# The runtime of the project in this folder, or of a new build (--runtime, else the workspace's setting, else DDEV).
function uptimekuma_runtime() {
  if declare -f runtime_of > /dev/null ; then runtime_of ; else echo 'ddev' ; fi
}

# The address of the app in this folder, as its runtime gives it. Asked after `ddev config`.
function uptimekuma_url() {
  if declare -f rt_url > /dev/null ; then rt_url ; else echo "https://${PROJECT_NAME}.ddev.site" ; fi
}

# Is this folder a project of the Uptime Kuma builder? On DDEV it leaves .ddev/config.uptime-kuma.yaml in it; on another
# runtime it claims the project (`platform: uptimekuma` in the x-webship block).
function uptimekuma_is_project() {
  local project_path="$1";
  [ -f "${project_path}/.ddev/config.uptime-kuma.yaml" ] && return 0 ;
  declare -f rt_is_platform > /dev/null && rt_is_platform "${project_path}" uptimekuma ;
}

# The service the app runs in: on DDEV its own, on another runtime the web container.
function uptimekuma_service() {
  if [ "$(uptimekuma_runtime)" = 'ddev' ] ; then echo 'uptime-kuma' ; else echo 'web' ; fi
}

# A command in the app's container, from its folder (/app), its input passed on.
function uptimekuma_exec() {
  ddev exec -s "$(uptimekuma_service)" -d /app "$@" ;
}

# One of the plugin's scripts, run in the app's container with the image's own node: the plugin's current copy goes
# into the project's own folder first (the container has the project, not the workspace's tooling). Run in the
# project's folder.
function uptimekuma_node() {
  local script="$1" from ; shift ;
  from="${WORKSPACE_SCRIPTS}/plugins/uptime-kuma/${script}" ;
  if [ -f "${from}" ] ; then
    mkdir -p -m 700 "${UPTIME_KUMA_OWN}" && cp "${from}" "${UPTIME_KUMA_OWN}/${script}" || return 1 ;
  fi
  if [ ! -f "${UPTIME_KUMA_OWN}/${script}" ] ; then
    echo "${script} is not in ${from%/*}: install the plugin (plugins.sh --install uptime-kuma)." >&2 ;
    return 1 ;
  fi
  uptimekuma_exec node "${UPTIME_KUMA_IN}/${UPTIME_KUMA_OWN}/${script}" "$@" ;
}

# Wait until the app answers its first page (a page, or a redirect to one of its own), asked in its container.
function uptimekuma_wait() {
  local attempt code ;
  for attempt in $(seq 1 150) ; do
    code="$(uptimekuma_exec "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${UPTIME_KUMA_PORT}/" < /dev/null 2> /dev/null | tr -d '\r' | grep -o '[0-9][0-9][0-9]' | tail -1)" ;
    case "${code}" in 200|302) return 0 ;; esac
    sleep 2 ;
  done
  echo "The app does not answer at http://127.0.0.1:${UPTIME_KUMA_PORT}/ in its container." ;
  return 1 ;
}

# Does the app answer on its socket, as its pages talk to it? After a start, 2.5 takes connections a while before it
# handles their events (uptime-kuma-setup.js ready).
function uptimekuma_ready() {
  uptimekuma_node uptime-kuma-setup.js ready < /dev/null > /dev/null 2>&1 ;
}

# Is the app of the project in this folder running? Its container answers.
function uptimekuma_running() {
  uptimekuma_exec true < /dev/null > /dev/null 2>&1 ;
}

# The app's first run, through its own ways in, in its container (uptime-kuma-setup.js): `database` chooses its
# database (SQLite, on 2.x); `admin` makes its one account too (or signs in to it, when the app has it) and sets its
# update check as the plugin's settings say. The password goes to the script on its input, from the environment of one
# python3, never on a command line, and is never printed.
function uptimekuma_first_run() {
  local what="$1" check ;
  set_uptimekuma_users ;
  check="$(uptimekuma_setting check_update off)" ;
  UPTIME_KUMA_SETUP_PASSWORD="${user_admin_password}" python3 -c 'import json, os, sys; print(json.dumps({"username": sys.argv[1], "password": os.environ["UPTIME_KUMA_SETUP_PASSWORD"], "checkUpdate": sys.argv[2] == "on"}))' \
    "${user_admin_name}" "${check}" | uptimekuma_node uptime-kuma-setup.js "${what}" ;
}

# The builder's own folder in the project (only you can read it): the release it runs, and the scripts it runs in the
# app's container.
function uptimekuma_write_own() {
  local project_path="$1" release="$2" from="${WORKSPACE_SCRIPTS}/plugins/uptime-kuma" script ;
  mkdir -p -m 700 "${project_path}/${UPTIME_KUMA_OWN}" || return 1 ;
  echo "${release}" > "${project_path}/${UPTIME_KUMA_OWN}/release" || return 1 ;
  for script in uptime-kuma-setup.js uptime-kuma-db.js ; do
    if [ ! -f "${from}/${script}" ] ; then
      echo "${script} is not in ${from}: install the plugin (plugins.sh --install uptime-kuma)." ;
      return 1 ;
    fi
    cp "${from}/${script}" "${project_path}/${UPTIME_KUMA_OWN}/${script}" || return 1 ;
  done
}

# What DDEV is told: the app's service (the plugin's docker-compose.uptime-kuma.yaml), its image in .env, and the mark
# that makes it a project of this builder.
function uptimekuma_write_ddev_config() {
  local project_path="$1" image="$2" release="$3" from="${WORKSPACE_SCRIPTS}/plugins/uptime-kuma" ;
  if [ ! -f "${from}/docker-compose.uptime-kuma.yaml" ] ; then
    echo "docker-compose.uptime-kuma.yaml is not in ${from}: install the plugin (plugins.sh --install uptime-kuma)." ;
    return 1 ;
  fi
  mkdir -p "${project_path}/.ddev" || return 1 ;
  cp "${from}/docker-compose.uptime-kuma.yaml" "${project_path}/.ddev/docker-compose.uptime-kuma.yaml" || return 1 ;
  printf 'UPTIME_KUMA_IMAGE=%s\n' "${image}" > "${project_path}/.ddev/.env" || return 1 ;
  cat > "${project_path}/.ddev/config.uptime-kuma.yaml" <<YAMLEOF
# An Uptime Kuma app in this project (Uptime Kuma ${release}): its service (docker-compose.uptime-kuma.yaml), its image
# in .env, its data in ../${UPTIME_KUMA_DATA}/. Written by the Uptime Kuma builder of the workspace; build again rather
# than editing by hand.
YAMLEOF
}

# The command the web container runs on another runtime: the app from its own folder, its data in the project's.
function uptimekuma_serve_line() {
  echo "cd /app && export DATA_DIR=${UPTIME_KUMA_IN}/${UPTIME_KUMA_DATA}/ UPTIME_KUMA_PORT=${UPTIME_KUMA_PORT} TZ=Etc/UTC && exec node server/server.js" ;
}

# On another runtime than DDEV: the plugin's claim, the app's image as the stack, and the app as the web container's
# own server.
function uptimekuma_runtime_config() {
  local image="$1" ;
  rt_claim uptimekuma || return 1 ;
  rt_stack image "${image}" || return 1 ;
  # The image starts through dumb-init and, on 1.23, its entrypoint.sh, which changes the owner of /app/data (only root
  # may): its own init is kept, without entrypoint.sh, so the runtime's start runs as it is. Its HEALTHCHECK runs
  # extra/healthcheck from /app, a folder the web container does not start in: the same check by its path, given time
  # to start (on Podman a first failure would mark the container unhealthy and stop the start).
  printf '%s\n' "# Uptime Kuma's image starts through dumb-init (and entrypoint.sh on 1.23): its own init kept, without entrypoint.sh." \
    'ENTRYPOINT ["/usr/bin/dumb-init", "--"]' \
    "# Uptime Kuma's own healthcheck, by its path, given time to start (on Podman a first failure would mark the container unhealthy)." \
    'HEALTHCHECK --start-period=300s --interval=10s --timeout=10s --retries=3 CMD /app/extra/healthcheck' \
    | rt_web_build uptime-kuma || return 1 ;
  rt_serve "${UPTIME_KUMA_PORT}" "$(uptimekuma_serve_line)" ;
}

# Into the project of this builder named PROJECT_NAME, from its folder.
function uptimekuma_enter_project() {
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  if ! uptimekuma_is_project "${project_path}" ; then
    echo "${doc_name}/${PROJECT_NAME} is not a project of the Uptime Kuma builder." ;
    return 1 ;
  fi
  cd "${project_path}" || return 1 ;
}

# Make the one account through the app's first run, as its own setup page does: the admin, with the workspace's
# password (never printed). When the app has it already, it says so and checks that the password signs it in. Either
# way the app gets its test settings.
function add_uptimekuma_users() {
  uptimekuma_enter_project || return 1 ;
  local status ;
  set_uptimekuma_users ;
  echo " ---------------------------------------------------------------- ";
  echo "      User name: ${user_admin_name}";
  echo "      User role: ${user_admin_role} (the app's one account)";
  echo "  User password: the workspace's (set_uptimekuma_users), not printed";
  echo " ================================================================= ";
  uptimekuma_first_run admin ;
  status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Uptime Kuma keeps one account, its admin: there is no other to keep from signing in, and that one cannot be.
function cancel_uptimekuma_users() {
  uptimekuma_enter_project || return 1 ;
  set_uptimekuma_users ;
  echo "  ${user_admin_name}: Uptime Kuma keeps one account, its admin, which can be neither removed nor kept from signing in. Nothing was changed." ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return 0 ;
}

# Build an app from nothing: the project and its container, its own folder, and with --install the app served, its
# database chosen and checked, and with --add-users its one account.
function uptimekuma_build() {
  trim_project_name ;
  local base_url runtime release image ;
  runtime="$(uptimekuma_runtime)" ;
  release="${RELEASE:-${UPTIME_KUMA_RELEASE}}" ;
  if ! image="$(uptimekuma_image "${release}")" ; then
    echo "Uptime Kuma ${release} is not a release this builder runs: --release ${UPTIME_KUMA_RELEASES// / or }. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${RUNTIME:-_none_}" != '_none_' ] && [ "${RUNTIME}" != "${runtime}" ] ; then
    echo "--runtime ${RUNTIME} needs a Webship Workspace with the container runtimes (webship/workspace#694): update the workspace, or build on DDEV." ;
    exit 1 ;
  fi
  case " ${UPTIME_KUMA_RUNTIMES} " in
    *" ${runtime} "*) ;;
    *) echo "An Uptime Kuma app builds on DDEV, Docker Compose, Podman and Kubernetes for now (--runtime ddev, docker, podman or kubernetes), not on ${runtime}: that runtime is not proven for it yet. Nothing was changed." ; exit 1 ;;
  esac
  if ! declare -F export_project_db > /dev/null ; then
    echo "An Uptime Kuma app keeps its database in its own SQLite, which the row's Backup and Restore reach through the core's database hook: it needs Webship Workspace 1.0.42 or newer (webship/workspace#937). Update the workspace. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${runtime}" != 'ddev' ] && ! declare -f rt_serve > /dev/null ; then
    echo "Uptime Kuma on ${runtime} needs a Webship Workspace whose runtimes take an application's own image (webship/workspace#841): update the workspace, or build on DDEV." ;
    exit 1 ;
  fi
  if [ ${#PROJECT_NAME} -gt 40 ] || ! [[ "${PROJECT_NAME}" =~ ^[a-z0-9][a-z0-9-]*$ ]] ; then
    echo "The project name ${PROJECT_NAME} must be small letters, digits and dashes (its address and its containers take it). Nothing was changed." ;
    exit 1 ;
  fi
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  cd ${WORKSPACE_ROOT}/${doc_name} || exit 1 ;

  # A project of the same name goes first, with its containers and its data.
  drop_database ;
  rm -rf "${PROJECT_NAME:?}" ;
  mkdir -p "${PROJECT_NAME}/${UPTIME_KUMA_DATA}" ;
  cd "${project_path}" || exit 1 ;

  # A generic project without DDEV's database: the app's database is its own SQLite, in data/.
  ddev config --project-type=generic --webserver-type=generic --docroot="" --project-name=${PROJECT_NAME} \
    --omit-containers=db --auto < /dev/null || exit 1 ;
  # The address is the runtime's to say, once the project is configured.
  base_url="$(uptimekuma_url)" ;
  uptimekuma_write_own "${project_path}" "${release}" || exit 1 ;
  if [ "${runtime}" == 'ddev' ] ; then
    uptimekuma_write_ddev_config "${project_path}" "${image}" "${release}" || exit 1 ;
  else
    uptimekuma_runtime_config "${image}" || { echo "The app's stack could not be written through the runtime layer." ; exit 1 ; } ;
  fi

  if [ "${INSTALL}" == 'yes' ] || [ "${ADD_USERS}" == 'yes' ] ; then
    echo "Starting the app: Uptime Kuma ${release}${runtime:+ on ${runtime}}, its data in ${UPTIME_KUMA_DATA}/." ;
    ddev_up start -y < /dev/null || exit 1 ;
    uptimekuma_wait || exit 1 ;
    uptimekuma_first_run database < /dev/null || exit 1 ;
    if [ "${ADD_USERS}" == 'yes' ] ; then
      add_uptimekuma_users || exit 1 ;
    else
      echo "  Its one account is made on its first page, or with: bash cmd-tools-add-users.sh ${PROJECT_NAME} uptimekuma" ;
    fi
    echo "${doc_name} ${PROJECT_NAME} is served: Uptime Kuma ${release}, its data in ${UPTIME_KUMA_DATA}/." ;
    echo "Go to ${base_url}" ;
  else
    echo "${doc_name} ${PROJECT_NAME} is ready: Uptime Kuma ${release}, its data to be in ${UPTIME_KUMA_DATA}/." ;
    if [ "${runtime}" = 'ddev' ] ; then
      echo "Serve it with: cd ${PROJECT_NAME} && ddev start   (or build with --install)" ;
    else
      echo "Serve it with Start in its row of the dashboard (or build with --install)" ;
    fi
  fi

  if [ "${LAUNCH}" == 'yes' ] ; then
    ddev launch ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name};
}

# ---------------------------------------------------------------------------------------------------------------------
# The database hook (webship/workspace#937): the row's Backup and Restore ask these first, on every runtime.
# ---------------------------------------------------------------------------------------------------------------------

# The extension of the plugin's own dumps.
function uptimekuma_db_extension() {
  echo "${UPTIME_KUMA_DB_EXTENSION}" ;
}

# The app of the project in this folder answering, started when it is not (STARTED_FOR_DB says so, for a stop after).
function uptimekuma_up_for_db() {
  STARTED_FOR_DB='' ;
  uptimekuma_running && return 0 ;
  echo "The app of $(basename "$(pwd)") is not running: it is started for its database, and stopped again after." ;
  ddev start -y < /dev/null > /dev/null 2>&1 && uptimekuma_wait > /dev/null || { echo "The app of $(basename "$(pwd)") did not start." >&2 ; return 1 ; } ;
  STARTED_FOR_DB=yes ;
}

# Write the app's database to <file>: a consistent copy taken by the app's own SQLite while it runs (VACUUM INTO, which
# reads the database in one transaction), gzipped and checked. A name ending in .sql.gz (the safety dump before a remove
# or a clone asks for one) gets the same copy: the database is SQLite's own file, and uptimekuma_import_db reads it
# under any name. The rest of data/ (the images uploaded to the app) is not in it: the row's Backup archives the folder.
function uptimekuma_export_db() {
  local file="$1" project copy status=0 ;
  project="$(basename "$(pwd)")" ;
  if [ -z "${file}" ] ; then
    echo "uptimekuma_export_db: where to write the copy (a file)." >&2 ;
    return 1 ;
  fi
  if [ ! -f "${UPTIME_KUMA_DATA}/kuma.db" ] ; then
    echo "${project} has no database yet (${UPTIME_KUMA_DATA}/kuma.db): build it with --install, or start it once." >&2 ;
    return 1 ;
  fi
  uptimekuma_up_for_db || return 1 ;
  copy="${UPTIME_KUMA_DATA}/.webship-copy-$$.db" ;
  rm -f "${copy}" ;
  if uptimekuma_node uptime-kuma-db.js copy "${UPTIME_KUMA_IN}/${UPTIME_KUMA_DATA}/kuma.db" "${UPTIME_KUMA_IN}/${copy}" < /dev/null \
     && [ -s "${copy}" ] && [ "$(head -c 15 "${copy}")" = 'SQLite format 3' ] ; then
    gzip -c "${copy}" > "${file}" && gzip -t "${file}" || status=1 ;
  else
    status=1 ;
  fi
  rm -f "${copy}" ;
  [ -n "${STARTED_FOR_DB}" ] && ddev stop < /dev/null > /dev/null 2>&1 ;
  if [ "${status}" -ne 0 ] ; then
    echo "The database of ${project} could not be copied to ${file##*/}." >&2 ;
    rm -f "${file}" ;
    return 1 ;
  fi
  echo "The database of ${project} (Uptime Kuma $(uptimekuma_release), kuma.db) is in ${file}: a copy by its own SQLite (VACUUM INTO), gzipped." ;
}

# Put <file> back as the app's database, in this order:
#   1. checked first: gzipped (gzip's own check reads it to its end), SQLite's (its header), then by the app's own
#      SQLite in its container: whole (integrity_check), Uptime Kuma's (its tables), and one this release opens (1.23
#      cannot open a database of 2.x; 2.x migrates one of 1.23 as it starts). A file that is not leaves all as it was;
#   2. the app is stopped, so nothing has its database open, and the old database files (kuma.db and its -wal and -shm:
#      a -wal left beside another kuma.db would be read into it) are kept aside;
#   3. the copy takes kuma.db's place, and the app starts on it;
#   4. once the app answers (its pages, then its socket: 2.5 takes connections a while before it handles their events
#      after a start), the old files go; when it does not, they are put back and the app starts on them again.
# The rest of data/ (the images uploaded to the app) stays as it is.
function uptimekuma_import_db() {
  local file="$1" project release candidate before verdict f ;
  project="$(basename "$(pwd)")" ;
  release="$(uptimekuma_release)" ;
  if ! gzip -t "${file}" 2> /dev/null || [ "$(gunzip -c "${file}" 2> /dev/null | head -c 15)" != 'SQLite format 3' ] ; then
    echo "${file##*/} is not a copy of an Uptime Kuma database (a gzipped SQLite database, as the plugin's Backup writes it). Nothing was changed." >&2 ;
    return 1 ;
  fi
  mkdir -p "${UPTIME_KUMA_DATA}" || return 1 ;
  candidate="${UPTIME_KUMA_DATA}/.webship-restore-$$.db" ;
  if ! gunzip -c "${file}" > "${candidate}" ; then
    rm -f "${candidate}" ;
    echo "${file##*/} could not be read. Nothing was changed." >&2 ;
    return 1 ;
  fi
  if ! uptimekuma_up_for_db ; then
    rm -f "${candidate}" ;
    return 1 ;
  fi
  if ! verdict="$(uptimekuma_node uptime-kuma-db.js check "${UPTIME_KUMA_IN}/${candidate}" "${release}" < /dev/null 2>&1)" ; then
    rm -f "${candidate}" ;
    [ -n "${STARTED_FOR_DB}" ] && ddev stop < /dev/null > /dev/null 2>&1 ;
    # The check's own reason, without the runtime's line about the command that failed.
    echo "${verdict}" | tr -d '\r' | sed 's/\x1b\[[0-9;]*m//g' | grep -v 'Failed to execute command' >&2 ;
    echo "${file##*/} cannot be put back into ${project} (Uptime Kuma ${release}). Nothing was changed." >&2 ;
    return 1 ;
  fi
  # Its last line, without what a runtime's exec adds to it (Podman's compose colours its output).
  verdict="$(echo "${verdict}" | tr -d '\r' | sed 's/\x1b\[[0-9;]*m//g' | tail -1)" ;
  echo "This replaces the database of ${project} (Uptime Kuma ${release}, kuma.db) with ${file##*/}, ${verdict}; the rest of ${UPTIME_KUMA_DATA}/ stays as it is." ;
  if ! ddev stop < /dev/null > /dev/null 2>&1 ; then
    rm -f "${candidate}" ;
    echo "The app of ${project} could not be stopped. Nothing was changed." >&2 ;
    return 1 ;
  fi
  before="${UPTIME_KUMA_DATA}/.webship-before-restore" ;
  rm -rf "${before:?}" && mkdir -p "${before}" || { rm -f "${candidate}" ; return 1 ; } ;
  for f in kuma.db kuma.db-wal kuma.db-shm ; do
    [ -e "${UPTIME_KUMA_DATA}/${f}" ] && mv "${UPTIME_KUMA_DATA}/${f}" "${before}/${f}" ;
  done
  mv "${candidate}" "${UPTIME_KUMA_DATA}/kuma.db" || return 1 ;
  if ddev start -y < /dev/null > /dev/null 2>&1 && uptimekuma_wait > /dev/null && uptimekuma_ready ; then
    rm -rf "${before:?}" ;
    echo "The database of ${project} is now ${file##*/}." ;
    return 0 ;
  fi
  # The app did not answer on the copy: the old files back, as they were, and the app on them again.
  ddev stop < /dev/null > /dev/null 2>&1 ;
  for f in kuma.db kuma.db-wal kuma.db-shm ; do
    rm -f "${UPTIME_KUMA_DATA:?}/${f}" ;
    [ -e "${before}/${f}" ] && mv "${before}/${f}" "${UPTIME_KUMA_DATA}/${f}" ;
  done
  rmdir "${before}" 2> /dev/null ;
  ddev start -y < /dev/null > /dev/null 2>&1 && uptimekuma_wait > /dev/null && uptimekuma_ready ;
  echo "The app did not start on ${file##*/}: the database of ${project} is as it was." >&2 ;
  return 1 ;
}

# ---------------------------------------------------------------------------------------------------------------------
# The step pack in the testing stack
# ---------------------------------------------------------------------------------------------------------------------

# The step pack in the testing stack of an app of this builder. The core's testing_configure calls this in the project
# folder once webship-js is scaffolded and before the dependencies are installed; for a project that is not an app of
# this builder it changes nothing.
#
# It adds the pack to package.json, with the webship-js it needs; lists its step definitions in cucumber.js after
# webship-js's own; gives the suite the app's address where the scaffold has its placeholder; adds the account the
# scenarios name (worldParameters.users: admin, its password from the environment, the workspace's by default); and
# writes a first feature when the project has none. Every part is skipped when it is already done, so a second run adds
# what the first missed and never resets a suite.
function testing_configure_uptimekuma() {
  local project_path="$1";
  uptimekuma_is_project "${project_path}" || return 0 ;
  if [ ! -f "${project_path}/cucumber.js" ] || [ ! -f "${project_path}/package.json" ] ; then
    echo "  Uptime Kuma: cucumber.js is not here yet — run the testing setup again once webship-js is scaffolded." ;
    return 1 ;
  fi
  local address ;
  address="$(cd "${project_path}" && PROJECT_NAME="${PROJECT_NAME:-$(basename "${project_path}")}" uptimekuma_url)" ;

  echo "Adding the Uptime Kuma step pack (${UPTIME_KUMA_STEPS_PACKAGE} ${UPTIME_KUMA_STEPS_VERSION}).";

  python3 - "${project_path}" "${UPTIME_KUMA_STEPS_PACKAGE}" "${UPTIME_KUMA_STEPS_VERSION}" "${address}" "${UPTIME_KUMA_WEBSHIP_JS_VERSION}" <<'PYEOF' || return 1
import json, re, sys

project, pack, version, address, webship = sys.argv[1:6]

# package.json: the pack as a dev dependency, at the release line this plugin was proven on, and webship-js at the
# release the pack needs when the scaffold's is older (a range of 2.0.x below it).
pkg_file = project + '/package.json'
pkg = json.load(open(pkg_file))
changed = False
if pack not in pkg.get('dependencies', {}) and pack not in pkg.get('devDependencies', {}):
    pkg.setdefault('devDependencies', {})[pack] = version
    print('  package.json: %s %s' % (pack, version))
    changed = True
need = int(webship.rsplit('.', 1)[1])
for group in ('devDependencies', 'dependencies'):
    have = pkg.get(group, {}).get('webship-js')
    m = re.match(r'^[\^~]?2\.0\.(\d+)$', have or '')
    if m and int(m.group(1)) < need:
        pkg[group]['webship-js'] = webship
        print('  package.json: webship-js %s (the pack needs it; it was %s)' % (webship, have))
        changed = True
if changed:
    open(pkg_file, 'w').write(json.dumps(pkg, indent=2) + '\n')

cucumber_file = project + '/cucumber.js'
src = open(cucumber_file).read()
before = src

# The pack's step definitions after webship-js's own.
if ('node_modules/%s/' % pack) not in src:
    line = "'node_modules/%s/tests/step-definitions/**/*.js'," % pack
    core = re.search(r"^([ \t]*)'node_modules/webship-js/tests/step-definitions/[^']*',.*$", src, re.M)
    opening = re.search(r"^([ \t]*)require:[ \t]*\[[ \t]*$", src, re.M)
    if core:
        src = src[:core.end()] + '\n' + core.group(1) + line + src[core.end():]
    elif opening:
        src = src[:opening.end()] + '\n' + opening.group(1) + '  ' + line + src[opening.end():]
    else:
        sys.exit("  cucumber.js has no require list this can add to. Add this line to it:\n    " + line)
    print('  cucumber.js: the step definitions of %s' % pack)

# The account the scenarios name, in worldParameters (its password from the environment).
if not re.search(r"^\s*users:\s*\{", src, re.M):
    users = [
        "users: {",
        "  admin: { username: process.env.UPTIME_KUMA_ADMIN_USER || 'admin', password: process.env.UPTIME_KUMA_ADMIN_PASSWORD || 'dD.123123ddd' },",
        "},",
    ]
    wp = re.search(r"^([ \t]*)worldParameters:[ \t]*\{[ \t]*$", src, re.M)
    if wp:
        indent = wp.group(1) + '  '
        src = src[:wp.end()] + '\n' + '\n'.join(indent + line for line in users) + src[wp.end():]
        print('  cucumber.js: the account admin (UPTIME_KUMA_ADMIN_USER, UPTIME_KUMA_ADMIN_PASSWORD)')

# The address the suite opens when LAUNCH_URL is not set. On DDEV the router sends the project's address to the app's
# own service, so DDEV gives the web container no primary URL, and the scaffold's placeholder would be the suite's
# address: it becomes the app's. On another runtime the tests' container is given LAUNCH_URL, which wins.
placeholder = "process.env.LAUNCH_URL || 'http://localhost:8080'"
if address and placeholder in src:
    src = src.replace(placeholder, "process.env.LAUNCH_URL || '%s'" % address)
    print('  cucumber.js: the address of the app (%s)' % address)

if src != before:
    open(cucumber_file, 'w').write(src)
PYEOF

  # A first feature when the project has none yet.
  local feature="${WORKSPACE_SCRIPTS}/plugins/uptime-kuma/site.feature" ;
  if [ -f "${feature}" ] && [ ! -f "${project_path}/tests/features/site.feature" ] ; then
    mkdir -p "${project_path}/tests/features" && cp "${feature}" "${project_path}/tests/features/site.feature" \
      && echo "  tests/features/site.feature: a first feature for the app" ;
  fi
}
