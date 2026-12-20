# CineScope production deployment

This guide covers the existing setup only:

- Repository: `irfananwar123/cinescope`
- Production branch: `main`
- Frontend: Vite + React in `frontend/`, hosted on InfinityFree at `https://moviees.free.je`
- Backend: the existing Flask Web Service on Render, using MongoDB Atlas
- Workflow: `.github/workflows/deploy-frontend.yml`

No new Render service is created by this workflow. It only builds and uploads `frontend/dist/`.

## What the workflow does

On a push to `main` that changes `frontend/**` or the workflow file, and on manual `workflow_dispatch`:

1. Checks out the repository.
2. Sets up Node.js `22.12.0` (Vite 8 requires Node `^20.19.0 || >=22.12.0`).
3. Validates the GitHub variable/secrets before any build or upload.
4. Verifies the XML sitemaps are current with `python3 scripts/generate_sitemaps.py --check`, so a new catalogue entry cannot be missing from search.
5. Runs `npm ci` in `frontend/` using `frontend/package-lock.json`.
6. Builds with `npm run build`, passing `VITE_API_BASE_URL` from the GitHub variable of the same name. The Vite config now **hard-fails** the build if that variable is missing, malformed, or still a placeholder, so a broken bundle cannot be emitted locally or in CI.
7. Confirms `frontend/dist/index.html`, a populated `frontend/dist/assets/`, and `frontend/dist/.htaccess` exist. It also verifies the built JS contains the configured backend host and no same-origin `/api/...` fetches before any upload is allowed.
8. Refuses to upload if any `.env`, source, or backend-style file ended up in `dist/`.
9. Uploads only the contents of `frontend/dist/` over explicit FTPS using `scripts/deploy_ftps.py`. The script keeps a small `.cinescope-deploy-manifest.json` on the server with SHA-256 hashes, so unchanged files are not transferred again. Assets and `.htaccess` are uploaded first, then `index.html`, then the remaining static files. A failed asset therefore never points the live site at a missing bundle, and a later static-file failure cannot block the app update. Each file is retried with backoff, and the script reconnects after a dropped data socket.
10. Never deletes remote files. A failed non-critical static file (robots, sitemap, manifest) is reported as a warning and retried on the next deployment without blocking the app update.
11. In dry-run mode, connects read-only and lists what would be uploaded without changing anything.
12. Writes a success or failure summary to the GitHub Actions run.

The FTPS connection is explicit TLS on port 21 with a certificate-validating SSL context (`ssl.create_default_context()`). InfinityFree supports FTP over Explicit TLS (FTPS), not SFTP. Do not replace this with plain FTP or an unverified certificate context without investigating the certificate error first.

The previous Node-based FTP action was replaced because InfinityFree kept resetting its data socket (`read ECONNRESET (data socket)` / `Server sent FIN packet unexpectedly`). Python's `ftplib` connects successfully to the same host, and the custom script gives per-file retries, a hash manifest so repeat deployments transfer almost nothing, and a safe upload order. If the manifest is missing, hashed assets with a matching remote size are recorded without re-uploading them.

The generated `.htaccess` also sends `no-store` headers for `index.html` and long-lived cache headers for hashed assets. This prevents a browser from keeping an old entry point that points at a stale JS bundle, which was one way the `Check VITE_API_BASE_URL` error could appear even after a correct deployment.

## XML sitemaps

`frontend/public/sitemap.xml` is a sitemap index pointing at:

- `sitemap-pages.xml` - the home page, search entry points, `/genres`, every curated browse tag and the info pages.
- `sitemap-movies.xml` - one URL per unique IMDb title in the backend `CURATED` catalogue.

Both are generated from `backend/app/routes/movies.py`:

```bash
python scripts/generate_sitemaps.py
```

The deployment workflow runs the same script with `--check` and fails if the committed files are stale. After changing the catalogue, regenerate and commit all three sitemap files together.

## Required GitHub configuration

In the repository, go to **Settings → Secrets and variables → Actions**.

### Secrets

| Name | Where to get it | Notes |
|---|---|---|
| `FTP_SERVER` | InfinityFree Control Panel → **FTP Accounts** for the `moviees.free.je` account | Enter the FTP **hostname** exactly as shown. Do not use the website URL. No `ftp://` prefix, no path, no spaces. |
| `FTP_USERNAME` | The same **FTP Accounts** page | Copy the FTP username exactly. |
| `FTP_PASSWORD` | The same **FTP Accounts** page | Reset/generate it there if needed. It is stored only as a GitHub secret and is never printed by the workflow. |

### Variables

| Name | Where to get it | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | The Render service URL, or the existing validated value in `frontend/.env` | Must be absolute HTTPS, a real public host, no trailing slash, no `/api` suffix, no query string, no credentials. Example shape: `https://<service>.onrender.com`. Use your actual service URL; the example is not a value to deploy. |
| `FTP_SERVER_DIR` | InfinityFree Control Panel → **FTP Accounts** / File Manager for `moviees.free.je` | Copy the exact remote directory shown for that account. Do not guess it. The workflow appends the trailing slash required by the upload action. |

Keep `SECRET_KEY`, `MONGO_URI`, `MONGO_DB`, `OMDB_API_KEY`, and `COOKIE_SECURE` on Render only. They must never be added to GitHub Actions variables or `frontend/.env`.

