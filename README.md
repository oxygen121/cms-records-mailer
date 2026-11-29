# 🎙️ CMS Recording Manager & Local AI Summarizer

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache_2.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-v24-brightgreen.svg)](https://nodejs.org)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-v6.1-blue.svg)](https://ffmpeg.org)
[![MongoDB](https://img.shields.io/badge/MongoDB-8.0-green.svg)](https://mongodb.com)
[![Whisper.cpp](https://img.shields.io/badge/Whisper.cpp-black.svg)](https://github.com/ggerganov/whisper.cpp)
[![Llama.cpp](https://img.shields.io/badge/Llama.cpp-black.svg)](https://github.com/ggerganov/llama.cpp)

---

Automated post-processing system for [**Cisco Meeting Server (CMS)**](https://www.cisco.com/c/en/us/products/conferencing/meeting-server/index.html) video and audio conference recordings with fully local speech transcription and structured meeting summary (minutes) generation without sending data to cloud services.

---

## ✨ Key Features

- **Real-Time CDR Event Reception:** tracks recording start (`recordingStart`) and end (`recordingEnd`) events from CMS Call Bridge.
- **Single-Pass Media Optimization (FFmpeg):** remuxes MP4 files with the `faststart` flag for instant online browser playback while simultaneously splitting the audio track into 15-minute WAV chunks (16 kHz, Mono).
- **Local Speech Recognition (whisper.cpp):** sequential transcription of multi-hour meetings with timecode insertion.
- **Map-Reduce Summary Generation (llama.cpp):** automatically splits long transcripts into semantic blocks and extracts key points, decisions, and action items using a local LLM (e.g., Gemma 2 9B).
- **Two-Stage Email Delivery ([Nodemailer](https://github.com/nodemailer/nodemailer.git) + [Eta](https://eta.js.org/)):**
  1. Instant email with links to watch online and download the video immediately after recording completion.
  2. Second email with the generated AI minutes in the email body and the full transcript attached (`_transcript.txt`).
- **Real-Time Web Interface ([Tailwind CSS v4](https://tailwindcss.com/blog/tailwindcss-v4) + [Socket.IO](https://github.com/socketio/socket.io.git)):**
  - Monitoring of the CMS cluster (Call Bridge, Web Bridge, Database) and local AI services.
  - Recording archive with search, auto-deletion freeze (Retention Policy), and manual email resending.
  - Viewing AI summaries and full transcripts in a modal window.
  - Audit log of video file views and downloads.
  - **Multi-Language Support (i18n):** Automatic browser language detection (`Accept-Language`) with an interactive navbar switcher (`EN`, `RU`, `ES`) and extensible JSON dictionaries (`public/locales/*.json`) covering the Web UI, HTML email templates, server logs, and Map-Reduce LLM prompts (`APP_LANG`).

---

## Screenshots
<img width="1700" height="895" alt="Снимок экрана — 2026-11-29 в 01 12 55" src="https://github.com/user-attachments/assets/f3141910-68dc-44b6-bbf9-cae7d41bfbd5" />
<img width="1700" height="890" alt="Снимок экрана — 2026-11-29 в 01 13 55" src="https://github.com/user-attachments/assets/ce0081c9-1c63-4706-a7a5-b623dfdd38d7" />
<img width="1701" height="880" alt="Снимок экрана — 2026-11-29 в 01 23 39" src="https://github.com/user-attachments/assets/d74dc31c-c4d4-46e2-a302-eccf14e8c93f" />
<img width="500" height="500" alt="Снимок экрана — 2026-11-29 в 01 24 42" src="https://github.com/user-attachments/assets/90f1e577-925b-42a4-9bc3-005eaa70d3a0" />



## Stack & Architecture

- **Server:** VM 8CPU **(AVX-512)**/8RAM
- **OS:** Ubuntu 24.04 LTS (`172.16.0.100` && `ucnfs.example.com`)
- **Storage:** `/dev/sdb1` -> `/mnt/records` (NFS export for CMS Recorder `172.16.0.10`)
- **DB:** MongoDB 8.0 (`127.0.0.1:27017`, `authSource=admin`)
- **Local AI:** `whisper.cpp` (`:8080`, `large-v3-turbo-q8_0`) + `llama.cpp` (`:8081`, `gemma-2-9b-it-Q4_K_M`)
- **Backend:** Node.js v24 (`nvm`) + PM2

---

## Project Structure

```text
┌── server.js                              # Main HTTPS entry point (Web UI + XML CDR listener)
├── ecosystem.config.js                    # PM2 process manager configuration
├── package.json                           # Project dependencies and scripts
├── .env.example                           # Environment variables template
├── .gitignore                             # Git exclusion rules
├── LICENSE                                # Apache License 2.0
├── README.md                              # Project documentation & deployment guide (English)
├── readme_ru.md                           # Project documentation & deployment guide (Russian)
├── certs/                                 # TLS certificates & corporate CA chain (git-ignored)
├── public/
│   ├── js/
│   │   ├── app.js                         # Main client initializer, locale loader, theme & dropdown menus
│   │   ├── socketClient.js                # Socket.IO client event dispatcher
│   │   ├── aiModal.js                     # AI meeting minutes & transcript modal viewer
│   │   ├── uiBadges.js                    # Dynamic email & AI status badge renderers
│   │   └── handlers/
│   │       ├── activeHandler.js           # Live active recordings table updater
│   │       ├── aiHealthHandler.js         # Navbar Whisper & Llama status indicator updater
│   │       ├── auditHandler.js            # Real-time access audit log row prepender
│   │       ├── historyHandler.js          # Dashboard history, badges & row action handlers
│   │       └── infraHandler.js            # CMS cluster & MongoDB health card updater
│   └── locales/
│       ├── en.json                        # English UI, email, log & LLM prompt dictionary
│       ├── es.json                        # Spanish UI, email, log & LLM prompt dictionary
│       └── ru.json                        # Russian UI, email, log & LLM prompt dictionary
├── views/
│   ├── index.html                         # Main real-time monitoring dashboard
│   ├── archive.html                       # Paginated recording archive with search & retention locks
│   ├── audit.html                         # Media view/download access audit log
│   ├── login.html                         # Administrator login page
│   ├── layouts/
│   │   └── main.html                      # Base HTML layout
│   ├── emails/
│   │   ├── recording.html                 # Primary recording ready email template
│   │   └── ai_summary.html                # Follow-up AI meeting minutes email template
│   └── partials/
│       ├── active_table.html              # Active recordings live table
│       ├── ai_modal.html                  # AI summary & full transcript modal dialog
│       ├── footer.html                    # Application footer with license badge & version
│       ├── head.html                      # HTML <head>, Tailwind CSS v4 & dark theme loader
│       ├── history_row.html               # Reusable recording table row component
│       ├── infra_card.html                # CMS cluster & MongoDB status sidebar card
│       ├── navbar.html                    # Top navigation bar, AI status, language & theme switchers
│       └── scripts.html                   # Socket.IO & ES module entry point loader
└── src/
    ├── cdrProcessor.js                    # Recording lifecycle orchestrator
    ├── controllers/
    │   ├── archiveController.js           # Dashboard, archive pagination & API action handlers
    │   ├── auditController.js             # Paginated media access audit log controller
    │   └── authController.js              # Session login & logout handlers
    ├── routes/
    │   └── webRoutes.js                   # Express router, language switcher & session auth guard
    ├── services/
    │   ├── cmsApi.js                      # Cisco Meeting Server REST API client
    │   ├── mailer.js                      # Pooled Nodemailer SMTP transport & fallback delivery
    │   ├── aiProcessor.js                 # Sequential FIFO queue for AI jobs
    │   ├── whisperClient.js               # Whisper HTTP ASR client
    │   ├── llmSummarizer.js               # Llama Map-Reduce summarization pipeline
    │   ├── healthCheck.js                 # CMS infrastructure & MongoDB poller
    │   └── aiHealthCheck.js               # Whisper & Llama process/API health monitor
    └── utils/
        ├── tlsDispatcher.js               # Global Undici CA dispatcher for internal HTTPS
        ├── i18n.js                        # Dynamic multi-language JSON loader & Express middleware
        ├── db.js                          # MongoDB connection & archive repository
        ├── auditRepository.js             # Media access audit log persistence
        ├── auditMiddleware.js             # Non-blocking MP4 view/download interceptor
        ├── cleanupWorker.js               # 30-day retention cleanup worker
        ├── cronScheduler.js               # Daily node-cron scheduler
        ├── fileHelper.js                  # NFS file polling & FFmpeg FastStart wrapper
        ├── recipientResolver.js           # CMS owner lookup & admin fallback resolver
        ├── pathParser.js                  # CDR recording path & coSpace UUID parser
        ├── durationHelper.js              # Duration calculation & formatting helpers
        ├── fix-existing-videos.js         # Batch migration utility for legacy MP4 files
        ├── test-email.js                  # SMTP & Eta email template test script
        └── logger.js                      # Winston localized console & file logger
```
---

## Quick Deployment

### 1. Cisco Meeting Server Configuration

On one of the Cisco Meeting Server cluster nodes, specify an additional Receiver URI in CDR Configuration: **`https://ucnfs.example.com:5000`**

On the Cisco Meeting Server Recorder, apply the settings below:

```bash
cms_recorder> recorder
Enabled                 : true
SIP interfaces          : tcp none, tls a:5061
SIP key file            : server.key
SIP certificate file    : server.crt
SIP traffic trace       : Disabled
NFS domain name         : IP_NFS_SERVER
NFS directory           : /mnt/records
Resolution              : 1080p
Call Limit              : none
cms_recorder>
```

### 2. System, SSH & Network

```bash
sudo -i && passwd root
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin yes/' /etc/ssh/sshd_config

cat >> ~/.bashrc << 'EOF'
# Proxy management functions
setproxy() {
  export http_proxy="http://proxy.example.com:3128"
  export https_proxy="\$http_proxy"
  export no_proxy="localhost,127.0.0.1,::1"
  echo "Proxy enabled"
}
noproxy() {
  unset http_proxy https_proxy no_proxy
  echo "Proxy disabled"
}
EOF

source ~/.bashrc
apt update && apt upgrade -y
apt install -y vim mc htop open-vm-tools nfs-kernel-server build-essential cmake libcurl4-openssl-dev ffmpeg gnupg curl git

```

### 3. Disk `/dev/sdb` & NFS

```bash
printf "n\np\n1\n\n\nw\n" | fdisk /dev/sdb
mkfs.ext4 /dev/sdb1

mkdir -p /mnt/records/{spaces,ai_tmp,ai_models}

echo "UUID=\$(blkid -s UUID -o value /dev/sdb1)  /mnt/records  ext4  defaults,nofail  0  2" >> /etc/fstab
mount -a

# Permissions: CMS writes only to spaces; everything else belongs to your user
chmod 755 /mnt/records
chown -R nobody:nogroup /mnt/records/spaces
chmod -R 777 /mnt/records/spaces   # CMS Recorder writes here via NFS

# NFS export (only for 172.16.0.10)
echo "/mnt/records  172.16.0.10(rw,sync,no_subtree_check,insecure,all_squash,anonuid=65534,anongid=65534)" >> /etc/exports
exportfs -a && systemctl restart nfs-kernel-server

```
### 4. Repository & `.env`

```bash
cd /srv/express
git clone https://github.com/ssv1907/cms-records-mailer.git
cd cms-records-mailer

cat > .env << 'EOF'
CMS_ADMIN=admin
CMS_ADMIN_PASS=YourCmsAdminPassword
CMS_SEED_URL=cmsdb_server.example.com
MAIL=mail.example.com
SMTP_ADMINS=user1@example.com,user2@example.com
RECORDER_STORAGE_SERVER=cms_recorder.example.com
RECORDER_STORAGE_PATH=/mnt/records/spaces/
CDR_PORT=5000
WEB_PORT=443
MONGO_USER=cms_admin
MONGO_PASS=YourStrongMongoPassword123
MONGO_HOST=127.0.0.1
MONGO_PORT=27017
MONGO_DB_NAME=cms_recorder
MONGO_AUTH_SOURCE=admin
AI_ENABLED=true
AI_TMP_DIR=/mnt/records/ai_tmp
WHISPER_API_URL=http://127.0.0.1:8080
LLAMA_API_URL=http://127.0.0.1:8081
AI_CHUNK_DURATION_SEC=900
AI_MAX_BLOCK_CHARS=12000
AI_PROMPTS_PATH=./src/services/prompts.json
EOF

```
### 5. MongoDB 8.0

```bash
curl -fsSL https://pgp.mongodb.com/server-8.0.asc | gpg -o /usr/share/keyrings/mongodb-server-8.0.gpg --dearmor

echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu noble/mongodb-org/8.0 multiverse" | tee /etc/apt/sources.list.d/mongodb-org-8.0.list

apt update
apt install -y mongodb-org
systemctl enable --now mongod

# Create database user
source .env
mongosh admin --eval "db.createUser({ user: '${MONGO_USER}', pwd: '${MONGO_PASS}', roles: [ { role: 'readWrite', db: '${MONGO_DB_NAME}' }, { role: 'dbAdmin', db: '${MONGO_DB_NAME}' } ] })"

cat > /etc/mongod.conf << 'EOF'
storage:
  dbPath: /var/lib/mongodb
systemLog:
  destination: file
  logAppend: true
  path: /var/log/mongodb/mongod.log
net:
  port: 27017
  bindIp: 0.0.0.0
processManagement:
  timeZoneInfo: /usr/share/zoneinfo
security:
  authorization: enabled
EOF

systemctl restart mongod
```
### 6. Local AI (`whisper.cpp` + `llama.cpp`)

```bash
# Whisper
cd /opt
git clone https://github.com/ggerganov/whisper.cpp.git
cd whisper.cpp
cmake -B build -DGGML_AVX512=ON
cmake --build build -j 6 --config Release

curl -L https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q8_0.bin \
  -o /mnt/records/ai_models/ggml-large-v3-turbo-q8_0.bin

# Llama
cd /opt
git clone https://github.com/ggerganov/llama.cpp.git
cd llama.cpp
cmake -B build
cmake --build build -j 4 --config Release

curl -L https://huggingface.co/bartowski/gemma-2-9b-it-GGUF/resolve/main/gemma-2-9b-it-Q4_K_M.gguf \
  -o /mnt/records/ai_models/gemma-2-9b-it-Q4_K_M.gguf



cat > /etc/systemd/system/whisper.service << 'EOF'
[Unit]
Description=Whisper.cpp HTTP Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/whisper.cpp

# Specify the primary language explicitly (-l en, -l ru, -l es).
# You can use "-l auto", but automatic language detection increases processing time.
ExecStart=/opt/whisper.cpp/build/bin/whisper-server -m /mnt/records/ai_models/ggml-large-v3-turbo-q8_0.bin --host 127.0.0.1 --port 8080 -t 6 -l en
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/llama.service << 'EOF'
[Unit]
Description=Llama.cpp HTTP Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/llama.cpp
ExecStart=/opt/llama.cpp/build/bin/llama-server -m /mnt/records/ai_models/gemma-2-9b-it-Q4_K_M.gguf --host 127.0.0.1 --port 8081 -t 6 -c 8192
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now whisper.service llama.service

```

### 7. Node.js (nvm) & PM2

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh | bash
export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"

nvm install 24

cd /srv/express/cms-records-mailer
npm install
npm install -g pm2

cat > ecosystem.config.js << 'EOF'
module.exports = {
  apps: [{
    name: 'cms-records-mailer',
    cwd: '/srv/express/cms-records-mailer',
    script: './server.js',
    watch: true,
    ignore_watch: ['node_modules', 'logs'],
    env: {
      NODE_ENV: 'production'
    }
  }]
};
EOF

pm2 start ecosystem.config.js
pm2 startup systemd
pm2 save

```
### 8. Post-Installation Verification

```bash
systemctl status whisper llama mongod
pm2 status
curl http://127.0.0.1:8080/health
curl http://127.0.0.1:8081/health
mongosh --host 127.0.0.1 --authenticationDatabase admin \
  -u "${MONGO_USER}" -p "${MONGO_PASS}" --eval "db.stats()"
```
## License

Copyright 2026 Sergey Sergeev.

Distributed under the **Apache License, Version 2.0**. See the `LICENSE` file for details.
