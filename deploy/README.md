# Deploying Vo

Vo runs on one Ubuntu 24.04 server: Postgres, the server under systemd on loopback, and Caddy in
front of it for HTTPS. Releases are built on the server from this repository.

| File | Installed as | What it is |
|---|---|---|
| `Caddyfile` | `/etc/caddy/Caddyfile` | HTTPS for playvo.org, passed on to the server; www redirects |
| `vo.service` | `/etc/systemd/system/vo.service` | The server, as the `vo` user, restarted if it stops |
| `vo.env.example` | `/etc/vo/env` | The server's settings: database, address, logging, backup remote |
| `deploy.sh` | run from `/opt/vo/src` | Builds a commit, waits for games to end, puts it live |
| `backup.sh` | run from `/opt/vo/src` | Dumps the database; keeps 14 days here and 90 off the machine |
| `vo-backup.service`, `vo-backup.timer` | `/etc/systemd/system/` | Runs `backup.sh` each night at 04:00 UTC |
| `sudoers` | `/etc/sudoers.d/vo` | Lets `vo` stop, restart and back up the server, and nothing else |

On the server:

```
/opt/vo/                 home of the vo user
  src/                   this repository, where releases are built
  releases/<commit>/     vo-server and client/build, the last 5
  current -> releases/<commit>   the live one
/etc/vo/env              settings, readable by vo
/var/backups/vo/         nightly dumps, and one from before each deploy that migrates
```

The units and the Caddyfile are copied into place, not linked: a deploy can't change how the
server runs without you seeing it. After changing one, copy it again (step 6).

## Setting up a server, once

Commands with `sudo` run as your own admin user; the rest as `vo` (`sudo -iu vo`).

**1. The machine.** A VPS with Ubuntu 24.04 or later, 2 or more cores and 4 GB, with your SSH
key for root. Log in as root, make yourself a user with that key (not `admin`: Ubuntu has a group
of that name), and close the rest:

```sh
adduser --disabled-password --gecos '' tommy && usermod -aG sudo tommy
install -d -o tommy -g tommy -m 700 /home/tommy/.ssh
install -o tommy -g tommy -m 600 ~/.ssh/authorized_keys /home/tommy/.ssh/
passwd tommy                      # for sudo
```

Check that `ssh tommy@<address>` and `sudo` work, then turn off passwords and root. The host's
image may set these in `/etc/ssh/sshd_config.d/`, where the first file to set one wins, so change
them everywhere:

```sh
for f in /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf; do
  sed -i -E 's/^\s*(PasswordAuthentication|KbdInteractiveAuthentication)\s.*/\1 no/I; s/^\s*PermitRootLogin\s.*/PermitRootLogin no/I' "$f"
done
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/00-aaa-vo.conf
sshd -t && systemctl reload ssh
sshd -T | grep -Ei '^(passwordauthentication|permitrootlogin)'   # both "no"
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable   # 443 for both TCP and HTTP/3's UDP
```

Ubuntu installs security updates by itself (unattended-upgrades): check with
`systemctl status unattended-upgrades`.

**2. Packages.** Build tools, Postgres 17 from the PostgreSQL project's own repository, Caddy
from its own, and Node 24:

```sh
sudo apt update && sudo apt install -y build-essential pkg-config git curl rclone \
  debian-keyring debian-archive-keyring apt-transport-https gnupg

sudo apt install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
sudo apt install -y postgresql-17

curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy

curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
```

**3. The `vo` user,** who owns the releases and runs the server, with your key so you can deploy
as it:

```sh
sudo useradd --system --create-home --home-dir /opt/vo --shell /bin/bash vo
sudo install -d -o vo -g vo -m 700 /opt/vo/.ssh /var/backups/vo
sudo cp ~/.ssh/authorized_keys /opt/vo/.ssh/ && sudo chown vo: /opt/vo/.ssh/authorized_keys
```

**4. The database.** Postgres knows `vo` by its login, so there's no password:

```sh
sudo -u postgres createuser vo
sudo -u postgres createdb --owner vo vo
```

Give Postgres a quarter of the memory for its cache, then restart it:

```sh
echo "shared_buffers = 1GB" | sudo tee /etc/postgresql/17/main/conf.d/vo.conf
sudo systemctl restart postgresql
```

**5. Rust and the repository,** as `vo`. The server reads the repository with a deploy key of its
own: add the public key printed below in GitHub under the repository's Settings, Deploy keys,
read only.

```sh
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519 -C vo@playvo.org && cat ~/.ssh/id_ed25519.pub
# once the key is added:
git clone git@github.com:tommyyliu/vo /opt/vo/src
```

