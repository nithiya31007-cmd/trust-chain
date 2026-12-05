// SPDX-License-Identifier: MIT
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
}
