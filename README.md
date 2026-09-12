# Blockchain E-Voting — Backend

This is the **blockchain backend** for the E-Voting DApp.

## Structure
```
backend/
├── contracts/          ← Solidity smart contracts
│   ├── E.VotingSystem.sol
│   └── E.VotingToken.sol
├── scripts/
│   └── deploy.ts       ← Deployment script
├── test/
│   └── VotingSystem.test.ts  ← Automated tests
├── api/
│   └── server.ts       ← Express REST API server (port 3001)
├── artifacts/          ← Compiled ABIs (auto-generated)
├── hardhat.config.ts
└── package.json
```

## Commands

### 1. Install dependencies
```bash
npm install
```

### 2. Start the local Hardhat blockchain node
```bash
npm run node
# Runs on http://127.0.0.1:8545, Chain ID 31337
```

### 3. Deploy contracts to local node (new terminal)
```bash
npm run deploy:local
```

### 4. Start the Express REST API (new terminal)
```bash
npm run api
# Runs on http://localhost:3001
```

### 5. Run tests
```bash
npm test
```

### 6. Deploy to Sepolia testnet
- Copy `.env.example` to `.env`
- Fill in `PRIVATE_KEY` and `SEPOLIA_RPC_URL`
```bash
npm run deploy:sepolia
```

## API Endpoints
| Method | URL | Description |
|--------|-----|-------------|
| GET | `/api/health` | Server health check |
| GET | `/api/contracts` | Get deployed contract addresses |
| GET | `/api/election/state` | Get current election state |
| GET | `/api/candidates` | List all candidates |
| GET | `/api/voter/:address` | Get voter info by wallet address |
| POST | `/api/voter/check-cnic` | Check if CNIC hash is authorized |
| GET | `/api/results` | Get live vote counts |

## MetaMask Setup (for local testing)
- RPC URL: `http://127.0.0.1:8545`
- Chain ID: `31337`
- Symbol: `ETH`
