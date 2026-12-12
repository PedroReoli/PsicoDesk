# shellcheck shell=bash

# Keep the PostgreSQL session open across host-side operations.
open_psql_session() {
  coproc PSQL_SESSION { exec "$@"; }
  psql_pid=$PSQL_SESSION_PID
  exec {psql_input}>&"${PSQL_SESSION[1]}" {psql_output}<&"${PSQL_SESSION[0]}"
}

close_psql_session() {
  if [ -n "${psql_pid:-}" ]; then
    exec {psql_input}>&-
    exec {psql_output}<&-
    kill "$psql_pid" 2>/dev/null || :
    wait "$psql_pid" 2>/dev/null || :
    psql_pid=
  fi
}
