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
# The work is all in main(), which bash reads whole before running: this file is in the checkout
# the deploy updates, and may change under it.

set -euo pipefail

VO=/opt/vo
SRC=$VO/src
RELEASES=$VO/releases
KEEP=5
WAIT_FOR_GAMES=$((30 * 60))

main() {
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
  rm -rf "$release"
  mv "$release.part" "$release"

  local before
  before=$(live)
  if [ "$before" = "$commit" ]; then
    echo "$commit is live already: restarting it"
  fi
  # Before the first release nothing is being played, and there's no game table to ask.
  if ! $now && [ -n "$before" ]; then wait_for_games; fi
  go_live "$commit"
  if ! healthy; then
    echo "$commit didn't answer: see journalctl -u vo" >&2
    if [ -n "$before" ] && [ "$before" != "$commit" ]; then
      echo "going back to $before" >&2
      go_live "$before"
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
  ls -1t "$RELEASES" | grep -v '\.part$' | grep -A1 -x "$1" | sed -n 2p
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

# Points current at release `$1`, in one step, and restarts the server on it.
go_live() {
  ln -sfn "releases/$1" "$VO/current.next"
  mv -T "$VO/current.next" "$VO/current"
  sudo systemctl restart vo
}

# Whether the server answers within 30 seconds: it migrates the database before it listens.
healthy() {
  local _
  for _ in $(seq 60); do
    curl -fsS -o /dev/null http://127.0.0.1:3000/ && return 0
    sleep 0.5
  done
  return 1
}

# Keeps the newest KEEP releases, and the live one whatever its age.
prune() {
  local current old
  current=$(live)
  # shellcheck disable=SC2010 # as in release_before
  ls -1t "$RELEASES" | grep -v '\.part$' | tail -n +$((KEEP + 1)) | while read -r old; do
    [ "$old" = "$current" ] || rm -rf "${RELEASES:?}/$old"
  done
}

main "$@"
exit
