# CineScope

CineScope is a production-structured movie and television discovery application. It uses React/Vite for the frontend and Flask/MongoDB for authentication and personal lists.

## Local setup

### Prerequisites
- Node.js 20+
- Python 3.12+ recommended
- MongoDB local server or MongoDB Atlas
- OMDb API key

### 1. Copy environment template
Copy `.env.example` to `.env` at the project root. The Flask app reads environment variables from the process; set them in PowerShell before starting:

```powershell
$env:SECRET_KEY="replace-with-a-long-random-secret"
$env:MONGO_URI="mongodb://localhost:27017"
$env:MONGO_DB="cinescope"
$env:OMDB_API_KEY="your-real-key"
$env:FRONTEND_ORIGIN="http://localhost:5173"
$env:COOKIE_SECURE="false"
```

### 2. Start MongoDB
Use a local MongoDB installation or a MongoDB Atlas connection string.

### 3. Start backend

```powershell
cd C:\cinescope\backend
python -m pip install -r requirements.txt
python app.py
```

Backend: `http://127.0.0.1:5000`

### 4. Start frontend

```powershell
cd C:\cinescope\frontend
npm.cmd install
npm.cmd run dev
```

Frontend: `http://localhost:5173`

## OMDb configuration
Create an account at https://www.omdbapi.com/apikey.aspx and set the key as `OMDB_API_KEY` only on the backend. Never add it to React or Vite environment variables.

## MongoDB Atlas
1. Create a free cluster.
2. Create a database user with a strong password.
3. Add your backend host IP to Atlas Network Access.
4. Set `MONGO_URI` to the SRV connection string.
5. The application creates required indexes when it starts.

## Deployment

### Render backend
1. Create a Render Web Service from the `backend` folder or repository.
2. Set runtime to Python.
3. Build command: `pip install -r requirements.txt`
4. Start command: `gunicorn app:app`
5. Add `SECRET_KEY`, `MONGO_URI`, `MONGO_DB`, `OMDB_API_KEY`, `FRONTEND_ORIGIN`, and `COOKIE_SECURE=true`.
6. Set `FRONTEND_ORIGIN` to the exact Cloudflare Pages URL.

### Cloudflare Pages frontend
1. Create a Pages project connected to this repository.
2. Set root/build directory to `frontend`.
3. Build command: `npm run build`
4. Output directory: `dist`
5. Add Pages environment variable `RENDER_BACKEND_URL` containing the Render service URL.
6. The `/api/*` Pages Function forwards browser requests and cookies to Render.

## Testing

```powershell
cd C:\cinescope\backend
python -m pytest

cd C:\cinescope\frontend
npm.cmd run build
npm.cmd run lint
```

## Known limitations
- Email verification and password recovery require a future email-provider integration.
- OMDb availability and data depend on the configured subscription and API quotas.
- Curated homepage groups are deliberately labelled as curated selections, not API rankings.