### Environment review gate

Go to **Settings → Environments → New environment** (or edit the existing one):

- Name it exactly `production`.
- Add at least one **required reviewer** (yourself is enough). This is what prevents the workflow from overwriting the live site before someone reviews it.
- Optionally restrict deployment branches to `main` only.

The workflow declares `environment: production` and `permissions: contents: read`; no write token permission is needed.

## Pinned third-party actions

These were pinned to reviewed commit SHAs corresponding to their release tags:

| Action | Tag | Commit SHA |
|---|---|---|
| `actions/checkout` | `v7.0.1` | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-node` | `v6.2.0` | `6044e13b5dc448c55e2357c09f80417699197238` |

## First deployment: safe test order

1. Add all GitHub secrets/variables above and create the `production` environment with required reviewers **before** merging the workflow.
2. Open a PR containing the workflow, the FTPS deploy script, and this guide. Review the pinned SHAs, path filters, TLS settings, upload ordering, retry policy, and the output-verification step.
3. Merge to `main`. The push triggers a deployment run, but the `production` environment pauses it at **Waiting for approval**. Do not approve it yet.
4. In the Actions tab, run **Deploy frontend to InfinityFree** manually with **dry run** checked (the default). Approve that dry-run run when GitHub asks. It builds the site and lists FTP changes without modifying the remote files.
5. Review the dry-run summary and log. Confirm:
   - no configuration validation error;
   - `Build output verified...`;
   - the FTPS connection succeeds with strict certificate validation;
   - only `frontend/dist` files are listed;
   - `.htaccess` is included;
   - no `.env`, `.ts`, `.tsx`, `.py`, `package.json`, or `package-lock.json` is listed.
6. If the dry run is clean, approve the original push-triggered run. That run performs the live upload. You may also run the workflow manually again with **dry run** unchecked.
7. After the live run, verify the site in a browser. An Actions success message alone is not proof that the app behaves correctly.

If you later want fully unattended deployments, you can remove the required reviewers from the `production` environment after the first verified deployment. Leaving them enabled is safer.

## Verifying the live frontend

- The bundle should no longer be the stale `index-3_neEuZR.js`. The new build emits a new hashed JS filename.
- Browser Network tab: curated requests go to `https://<render-host>/api/movies/curated?section=...`, return `200 application/json`, and include credentials.
- CORS/preflight responses include `Access-Control-Allow-Origin: https://moviees.free.je` and `Access-Control-Allow-Credentials: true`; there is no wildcard origin.
- Check login, registration, search, details, favorites, watchlist, and history.
- If you see `Expected a JSON response ... Check VITE_API_BASE_URL`, the deployed bundle was built without the GitHub variable. Re-run the workflow after confirming the variable.
- If you still see `Invalid curated response from server`, the live bundle is likely stale; check the served JS hash and confirm `frontend/dist` was actually uploaded.
- If the upload step logs `read ECONNRESET (data socket)` or `Server sent FIN packet unexpectedly`, let the script retry. It makes five attempts per file with backoff, reconnects between attempts, and uploads `index.html` only after every asset succeeds, so the live site keeps its previous entry point when an asset fails. If a non-critical file still fails, the run shows a warning and the file retries on the next deployment. If a critical asset fails, re-run the workflow later rather than changing to plain FTP or disabling certificate validation.
- The old `.cinescope-ftp-sync-state.json` on the server is no longer used and can be left alone or deleted manually. The current deploy state lives in `.cinescope-deploy-manifest.json`; delete it only if you want the next deployment to re-check every file.

## Verifying the existing Render backend deployment

Do not create a new Render service.

1. Open the Render Dashboard and select the existing CineScope Web Service.
2. Go to **Settings → Build & Deploy** and confirm:
   - Source is the existing GitHub repository `irfananwar123/cinescope`.
   - Branch is `main`.
   - Auto-Deploy is enabled.
   - Root directory/build settings still match the existing service. The repository provides `backend/Procfile`, `backend/requirements.txt`, and `backend/wsgi.py`.
   - Start command matches `gunicorn wsgi:application --bind 0.0.0.0:$PORT` (also declared in `backend/Procfile`).
3. Push a commit to `main` and open the service's **Deployments** tab. A new deployment should appear with the matching commit SHA and reach **Live**.
4. Check `https://<render-host>/api/health` and expect `{"status":"ok"}`.
5. If no deployment appears, check Auto-Deploy, the selected branch, the root directory, and the Render GitHub app's repository access. No repository changes are needed for Render auto-deploy.

Render should keep these environment variables exactly as configured for the existing service: `SECRET_KEY`, `MONGO_URI`, `MONGO_DB`, `OMDB_API_KEY`, and `COOKIE_SECURE=true`. `FRONTEND_ORIGIN`, if used, only adds extra allowed origins; `https://moviees.free.je` and `http://localhost:5173` are already built into the backend.

## Local build check

```powershell
cd C:\cinescope\frontend
npm.cmd ci
npm.cmd run build
```

The build must show no `VITE_API_BASE_URL is missing` warning. For local development only, `.env` may be left unset because Vite proxies `/api` to Flask; the CI build deliberately requires the variable.
