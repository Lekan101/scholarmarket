# Clean-Room Windows and Unix Setup Walkthrough

Verify a fresh checkout end-to-end on Testnet-only defaults across both POSIX shells (macOS/Linux) and Windows PowerShell.

## Prerequisites

- Node.js 20+ and npm (matching `package-lock.json` in each package).
- Run commands from the repository root (`Esure/`), `esure-backend/`, `esure-frontend/`, or `esure-cli/`.

## Local MongoDB and Redis

```bash
docker compose up -d
docker compose ps   # both services should report "healthy"
npm run migrate     # creates collections, validators and indexes
```

`docker-compose.yml` binds MongoDB to `127.0.0.1:27017` and Redis to `127.0.0.1:6379`, so neither is reachable from the local network. Point the app at them in `.env.local`:

```bash
MONGODB_URI=mongodb://localhost:27017/scholarmarket
REDIS_URL=redis://localhost:6379
```

To enable MongoDB authentication, set `MONGO_ROOT_USER` and `MONGO_ROOT_PASSWORD` before the first `docker compose up` (they only apply to an empty volume) and include them in the URI: `mongodb://<user>:<password>@localhost:27017/scholarmarket?authSource=admin`.

Indexes are created only by migrations (`npm run migrate`). No setup script inserts sample data.

## POSIX (macOS / Linux — bash/zsh)

```bash
git clone https://github.com/Esureorg/Esure.git
cd Esure

# Backend
cd esure-backend && npm ci && npm run check && cd ..

# Frontend
cd esure-frontend && npm ci && npm run check && cd ..

# CLI
cd esure-cli && npm ci && npm run check && cd ..
```

Expected output: each `npm ci` installs cleanly from its package `package-lock.json` without modifying lockfiles, and `npm run check` exits with status `0` after typechecking and running tests.

## Windows (PowerShell)

```powershell
git clone https://github.com/Esureorg/Esure.git
Set-Location Esure

# Backend
Push-Location esure-backend; npm ci; npm run check; Pop-Location

# Frontend
Push-Location esure-frontend; npm ci; npm run check; Pop-Location

# CLI
Push-Location esure-cli; npm ci; npm run check; Pop-Location
```

Expected output: PowerShell executes each package's `npm ci` and `npm run check` using the package-local `package-lock.json` and exits with `$LASTEXITCODE -eq 0`. Keep all verification in Testnet-only mode (do not set Mainnet or real-value credentials).
