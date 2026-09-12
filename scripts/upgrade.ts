import { ethers, upgrades } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("\n🚀 Starting Contract Upgrade...");
  console.log("Upgrade caller account:", deployer.address);

  const deployedAddressesPath = path.join(__dirname, "../deployed_addresses.json");
  if (!fs.existsSync(deployedAddressesPath)) {
    throw new Error("deployed_addresses.json not found! Run deploy.ts first.");
  }
  const deployedInfo = JSON.parse(fs.readFileSync(deployedAddressesPath, "utf8"));
  const proxyAddress = deployedInfo.eVotingSystem;

  console.log("Existing eVotingSystem Proxy Address:", proxyAddress);

  const EVotingSystemV2 = await ethers.getContractFactory("eVotingSystem");
  console.log("Upgrading implementation behind proxy...");
  const upgraded = await upgrades.upgradeProxy(proxyAddress, EVotingSystemV2);
  await upgraded.waitForDeployment();

  const upgradedAddress = await upgraded.getAddress();
  console.log("✓ Proxy successfully upgraded!");
  console.log("✓ Contract Address Unchanged:", upgradedAddress);

  // Copy ABI to frontend
  const abiSrc = path.join(__dirname, "../artifacts/contracts/E.VotingSystem.sol/eVotingSystem.json");
  const abiDest = path.join(__dirname, "../../frontend/src/config/abis/eVotingSystem.json");
  if (fs.existsSync(abiSrc)) {
    fs.copyFileSync(abiSrc, abiDest);
    console.log("✓ Copied fresh eVotingSystem ABI to frontend/src/config/abis/");
  }
}

main().catch((error) => {
  console.error("Upgrade failed:", error);
  process.exitCode = 1;
});
