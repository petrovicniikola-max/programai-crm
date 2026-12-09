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

## 3. Dozvole za Docker

Runner mora da pokrene `docker` bez interaktivnog sudo:

```bash
sudo usermod -aG docker crmestuar
# odjavi se / uloguj ponovo, ili:
newgrp docker
docker ps
```

Ako `git pull` u `/opt/...` traži sudo, podesi vlasništvo ili sudoers samo za te putanje.

## 4. Secrets

Za ovaj način **ne trebaju** `SERVER_HOST`, `SERVER_PORT`, `SERVER_USER`, `DEPLOY_SSH_PRIVATE_KEY`.
Mogu ostati; workflow ih više ne koristi.

## 5. Test

Posle što je runner Idle, push na `main` ili Actions → Deploy to production → Run workflow.
