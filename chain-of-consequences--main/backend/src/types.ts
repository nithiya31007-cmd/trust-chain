export type CommitmentStatus = 'PENDING' | 'TRIGGERED' | 'EXECUTED' | 'CANCELLED';

export type TriggerEventName =
  | 'CRITICAL_RELEASE'
  | 'SECURITY_ADVISORY'
  | 'COMMITMENT_SETTLED';

export type ActionHookType = 'RELEASE_BOUNTY' | 'PAUSE_STREAM' | 'EMIT_SIGNAL';

export type WebhookEventType = 'release' | 'security_advisory' | 'pull_request';

export interface RepositoryNode {
  id: string;
  canonicalId: string;
  repoHash: string;
  displayName: string;
  role: 'UPSTREAM' | 'DOWNSTREAM';
  description: string;
  authorizedMaintainer: string;
  streamStatus: 'ACTIVE' | 'PAUSED';
  monthlyGrantUsd: string;
  position: { x: number; y: number };
  lastReleaseTag?: string;
}

export interface DependencyEdge {
  id: string;
  sourceRepoId: string;
  targetRepoId: string;
  label: string;
}

export interface Commitment {
  id: number;
  sourceRepoId: string;
  targetRepoId: string;
  sourceNodeHash: string;
  targetRepoHash: string;
  triggerEventName: TriggerEventName;
  triggerEventType: string;
  actionHook: ActionHookType;
  creator: string;
  authorizedMaintainer: string;
  bountyAmountUsd: string;
  bountyAmountCents: string;
  parentCommitmentId: number;
  status: CommitmentStatus;
  nonce: number;
  createdAt: string;
  triggeredAt?: string;
  executedAt?: string;
  triggerTag?: string;
  prNumber?: number;
  contributorAddress?: string;
  signalMessage?: string;
}

export interface Eip712Domain {
  name: 'ChainOfConsequences';
  version: '1';
  chainId: number;
  verifyingContract: string;
}

export interface AttestationRecord {
  id: string;
  kind: 'ReleaseAttestation' | 'PRApprovalAttestation';
  commitmentId: number;
  domain: Eip712Domain;
  types: Record<string, Array<{ name: string; type: string }>>;
  message: Record<string, string | number>;
  structHash: string;
  digest: string;
  signature: string;
  expectedSigner: string;
  recoveredSigner: string;
  signatureValid: boolean;
  timestamp: string;
}

export interface WebhookLog {
  id: string;
  eventType: WebhookEventType;
  deliveryId: string;
  targetRepoCanonical: string;
  signatureHeader: string;
  hmacVerified: boolean;
  httpStatus: number;
  summary: string;
  payload: Record<string, unknown>;
  attestationId?: string;
  errorMessage?: string;
  timestamp: string;
}

export interface ProtocolEventLog {
  id: string;
  eventName:
    | 'RepositoryRegistered'
    | 'CommitmentCreated'
    | 'BountyActivated'
    | 'ConsequenceExecuted'
    | 'StreamPaused'
    | 'SignalEmitted'
    | 'CommitmentCancelled'
    | 'RelayerCascadeTriggered';
  contractName: 'DependencyRegistry' | 'CommitmentEngine' | 'EscrowVault' | 'AutomationRelayer';
  commitmentId?: number;
  txHash: string;
  blockNumber: number;
  details: string;
  args: Record<string, string | number>;
  timestamp: string;
}

export interface ContractAddresses {
  dependencyRegistry: string;
  commitmentEngine: string;
  escrowVault: string;
  trustedOracle: string;
  relayerWorker: string;
  chainId: number;
}

export interface ProtocolStateSnapshot {
  currentPhase: number;
  contracts: ContractAddresses;
  totalEscrowLockedUsd: string;
  totalEscrowReleasedUsd: string;
  repositories: RepositoryNode[];
  edges: DependencyEdge[];
  commitments: Commitment[];
  attestations: AttestationRecord[];
  webhookLogs: WebhookLog[];
  eventLogs: ProtocolEventLog[];
}
