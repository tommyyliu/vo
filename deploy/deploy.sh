#!/usr/bin/env bash
# Puts a commit live on the server. Run there as the `vo` user, from your own machine:
#
#   ssh vo@playvo.org /opt/vo/src/deploy/deploy.sh            # origin/main
#   ssh vo@playvo.org /opt/vo/src/deploy/deploy.sh <commit>   # any commit or branch on origin
#   ssh vo@playvo.org /opt/vo/src/deploy/deploy.sh --now      # don't wait for games to end
#   ssh vo@playvo.org /opt/vo/src/deploy/deploy.sh --rollback # back to the release before
#
# It builds the release in /opt/vo/src, copies the server and the client's build into
# /opt/vo/releases/<commit>, and points /opt/vo/current at it. A restart ends every game being
# played, as interrupted, so it waits until none is (up to 30 minutes) before restarting, unless
# told --now. If the new server doesn't answer, it goes back to the release before.
#
# A server refuses a database that a later release has migrated. So a release with a migration goes
# live with a dump taken first, and going back to the release before puts the database back too.
#
# The work is all in main(), which bash reads whole before running: this file is in the checkout
# the deploy updates, and may change under it.

set -euo pipefail

VO=/opt/vo
SRC=$VO/src
RELEASES=$VO/releases
BACKUPS=/var/backups/vo
KEEP=5
WAIT_FOR_GAMES=$((30 * 60))

main() {
  # One deploy at a time: they share the checkout, the build and current.next.
  exec 9>"$VO/deploy.lock"
  flock -n 9 || { echo "another deploy is running" >&2; exit 1; }

  local now=false rollback=false ref=origin/main
  for arg in "$@"; do
    case $arg in
      --now) now=true ;;
      --rollback) rollback=true ;;
      -*) echo "unknown option: $arg" >&2; exit 2 ;;
      *) ref=$arg ;;
    esac
  done

  # A login over ssh with a command doesn't read the profile that puts these on the PATH.
  # shellcheck source=/dev/null
  [ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"

  if $rollback; then
    local previous
    previous=$(release_before "$(live)")
    [ -n "$previous" ] || { echo "no release before $(live) to go back to" >&2; exit 1; }
    if migrates "$previous" "$(live)"; then
      echo "$previous can't run on the database as $(live) migrated it: fix forward instead" >&2
      exit 1
    fi
    if ! $now; then wait_for_games; fi
    go_live "$previous"
    healthy || { echo "$previous didn't answer either: see journalctl -u vo" >&2; exit 1; }
    echo "back on $previous"
    return
  fi

  cd "$SRC"
  git fetch --quiet origin
  [ "$ref" = origin/main ] || git rev-parse --verify --quiet "$ref^{commit}" >/dev/null \
    || ref=origin/$ref
  git checkout --quiet --detach "$ref"
  local commit
  commit=$(git rev-parse --short=12 HEAD)
  echo "building $commit: $(git log -1 --format=%s)"

  (cd client && npm ci --no-audit --no-fund --loglevel=error && npm run build)
  cargo build --release --locked -p vo-server

  local release=$RELEASES/$commit
  rm -rf "$release.part"
  mkdir -p "$release.part/client"
  cp target/release/vo-server "$release.part/"
  cp -a client/build "$release.part/client/build"
  # A release already there may be live, serving its files: it's moved aside, not deleted, until
  # the new one is in its place.
  rm -rf "$release.old"
  [ -e "$release" ] && mv -T "$release" "$release.old"
  mv -T "$release.part" "$release"
  rm -rf "$release.old"

  local before
  before=$(live)
  if [ "$before" = "$commit" ]; then
    echo "$commit is live already: restarting it"
  fi
  # Before the first release nothing is being played, and there's no game table to ask.
  if ! $now && [ -n "$before" ]; then wait_for_games; fi
  local dump=
  if [ -n "$before" ] && migrates "$before" "$commit"; then
    # Named as backup.sh names its own, which deletes it in its turn.
    dump=$BACKUPS/vo-before-$commit.dump
    echo "dumping the database to $dump, as $commit migrates it"
    stop_and_dump "$dump" || { echo "no dump, no deploy: $before is still live" >&2; exit 1; }
  fi
  go_live "$commit"
  if ! healthy; then
    echo "$commit didn't answer: see journalctl -u vo" >&2
    if [ -n "$before" ] && [ "$before" != "$commit" ]; then
      echo "going back to $before" >&2
      if [ -n "$dump" ] && ! restore "$dump"; then
        echo "couldn't put the database back as $dump has it: the server is left stopped" >&2
        exit 1
      fi
      go_live "$before"
      # One that didn't answer isn't one to roll back to.
      rm -rf "${RELEASES:?}/$commit"
      healthy || echo "$before didn't answer either" >&2
    fi
    exit 1
  fi
  echo "$commit is live"
  prune
}

