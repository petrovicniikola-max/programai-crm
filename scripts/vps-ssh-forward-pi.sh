#!/usr/bin/env bash
# Pokreni na VPS-u (89.167.32.90 / WireGuard peer).
# Prosleđuje javni TCP 2222 → Pi SSH na WireGuard adresi.
set -euo pipefail

PI_WG_IP="${PI_WG_IP:-10.66.0.2}"
LISTEN_PORT="${LISTEN_PORT:-2222}"
PI_SSH_PORT="${PI_SSH_PORT:-22}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Pokreni kao root."
  exit 1
fi

echo "→ Enable IPv4 forwarding"
sysctl -w net.ipv4.ip_forward=1
if ! grep -q '^net.ipv4.ip_forward=1' /etc/sysctl.conf 2>/dev/null; then
  echo 'net.ipv4.ip_forward=1' >> /etc/sysctl.conf
fi

echo "→ Install socat"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y socat

echo "→ Check Pi SSH over WireGuard (${PI_WG_IP}:${PI_SSH_PORT})"
if ! timeout 5 bash -c "echo >/dev/tcp/${PI_WG_IP}/${PI_SSH_PORT}"; then
  echo "Ne mogu da otvorim ${PI_WG_IP}:${PI_SSH_PORT}."
  echo "Proveri WireGuard (wg show) i da li sshd radi na malini."
  exit 2
fi

UNIT=/etc/systemd/system/ssh-forward-pi.service
echo "→ Write ${UNIT}"
cat >"$UNIT" <<EOF
[Unit]
Description=Forward public TCP ${LISTEN_PORT} to Pi SSH over WireGuard
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/bin/socat TCP-LISTEN:${LISTEN_PORT},fork,reuseaddr TCP:${PI_WG_IP}:${PI_SSH_PORT}
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now ssh-forward-pi.service

if command -v ufw >/dev/null 2>&1; then
  echo "→ Allow ${LISTEN_PORT}/tcp in ufw"
  ufw allow "${LISTEN_PORT}/tcp" || true
fi

echo "→ Status"
systemctl --no-pager --full status ssh-forward-pi.service || true
ss -lntp | grep ":${LISTEN_PORT}" || true
echo "Gotovo. Javni test: nc -vz <VPS-IP> ${LISTEN_PORT}"
