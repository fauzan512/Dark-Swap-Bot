# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod, `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Artifacts

### SwapCC Bot Dashboard (`artifacts/swapbot`)
- React + Vite frontend, dark-themed control panel for crypto swap bots
- URL: `/` (root)
- Features:
  - Dashboard overview with global stats (active bots, success rate, total volume)
  - Account management: add multiple accounts via mnemonic phrase
  - Configuration: min swap CC/USDC, swap amounts, poll interval in seconds
  - Live log feed with color-coded levels (INFO/SUCCESS/ERROR/WARNING/SWAP/RECAP)
  - Per-bot start/stop control with real-time balance display

### API Server (`artifacts/api-server`)
- Express 5 backend
- URL prefix: `/api`
- Key routes: `/api/accounts`, `/api/bots`, `/api/config`, `/api/logs`
- Bot engine: `src/lib/bot-engine.ts` — pure TypeScript swap bot logic
  - BIP32 key derivation (mnemonic → Ed25519)
  - Wallet auth (Cantor8 API), Vector API auth
  - Swap flow: quote → order → transfer → poll
  - In-memory account/bot/log state (no DB needed)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## External APIs Used
- Wallet API: `https://wallet-backend.main.digik.cantor8.tech/api`
- Vector API: `https://api.vectornine.tech`

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