# The commit live now, or nothing before the first deploy.
live() {
  [ -L "$VO/current" ] && basename "$(readlink "$VO/current")" || true
}

# The release deployed just before `$1`, by when each was made.
release_before() {
  # shellcheck disable=SC2010 # releases are named by commit: hex, nothing ls could mangle
  ls -1t "$RELEASES" | grep -v '\.\(part\|old\)$' | grep -A1 -x "$1" | sed -n 2p
}

# Waits until no game is being played, or gives up after WAIT_FOR_GAMES and goes ahead.
wait_for_games() {
  local waited=0 playing
  while true; do
    # A failed count stops the deploy, rather than being taken as no games.
    playing=$(psql -d vo -Atc "select count(*) from game where ended is null")
    [ "$playing" -gt 0 ] || return 0
    if [ "$waited" -ge "$WAIT_FOR_GAMES" ]; then
      echo "still $playing game(s) after $((waited / 60)) minutes: restarting anyway"
      return
    fi
    [ "$waited" -eq 0 ] && echo "waiting for $playing game(s) to end (--now not to)"
    sleep 15
    waited=$((waited + 15))
  done
}

# Whether the database's migrations differ between commits `$1` and `$2`: they do, if git can't tell.
migrates() {
  ! git -C "$SRC" diff --quiet "$1" "$2" -- server/migrations
}

# Stops the server, so nothing more is written, and dumps the database to `$1`. The server starts
# again if it can't.
stop_and_dump() {
  sudo systemctl stop vo || return 1
  # Written aside and moved, as backup.sh does.
  pg_dump --format=custom --dbname=vo --file="$1.part" && mv "$1.part" "$1" && return
  sudo systemctl restart vo
  return 1
}

# Stops the server and puts the database back as the dump `$1` has it: in one transaction, so if
# anything fails it's left as it was.
restore() {
  local sql=$1.sql restored=false
  sudo systemctl stop vo || return 1
  pg_restore --no-owner --file="$sql" "$1" \
    && psql -d vo --quiet --output=/dev/null --single-transaction --set=ON_ERROR_STOP=1 \
      --command='drop owned by current_user' --file="$sql" \
    && restored=true
  rm -f "$sql"
  $restored
}

# Points current at release `$1`, in one step, and restarts the server on it. A restart that fails
# is left for `healthy` to find, so the deploy can still go back to the release before.
go_live() {
  ln -sfn "releases/$1" "$VO/current.next"
  mv -T "$VO/current.next" "$VO/current"
  sudo systemctl restart vo || echo "restarting on $1 failed" >&2
}

# Whether the server answers within 30 seconds: it migrates the database before it listens.
healthy() {
  local _
  for _ in $(seq 60); do
    # Quiet: it's refused until the server listens.
    curl -fs -o /dev/null http://127.0.0.1:3000/ && return 0
    sleep 0.5
  done
  return 1
}

# Keeps the newest KEEP releases, and the live one whatever its age.
prune() {
  local current old
  current=$(live)
  # shellcheck disable=SC2010 # as in release_before
  ls -1t "$RELEASES" | grep -v '\.\(part\|old\)$' | tail -n +$((KEEP + 1)) | while read -r old; do
    [ "$old" = "$current" ] || rm -rf "${RELEASES:?}/$old"
  done
}

main "$@"
exit