The repository's objects are SHA-256; Git 2.29 or later clones it as it is (Ubuntu 24.04 has 2.43).

**6. Settings, units, Caddy.** Fill in `/etc/vo/env` after copying it: the example's database URL
and address are already right.

```sh
sudo install -d -m 755 /etc/vo
sudo install -m 640 -g vo /opt/vo/src/deploy/vo.env.example /etc/vo/env
sudo install -m 440 /opt/vo/src/deploy/sudoers /etc/sudoers.d/vo && sudo visudo -c
sudo cp /opt/vo/src/deploy/{vo.service,vo-backup.service,vo-backup.timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable vo vo-backup.timer && sudo systemctl start vo-backup.timer
sudo cp /opt/vo/src/deploy/Caddyfile /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

Caddy asks Let's Encrypt for the certificates as soon as the `A` records for playvo.org and
www.playvo.org point here: `journalctl -u caddy` says when it has them. Until then, browsers see
an error. Publish an `AAAA` record only if the server has IPv6: Let's Encrypt tries it first, and
fails if nothing answers there.

**7. The first deploy,** from your own machine. The first takes 10 minutes or more: it compiles
wasm-bindgen-cli and downloads the bot's files, which later deploys reuse.

```sh
ssh vo@playvo.org /opt/vo/src/deploy/deploy.sh
```

**8. A backup,** at once, then a restore of it into a scratch database, so you know both work:

```sh
sudo systemctl start vo-backup && journalctl -u vo-backup -n 5
sudo -u postgres createdb --owner vo vo_restore
sudo -iu vo sh -c 'pg_restore --no-owner -d vo_restore "$(ls -t /var/backups/vo/*.dump | head -1)" && psql -d vo_restore -Atc "select count(*) from player"'
sudo -u postgres dropdb vo_restore
```

For copies off the machine, set up an rclone remote as `vo` (`rclone config`, e.g. Backblaze B2 or
an SFTP server), and set `VO_BACKUP_REMOTE` in `/etc/vo/env` to it, such as
`b2:vo-backups`.

**9. Email,** through Resend. Add playvo.org as a domain at resend.com and the DNS records it
gives at Porkbun, then put the API key in `/etc/vo/env` as `RESEND_API_KEY` (with `sudo nano`, not
in this repository). Once Resend says the domain is verified, send yourself a test:

```sh
sudo systemd-run --pipe --wait -q -p User=vo -p EnvironmentFile=/etc/vo/env \
  /opt/vo/current/vo-server mail you@example.com
```

The server reads the key as it starts: `sudo systemctl restart vo` after changing it.

## Deploying

```sh
ssh vo@playvo.org /opt/vo/src/deploy/deploy.sh            # origin/main
ssh vo@playvo.org /opt/vo/src/deploy/deploy.sh <commit>   # a commit or branch on origin
```

It builds the commit, then waits for the games being played to end (up to 30 minutes), because
the restart ends them as interrupted; `--now` doesn't wait. If the server doesn't answer within 30
seconds, the release before goes back live.

The server migrates the database as it starts. When the commit adds a migration, the deploy stops
the server and dumps the database first, to `/var/backups/vo/vo-before-<commit>.dump`; if it then
has to go back, it puts the database back from that dump before the release before starts. It can
only stop the server with `sudoers` as it is here: if the deploy says it couldn't, install that
again (step 6).

Push first: the server builds what's on GitHub, not what's on your machine. CI checks every push,
so wait for it to pass.

## Rolling back

```sh
ssh vo@playvo.org /opt/vo/src/deploy/deploy.sh --rollback
```

The release before goes live again. A server refuses a database that a later release has
migrated, so this refuses to go back over a migration: fix forward instead. The dump from before
the migration is there if you must, but going back to it loses everything played since.

## Looking at it

```sh
journalctl -u vo -f              # the server
journalctl -u caddy -f           # requests that fail at Caddy, certificates
systemctl status vo
systemctl list-timers vo-backup  # when the last and next backups are
```

## HTTPS on your phone, while developing

`./dev-mac.sh` and `./dev-linux.sh` are plain HTTP, which phones on your Wi-Fi don't treat as secure, so a few features (the
clipboard) don't work there. Caddy can put HTTPS in front of it with a certificate of its own:

```sh
VO_ADDR=0.0.0.0:3000 ./dev-mac.sh   # or ./dev-linux.sh
caddy reverse-proxy --from <your machine's LAN address> --to localhost:3000 --internal-certs
```

The phone must trust Caddy's local certificate authority: install `root.crt` from Caddy's data
folder (`~/.local/share/caddy/pki/authorities/local/` on Linux) on it as a trusted certificate.
