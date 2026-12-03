// HYPERSPACE launch allocation (proposal; change the bps here before mainnet).
// Each bucket's wallet comes from the env var named in `env`.
// Total must be 10,000 bps (100%). The founder share is fixed at 20%.
module.exports = [
  { key: "founder",   label: "Founder (Mitchell)",                   bps: 2000, env: "HYPERSPACE_FOUNDER_ADDRESS" },
  { key: "community", label: "Community and creator rewards",        bps: 3000, env: "HYPERSPACE_COMMUNITY_ADDRESS" },
  { key: "treasury",  label: "Treasury (ops, grants, listings)",     bps: 1500, env: "HYPERSPACE_TREASURY_ADDRESS" },
  { key: "liquidity", label: "DEX liquidity",                        bps: 1500, env: "HYPERSPACE_LIQUIDITY_ADDRESS" },
  { key: "airdrop",   label: "Early-user airdrop",                   bps: 1000, env: "HYPERSPACE_AIRDROP_ADDRESS" },
  { key: "team",      label: "Future team and contributors",         bps: 1000, env: "HYPERSPACE_TEAM_ADDRESS" },
];
