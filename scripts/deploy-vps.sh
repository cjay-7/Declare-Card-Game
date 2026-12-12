#!/usr/bin/env bash
# Deploy Declare to the VPS, or roll back to the previous release.
#
#   scripts/deploy-vps.sh            deploy the committed HEAD
#   scripts/deploy-vps.sh rollback   switch back to the release that was live before the last deploy
#   scripts/deploy-vps.sh status     show the live and previous releases
#
# Server layout (set up once by hand):
#   /opt/declare/releases/<sha>   server code with production node_modules
#   /var/www/declare/<sha>        built client
#   /opt/declare/current, /var/www/declare/current   links to the live release
#   /opt/declare/previous         the sha that was live before the last deploy
#   /etc/declare/server.env       secrets and settings (never in git)
#   systemd unit "declare", Nginx in front, HTTPS by certbot
#
# Overridable: DECLARE_HOST, DECLARE_SSH_KEY, DECLARE_DOMAIN, KEEP_RELEASES.
set -euo pipefail

HOST="${DECLARE_HOST:-root@198.12.73.44}"
KEY="${DECLARE_SSH_KEY:-$HOME/.ssh/declare_vps}"
DOMAIN="${DECLARE_DOMAIN:-declare.alphabetgreens.in}"
KEEP="${KEEP_RELEASES:-5}"
URL="https://$DOMAIN"
SSH=(ssh -i "$KEY" -o BatchMode=yes "$HOST")
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Node needs a few seconds to connect to the database before it listens, and Nginx
# answers 502 until then, so poll for up to ~30 s before calling a release broken.
health() {
  local page api i
  for i in $(seq 1 15); do
    page=$(curl -s -o /dev/null -w "%{http_code}" "$URL/")
    api=$(curl -s -o /dev/null -w "%{http_code}" "$URL/api/auth/me")
    if [ "$page" = 200 ] && [ "$api" = 401 ]; then
      echo "  page $page, api $api (healthy after ~$((i * 2)) s)"
      return 0
    fi
    sleep 2
  done
  echo "  page $page, api $api (want 200, 401) after 30 s"
  return 1
}

remote_switch() { # $1 = sha to make live
  "${SSH[@]}" "set -e
    test -d /opt/declare/releases/$1 && test -d /var/www/declare/$1
    ln -sfn /opt/declare/releases/$1 /opt/declare/current
    ln -sfn /var/www/declare/$1 /var/www/declare/current
    systemctl restart declare
    sleep 1
    systemctl is-active --quiet declare"
}

case "${1:-deploy}" in
  status)
    "${SSH[@]}" 'echo "live:     $(basename "$(readlink /opt/declare/current)")"
      echo "previous: $(cat /opt/declare/previous 2>/dev/null || echo none)"
      echo "releases: $(ls -t /opt/declare/releases | tr "\n" " ")"
      systemctl is-active declare'
    exit 0
    ;;
  rollback)
    prev=$("${SSH[@]}" 'cat /opt/declare/previous 2>/dev/null || true')
    [ -n "$prev" ] || { echo "No previous release recorded."; exit 1; }
    live=$("${SSH[@]}" 'basename "$(readlink /opt/declare/current)"')
    echo "Rolling back $live -> $prev"
    remote_switch "$prev"
    "${SSH[@]}" "echo $live > /opt/declare/previous"
    health && echo "Rolled back to $prev." || { echo "Rolled back, but the health check failed. Check: journalctl -u declare"; exit 1; }
    exit 0
    ;;
  deploy) ;;
  *) echo "usage: $0 [deploy|rollback|status]"; exit 2 ;;
esac

cd "$ROOT"
if [ -n "$(git status --porcelain)" ]; then
  echo "The working tree has uncommitted changes. Commit or stash them first, so the deploy matches a commit."
  exit 1
fi
SHA=$(git rev-parse --short HEAD)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

echo "Deploying $SHA to $URL"
echo "- building client"
(cd client && VITE_API_URL="$URL" VITE_SERVER_URL="$URL" npx vite build --outDir "$TMP/client" --emptyOutDir >/dev/null)
grep -q "$DOMAIN" "$TMP"/client/assets/*.js || { echo "Build does not contain $URL, stopping."; exit 1; }

echo "- packing"
git archive --format=tar.gz HEAD:server -o "$TMP/server.tgz"
COPYFILE_DISABLE=1 tar czf "$TMP/client.tgz" -C "$TMP/client" .

echo "- uploading"
scp -q -i "$KEY" "$TMP/server.tgz" "$TMP/client.tgz" "$HOST:/root/"

echo "- installing release $SHA"
"${SSH[@]}" "set -e
  R=/opt/declare/releases/$SHA; W=/var/www/declare/$SHA
  rm -rf \$R \$W; mkdir -p \$R \$W
  tar xzf /root/server.tgz -C \$R; tar xzf /root/client.tgz -C \$W 2>/dev/null
  rm -f /root/server.tgz /root/client.tgz
  cd \$R && npm ci --omit=dev --no-audit --no-fund >/dev/null
  chown -R declare:declare \$R
  basename \"\$(readlink /opt/declare/current)\" > /opt/declare/previous.new"

PREV=$("${SSH[@]}" 'cat /opt/declare/previous.new')
echo "- switching $PREV -> $SHA"
if remote_switch "$SHA" && health; then
  "${SSH[@]}" "mv /opt/declare/previous.new /opt/declare/previous
    cd /opt/declare/releases && ls -t | tail -n +$((KEEP + 1)) | grep -vx -e $SHA -e $PREV | xargs -r rm -rf
    cd /var/www/declare && ls -t | grep -v '^current$' | tail -n +$((KEEP + 1)) | grep -vx -e $SHA -e $PREV | xargs -r rm -rf"
  echo "Deployed $SHA. Live games were dropped by the restart. Roll back with: $0 rollback"
else
  echo "Health check failed. Switching back to $PREV."
  remote_switch "$PREV" || true
  "${SSH[@]}" 'rm -f /opt/declare/previous.new'
  health || true
  echo "Release $SHA is left on the server for inspection: journalctl -u declare"
  exit 1
fi
