# TrustChain

TrustChain is an event-driven economic coordination platform that connects open-source software dependencies through automated migration bounties, grant stream controls, cryptographic event verification, and chained downstream reactions.

## Repository Structure

```text
├── frontend/               # Standalone React + Vite + Tailwind + React Flow UI
├── backend/                # Standalone Express + Ethers v6 EIP-712 & HMAC API server
├── contracts/              # Solidity ^0.8.20 smart contracts
├── server.ts               # Unified root entry point for single-port preview/deployment
└── package.json            # Root workspace scripts
```

## Running Separately (Local Development)

### 1. Start the Backend (`http://localhost:4000`)

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

### 2. Start the Frontend (`http://localhost:5173`)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

The standalone `frontend/vite.config.ts` automatically proxies `/api/*` to `http://localhost:4000`.

If deploying `frontend/` and `backend/` to separate hosts (for example Vercel + Render/Fly.io), set:
- `VITE_API_BASE_URL` in `frontend/.env` to your deployed backend URL.
- `CORS_ORIGIN` in `backend/.env` to your deployed frontend origin.

## Running Unified (Single Port `3000`)

From the repository root:

```bash
npm install
npm run dev
```

## Pushing to GitHub

To push the entire monorepo:

```bash
git init
git add .
git commit -m "Split Chain of Consequences into frontend, backend, and contracts"
git branch -M main
git remote add origin <YOUR_GITHUB_REPO_URL>
git push -u origin main
```

Both `frontend/` and `backend/` also include their own `package.json`, `tsconfig.json`, `.env.example`, and `.gitignore` so either folder can be pushed or deployed independently.
