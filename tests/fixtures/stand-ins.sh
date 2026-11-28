# Stand-ins for the commands the Uptime Kuma plugin's functions run, for its tests: ddev (and what it runs in the app's
# container: curl to the app, true, and the plugin's two node scripts), docker, podman, sleep and the core's helpers,
# each call written to $LOG. Nothing here reaches a container or the network, and nothing waits.
#   FAIL     down | copy | check | start | stop | newdb: that step fails (down: the app's container does not answer;
#            newdb: the app does not answer on a database put back, data/kuma.db holding "the dump")
#   SETUP    made (the default) | there | refused: what the app's first run answers for its account
#   STOPPED  yes: the app is not running until a `ddev start`

trim_project_name() { :; }
drop_database() { echo "drop_database" >> "${LOG}" ; }
ddev_up() { ddev "$@" ; }
sleep() { :; }
# The core's database hook (webship/workspace#937, core 1.0.42): its presence is what the builder asks for.
export_project_db() { echo "export_project_db $*" >> "${LOG}" ; }

# The project's folder for a path of the app's container (/var/www/html/…), and the app's state, kept beside the log.
in_project() { printf '%s' "${1#/var/www/html/}" ; }
app_state() { cat "${LOG%/*}/app-state" 2> /dev/null || { [ "${STOPPED:-}" = yes ] && echo stopped || echo running ; } ; }

ddev() {
  local all="$*" ;
  echo "ddev ${all}" >> "${LOG}" ;
  case "${all}" in
    "start -y"*) [ "${FAIL:-}" = start ] && return 1 ; echo running > "${LOG%/*}/app-state" ; return 0 ;;
    "stop"*) [ "${FAIL:-}" = stop ] && return 1 ; echo stopped > "${LOG%/*}/app-state" ; return 0 ;;
    "exec -s "*)
      { [ "${FAIL:-}" = down ] || [ "$(app_state)" = stopped ] ; } && return 1 ;
      case "${all}" in
        *"curl -s -o /dev/null -w"*)
          if [ "${FAIL:-}" = newdb ] && grep -qs 'the dump' data/kuma.db ; then printf '000' ; else printf '302' ; fi ;;
        *" true") ;;
        *"uptime-kuma-setup.js "*)
          local what="${all##* }" body ; body="$(cat)" ;
          echo "setup ${what} ${body}" >> "${LOG}" ;
          case "${what}" in
            database) ;;
            admin)
              case "${SETUP:-made}" in
                made) echo "  admin: made, the app's one account" ;;
                there) echo "  admin: the app has its one account already" ; echo "  admin: signs in with the workspace's password" ;;
                refused) echo "  The app has its one account already, and the workspace's password does not sign \"admin\" in." >&2 ; return 3 ;;
              esac
              echo "  the update check $(printf '%s' "${body}" | python3 -c 'import json, sys; print("on" if json.load(sys.stdin)["checkUpdate"] else "off")') (core/config/plugin.uptime-kuma.settings.yml)" ;;
          esac ;;
        *"uptime-kuma-db.js copy "*)
          [ "${FAIL:-}" = copy ] && return 1 ;
          local target source ; target="$(in_project "${all##* }")" ; source="$(in_project "$(printf '%s' "${all}" | awk '{print $(NF-1)}')")" ;
          printf 'SQLite format 3\000 a copy of %s\n' "${source}" > "${target}" ;;
        *"uptime-kuma-db.js check "*)
          [ "${FAIL:-}" = check ] && { echo "  It is a database of Uptime Kuma 2 (its table knex_migrations), which Uptime Kuma 1.23.17 cannot open." >&2 ; return 1 ; } ;
          echo "a database of Uptime Kuma 2.x: 2 monitors, 1 account" ;;
      esac ;;
  esac
  return 0 ;
}

docker() { echo "docker $*" >> "${LOG}" ; return 0 ; }
podman() { echo "podman $*" >> "${LOG}" ; return 0 ; }
