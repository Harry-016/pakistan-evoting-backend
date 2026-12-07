import { ethers, upgrades } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const [deployer] = await ethers.getSigners();
  // This wallet will be set as the owner of all contracts
  const ADMIN_ADDRESS = process.env.ADMIN_ADDRESS || deployer.address;

  console.log("\n🚀 Starting Deployment...");
  console.log("Deployer account:", deployer.address);
  console.log("Target admin address:", ADMIN_ADDRESS);

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Deployer balance:", ethers.formatEther(balance), "ETH");

  if (balance < ethers.parseEther("0.005")) {
    throw new Error("Insufficient funds for deployment. Please get Sepolia testnet ETH.");
  }

  // ─── 1. Deploy (or reuse) EVT ────────────────────────────────────────────────
  let evt: any;
  let evtAddress: string;
  if (process.env.EXISTING_EVT_ADDRESS) {
    evtAddress = process.env.EXISTING_EVT_ADDRESS;
    evt = await ethers.getContractAt("EVT", evtAddress);
    console.log("\n✓ Reusing already-deployed EVT at:", evtAddress);
  } else {
    console.log("\nDeploying EVT Token...");
    const EVTFactory = await ethers.getContractFactory("EVT");
    evt = await EVTFactory.deploy();
    await evt.waitForDeployment();
    evtAddress = await evt.getAddress();
    console.log("✓ EVT deployed to:", evtAddress);
  }

  // ─── 2. Deploy eVotingSystem (UUPS Proxy) ──────────────────────────────────────
  console.log("\nDeploying eVotingSystem as UUPS Proxy...");
  const EVotingSystemFactory = await ethers.getContractFactory("eVotingSystem");
  const eVotingSystem = await upgrades.deployProxy(
    EVotingSystemFactory,
    [evtAddress, ADMIN_ADDRESS],
    { kind: "uups", initializer: "initialize", timeout: 180000 }
  );
  await eVotingSystem.waitForDeployment();
  const eVotingSystemAddress = await eVotingSystem.getAddress();
  console.log("✓ eVotingSystem UUPS Proxy deployed to:", eVotingSystemAddress);

  // ─── 3. Transfer EVT ownership to eVotingSystem Proxy ────────────────────────
  console.log("\nTransferring EVT ownership to eVotingSystem Proxy...");
  const evtTx = await evt.transferOwnership(eVotingSystemAddress);
  await evtTx.wait();
  console.log("✓ EVT ownership transferred to eVotingSystem Proxy");

  // ─── Verify ownership ─────────────────────────────────────────────────────
  const owner = await eVotingSystem.owner();
  console.log("\n=== DEPLOYMENT COMPLETE ===");
  console.log("EVT address:          ", evtAddress);
  console.log("eVotingSystem Proxy:  ", eVotingSystemAddress);
  console.log("Contract owner:       ", owner);

  // ─── Write deployed addresses to a JSON file ──────────────────────────────
  const network = await ethers.provider.getNetwork();
  const deploymentInfo = {
    eVotingSystem: eVotingSystemAddress,
    EVT: evtAddress,
    adminAddress: owner,
    network: network.name,
    chainId: Number(network.chainId),
    isProxy: true,
    proxyType: "UUPS",
    deployedAt: new Date().toISOString(),
  };

  const outputPath = path.join(__dirname, "../deployed_addresses.json");
  fs.writeFileSync(outputPath, JSON.stringify(deploymentInfo, null, 2));
  console.log("✓ Saved addresses to:", outputPath);

  // ─── Update backend/.env ──────────────────────────────────────────────────
  const envPath = path.join(__dirname, "../.env");
  if (fs.existsSync(envPath)) {
    let envContent = fs.readFileSync(envPath, "utf8");
    envContent = envContent.replace(/EVOTING_ADDRESS=.*/g, `EVOTING_ADDRESS=${eVotingSystemAddress}`);
    envContent = envContent.replace(/EVT_ADDRESS=.*/g, `EVT_ADDRESS=${evtAddress}`);
    fs.writeFileSync(envPath, envContent);
    console.log("✓ Updated backend/.env");
  }

  // ─── Update frontend contracts.ts ─────────────────────────────────────────
  const frontendContractsPath = path.join(__dirname, "../../Frontend/src/config/contracts.ts");
  if (fs.existsSync(frontendContractsPath)) {
    let fc = fs.readFileSync(frontendContractsPath, "utf8");
    fc = fc.replace(/export const ADMIN_ADDRESS\s*=\s*"[^"]*";/, `export const ADMIN_ADDRESS = "${owner}";`);
    fc = fc.replace(/eVotingSystem:\s*"[^"]*"/, `eVotingSystem: "${eVotingSystemAddress}"`);
    fc = fc.replace(/EVT:\s*"[^"]*"/, `EVT:           "${evtAddress}"`);
    fs.writeFileSync(frontendContractsPath, fc);
    console.log("✓ Updated Frontend/src/config/contracts.ts");
  }

  // ─── Copy ABIs to frontend & backend/api/abis ─────────────────────────────
  const abiSrc = path.join(__dirname, "../artifacts/contracts/E.VotingSystem.sol/eVotingSystem.json");
  const abiDest = path.join(__dirname, "../../Frontend/src/config/abis/eVotingSystem.json");
  const apiAbiDest = path.join(__dirname, "../api/abis/eVotingSystem.json");
  if (fs.existsSync(abiSrc)) {
    fs.copyFileSync(abiSrc, abiDest);
    fs.copyFileSync(abiSrc, apiAbiDest);
    console.log("✓ Copied fresh eVotingSystem ABI");
  }
  const evtAbiSrc = path.join(__dirname, "../artifacts/contracts/E.VotingToken.sol/EVT.json");
  const evtAbiDest = path.join(__dirname, "../../Frontend/src/config/abis/EVT.json");
  const apiEvtAbiDest = path.join(__dirname, "../api/abis/EVT.json");
  if (fs.existsSync(evtAbiSrc)) {
    fs.copyFileSync(evtAbiSrc, evtAbiDest);
    fs.copyFileSync(evtAbiSrc, apiEvtAbiDest);
    console.log("✓ Copied fresh EVT ABI");
  }
}

main().catch((error) => {
  console.error("Deployment failed:", error);
  process.exitCode = 1;
});
