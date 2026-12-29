# HYPERSPACE token

The HyperSpace app's native token, deployed as a plain ERC-20 on HyperEVM
(Hyperliquid's EVM). This is the low-cost route: no HIP-1 ticker auction.
It can be linked to HyperCore as a spot asset later.

| | |
|---|---|
| Name / symbol | HyperSpace / HYPERSPACE |
| Decimals | 18 |
| Supply | 100,000,000, all minted once at deploy. Fixed: no mint function. |
| Admin | None. No owner, pause, blacklist or upgrade. |
| Extras | `burn` / `burnFrom` (burn-on-spend in the marketplace), EIP-2612 `permit` (approve by signature) |
| Deploy gas | ~1.1M, under HyperEVM's 3M small-block limit, so no big-block setup needed |

## Launch allocation (proposal)

Set in [`allocation.js`](allocation.js). Each bucket's wallet comes from `.env`.

| Bucket | Share | Tokens |
|---|---|---|
| Founder (Mitchell) | 20% | 20,000,000 |
| Community and creator rewards | 30% | 30,000,000 |
| Treasury (ops, grants, listings) | 15% | 15,000,000 |
| DEX liquidity | 15% | 15,000,000 |
| Early-user airdrop | 10% | 10,000,000 |
| Future team and contributors | 10% | 10,000,000 |

Before mainnet, consider putting the treasury and community buckets in a
multisig, and the founder and team buckets behind a vesting contract (for
example OpenZeppelin `VestingWallet`). The token contract does not change for
that: you pass the multisig or vesting address as the bucket's wallet.

## Use

```bash
cd contracts
npm install
npm test                      # 18 tests on a local chain
cp .env.example .env          # fill in DEPLOYER_PRIVATE_KEY and wallets
npm run deploy:testnet:dry    # prints the plan and gas estimate, sends nothing
npm run deploy:testnet        # deploys to HyperEVM testnet (chain 998)
```

The deploy writes `deployments/hyperevmTestnet.json` with the token address.

- The deployer needs a little **testnet HYPE** on HyperEVM for gas (a few
  thousandths of a HYPE).
- On testnet, any allocation wallet left unset goes to the deployer.
- Mainnet (`--network hyperevm`, chain 999) is blocked unless
  `HYPERSPACE_ALLOW_MAINNET=yes` is set, and then every wallet must be set.
- The compiler is the `solc` npm package, so nothing is downloaded at compile time.

## Networks

| | Chain ID | RPC |
|---|---|---|
| HyperEVM testnet | 998 | https://rpc.hyperliquid-testnet.xyz/evm |
| HyperEVM mainnet | 999 | https://rpc.hyperliquid.xyz/evm |
