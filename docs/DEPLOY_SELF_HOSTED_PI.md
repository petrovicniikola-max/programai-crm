# Deploy preko GitHub runner-a na malini

Bez VPS-a i bez otvaranja SSH ka internetu.
Malina sama povuče job kad se pushuje na `main`.

## 1. Napravi runner token u GitHubu

1. Otvori: https://github.com/petrovicniikola-max/programai-crm/settings/actions/runners/new
2. OS: **Linux**, Architecture: **ARM64**
3. Kopiraj komande koje GitHub pokaže (download + `./config.sh` + `./run.sh`).
   Token važi kratko — koristi ga odmah.

## 2. Instalacija na malini

Kao `crmestuar` (ne root za folder, root samo ako zatraži sudo za servis):

```bash
mkdir -p ~/actions-runner && cd ~/actions-runner

# Verziju/URL uzmi sa GitHub stranice "New self-hosted runner" (ARM64).
# Trenutno (ažuriraj ako GitHub pokaže drugu):
curl -o actions-runner-linux-arm64.tar.gz -L \
  https://github.com/actions/runner/releases/download/v2.338.2/actions-runner-linux-arm64-2.338.2.tar.gz
tar xzf ./actions-runner-linux-arm64.tar.gz

./config.sh --url https://github.com/petrovicniikola-max/programai-crm \
  --token PASTE_TOKEN_FROM_GITHUB \
  --name crm-pi \
  --work _work
# Labels self-hosted / Linux / ARM64 se dodaju same.
# Opciono: --labels pi
```

Pokreni kao servis (ostaje posle reboot-a):

```bash
sudo ./svc.sh install crmestuar
sudo ./svc.sh start
sudo ./svc.sh status
```

Provera u GitHubu: Settings → Actions → Runners → `crm-pi` treba da bude **Idle** / zelen.

## 3. Dozvole (sudo bez lozinke za deploy)

`/opt` je root-ovlasnik, pa runner koristi `sudo git` / `sudo docker`.
Jednom na malini:

```bash
sudo tee /etc/sudoers.d/crm-deploy >/dev/null <<'EOF'
crmestuar ALL=(root) NOPASSWD: /usr/bin/git, /usr/bin/docker, /usr/bin/docker-compose
EOF
sudo chmod 440 /etc/sudoers.d/crm-deploy
sudo visudo -cf /etc/sudoers.d/crm-deploy

# Brza provera (ne sme da pita lozinku):
sudo -n git -C /opt/programai-crm status
sudo -n docker ps
```

Ako `docker compose` ide preko plugin-a i sudo i dalje pita lozinku, dodaj i putanju
koju vrati `sudo which docker` / `dpkg -L docker-compose-plugin | grep docker-compose`.

## 4. Secrets

Za ovaj način **ne trebaju** `SERVER_HOST`, `SERVER_PORT`, `SERVER_USER`, `DEPLOY_SSH_PRIVATE_KEY`.
Mogu ostati; workflow ih više ne koristi.

## 5. Test

Posle što je runner Idle, push na `main` ili Actions → Deploy to production → Run workflow.
