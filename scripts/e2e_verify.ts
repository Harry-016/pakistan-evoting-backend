import { ethers } from "hardhat";

async function main() {
  console.log("\n🧪 Running E2E Verification against Localhost Network...");

  const [deployer, candidate1Wallet, candidate2Wallet, voterWallet] = await ethers.getSigners();

  await ethers.provider.send("hardhat_impersonateAccount", ["0x041F913a616362e67CdcE5d476F6BDeC7776f309"]);
  const adminSigner = await ethers.getSigner("0x041F913a616362e67CdcE5d476F6BDeC7776f309");

  // eVotingSystem deployed address
  const eVotingAddress = "0x0165878A594ca255338adfa4d48449f69242Eb8F";
  const eVoting = await ethers.getContractAt("eVotingSystem", eVotingAddress);

  console.log("Current Candidate count:", (await eVoting.getCandidateCount()).toString());
  console.log("Current Voter count:", (await eVoting.getVoterCount()).toString());

  // 1. Candidate 1 applies if not already
  const app1 = await eVoting.candidateApplications(candidate1Wallet.address);
  if (!app1.exists) {
    const cnic1 = ethers.keccak256(ethers.toUtf8Bytes("35201-1111111-1"));
    console.log("\n--- Submitting Candidate 1 application ---");
    const txApp1 = await eVoting.connect(candidate1Wallet).requestCandidacy(
      "Candidate Alpha",
      cnic1,
      "03001234567",
      35,
      "Justice Party",
      "https://api.dicebear.com/7.x/bottts/svg?seed=alpha"
    );
    await txApp1.wait();
    console.log("Candidate 1 applied: ✓");
  } else {
    console.log("Candidate 1 application already exists.");
  }

  // 2. Candidate 2 applies if not already
  const app2 = await eVoting.candidateApplications(candidate2Wallet.address);
  if (!app2.exists) {
    const cnic2 = ethers.keccak256(ethers.toUtf8Bytes("35201-2222222-2"));
    console.log("\n--- Submitting Candidate 2 application ---");
    const txApp2 = await eVoting.connect(candidate2Wallet).requestCandidacy(
      "Candidate Beta",
      cnic2,
      "03009876543",
      42,
      "Progress Party",
      "https://api.dicebear.com/7.x/bottts/svg?seed=beta"
    );
    await txApp2.wait();
    console.log("Candidate 2 applied: ✓");
  } else {
    console.log("Candidate 2 application already exists.");
  }

  // 3. Admin approves Candidate 1
  console.log("\n--- Admin approving Candidate 1 ---");
  const txApprove1 = await eVoting.connect(adminSigner).approveCandidateApplication(candidate1Wallet.address);
  await txApprove1.wait();
  console.log("Candidate 1 approved: ✓");

  // 4. Admin approves Candidate 2
  console.log("\n--- Admin approving Candidate 2 ---");
  const txApprove2 = await eVoting.connect(adminSigner).approveCandidateApplication(candidate2Wallet.address);
  await txApprove2.wait();
  console.log("Candidate 2 approved: ✓");

  // Check total candidates
  const count = await eVoting.getCandidateCount();
  console.log("\nTotal approved candidates on-chain:", count.toString());
  for (let i = 0; i < Number(count); i++) {
    const c = await eVoting.candidates(i);
    console.log(`Candidate [${i}]: ${c.name} | Party: ${c.partyName} | Active: ${c.isActive} | Wallet: ${c.candidateAddress}`);
  }

  // 5. Voter registers
  console.log("\n--- Voter registering ---");
  const voterCnic = ethers.keccak256(ethers.toUtf8Bytes("35201-9999999-9"));
  const txReg = await eVoting.connect(voterWallet).registerVoter("Zain Malik", 25, voterCnic);
  await txReg.wait();
  console.log("Voter registered: ✓");

  const vCount = await eVoting.getVoterCount();
  console.log("Total registered voters in voterList[]:", vCount.toString());
  const vAddr = await eVoting.voterList(0);
  const vInfo = await eVoting.voters(vAddr);
  console.log(`Voter [0]: Name: ${vInfo.name} | Verified: ${vInfo.isVerified} | Address: ${vAddr}`);

  // 6. Admin Authorizes CNIC in NADRA simulator & Verifies Voter
  console.log("\n--- Admin Authorizing & Verifying Voter ---");
  const txAuth = await eVoting.connect(adminSigner).addAuthorizedVoter(vInfo.cnicHash);
  await txAuth.wait();
  const txVer = await eVoting.connect(adminSigner).verifyVoter(vAddr);
  await txVer.wait();
  const vInfoAfter = await eVoting.voters(vAddr);
  console.log(`Voter [0] verified status: ${vInfoAfter.isVerified} ✓`);

  console.log("\n✅ ALL E2E CONTRACT FLOWS VERIFIED SUCCESSFULLY!");
}

main().catch((err) => {
  console.error("E2E Test Failed:", err);
  process.exitCode = 1;
});
