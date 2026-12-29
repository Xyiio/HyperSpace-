// Deploys HyperSpaceToken.
//   npx hardhat run scripts/deploy.js --network hyperevmTestnet
// Set DRY_RUN=1 to print the plan and gas estimate without sending anything.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const allocation = require("../allocation");

const TESTNETS = new Set(["hyperevmTestnet", "hardhat", "localhost"]);

async function main() {
  const { ethers, network } = hre;
  const isMainnet = !TESTNETS.has(network.name);
  const dryRun = process.env.DRY_RUN === "1";

  if (isMainnet && process.env.HYPERSPACE_ALLOW_MAINNET !== "yes") {
    throw new Error(
      `Refusing to deploy to "${network.name}". Mainnet needs HYPERSPACE_ALLOW_MAINNET=yes, ` +
        "set on purpose after the testnet deploy has been checked."
    );
  }

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No deployer. Set DEPLOYER_PRIVATE_KEY in contracts/.env");

  const totalBps = allocation.reduce((s, a) => s + a.bps, 0);
  if (totalBps !== 10_000) throw new Error(`allocation.js sums to ${totalBps} bps, expected 10000`);

  const recipients = [];
  const missing = [];
  for (const a of allocation) {
    let addr = process.env[a.env];
    if (!addr) {
      if (isMainnet) missing.push(a.env);
      addr = deployer.address; // testnet only: park unset buckets on the deployer
    }
    if (!ethers.isAddress(addr)) throw new Error(`${a.env} is not a valid address: ${addr}`);
    recipients.push(ethers.getAddress(addr));
  }
  if (missing.length) throw new Error(`Mainnet needs every wallet set. Missing: ${missing.join(", ")}`);

  const supply = 100_000_000;
  console.log(`Network:  ${network.name} (chainId ${network.config.chainId ?? "local"})`);
  console.log(`Deployer: ${deployer.address}`);
  console.log(`Balance:  ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} HYPE\n`);
  console.log("Allocation:");
  allocation.forEach((a, i) => {
    const pct = (a.bps / 100).toFixed(2).padStart(6);
    const tokens = ((supply * a.bps) / 10_000).toLocaleString("en-US").padStart(12);
    const parked = !process.env[a.env] ? "  (unset, using deployer)" : "";
    console.log(`  ${a.label.padEnd(36)} ${pct}%  ${tokens} HYPERSPACE  ${recipients[i]}${parked}`);
  });

  const bps = allocation.map((a) => a.bps);
  const Factory = await ethers.getContractFactory("HyperSpaceToken");
  const deployTx = await Factory.getDeployTransaction(recipients, bps);
  const gas = await ethers.provider.estimateGas({ ...deployTx, from: deployer.address });
  const fee = await ethers.provider.getFeeData();
  const price = fee.maxFeePerGas ?? fee.gasPrice ?? 0n;
  console.log(`\nEstimated gas: ${gas} (HyperEVM small blocks allow 3,000,000)`);
  console.log(`Estimated max cost: ${ethers.formatEther(gas * price)} HYPE`);

  if (dryRun) {
    console.log("\nDRY_RUN=1, nothing sent.");
    return;
  }

  const token = await Factory.deploy(recipients, bps);
  const receipt = await token.deploymentTransaction().wait();
  const address = await token.getAddress();
  console.log(`\nHyperSpaceToken deployed at ${address}`);
  console.log(`Tx: ${receipt.hash}  gas used: ${receipt.gasUsed}`);

  const out = {
    network: network.name,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    address,
    txHash: receipt.hash,
    block: receipt.blockNumber,
    deployer: deployer.address,
    allocation: allocation.map((a, i) => ({ key: a.key, label: a.label, bps: a.bps, recipient: recipients[i] })),
    deployedAt: new Date().toISOString(),
  };
  if (network.name !== "hardhat") {
    const dir = path.join(__dirname, "..", "deployments");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(out, null, 2) + "\n");
    console.log(`Saved deployments/${network.name}.json`);
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exitCode = 1;
});
