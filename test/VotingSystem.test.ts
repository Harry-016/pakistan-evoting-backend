import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

describe("eVotingSystem UUPS & Wallet Authorization Test Suite", function () {
  let eVotingSystem: any;
  let EVT: any;
  let owner: any;
  let addr1: any;
  let addr2: any;
  let candidate1: any;
  let candidate2: any;

  beforeEach(async function () {
    [owner, addr1, addr2, candidate1, candidate2] = await ethers.getSigners();

    const EVTFactory = await ethers.getContractFactory("EVT");
    EVT = await EVTFactory.deploy();
    await EVT.waitForDeployment();

    const eVotingFactory = await ethers.getContractFactory("eVotingSystem");
    eVotingSystem = await upgrades.deployProxy(
      eVotingFactory,
      [await EVT.getAddress(), owner.address],
      { kind: "uups" }
    );
    await eVotingSystem.waitForDeployment();

    // Set voting proxy as owner of EVT so it can mint/burn
    await EVT.transferOwnership(await eVotingSystem.getAddress());
  });

  it("Should deploy as UUPS proxy and set owner correctly", async function () {
    expect(await eVotingSystem.owner()).to.equal(owner.address);
    expect(await eVotingSystem.voteToken()).to.equal(await EVT.getAddress());
  });

  it("Should prevent duplicate CNIC registration", async function () {
    const cnicHash1 = ethers.keccak256(ethers.toUtf8Bytes("12345-1234567-1"));
    await eVotingSystem.connect(addr1).registerVoter("Alice", 25, cnicHash1);
    
    await expect(
      eVotingSystem.connect(addr2).registerVoter("Bob", 30, cnicHash1)
    ).to.be.revertedWith("CNIC already registered");
  });

  it("Should auto-verify and mint 1 EVT if voter wallet was pre-authorized in NADRA", async function () {
    // Admin pre-authorizes addr1's wallet
    await eVotingSystem.addAuthorizedVoterWallet(addr1.address);
    expect(await eVotingSystem.authorizedVoterWallets(addr1.address)).to.equal(true);

    // Voter registers
    const cnicHash1 = ethers.keccak256(ethers.toUtf8Bytes("12345-1234567-1"));
    await eVotingSystem.connect(addr1).registerVoter("Alice", 25, cnicHash1);

    const voterInfo = await eVotingSystem.voters(addr1.address);
    expect(voterInfo.isRegistered).to.equal(true);
    expect(voterInfo.isVerified).to.equal(true);

    // Check EVT token balance is automatically 1 EVT (10^18)
    const balance = await EVT.balanceOf(addr1.address);
    expect(balance).to.equal(ethers.parseEther("1"));
  });

  it("Should auto-verify and mint 1 EVT when admin authorizes wallet of a pending registered voter", async function () {
    // Voter registers first without pre-authorization
    const cnicHash1 = ethers.keccak256(ethers.toUtf8Bytes("12345-1234567-1"));
    await eVotingSystem.connect(addr1).registerVoter("Alice", 25, cnicHash1);

    let voterInfo = await eVotingSystem.voters(addr1.address);
    expect(voterInfo.isRegistered).to.equal(true);
    expect(voterInfo.isVerified).to.equal(false);
    expect(await EVT.balanceOf(addr1.address)).to.equal(0n);

    // Admin authorizes voter's wallet
    await eVotingSystem.addAuthorizedVoterWallet(addr1.address);

    voterInfo = await eVotingSystem.voters(addr1.address);
    expect(voterInfo.isVerified).to.equal(true);
    expect(await EVT.balanceOf(addr1.address)).to.equal(ethers.parseEther("1"));
  });

  it("Should verify voter and auto-mint 1 EVT via verifyVoter", async function () {
    const cnicHash1 = ethers.keccak256(ethers.toUtf8Bytes("12345-1234567-1"));
    await eVotingSystem.connect(addr1).registerVoter("Alice", 25, cnicHash1);

    // Not yet authorized in NADRA
    await expect(
      eVotingSystem.verifyVoter(addr1.address)
    ).to.be.revertedWith("Voter not authorized in NADRA records");

    // Admin authorizes CNIC in NADRA
    await eVotingSystem.addAuthorizedVoter(cnicHash1);

    // Admin verifies voter
    await eVotingSystem.verifyVoter(addr1.address);
    const voterInfo = await eVotingSystem.voters(addr1.address);
    expect(voterInfo.isVerified).to.equal(true);
    expect(await EVT.balanceOf(addr1.address)).to.equal(ethers.parseEther("1"));
  });

  it("Should enforce 10 AM to 5 PM PKT (05:00 to 12:00 UTC) during castVote and burn 1 EVT", async function () {
    const cnicHash1 = ethers.keccak256(ethers.toUtf8Bytes("12345-1234567-1"));
    // Pre-authorize wallet -> registers and gets 1 EVT automatically
    await eVotingSystem.addAuthorizedVoterWallet(addr1.address);
    await eVotingSystem.connect(addr1).registerVoter("Alice", 25, cnicHash1);

    // Check addr1 has 1 EVT
    expect(await EVT.balanceOf(addr1.address)).to.equal(ethers.parseEther("1"));

    // Set time to 04:00 UTC (9 AM PKT - Outside window)
    let currentTimestamp = await time.latest();
    let currentSecs = currentTimestamp % 86400;
    let targetOffset = 14400 - currentSecs; 
    if (targetOffset < 0) targetOffset += 86400;
    await time.increase(targetOffset);

    await eVotingSystem.addCandidate(candidate1.address, "Cand1", "img1", "Party A");
    await eVotingSystem.startElection(600); // 10 hour duration

    await expect(
      eVotingSystem.connect(addr1).castVote(0)
    ).to.be.revertedWith("Voting only allowed 10AM-5PM PKT");

    // Advance time to 06:00 UTC (11 AM PKT - Inside window)
    await time.increase(7200);
    await eVotingSystem.connect(addr1).castVote(0);

    const hasVoted = await eVotingSystem.hasVotedInRound(1, addr1.address);
    expect(hasVoted).to.equal(true);

    // Check 1 EVT token was burned upon voting
    expect(await EVT.balanceOf(addr1.address)).to.equal(0n);
  });

  it("Should preserve voter and candidate data when smart contract is upgraded via UUPS", async function () {
    // Register candidate & voter on current proxy
    await eVotingSystem.addCandidate(candidate1.address, "Cand1", "img1", "Party A");
    const cnicHash1 = ethers.keccak256(ethers.toUtf8Bytes("12345-1234567-1"));
    await eVotingSystem.addAuthorizedVoterWallet(addr1.address);
    await eVotingSystem.connect(addr1).registerVoter("Alice", 25, cnicHash1);

    const proxyAddress = await eVotingSystem.getAddress();

    // Upgrade implementation
    const eVotingFactoryV2 = await ethers.getContractFactory("eVotingSystem");
    const upgraded = await upgrades.upgradeProxy(proxyAddress, eVotingFactoryV2);
    expect(await upgraded.getAddress()).to.equal(proxyAddress);

    // Verify state was preserved!
    expect(await upgraded.getCandidateCount()).to.equal(1);
    const cand = await upgraded.candidates(0);
    expect(cand.name).to.equal("Cand1");

    const voter = await upgraded.voters(addr1.address);
    expect(voter.name).to.equal("Alice");
    expect(voter.isVerified).to.equal(true);
  });
});
