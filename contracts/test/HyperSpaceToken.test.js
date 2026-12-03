const { expect } = require("chai");
const { ethers } = require("hardhat");
const allocation = require("../allocation");

const SUPPLY = ethers.parseEther("100000000");

describe("HyperSpaceToken", () => {
  let signers, recipients, bps, token;

  beforeEach(async () => {
    signers = await ethers.getSigners();
    recipients = allocation.map((_, i) => signers[i + 1].address);
    bps = allocation.map((a) => a.bps);
    token = await ethers.deployContract("HyperSpaceToken", [recipients, bps]);
  });

  it("has the right name, symbol and decimals", async () => {
    expect(await token.name()).to.equal("HyperSpace");
    expect(await token.symbol()).to.equal("HYPERSPACE");
    expect(await token.decimals()).to.equal(18);
  });

  it("mints exactly 100,000,000 tokens at launch", async () => {
    expect(await token.totalSupply()).to.equal(SUPPLY);
    expect(await token.TOTAL_SUPPLY()).to.equal(SUPPLY);
  });

  it("allocation file sums to 100% with the founder at 20%", () => {
    expect(allocation.reduce((s, a) => s + a.bps, 0)).to.equal(10_000);
    expect(allocation.find((a) => a.key === "founder").bps).to.equal(2000);
  });

  it("gives the founder wallet 20,000,000 (20%)", async () => {
    const i = allocation.findIndex((a) => a.key === "founder");
    expect(await token.balanceOf(recipients[i])).to.equal(ethers.parseEther("20000000"));
  });

  it("gives every bucket its share and nothing to the deployer", async () => {
    for (let i = 0; i < recipients.length; i++) {
      expect(await token.balanceOf(recipients[i])).to.equal((SUPPLY * BigInt(bps[i])) / 10_000n);
    }
    expect(await token.balanceOf(signers[0].address)).to.equal(0n);
  });

  it("emits Allocated for each bucket", async () => {
    const tx = token.deploymentTransaction();
    for (let i = 0; i < recipients.length; i++) {
      await expect(tx).to.emit(token, "Allocated").withArgs(recipients[i], (SUPPLY * BigInt(bps[i])) / 10_000n, bps[i]);
    }
  });

  it("has no way to mint more and no owner", async () => {
    expect(token.interface.getFunction("mint")).to.equal(null);
    expect(token.interface.getFunction("owner")).to.equal(null);
  });

  it("lets holders transfer and burn, lowering supply", async () => {
    const [, a, b] = signers;
    await token.connect(a).transfer(b.address, ethers.parseEther("10"));
    await token.connect(b).burn(ethers.parseEther("4"));
    expect(await token.totalSupply()).to.equal(SUPPLY - ethers.parseEther("4"));
  });

  it("supports burnFrom after approval (burn-on-spend)", async () => {
    const [, holder, spender] = signers;
    await token.connect(holder).approve(spender.address, ethers.parseEther("5"));
    await token.connect(spender).burnFrom(holder.address, ethers.parseEther("5"));
    expect(await token.totalSupply()).to.equal(SUPPLY - ethers.parseEther("5"));
  });

  it("supports EIP-2612 permit", async () => {
    const [, owner, spender] = signers;
    const value = ethers.parseEther("1");
    const deadline = ethers.MaxUint256;
    const { chainId } = await ethers.provider.getNetwork();
    const sig = ethers.Signature.from(
      await owner.signTypedData(
        { name: "HyperSpace", version: "1", chainId, verifyingContract: await token.getAddress() },
        { Permit: [
          { name: "owner", type: "address" }, { name: "spender", type: "address" },
          { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ] },
        { owner: owner.address, spender: spender.address, value, nonce: 0, deadline }
      )
    );
    await token.permit(owner.address, spender.address, value, deadline, sig.v, sig.r, sig.s);
    expect(await token.allowance(owner.address, spender.address)).to.equal(value);
  });

  it("sends rounding dust to the last recipient so supply is exact", async () => {
    const r = signers.slice(1, 4).map((s) => s.address);
    const t = await ethers.deployContract("HyperSpaceToken", [r, [3333, 3333, 3334]]);
    const sum = (await Promise.all(r.map((x) => t.balanceOf(x)))).reduce((s, v) => s + v, 0n);
    expect(sum).to.equal(SUPPLY);
  });

  it("allows one wallet to hold several buckets", async () => {
    const a = signers[1].address;
    const t = await ethers.deployContract("HyperSpaceToken", [[a, a], [2000, 8000]]);
    expect(await t.balanceOf(a)).to.equal(SUPPLY);
  });

  describe("rejects bad allocations", () => {
    let F;
    beforeEach(async () => (F = await ethers.getContractFactory("HyperSpaceToken")));

    it("bps not summing to 100%", async () => {
      await expect(F.deploy([signers[1].address], [9999])).to.be.revertedWithCustomError(F, "BpsNotFull").withArgs(9999);
      await expect(F.deploy([signers[1].address, signers[2].address], [9000, 2000])).to.be.revertedWithCustomError(F, "BpsNotFull");
    });
    it("mismatched arrays", async () => {
      await expect(F.deploy([signers[1].address], [5000, 5000])).to.be.revertedWithCustomError(F, "LengthMismatch");
    });
    it("no recipients", async () => {
      await expect(F.deploy([], [])).to.be.revertedWithCustomError(F, "NoRecipients");
    });
    it("a zero share", async () => {
      await expect(F.deploy([signers[1].address, signers[2].address], [10000, 0])).to.be.revertedWithCustomError(F, "ZeroBps");
    });
    it("the zero address", async () => {
      await expect(F.deploy([ethers.ZeroAddress], [10000])).to.be.revertedWithCustomError(F, "ERC20InvalidReceiver");
    });
  });

  it("deploys well under HyperEVM's 3M small-block gas limit", async () => {
    const receipt = await token.deploymentTransaction().wait();
    console.log(`      deploy gas used: ${receipt.gasUsed}`);
    expect(receipt.gasUsed).to.be.lessThan(3_000_000n);
  });
});
