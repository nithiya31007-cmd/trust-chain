export interface SolidityContractFile {
  id: string;
  filename: string;
  title: string;
  summary: string;
  code: string;
}

export const SOLIDITY_CONTRACTS: SolidityContractFile[] = [
  {
    id: 'dependency-registry',
    filename: 'DependencyRegistry.sol',
    title: 'DependencyRegistry.sol',
    summary:
      'Canonical keccak256 repository registry, upstream dependency DAG edges, and authorized maintainer access control.',
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title DependencyRegistry
/// @notice Stores deterministic keccak256 repository hashes, DAG links, and maintainer keys.
contract DependencyRegistry is Ownable {
    struct Repository {
        bytes32 repoHash;
        address authorizedMaintainer;
        bool registered;
    }

    mapping(bytes32 => Repository) public repositories;
    mapping(bytes32 => bytes32[]) public downstreamDependencies;

    event RepositoryRegistered(
        bytes32 indexed repoHash,
        string canonicalId,
        address indexed authorizedMaintainer
    );
    event DependencyLinked(bytes32 indexed upstreamHash, bytes32 indexed downstreamHash);
    event MaintainerUpdated(bytes32 indexed repoHash, address indexed newMaintainer);

    error RepositoryAlreadyRegistered(bytes32 repoHash);
    error RepositoryNotFound(bytes32 repoHash);
    error InvalidMaintainer();

    constructor(address initialOwner) Ownable(initialOwner) {}

    /// @notice Deterministic hash helper matching off-chain Event Adapter.
    function computeRepoHash(string calldata canonicalId) external pure returns (bytes32) {
        return keccak256(abi.encodePacked(canonicalId));
    }

    function registerRepository(
        string calldata canonicalId,
        address authorizedMaintainer
    ) external returns (bytes32 repoHash) {
        if (authorizedMaintainer == address(0)) revert InvalidMaintainer();
        repoHash = keccak256(abi.encodePacked(canonicalId));
        if (repositories[repoHash].registered) revert RepositoryAlreadyRegistered(repoHash);

        repositories[repoHash] = Repository({
            repoHash: repoHash,
            authorizedMaintainer: authorizedMaintainer,
            registered: true
        });

        emit RepositoryRegistered(repoHash, canonicalId, authorizedMaintainer);
    }

    function linkDependency(bytes32 upstreamHash, bytes32 downstreamHash) external {
        if (!repositories[upstreamHash].registered) revert RepositoryNotFound(upstreamHash);
        if (!repositories[downstreamHash].registered) revert RepositoryNotFound(downstreamHash);
        downstreamDependencies[upstreamHash].push(downstreamHash);
        emit DependencyLinked(upstreamHash, downstreamHash);
    }

    function getMaintainer(bytes32 repoHash) external view returns (address) {
        if (!repositories[repoHash].registered) revert RepositoryNotFound(repoHash);
        return repositories[repoHash].authorizedMaintainer;
    }

    function updateMaintainer(bytes32 repoHash, address newMaintainer) external {
        if (!repositories[repoHash].registered) revert RepositoryNotFound(repoHash);
        if (newMaintainer == address(0)) revert InvalidMaintainer();
        if (msg.sender != repositories[repoHash].authorizedMaintainer && msg.sender != owner()) {
            revert InvalidMaintainer();
        }
        repositories[repoHash].authorizedMaintainer = newMaintainer;
        emit MaintainerUpdated(repoHash, newMaintainer);
    }
}`,
  },
  {
    id: 'escrow-vault',
    filename: 'EscrowVault.sol',
    title: 'EscrowVault.sol',
    summary:
      'Atomic custody vault handling migration bounty locks, contributor payouts, recurring grant stream pauses, and refunds.',
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title EscrowVault
/// @notice Holds escrowed native gas assets for commitments and executes modular THEN hooks.
contract EscrowVault is Ownable, ReentrancyGuard {
    address public commitmentEngine;

    mapping(uint256 => uint256) public lockedBalances;
    mapping(bytes32 => bool) public streamPaused;

    event FundsLocked(uint256 indexed commitmentId, address indexed sponsor, uint256 amount);
    event BountyReleased(uint256 indexed commitmentId, address indexed contributor, uint256 amount);
    event FundsRefunded(uint256 indexed commitmentId, address indexed creator, uint256 amount);
    event StreamPaused(bytes32 indexed targetRepoHash, uint256 indexed commitmentId);

    error OnlyCommitmentEngine();
    error InsufficientEscrow(uint256 commitmentId);
    error TransferFailed();

    modifier onlyEngine() {
        if (msg.sender != commitmentEngine) revert OnlyCommitmentEngine();
        _;
    }

    constructor(address initialOwner) Ownable(initialOwner) {}

    function setCommitmentEngine(address _engine) external onlyOwner {
        commitmentEngine = _engine;
    }

    function lockFunds(uint256 commitmentId, address sponsor) external payable onlyEngine {
        lockedBalances[commitmentId] += msg.value;
        emit FundsLocked(commitmentId, sponsor, msg.value);
    }

    function releaseBounty(
        uint256 commitmentId,
        address payable contributor,
        uint256 amount
    ) external onlyEngine nonReentrant {
        if (lockedBalances[commitmentId] < amount) revert InsufficientEscrow(commitmentId);
        lockedBalances[commitmentId] -= amount;

        (bool sent, ) = contributor.call{value: amount}("");
        if (!sent) revert TransferFailed();

        emit BountyReleased(commitmentId, contributor, amount);
    }

    function pauseFundingStream(bytes32 targetRepoHash, uint256 commitmentId) external onlyEngine {
        streamPaused[targetRepoHash] = true;
        emit StreamPaused(targetRepoHash, commitmentId);
    }

    function refundCreator(
        uint256 commitmentId,
        address payable creator,
        uint256 amount
    ) external onlyEngine nonReentrant {
        if (lockedBalances[commitmentId] < amount) revert InsufficientEscrow(commitmentId);
        lockedBalances[commitmentId] -= amount;

        (bool sent, ) = creator.call{value: amount}("");
        if (!sent) revert TransferFailed();

        emit FundsRefunded(commitmentId, creator, amount);
    }
}`,
  },
  {
    id: 'commitment-engine',
    filename: 'CommitmentEngine.sol',
    title: 'CommitmentEngine.sol',
    summary:
      'Deterministic WHEN / IF / THEN state machine with EIP-712 verification, ECDSA.recover, modular action hooks, and permissionless domino cascading.',
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

interface IEscrowVault {
    function lockFunds(uint256 commitmentId, address sponsor) external payable;
    function releaseBounty(uint256 commitmentId, address payable contributor, uint256 amount) external;
    function pauseFundingStream(bytes32 targetRepoHash, uint256 commitmentId) external;
    function refundCreator(uint256 commitmentId, address payable creator, uint256 amount) external;
}

/// @title CommitmentEngine
/// @notice Deterministic state machine for cross-project open-source commitments.
contract CommitmentEngine is EIP712, Ownable {
    using ECDSA for bytes32;

    enum CommitmentStatus {
        PENDING,    // Rule created and escrow funded; awaiting upstream WHEN trigger
        TRIGGERED,  // Upstream event attested by oracle; migration bounty is live
        EXECUTED,   // Migration PR verified & approved; escrow released to contributor
        CANCELLED   // Un-triggered rule cancelled by creator; funds refunded
    }

    enum ActionHook {
        RELEASE_BOUNTY,
        PAUSE_STREAM,
        EMIT_SIGNAL
    }

    struct Commitment {
        uint256 id;
        bytes32 sourceNodeHash;        // Upstream repo hash (Library A) or parent commitment ID
        bytes32 targetRepoHash;        // Downstream repo hash (Project B)
        bytes32 triggerEventType;      // e.g., keccak256("CRITICAL_RELEASE") or keccak256("COMMITMENT_SETTLED")
        address creator;               // Sponsor or treasury that deposited bounty funds
        address authorizedMaintainer;  // Maintainer wallet authorized to approve migration PRs
        uint256 bountyAmount;          // Locked escrowed tokens (native gas asset)
        uint256 parentCommitmentId;    // Non-zero if chained to an upstream commitment execution
        ActionHook actionHook;         // Modular THEN primitive
        CommitmentStatus status;
    }

    bytes32 public constant RELEASE_ATTESTATION_TYPEHASH = keccak256(
        "ReleaseAttestation(uint256 commitmentId,bytes32 repoHash,bytes32 eventType,string releaseTag,uint256 nonce)"
    );

    bytes32 public constant PR_APPROVAL_TYPEHASH = keccak256(
        "PRApprovalAttestation(uint256 commitmentId,bytes32 targetRepoHash,uint256 prNumber,address contributor,address maintainer,uint256 nonce)"
    );

    address public trustedOracle;
    IEscrowVault public immutable escrowVault;
    uint256 public nextCommitmentId = 1;

    mapping(uint256 => Commitment) public commitments;
    mapping(uint256 => uint256) public nonces;

    event CommitmentCreated(
        uint256 indexed id,
        bytes32 indexed sourceNodeHash,
        bytes32 indexed targetRepoHash,
        bytes32 triggerEventType,
        uint256 bountyAmount,
        uint256 parentCommitmentId,
        ActionHook actionHook
    );
    event BountyActivated(uint256 indexed id, string releaseTag, address indexed oracleSigner);
    event ConsequenceExecuted(
        uint256 indexed id,
        address indexed contributor,
        uint256 bountyAmount,
        ActionHook actionHook
    );
    event SignalEmitted(uint256 indexed id, bytes32 indexed targetRepoHash, string message);
    event CommitmentCancelled(uint256 indexed id, address indexed creator, uint256 refundedAmount);

    error InvalidStatus(CommitmentStatus expected, CommitmentStatus actual);
    error InvalidOracleSignature(address recovered);
    error InvalidMaintainerSignature(address recovered);
    error ParentNotExecuted(uint256 parentId);
    error UnauthorizedCreator();

    constructor(
        address _trustedOracle,
        address _escrowVault,
        address initialOwner
    ) EIP712("ChainOfConsequences", "1") Ownable(initialOwner) {
        trustedOracle = _trustedOracle;
        escrowVault = IEscrowVault(_escrowVault);
    }

    function createCommitment(
        bytes32 sourceNodeHash,
        bytes32 targetRepoHash,
        bytes32 triggerEventType,
        address authorizedMaintainer,
        uint256 parentCommitmentId,
        ActionHook actionHook
    ) external payable returns (uint256 id) {
        id = nextCommitmentId++;
        commitments[id] = Commitment({
            id: id,
            sourceNodeHash: sourceNodeHash,
            targetRepoHash: targetRepoHash,
            triggerEventType: triggerEventType,
            creator: msg.sender,
            authorizedMaintainer: authorizedMaintainer,
            bountyAmount: msg.value,
            parentCommitmentId: parentCommitmentId,
            actionHook: actionHook,
            status: CommitmentStatus.PENDING
        });

        if (msg.value > 0) {
            escrowVault.lockFunds{value: msg.value}(id, msg.sender);
        }

        emit CommitmentCreated(
            id,
            sourceNodeHash,
            targetRepoHash,
            triggerEventType,
            msg.value,
            parentCommitmentId,
            actionHook
        );
    }

    function triggerWhenCondition(
        uint256 id,
        string calldata releaseTag,
        bytes calldata oracleSig
    ) external {
        Commitment storage c = commitments[id];
        if (c.status != CommitmentStatus.PENDING) {
            revert InvalidStatus(CommitmentStatus.PENDING, c.status);
        }

        uint256 currentNonce = nonces[id]++;
        bytes32 structHash = keccak256(
            abi.encode(
                RELEASE_ATTESTATION_TYPEHASH,
                id,
                c.sourceNodeHash,
                c.triggerEventType,
                keccak256(bytes(releaseTag)),
                currentNonce
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        address recovered = digest.recover(oracleSig);
        if (recovered != trustedOracle) revert InvalidOracleSignature(recovered);

        c.status = CommitmentStatus.TRIGGERED;
        emit BountyActivated(id, releaseTag, recovered);
    }

    function verifyAndExecute(
        uint256 id,
        uint256 prNumber,
        address payable contributor,
        bytes calldata prSig
    ) external {
        Commitment storage c = commitments[id];
        if (c.status != CommitmentStatus.TRIGGERED) {
            revert InvalidStatus(CommitmentStatus.TRIGGERED, c.status);
        }

        uint256 currentNonce = nonces[id]++;
        bytes32 structHash = keccak256(
            abi.encode(
                PR_APPROVAL_TYPEHASH,
                id,
                c.targetRepoHash,
                prNumber,
                contributor,
                c.authorizedMaintainer,
                currentNonce
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        address recovered = digest.recover(prSig);
        if (recovered != c.authorizedMaintainer && recovered != trustedOracle) {
            revert InvalidMaintainerSignature(recovered);
        }

        c.status = CommitmentStatus.EXECUTED;
        _dispatchActionHook(c, contributor);
        emit ConsequenceExecuted(id, contributor, c.bountyAmount, c.actionHook);
    }

    /// @notice Permissionless relayer entry point reacting to settled parent commitments.
    function reactToUpstreamConsequence(uint256 childId, uint256 parentId) external {
        Commitment storage child = commitments[childId];
        Commitment storage parent = commitments[parentId];

        if (child.status != CommitmentStatus.PENDING) {
            revert InvalidStatus(CommitmentStatus.PENDING, child.status);
        }
        if (parent.status != CommitmentStatus.EXECUTED || child.parentCommitmentId != parentId) {
            revert ParentNotExecuted(parentId);
        }

        child.status = CommitmentStatus.TRIGGERED;
        emit BountyActivated(childId, "PARENT_COMMITMENT_SETTLED", msg.sender);
    }

    function cancelCommitment(uint256 id) external {
        Commitment storage c = commitments[id];
        if (c.status != CommitmentStatus.PENDING) {
            revert InvalidStatus(CommitmentStatus.PENDING, c.status);
        }
        if (msg.sender != c.creator) revert UnauthorizedCreator();

        c.status = CommitmentStatus.CANCELLED;
        uint256 refundAmount = c.bountyAmount;
        if (refundAmount > 0) {
            escrowVault.refundCreator(id, payable(c.creator), refundAmount);
        }
        emit CommitmentCancelled(id, c.creator, refundAmount);
    }

    function _dispatchActionHook(Commitment storage c, address payable contributor) internal {
        if (c.actionHook == ActionHook.RELEASE_BOUNTY && c.bountyAmount > 0) {
            escrowVault.releaseBounty(c.id, contributor, c.bountyAmount);
        } else if (c.actionHook == ActionHook.PAUSE_STREAM) {
            escrowVault.pauseFundingStream(c.targetRepoHash, c.id);
        } else if (c.actionHook == ActionHook.EMIT_SIGNAL) {
            emit SignalEmitted(c.id, c.targetRepoHash, "DOWNSTREAM_DOMINO_SIGNAL");
        }
    }
}`,
  },
];
