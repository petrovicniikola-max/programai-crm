# Deploy SSH preko VPS-a (`89.167.32.90`)

## Zašto ne radi port 22

- `crm.estuar.rs` → `89.167.32.90` (Hetzner VPS).
- Na VPS-u su spolja otvoreni samo **80** i **443**.
- Malina je iza WireGuard-a: Caddy sluša na `10.66.0.2:80`.
- GitHub Actions zove `SERVER_HOST` (VPS). Port **22** na VPS-u ne odgovara, pa deploy nikad ne stiže do maline.
- Port forward na kućnom ruteru ka `192.168.50.155:22` ne pomaže, jer GitHub ne ide na kućni WAN nego na VPS.

## Rešenje

Na VPS-u otvori **2222** i prosledi ga kroz WireGuard na malinu `10.66.0.2:22`.
GitHub tajna `SERVER_HOST` ostaje `89.167.32.90`, a dodaš `SERVER_PORT=2222`.

```
GitHub → 89.167.32.90:2222 → (WireGuard) → 10.66.0.2:22 (malina)
```

## Korak 1 — sa maline proveri WireGuard

Na malini (`crmestuar@CRM`):

```bash
ip -4 addr show wg0
ping -c 2 10.66.0.1
```

Očekivano: malina ima `10.66.0.2`, VPS peer je `10.66.0.1`.
Ako je peer drugačiji, zameni IP u narednim komandama.

## Korak 2 — uđi na VPS preko WireGuard-a

Sa maline (ako SSH na VPS radi unutar tunela):

```bash
ssh root@10.66.0.1
```

Ako ne radi, otvori Hetzner konzolu za taj VPS i nastavi tamo.

## Korak 3 — na VPS-u podigni forward 2222 → malina

Na VPS-u:

```bash
# 1) Prosleđivanje paketa
sysctl -w net.ipv4.ip_forward=1
grep -q '^net.ipv4.ip_forward=1' /etc/sysctl.conf || echo 'net.ipv4.ip_forward=1' >> /etc/sysctl.conf

# 2) socat forward (jednostavno i pouzdano)
apt-get update && apt-get install -y socat

cat >/etc/systemd/system/ssh-forward-pi.service <<'EOF'
[Unit]
Description=Forward public TCP 2222 to Pi SSH over WireGuard
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/bin/socat TCP-LISTEN:2222,fork,reuseaddr TCP:10.66.0.2:22
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now ssh-forward-pi.service
systemctl status ssh-forward-pi.service --no-pager

# 3) Firewall (ufw ili iptables — šta već koristiš)
if command -v ufw >/dev/null; then
  ufw allow 2222/tcp
  ufw status
fi
```

Provera sa VPS-a:

```bash
ss -lntp | grep 2222
nc -vz 10.66.0.2 22
```

## Korak 4 — GitHub Secrets

U `programai-crm` → Settings → Secrets and variables → Actions:

| Secret | Vrednost |
|--------|----------|
| `SERVER_HOST` | `89.167.32.90` (već postoji) |
| `SERVER_USER` | nalog na **malini** (npr. `crmestuar`) |
| `DEPLOY_SSH_PRIVATE_KEY` | privatni ključ koji malina prima |
| `SERVER_PORT` | `2222` (**novo**) |

Ključ mora da odgovara `~/.ssh/authorized_keys` na malini za `SERVER_USER`.

## Korak 5 — brza provera

Sa PC-a (van kuće / mobilni hotspot):

```bash
nc -vz 89.167.32.90 2222
ssh -p 2222 crmestuar@89.167.32.90 'hostname'
```

Ako `hostname` vrati ime maline, putanja radi. Javi pa ponovo pokrećemo deploy sa `main`.

## Šta ne dirati

- Ne otvaraj javni port **22** na VPS-u ako nije potreban.
- Kućni ruter port forward za CRM SSH možeš obrisati; nije deo ovog puta.
- HTTP/HTTPS na 80/443 ostaju kako jesu (CRM preko WireGuard-a).
