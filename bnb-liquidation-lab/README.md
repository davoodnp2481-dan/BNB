# BNB Liquidation Lab

Read-only research and simulation starter for BNB Smart Chain / Venus Protocol.

## Safety boundary
This version has no signer, private key, wallet connection, transaction sender, flash-loan executor, liquidation executor, or token-transfer functionality. It checks BNB RPC connectivity and runs local simulation calculations only.

## Setup
Requires Node.js 22+.
```bash
cp .env.example .env
# Set BNB_RPC_URL in .env
npm install
npm test
npm run build
npm run scan
npm run dev
```
Open http://localhost:3000.

## GitHub Actions
Add repository secret `BNB_RPC_URL`. Run `Read-only BNB Scan` manually or on its schedule. SQLite is uploaded as a run-scoped artifact, not a continuously writable database.

## Venus integration status
`config/venus-core.json` is intentionally `UNVERIFIED_CONFIGURATION`. Live account scanning stays disabled until official current deployment addresses, ABIs, PoolLens methods and account enumeration are verified against official documentation and on-chain code.

## Important
The sample profit calculation is arithmetic simulation, not evidence that an opportunity exists or is executable. A generic collateral/debt ratio is not Venus' authoritative liquidation eligibility calculation.
