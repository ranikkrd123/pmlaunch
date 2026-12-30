# Production deployment

## Before you start
- Node.js 20.12+ (22 or 24 recommended), MySQL 8, a domain with **HTTPS**. The API refuses to start in production without `COOKIE_SECURE=true`.
- Keep the project and `LOCAL_STORAGE_PATH` outside any folder a web server publishes.
- Run **one** API process. Rate limits are kept in memory and the scheduler runs inside the process. Several processes need a shared rate-limit store first.

## Install
```bash
npm ci --prefix server --omit=dev
npm ci --prefix client && npm run build
cd server && cp .env.example .env     # edit it
npm run db:setup
NODE_ENV=production node src/server.js
```

Database user: give the app its own MySQL user with rights on its own database only. `db:setup` needs `CREATE`; if your host creates databases for you, run `db:migrate` and `db:seed` instead.

| Setting | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `COOKIE_SECURE` | `true` |
| `SERVE_CLIENT` | `true`, so the API also serves the web app from one address |
| `CLIENT_ORIGIN` | `https://training.example.com` |
| `TRUST_PROXY` | `1` behind one proxy. Do not set it without a proxy: clients could fake their IP address |
| `JWT_SECRET`, `MEDIA_URL_SECRET` | Two different random values |
| `SEED_*_PASSWORD` | Remove after the first setup |

Keep the process running with systemd or PM2: `pm2 start src/server.js --name training-crm --cwd server`.

## Nginx
```nginx
server {
  listen 443 ssl http2;
  server_name training.example.com;
  # ssl_certificate ...
  client_max_body_size 30m;            # above one upload part (at least 8 MB) and 25 MB for reference files
  location / {
    proxy_pass http://127.0.0.1:4100;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_request_buffering off;       # real upload progress
    proxy_buffering off;               # video streaming
    proxy_read_timeout 900s;
  }
}
```

## S3-compatible storage
Set `STORAGE_DRIVER=s3` and the `S3_*` values. Keep the bucket private with all public access blocked. The key needs only `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` and `s3:AbortMultipartUpload` on that bucket. Add a lifecycle rule that aborts incomplete multipart uploads after 3 days.

Uploads pass through the API, so the bucket needs no CORS rules. Playback goes straight to the bucket through a signed link valid for `PLAYBACK_URL_MINUTES`; unlike local links, these stay valid until they expire even after logout. Videos stored locally keep working after the switch as long as the local folder stays. **Reference files and profile photos do not:** copy `resources/` and `avatars/` into the bucket under the same names.

## Backups
Back up the **database and the files together**; one is useless without the other.

```bash
# daily
mysqldump --single-transaction --routines -u backup -p training_crm | gzip > training_crm_$(date +%F).sql.gz
rsync -a --exclude tmp/ /srv/training-crm-storage/ backup-host:/training-crm-storage/   # no --delete
```

Run the database dump first, then the files. Keep 7 daily, 4 weekly and 6 monthly dumps, at least one copy on another machine, and store `.env` separately in a password manager. With S3, turn on bucket versioning. Test a restore every few months: load the dump into an empty database, point `.env` at it and play one old video.

## Email
Set the variables from [SMTP_CONFIGURATION.md](SMTP_CONFIGURATION.md) and the jobs from [CRON_EMAIL_SCHEDULING.md](CRON_EMAIL_SCHEDULING.md).

## Updating
**On Hostinger** every push to `main` is deployed, and the app updates the database when it starts. Make a database backup in hPanel **before** the push.

Back up, `git pull`, repeat the install and build steps, `npm run db:migrate`, restart. The server refuses to start while migrations are pending.

## Checks after going live
1. `GET /api/health` returns `{"status":"ok"}`.
2. `https://your-domain/.env` and the storage folder are not reachable.
3. Upload a video from a phone, play it as admin, and open its copied link in a private window after signing out.
