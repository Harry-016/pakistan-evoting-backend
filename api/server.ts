import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { ethers } from "ethers";
import fs from "fs";
import path from "path";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// ─── CORS: allow frontend requests (local and deployed on Render/Vercel) ─────
app.use(cors({
  origin: "*",
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
}));
app.use(express.json());

// ─── Load contract ABIs ──────────────────────────────────────────────────────
const artifactsPath = path.join(__dirname, "../artifacts/contracts");
const fallbackAbisPath = path.join(__dirname, "abis");

function loadABI(contractFile: string, contractName: string) {
  try {
    const abiFile = path.join(artifactsPath, contractFile, `${contractName}.json`);
    if (fs.existsSync(abiFile)) {
      const raw = fs.readFileSync(abiFile, "utf8");
      return JSON.parse(raw).abi;
    }
  } catch {}

  try {
    const fallbackFile = path.join(fallbackAbisPath, `${contractName}.json`);
    if (fs.existsSync(fallbackFile)) {
      const raw = fs.readFileSync(fallbackFile, "utf8");
      const parsed = JSON.parse(raw);
      return parsed.abi || parsed;
    }
  } catch (e) {
    console.warn(`[API] Could not load ABI for ${contractName}:`, e);
  }
  return [];
}

// ─── Connect to Ethereum Sepolia Testnet ───────────────────────────────────────
const RPC_URL = process.env.SEPOLIA_RPC_URL || process.env.RPC_URL || "https://gateway.tenderly.co/public/sepolia";
const provider = new ethers.JsonRpcProvider(RPC_URL);

// Contract addresses — updated after Sepolia deploy
const CONTRACT_ADDRESSES = {
  eVotingSystem: process.env.EVOTING_ADDRESS || "0x4B767a2856F695Cb1e797879236cfa306B5eC4F0",
  EVT:           process.env.EVT_ADDRESS || "0x80F11925940F0aEF883B03B17fD9A4220aBF4302",
};

// ─── Routes ─────────────────────────────────────────────────────────────────

// Health check
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString(), rpc: RPC_URL });
});

// Get contract addresses (frontend can fetch these dynamically)
app.get("/api/contracts", (_req, res) => {
  res.json({
    eVotingSystem: CONTRACT_ADDRESSES.eVotingSystem,
    EVT: CONTRACT_ADDRESSES.EVT,
    chainId: 11155111,
    networkName: "Sepolia Testnet",
    rpcUrl: RPC_URL,
  });
});

// Get election state
app.get("/api/election/state", async (_req, res) => {
  try {
    const abi = loadABI("E.VotingSystem.sol", "eVotingSystem");
    const contract = new ethers.Contract(CONTRACT_ADDRESSES.eVotingSystem, abi, provider);
    const state = await contract.getElectionState();
    const round = await contract.currentRound();
    res.json({ state: Number(state), currentRound: Number(round) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all candidates
app.get("/api/candidates", async (_req, res) => {
  try {
    const abi = loadABI("E.VotingSystem.sol", "eVotingSystem");
    const contract = new ethers.Contract(CONTRACT_ADDRESSES.eVotingSystem, abi, provider);
    const round = await contract.currentRound();
    const count = await contract.getCandidateCount();
    const candidates = [];
    for (let i = 0; i < Number(count); i++) {
      const c = await contract.candidates(i);
      candidates.push({
        id: Number(c.id),
        name: c.name,
        partyName: c.partyName || "",
        candidateAddress: c.candidateAddress,
        isActive: c.isActive,
        imageURL: c.imageURL || "",
      });
    }
    res.json({ candidates, round: Number(round) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get voter info
app.get("/api/voter/:address", async (req, res) => {
  try {
    const abi = loadABI("E.VotingSystem.sol", "eVotingSystem");
    const contract = new ethers.Contract(CONTRACT_ADDRESSES.eVotingSystem, abi, provider);
    const voter = await contract.voters(req.params.address);
    const round = await contract.currentRound();
    const hasVoted = Number(round) > 0
      ? await contract.hasVotedInRound(round, req.params.address)
      : false;
    const hasClaimed = Number(round) > 0
      ? await contract.hasClaimedInRound(round, req.params.address)
      : false;

    res.json({
      name: voter.name,
      isRegistered: voter.isRegistered,
      isVerified: voter.isVerified,
      hasVotedInRound: hasVoted,
      hasClaimedInRound: hasClaimed,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Check if CNIC hash is authorized (privacy-safe)
app.post("/api/voter/check-cnic", async (req, res) => {
  try {
    const { cnicHash } = req.body;
    if (!cnicHash) return res.status(400).json({ error: "cnicHash required" });

    const abi = loadABI("E.VotingSystem.sol", "eVotingSystem");
    const contract = new ethers.Contract(CONTRACT_ADDRESSES.eVotingSystem, abi, provider);
    const isAuthorized = await contract.authorizedCnicHashes(cnicHash);
    const isUsed = await contract.usedCnicHashes(cnicHash);

    res.json({ isAuthorized, isUsed });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get pending voter registrations
app.get("/api/voters/pending", async (_req, res) => {
  try {
    const abi = loadABI("E.VotingSystem.sol", "eVotingSystem");
    const contract = new ethers.Contract(CONTRACT_ADDRESSES.eVotingSystem, abi, provider);
    const vCount = await contract.getVoterCount();
    const pendingVoters = [];
    for (let k = 0; k < Number(vCount); k++) {
      const addr = await contract.voterList(k);
      const v = await contract.voters(addr);
      if (v.isRegistered && !v.isVerified) {
        const isAuth = await contract.authorizedCnicHashes(v.cnicHash);
        pendingVoters.push({ address: addr, name: v.name, cnicHash: v.cnicHash, isAuthorized: isAuth });
      }
    }
    res.json({ pendingVoters });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get election results
app.get("/api/results", async (_req, res) => {
  try {
    const abi = loadABI("E.VotingSystem.sol", "eVotingSystem");
    const contract = new ethers.Contract(CONTRACT_ADDRESSES.eVotingSystem, abi, provider);
    const round = await contract.currentRound();
    const count = await contract.getCandidateCount();
    const results = [];
    for (let i = 0; i < Number(count); i++) {
      const c = await contract.candidates(i);
      const activeRound = Number(round) > 0 ? Number(round) : 1;
      const votes = await contract.votesInRound(activeRound, i);
      results.push({
        id: Number(c.id),
        name: c.name,
        partyName: c.partyName || "",
        candidateAddress: c.candidateAddress,
        votes: Number(votes),
        isActive: c.isActive,
        imageURL: c.imageURL || "",
      });
    }
    res.json({ results, round: Number(round) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Start ─────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🗳️  E-Voting Backend API running at http://localhost:${PORT}`);
  console.log(`📋 Endpoints:`);
  console.log(`   GET  /api/health`);
  console.log(`   GET  /api/contracts`);
  console.log(`   GET  /api/election/state`);
  console.log(`   GET  /api/candidates`);
  console.log(`   GET  /api/voter/:address`);
  console.log(`   POST /api/voter/check-cnic`);
  console.log(`   GET  /api/results`);
  console.log(`\n🔗 Connected to Hardhat node: ${RPC_URL}\n`);
});

export default app;
