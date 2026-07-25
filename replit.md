# Crypto Payment Gateway API

A real, production-grade crypto payment gateway REST API supporting Bitcoin (BTC), Ethereum (ETH), Litecoin (LTC), and Tether (USDT). Uses HD wallet derivation so every payment gets a unique, deterministic deposit address. Protected by API key authentication.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080, proxied at `/api`)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)

## Required Env Vars

- `DATABASE_URL` — Postgres connection string (managed by Replit)
- `API_KEY_HASH` — SHA-256 hash of your master API key (set via env vars)
- `WALLET_MNEMONIC` — BIP39 mnemonic phrase for HD wallet derivation (set via env vars)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod v3
- Crypto: ethers v6, @scure/bip32, @scure/bip39, @noble/hashes, bs58
- Prices: CoinGecko public API (free, no key needed)
- Blockchain verification: Blockchair public API (free, no key needed)

## Where things live

- `artifacts/api-server/src/routes/` — route handlers (payments, prices, keys, health)
- `artifacts/api-server/src/lib/wallet.ts` — HD wallet address derivation
- `artifacts/api-server/src/lib/blockchain.ts` — blockchain explorer calls + price fetching
- `artifacts/api-server/src/middlewares/auth.ts` — API key middleware
- `lib/db/src/schema/` — DB schema (api_keys, payments tables)

## API Endpoints

All endpoints (except `/api/healthz`) require `X-API-Key: <your-key>` header.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/healthz` | Health check |
| GET | `/api/prices` | Live crypto prices in USD |
| POST | `/api/payments` | Create a payment request |
| GET | `/api/payments` | List all payments |
| GET | `/api/payments/:id` | Get payment by ID |
| POST | `/api/payments/:id/verify` | Verify payment on blockchain |
| DELETE | `/api/payments/:id` | Cancel a pending payment |
| GET | `/api/keys` | List API keys |
| POST | `/api/keys` | Create a new API key |
| DELETE | `/api/keys/:id` | Revoke an API key |

## Architecture decisions

- **HD wallet**: BIP44 derivation (m/44'/{coin}'/0'/0/{index}) from a single mnemonic stored as env var. Each payment gets a unique index so addresses never repeat.
- **Blockchain verification**: Blockchair's free public API — no API key required, supports BTC/ETH/LTC/USDT. Verification is on-demand (not polled).
- **API key system**: Master key hash stored in env var; additional keys stored hashed in DB. Raw keys shown only once at creation.
- **Payment expiry**: Payments expire in 60 minutes by default (configurable 10–1440 min). Expiry is checked on verify.

## User preferences

- Keep API-only (no frontend needed).
- API keys use `pgw_live_` prefix format.

## Gotchas

- Blockchair free tier has rate limits (~30 req/min). Space out verify calls in production; consider getting a Blockchair API key for heavy usage.
- CoinGecko free tier rate limits (~30 req/min). Price fetches are live on every payment creation.
- WALLET_MNEMONIC controls all wallet addresses — back it up securely. Losing it means losing access to all generated addresses.
