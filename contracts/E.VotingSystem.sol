// SPDX-License-Identifier: MIT  
pragma solidity ^0.8.29;  

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

// Minimal interface to communicate with EVT contract  
interface IEVT {  
    function mint(address voter) external;  
    function burn(address from, uint256 amount) external;  
    function balanceOf(address account) external view returns (uint256);  
}  
  
contract eVotingSystem is Initializable, OwnableUpgradeable, UUPSUpgradeable {  
    IEVT public voteToken;  
  
    // =============== EVENTS ===============  
    event VoterRegistered(address indexed voter, string name);
    event VoterVerified(address indexed voter);
    event TokenClaimed(address indexed voter);
    event VoterWalletAuthorized(address indexed voter);
    event CandidateAdded(uint256 indexed candidateId, address indexed candidateAddress, string name);
    event CandidateDeactivated(uint256 indexed candidateId);
    event ElectionStarted(uint256 startTime, uint256 endTime);
    event VoteCast(address indexed voter, uint256 indexed candidateId);
    event RunoffStarted(uint256 indexed round, uint256 startTime, uint256 endTime);
    event CandidateApplied(address indexed applicant, string name);
    event CandidateApplicationApproved(address indexed applicant);
    event CandidateApplicationRejected(address indexed applicant);
    event VotingWindowSet(uint256 startTime, uint256 endTime);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address tokenAddress, address initialOwner) public initializer {
        __Ownable_init(initialOwner);
        voteToken = IEVT(tokenAddress);
    }

    function _authorizeUpgrade(address newImplementation) internal override onlyOwner {}
  
    // =============== VOTER STRUCT ===============  
    struct Voter {  
        string name;  
        bool isRegistered;  
        bool isVerified;   
        bytes32 cnicHash;
    }  
    mapping(address => Voter) public voters; 
    address[] public voterList;

    // NADRA SIMULATION: CNIC and Wallet-Based Authorization
    mapping(bytes32 => bool) public usedCnicHashes;
    mapping(bytes32 => bool) public authorizedCnicHashes;
    mapping(address => bool) public authorizedVoterWallets;

    function addAuthorizedVoter(bytes32 cnicHash) public onlyOwner {
        authorizedCnicHashes[cnicHash] = true;
    }

    function addAuthorizedVoterWallet(address voter) public onlyOwner {
        require(voter != address(0), "Invalid voter address");
        require(voter != owner(), "Admin cannot be a voter");
        require(!isCandidate[voter], "Candidates cannot be authorized as voters");
        
        authorizedVoterWallets[voter] = true;
        emit VoterWalletAuthorized(voter);

        // If voter not yet registered, auto-register them as NADRA verified voter!
        if (!voters[voter].isRegistered) {
            voters[voter] = Voter("NADRA Verified Voter", true, true, bytes32(0));
            voterList.push(voter);
            voteToken.mint(voter);
            hasClaimedInRound[currentRound][voter] = true;
            emit VoterRegistered(voter, "NADRA Verified Voter");
            emit VoterVerified(voter);
            emit TokenClaimed(voter);
        } else if (!voters[voter].isVerified) {
            // Voter already registered but pending
            voters[voter].isVerified = true;
            voteToken.mint(voter);
            hasClaimedInRound[currentRound][voter] = true;
            emit VoterVerified(voter);
            emit TokenClaimed(voter);
        }
    }

    // =============== CANDIDATE APPLICATION SYSTEM ===============
    enum ApplicationStatus { Pending, Approved, Rejected }

    struct CandidateApplication {
        address applicant;
        string name;
        bytes32 cnicHash;      // hashed client-side
        string phone;
        uint256 age;
        string partyName;
        string imageURL;        // optional
        ApplicationStatus status;
        bool exists;
    }

    mapping(address => CandidateApplication) public candidateApplications;
    address[] public applicantList;

    // Candidate submits their own application
    function requestCandidacy(
        string memory name,
        bytes32 cnicHash,
        string memory phone,
        uint256 age,
        string memory partyName,
        string memory imageURL
    ) public {
        require(bytes(name).length > 0, "Name required");
        require(bytes(phone).length > 0, "Phone number required");
        require(bytes(partyName).length > 0, "Party name or symbol required");
        require(age >= 18, "Must be 18 or older");
        require(!isCandidate[msg.sender], "Already an approved candidate");
        require(!candidateApplications[msg.sender].exists, "Application already submitted");
        require(!voters[msg.sender].isRegistered, "Voters cannot apply as candidates");
        require(msg.sender != owner(), "Admin cannot apply as candidate");
        require(!usedCnicHashes[cnicHash], "CNIC already used");

        candidateApplications[msg.sender] = CandidateApplication({
            applicant: msg.sender,
            name: name,
            cnicHash: cnicHash,
            phone: phone,
            age: age,
            partyName: partyName,
            imageURL: imageURL,
            status: ApplicationStatus.Pending,
            exists: true
        });

        applicantList.push(msg.sender);
        emit CandidateApplied(msg.sender, name);
    }

    // Admin approves a candidate application
    function approveCandidateApplication(address applicant) public onlyOwner {
        require(candidateApplications[applicant].exists, "Application does not exist");
        require(candidateApplications[applicant].status == ApplicationStatus.Pending, "Not pending");

        candidateApplications[applicant].status = ApplicationStatus.Approved;

        // Mark CNIC as used
        usedCnicHashes[candidateApplications[applicant].cnicHash] = true;

        // Add to candidates list (from application data)
        CandidateApplication memory app = candidateApplications[applicant];
        candidates.push(Candidate(
            candidates.length,
            applicant,
            app.name,
            app.imageURL,
            true,
            app.partyName
        ));
        isCandidate[applicant] = true;

        if (currentRound > 0) {
            candidateInRound[currentRound][candidates.length - 1] = true;
        }

        emit CandidateApplicationApproved(applicant);
        emit CandidateAdded(candidates.length - 1, applicant, app.name);
    }

    // Admin rejects a candidate application
    function rejectCandidateApplication(address applicant) public onlyOwner {
        require(candidateApplications[applicant].exists, "Application does not exist");
        require(candidateApplications[applicant].status == ApplicationStatus.Pending, "Not pending");
        candidateApplications[applicant].status = ApplicationStatus.Rejected;
        emit CandidateApplicationRejected(applicant);
    }

    // Get total number of applicants
    function getApplicantCount() public view returns (uint256) {
        return applicantList.length;
    }

    // Get total number of candidates
    function getCandidateCount() public view returns (uint256) {
        return candidates.length;
    }

    // =============== ROUND SYSTEM ===============
    uint256 public currentRound;
    mapping(uint256 => mapping(address => bool)) public hasVotedInRound;
    mapping(uint256 => mapping(address => bool)) public hasClaimedInRound;
    mapping(uint256 => mapping(uint256 => uint256)) public votesInRound;

    // =============== RUNOFF SYSTEM ===============
    mapping(uint256 => mapping(uint256 => bool)) public candidateInRound;
  
    // =============== REGISTER VOTER ===============  
    function registerVoter(string memory name, uint age, bytes32 cnicHash) public {  
        require(age >= 18, "Age must be 18 or older");  
        require(!isCandidate[msg.sender], "Candidates cannot register as voters");
        require(msg.sender != owner(), "Admin cannot register as voter");

        // If voter was pre-registered by admin in NADRA, allow updating their details
        if (voters[msg.sender].isRegistered) {
            require(authorizedVoterWallets[msg.sender], "Already registered");
            require(!usedCnicHashes[cnicHash], "CNIC already registered");
            usedCnicHashes[cnicHash] = true;
            voters[msg.sender].name = name;
            voters[msg.sender].cnicHash = cnicHash;
            emit VoterRegistered(msg.sender, name);
            return;
        }

        require(!usedCnicHashes[cnicHash], "CNIC already registered");
        usedCnicHashes[cnicHash] = true;

        // If admin already pre-authorized this wallet, automatically verify & mint 1 EVT token!
        if (authorizedVoterWallets[msg.sender]) {
            voters[msg.sender] = Voter(name, true, true, cnicHash);
            voteToken.mint(msg.sender);
            hasClaimedInRound[currentRound][msg.sender] = true;
            voterList.push(msg.sender);
            emit VoterRegistered(msg.sender, name);
            emit VoterVerified(msg.sender);
            emit TokenClaimed(msg.sender);
        } else {
            voters[msg.sender] = Voter(name, true, false, cnicHash);  
            voterList.push(msg.sender);
            emit VoterRegistered(msg.sender, name);
        }
    }  

    function getVoterCount() public view returns (uint256) {
        return voterList.length;
    }

    // =============== VERIFY VOTER ===============  
    function verifyVoter(address voter) public onlyOwner {  
        require(voters[voter].isRegistered, "Voter not registered");  
        require(!voters[voter].isVerified, "Voter already verified");  
        require(
            authorizedVoterWallets[voter] || authorizedCnicHashes[voters[voter].cnicHash],
            "Voter not authorized in NADRA records"
        );
        
        authorizedVoterWallets[voter] = true;
        voters[voter].isVerified = true;  
        voteToken.mint(voter);
        hasClaimedInRound[currentRound][voter] = true;
        emit VoterVerified(voter);  
        emit TokenClaimed(voter);
    }  
  
    // =============== CLAIM TOKEN (Fallback / Runoff) ===============  
    function claimVoteToken() public {
        require(voters[msg.sender].isRegistered, "You are not registered");
        require(voters[msg.sender].isVerified, "You are not verified");
        require(getElectionState() == ElectionState.Active, "Election is not active");
        require(!hasClaimedInRound[currentRound][msg.sender], "Token already claimed in this round");
        require(!isCandidate[msg.sender], "Candidates cannot claim voting tokens");
        require(msg.sender != owner(), "Admin cannot claim voting tokens");

        hasClaimedInRound[currentRound][msg.sender] = true;
        voteToken.mint(msg.sender);
        emit TokenClaimed(msg.sender);
    }

    // =============== CANDIDATE MANAGEMENT ===============  
    struct Candidate {  
        uint256 id;  
        address candidateAddress;  
        string name;  
        string imageURL;   
        bool isActive;
        string partyName;
    }  
    Candidate[] public candidates;  
    mapping(address => bool) public isCandidate;

    // Admin can still add candidates directly (for testing/admin use)
    function addCandidate(address candidateAddress, string memory name, string memory imageURL, string memory partyName) public onlyOwner {  
        require(candidateAddress != address(0), "Invalid candidate address");
        require(candidateAddress != owner(), "Admin cannot be a candidate");
        require(!isCandidate[candidateAddress], "Candidate already exists");
        require(!voters[candidateAddress].isRegistered, "Registered voters cannot be candidates");
        require(bytes(name).length > 0, "Name required");
        require(bytes(partyName).length > 0, "Party name or symbol required");

        candidates.push(Candidate(candidates.length, candidateAddress, name, imageURL, true, partyName));  
        isCandidate[candidateAddress] = true;  
        if (currentRound > 0) {
            candidateInRound[currentRound][candidates.length - 1] = true;
        }
        emit CandidateAdded(candidates.length - 1, candidateAddress, name);  
    }  
  
    function deactivateCandidate(uint256 candidateId) public onlyOwner {  
        require(candidateId < candidates.length, "Candidate does not exist");  
        require(candidates[candidateId].isActive, "Candidate is already inactive");  
        candidates[candidateId].isActive = false;  
        emit CandidateDeactivated(candidateId);  
    }  
  
    // =============== ELECTION TIMER ===============  
    uint256 public startTime;  
    uint256 public endTime;

    /// @notice Admin sets a specific voting window. Can also initiate/extend the election if needed.
    /// @param _start  UNIX timestamp for window open (0 = now)
    /// @param _durationMinutes  How many minutes the window stays open
    function setVotingWindow(uint256 _start, uint256 _durationMinutes) external onlyOwner {
        require(_durationMinutes > 0, "Duration must be greater than 0");
        
        // If election was never started, initialize election & round
        if (startTime == 0) {
            startTime = block.timestamp;
            currentRound = 1;
            emit ElectionStarted(startTime, startTime + (_durationMinutes * 1 minutes));
        }

        // Ensure all active candidates are participating in the current round
        for (uint256 i = 0; i < candidates.length; i++) {
            if (candidates[i].isActive) {
                candidateInRound[currentRound][i] = true;
            }
        }

        votingStartTime = (_start == 0) ? block.timestamp : _start;
        votingEndTime   = votingStartTime + (_durationMinutes * 1 minutes);
        customWindowSet = true;

        // Ensure election endTime encompasses this voting window
        if (votingEndTime > endTime) {
            endTime = votingEndTime;
        }

        emit VotingWindowSet(votingStartTime, votingEndTime);
    }

    /// @notice Returns true if voting is currently allowed.
    function isVotingActive() public view returns (bool) {
        if (startTime == 0) return false;
        if (customWindowSet) {
            return block.timestamp >= votingStartTime && block.timestamp <= votingEndTime;
        }
        // Fallback: original PKT window 10AM–5PM (05:00–12:00 UTC)
        uint256 secs = block.timestamp % 86400;
        return secs >= 18000 && secs <= 43200;
    }
  
    function startElection(uint256 durationInMinutes) public onlyOwner {
        require(durationInMinutes > 0, "Duration must be greater than zero");
        if (customWindowSet && block.timestamp <= votingEndTime) {
            revert("Election already active");
        } else if (!customWindowSet && startTime > 0 && block.timestamp < endTime) {
            revert("Election already active");
        }

        if (startTime == 0) {
            currentRound = 1;
        } else {
            currentRound++;
        }

        for (uint256 i = 0; i < candidates.length; i++) {
            if (candidates[i].isActive) {
                candidateInRound[currentRound][i] = true;
            }
        }

        startTime = block.timestamp;
        endTime = startTime + (durationInMinutes * 1 minutes);
        votingStartTime = startTime;
        votingEndTime = endTime;
        customWindowSet = true;
        electionFinalized = false;
        finalWinnerId = 0;
        finalWinnerName = "";
        finalWinnerVotes = 0;
        finalRound = 0;

        emit ElectionStarted(startTime, endTime);
        emit VotingWindowSet(votingStartTime, votingEndTime);
    }
  
    // =============== ELECTION STATE ===============  
    enum ElectionState { NotStarted, Active, Ended }

    function getElectionState() public view returns (ElectionState) {  
        if (startTime == 0) return ElectionState.NotStarted;  
        if (customWindowSet) {
            if (block.timestamp <= votingEndTime) return ElectionState.Active;
            return ElectionState.Ended;
        }
        if (block.timestamp < endTime) return ElectionState.Active;
        return ElectionState.Ended;  
    }  
  
    // =============== CAST VOTE ===============  
    function castVote(uint256 candidateId) public {  
        require(getElectionState() == ElectionState.Active, "Election is not active");  
        require(isVotingActive(), "Voting window is not open");
  
        require(voters[msg.sender].isRegistered, "You are not registered");
        require(voters[msg.sender].isVerified, "You are not verified");
        require(!isCandidate[msg.sender], "Candidates cannot vote");
        require(msg.sender != owner(), "Admin cannot vote");
        require(!hasVotedInRound[currentRound][msg.sender], "Already voted in this round");
        require(candidateId < candidates.length, "Candidate does not exist");
        require(candidates[candidateId].isActive, "Candidate is inactive");
        require(candidateInRound[currentRound][candidateId], "Candidate not in this round");
        require(voteToken.balanceOf(msg.sender) >= 1 * 10 ** 18, "Need at least 1 EVT token to vote");

        hasVotedInRound[currentRound][msg.sender] = true;
        votesInRound[currentRound][candidateId]++;
        voteToken.burn(msg.sender, 1 * 10 ** 18);
        emit VoteCast(msg.sender, candidateId);
    }  
  
    // =============== ROUND RESULT ===============
    function getElectionResult() public view returns (
        uint256 winnerId,
        string memory winnerName,
        uint256 highestVotes,
        bool isDraw
    ) {
        require(getElectionState() == ElectionState.Ended, "Election is not ended yet");
        require(candidates.length > 0, "No candidates available");

        uint256 highestVoteCount = 0;
        uint256 winningCandidateId = 0;
        uint256 highestVoteCandidates = 0;

        for (uint256 i = 0; i < candidates.length; i++) {
            if (!candidates[i].isActive) continue;
            if (!candidateInRound[currentRound][i]) continue;

            uint256 votes = votesInRound[currentRound][i];

            if (votes > highestVoteCount) {
                highestVoteCount = votes;
                winningCandidateId = i;
                highestVoteCandidates = 1;
            } else if (votes == highestVoteCount && votes > 0) {
                highestVoteCandidates++;
            }
        }

        if (highestVoteCount == 0) {
            // No votes were cast at all
            return (0, "No Votes Cast", 0, true);
        }

        if (highestVoteCandidates > 1) {
            return (0, "", highestVoteCount, true);
        }

        return (
            winningCandidateId,
            candidates[winningCandidateId].name,
            highestVoteCount,
            false
        );
    }

    // =============== RUNOFF SYSTEM ===============
    function startRunoffRound(uint256 durationInMinutes) public onlyOwner {
        require(getElectionState() == ElectionState.Ended, "Current round must be ended");
        require(durationInMinutes > 0, "Duration must be greater than zero");

        (,,, bool isDraw) = getElectionResult();
        require(isDraw, "No draw detected, runoff not required");

        (,, uint256 highestVotes,) = getElectionResult();

        currentRound++;

        for (uint256 i = 0; i < candidates.length; i++) {
            if (!candidates[i].isActive) {
                candidateInRound[currentRound][i] = false;
                continue;
            }

            if (votesInRound[currentRound - 1][i] == highestVotes) {
                candidateInRound[currentRound][i] = true;
            } else {
                candidateInRound[currentRound][i] = false;
            }
        }

        startTime = block.timestamp;
        endTime = startTime + (durationInMinutes * 1 minutes);

        emit RunoffStarted(currentRound, startTime, endTime);
    }

    bool public electionFinalized;
    uint256 public finalWinnerId;
    string public finalWinnerName;
    uint256 public finalWinnerVotes;
    uint256 public finalRound;

    // =============== CUSTOM VOTING WINDOW (Appended to preserve UUPS storage layout) ===============
    uint256 public votingStartTime;
    uint256 public votingEndTime;
    bool    public customWindowSet;

    function finalizeElection() public onlyOwner {
        require(getElectionState() == ElectionState.Ended, "Election is not ended yet");
        (uint256 wId, string memory wName, uint256 hVotes, bool isDraw) = getElectionResult();
        require(!isDraw, "Election ended in a draw, run a runoff round");
        electionFinalized = true;
        finalWinnerId = wId;
        finalWinnerName = wName;
        finalWinnerVotes = hVotes;
        finalRound = currentRound;
    }

    function getFinalResult() public view returns (
        uint256 winnerId,
        string memory winnerName,
        uint256 winnerVotes,
        uint256 round
    ) {
        require(electionFinalized, "Election not finalized yet");
        return (finalWinnerId, finalWinnerName, finalWinnerVotes, finalRound);
    }
}
