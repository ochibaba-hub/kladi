# KLADI — Deployment Guide & Backup/Recovery

## Production Architecture
- **Frontend**: Built static Vite bundle served from `dist/` by Express (`NODE_ENV=production`).
- **Backend**: Node.js 22+ running `server.ts` on `PORT=3000` (or platform-injected `PORT`).
- **Primary Relational DB**: Supabase / PostgreSQL via `/supabase/migrations/0001_kladi_schema.sql`.
- **Optional 3D Cloud Sync**: Firebase Firestore using `firebase-applet-config.json` (`projectId: iconic-pillar-06t0w`, named DB `ai-studio-kladiaiavatareng-9f77da35-13e5-4f66-9b8e-1d76ba3d8108`).

## Deployment Steps
1. **Install dependencies reproducibly**:
   ```bash
   npm ci
   ```
2. **Apply Database Migrations**:
   - In Supabase SQL editor or CLI (`supabase db push`), execute `/supabase/migrations/0001_kladi_schema.sql`.
   - Deploy Firestore rules and indexes using Firebase CLI:
     ```bash
     firebase deploy --only firestore:rules,firestore:indexes
     ```
3. **Configure Environment Secrets** (refer to `.env.example`):
   - Set `NODE_ENV=production`, `APP_URL=https://<final-domain>`, strong `SESSION_SECRET`, `GEMINI_API_KEY`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSCODE`, and `SMTP_*`.
   - Keep `INTASEND_ENV=sandbox` until IntaSend approves the final production domain URL.
4. **Build & Run**:
   ```bash
   npm run build
   npm run lint
   npm start
   ```
5. **Health Check & Rollback**:
   - Verify `GET /api/health` returns `HTTP 200` and `"status": "ok"`.
   - Keep previous container revision tagged in Cloud Run/Docker for instant traffic rollback if health checks fail.

## Backup & Recovery
- **PostgreSQL / Supabase**: Enable daily automated Point-in-Time Recovery (PITR) backups. Test restores monthly into a staging database:
  ```bash
  pg_dump "$DATABASE_URL" -Fc -f kladi_$(date +%F).dump
  pg_restore --clean --if-exists -d "$STAGING_DATABASE_URL" kladi_YYYY-MM-DD.dump
  ```
- **Local Atomic Store (Dev/Staging only)**: `data/kladi_store.json` uses temp-file write + atomic rename. Copy `data/kladi_store.json` before destructive maintenance; corrupt files are automatically preserved as `*.corrupt-<timestamp>`.
- **Firestore**: Schedule nightly managed exports to Cloud Storage (`gcloud firestore export gs://<backup-bucket>/kladi`).
