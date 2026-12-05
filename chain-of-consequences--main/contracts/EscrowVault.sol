// SPDX-License-Identifier: MIT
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
}
