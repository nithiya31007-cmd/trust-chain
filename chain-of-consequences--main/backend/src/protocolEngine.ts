import crypto from 'node:crypto';
import {
  Wallet,
  HDNodeWallet,
  TypedDataEncoder,
  verifyTypedData,
  keccak256,
  toUtf8Bytes,
  isAddress,
} from 'ethers';
import type {
  ActionHookType,
  AttestationRecord,
  Commitment,
  ContractAddresses,
  DependencyEdge,
  Eip712Domain,
  ProtocolEventLog,
  ProtocolStateSnapshot,
  RepositoryNode,
  TriggerEventName,
  WebhookEventType,
  WebhookLog,
} from './types.ts';

const RELEASE_ATTESTATION_TYPES = {
  ReleaseAttestation: [
    { name: 'commitmentId', type: 'uint256' },
    { name: 'repoHash', type: 'bytes32' },
    { name: 'eventType', type: 'bytes32' },
    { name: 'releaseTag', type: 'string' },
    { name: 'nonce', type: 'uint256' },
  ],
};

const PR_APPROVAL_ATTESTATION_TYPES = {
  PRApprovalAttestation: [
    { name: 'commitmentId', type: 'uint256' },
    { name: 'targetRepoHash', type: 'bytes32' },
    { name: 'prNumber', type: 'uint256' },
    { name: 'contributor', type: 'address' },
    { name: 'maintainer', type: 'address' },
    { name: 'nonce', type: 'uint256' },
  ],
};

function computeRepoHash(canonicalId: string): string {
  return keccak256(toUtf8Bytes(canonicalId));
}

function computeEventHash(eventName: TriggerEventName): string {
  return keccak256(toUtf8Bytes(eventName));
}

function parseUsdToCents(raw: string): bigint {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 1_000_000) {
    throw new Error('Amount must be a valid non-negative USD value ($0 to $1,000,000).');
  }
  return BigInt(Math.round(num * 100));
}

function formatCentsToUsd(cents: bigint): string {
  const whole = cents / 100n;
  const frac = cents % 100n;
  return `${whole.toString()}.${frac.toString().padStart(2, '0')}`;
}

function deterministicAddress(label: string): string {
  const hash = keccak256(toUtf8Bytes(label));
  return '0x' + hash.slice(26);
}

function makeTxHash(seed: string): string {
  return keccak256(toUtf8Bytes(`${seed}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`));
}

export class ProtocolEngine {
  private oracleWallet: Wallet | HDNodeWallet;
  private maintainerWallets: Map<string, HDNodeWallet>;
  private contributorWallet: HDNodeWallet;
  private treasuryWallet: HDNodeWallet;
  private webhookSecret: string;

  private contracts: ContractAddresses;
  private domain: Eip712Domain;
  private blockNumber = 7420810;
  private nextCommitmentId = 1;
  private currentPhase = 1;

  private repositories: RepositoryNode[] = [];
  private edges: DependencyEdge[] = [];
  private commitments: Commitment[] = [];
  private attestations: AttestationRecord[] = [];
  private webhookLogs: WebhookLog[] = [];
  private eventLogs: ProtocolEventLog[] = [];

  constructor() {
    const envOracleKey = process.env.ORACLE_PRIVATE_KEY?.trim();
    if (envOracleKey && /^0x[0-9a-fA-F]{64}$/.test(envOracleKey)) {
      this.oracleWallet = new Wallet(envOracleKey);
    } else {
      this.oracleWallet = Wallet.createRandom();
    }

    const envSecret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
    this.webhookSecret = envSecret && envSecret.length >= 16
      ? envSecret
      : crypto.randomBytes(32).toString('hex');

    this.maintainerWallets = new Map();
    this.contributorWallet = Wallet.createRandom();
    this.treasuryWallet = Wallet.createRandom();

    this.contracts = {
      dependencyRegistry: deterministicAddress('ChainOfConsequences:DependencyRegistry:v1'),
      commitmentEngine: deterministicAddress('ChainOfConsequences:CommitmentEngine:v1'),
      escrowVault: deterministicAddress('ChainOfConsequences:EscrowVault:v1'),
      trustedOracle: this.oracleWallet.address,
      relayerWorker: deterministicAddress('ChainOfConsequences:AutomationRelayer:v1'),
      chainId: 11155111,
    };

    this.domain = {
      name: 'ChainOfConsequences',
      version: '1',
      chainId: this.contracts.chainId,
      verifyingContract: this.contracts.commitmentEngine,
    };

    this.reset(1);
  }

  public getSnapshot(): ProtocolStateSnapshot {
    let lockedCents = 0n;
    let releasedCents = 0n;

    for (const c of this.commitments) {
      const amt = BigInt(c.bountyAmountCents);
      if (c.status === 'PENDING' || c.status === 'TRIGGERED') {
        lockedCents += amt;
      } else if (c.status === 'EXECUTED') {
        releasedCents += amt;
      }
    }

    return {
      currentPhase: this.currentPhase,
      contracts: { ...this.contracts },
      totalEscrowLockedUsd: formatCentsToUsd(lockedCents),
      totalEscrowReleasedUsd: formatCentsToUsd(releasedCents),
      repositories: structuredClone(this.repositories),
      edges: structuredClone(this.edges),
      commitments: structuredClone(this.commitments),
      attestations: structuredClone(this.attestations),
      webhookLogs: structuredClone(this.webhookLogs),
      eventLogs: structuredClone(this.eventLogs),
    };
  }

  public reset(targetPhase: 0 | 1 = 1): ProtocolStateSnapshot {
    this.blockNumber = 7420810;
    this.nextCommitmentId = 1;
    this.repositories = [];
    this.edges = [];
    this.commitments = [];
    this.attestations = [];
    this.webhookLogs = [];
    this.eventLogs = [];
    this.maintainerWallets.clear();

    const libAMaintainer = Wallet.createRandom();
    const projBMaintainer = Wallet.createRandom();
    const projCMaintainer = Wallet.createRandom();

    this.maintainerWallets.set('repo-lib-a', libAMaintainer);
    this.maintainerWallets.set('repo-proj-b', projBMaintainer);
    this.maintainerWallets.set('repo-proj-c', projCMaintainer);

    const libA: RepositoryNode = {
      id: 'repo-lib-a',
      canonicalId: 'github.com/org/library-a',
      repoHash: computeRepoHash('github.com/org/library-a'),
      displayName: 'Library A',
      role: 'UPSTREAM',
      description: 'Core cryptographic & serialization primitive depended on across the ecosystem.',
      authorizedMaintainer: libAMaintainer.address,
      streamStatus: 'ACTIVE',
      monthlyGrantUsd: '2500.00',
      position: { x: 60, y: 160 },
      lastReleaseTag: 'v1.9.4',
    };

    const projB: RepositoryNode = {
      id: 'repo-proj-b',
      canonicalId: 'github.com/org/project-b',
      repoHash: computeRepoHash('github.com/org/project-b'),
      displayName: 'Project B',
      role: 'DOWNSTREAM',
      description: 'API gateway consuming Library A. Funds migration bounties on critical upstream releases.',
      authorizedMaintainer: projBMaintainer.address,
      streamStatus: 'ACTIVE',
      monthlyGrantUsd: '1600.00',
      position: { x: 430, y: 160 },
      lastReleaseTag: 'v3.2.0',
    };

    const projC: RepositoryNode = {
      id: 'repo-proj-c',
      canonicalId: 'github.com/org/project-c',
      repoHash: computeRepoHash('github.com/org/project-c'),
      displayName: 'Project C',
      role: 'DOWNSTREAM',
      description: 'Settlement indexer downstream of Project B. Automates chained domino rules.',
      authorizedMaintainer: projCMaintainer.address,
      streamStatus: 'ACTIVE',
      monthlyGrantUsd: '900.00',
      position: { x: 800, y: 160 },
      lastReleaseTag: 'v2.4.1',
    };

    this.repositories.push(libA, projB, projC);
    this.edges.push(
      {
        id: 'edge-lib-a-proj-b',
        sourceRepoId: 'repo-lib-a',
        targetRepoId: 'repo-proj-b',
        label: 'Depends on',
      },
      {
        id: 'edge-proj-b-proj-c',
        sourceRepoId: 'repo-proj-b',
        targetRepoId: 'repo-proj-c',
        label: 'Chained dependency',
      }
    );

    for (const repo of this.repositories) {
      this.appendEvent({
        eventName: 'RepositoryRegistered',
        contractName: 'DependencyRegistry',
        details: `Registered ${repo.canonicalId} (${repo.repoHash.slice(0, 12)}...)`,
        args: {
          repoHash: repo.repoHash,
          canonicalId: repo.canonicalId,
          authorizedMaintainer: repo.authorizedMaintainer,
        },
      });
    }

    this.currentPhase = 0;

    if (targetPhase === 1) {
      this.seedPhase1Commitments();
      this.currentPhase = 1;
    }

    return this.getSnapshot();
  }

  private seedPhase1Commitments() {
    const c1 = this.createCommitment({
      sourceRepoId: 'repo-lib-a',
      targetRepoId: 'repo-proj-b',
      triggerEventName: 'CRITICAL_RELEASE',
      actionHook: 'RELEASE_BOUNTY',
      bountyAmountUsd: '1500.00',
      parentCommitmentId: 0,
    });

    this.createCommitment({
      sourceRepoId: 'repo-proj-b',
      targetRepoId: 'repo-proj-c',
      triggerEventName: 'COMMITMENT_SETTLED',
      actionHook: 'RELEASE_BOUNTY',
      bountyAmountUsd: '600.00',
      parentCommitmentId: c1.id,
    });
  }

  public registerRepository(input: {
    canonicalId: string;
    displayName: string;
    role: 'UPSTREAM' | 'DOWNSTREAM';
    description?: string;
    authorizedMaintainer?: string;
    upstreamRepoId?: string;
  }): RepositoryNode {
    const cleanCanonical = input.canonicalId.trim().toLowerCase();
    if (!cleanCanonical || cleanCanonical.length < 3) {
      throw new Error('Canonical repository identifier is required (e.g., github.com/org/repo).');
    }

    if (this.repositories.some((r) => r.canonicalId === cleanCanonical)) {
      throw new Error(`Repository "${cleanCanonical}" is already registered.`);
    }

    const maintainerAddress = input.authorizedMaintainer?.trim();
    let finalMaintainer: string;
    const id = `repo-${crypto.randomBytes(4).toString('hex')}`;

    if (maintainerAddress) {
      if (!isAddress(maintainerAddress)) {
        throw new Error('Authorized maintainer must be a valid EVM wallet address.');
      }
      finalMaintainer = maintainerAddress;
    } else {
      const wallet = Wallet.createRandom();
      this.maintainerWallets.set(id, wallet);
      finalMaintainer = wallet.address;
    }

    const index = this.repositories.length;
    const col = index % 3;
    const row = Math.floor(index / 3);

    const newRepo: RepositoryNode = {
      id,
      canonicalId: cleanCanonical,
      repoHash: computeRepoHash(cleanCanonical),
      displayName: input.displayName.trim() || cleanCanonical.split('/').pop() || cleanCanonical,
      role: input.role,
      description: input.description?.trim() || 'Custom ecosystem repository registered in DependencyRegistry.',
      authorizedMaintainer: finalMaintainer,
      streamStatus: 'ACTIVE',
      monthlyGrantUsd: '750.00',
      position: { x: 60 + col * 370, y: 160 + row * 220 },
      lastReleaseTag: 'v1.0.0',
    };

    this.repositories.push(newRepo);

    this.appendEvent({
      eventName: 'RepositoryRegistered',
      contractName: 'DependencyRegistry',
      details: `Registered ${newRepo.canonicalId}`,
      args: {
        repoHash: newRepo.repoHash,
        canonicalId: newRepo.canonicalId,
        authorizedMaintainer: newRepo.authorizedMaintainer,
      },
    });

    if (input.upstreamRepoId) {
      this.linkRepositories(input.upstreamRepoId, newRepo.id);
    }

    return newRepo;
  }

  public linkRepositories(sourceRepoId: string, targetRepoId: string): DependencyEdge {
    if (sourceRepoId === targetRepoId) {
      throw new Error('A repository cannot depend on itself in an acyclic graph.');
    }
    const source = this.repositories.find((r) => r.id === sourceRepoId);
    const target = this.repositories.find((r) => r.id === targetRepoId);
    if (!source || !target) {
      throw new Error('Both upstream and downstream repositories must exist.');
    }

    const existing = this.edges.find(
      (e) => e.sourceRepoId === sourceRepoId && e.targetRepoId === targetRepoId
    );
    if (existing) {
      return existing;
    }

    // Simple cycle check (DFS from targetRepoId to ensure sourceRepoId isn't reachable)
    if (this.hasPath(targetRepoId, sourceRepoId)) {
      throw new Error('Adding this edge would introduce a cycle in the dependency DAG.');
    }

    const edge: DependencyEdge = {
      id: `edge-${sourceRepoId}-${targetRepoId}`,
      sourceRepoId,
      targetRepoId,
      label: 'Depends on',
    };
    this.edges.push(edge);
    return edge;
  }

  private hasPath(startId: string, goalId: string): boolean {
    const visited = new Set<string>();
    const stack = [startId];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === goalId) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const edge of this.edges) {
        if (edge.sourceRepoId === current) {
          stack.push(edge.targetRepoId);
        }
      }
    }
    return false;
  }

  public createCommitment(input: {
    sourceRepoId: string;
    targetRepoId: string;
    triggerEventName: TriggerEventName;
    actionHook: ActionHookType;
    bountyAmountUsd: string;
    parentCommitmentId?: number;
    authorizedMaintainer?: string;
    creator?: string;
    signalMessage?: string;
  }): Commitment {
    const sourceRepo = this.repositories.find((r) => r.id === input.sourceRepoId);
    const targetRepo = this.repositories.find((r) => r.id === input.targetRepoId);
    if (!sourceRepo || !targetRepo) {
      throw new Error('Source and target repositories must be registered.');
    }

    const bountyCents = parseUsdToCents(input.bountyAmountUsd);
    if (input.actionHook === 'RELEASE_BOUNTY' && bountyCents <= 0n) {
      throw new Error('Migration bounty rules require a positive USD escrow deposit.');
    }

    const parentId = Number(input.parentCommitmentId ?? 0);
    if (parentId > 0) {
      const parent = this.commitments.find((c) => c.id === parentId);
      if (!parent) {
        throw new Error(`Parent commitment #${parentId} does not exist.`);
      }
    }

    const creator = input.creator && isAddress(input.creator)
      ? input.creator
      : this.treasuryWallet.address;
    const maintainer = input.authorizedMaintainer && isAddress(input.authorizedMaintainer)
      ? input.authorizedMaintainer
      : targetRepo.authorizedMaintainer;

    // Ensure dependency edge exists in DAG
    if (!this.edges.some((e) => e.sourceRepoId === sourceRepo.id && e.targetRepoId === targetRepo.id)) {
      if (!this.hasPath(targetRepo.id, sourceRepo.id)) {
        this.edges.push({
          id: `edge-${sourceRepo.id}-${targetRepo.id}`,
          sourceRepoId: sourceRepo.id,
          targetRepoId: targetRepo.id,
          label: parentId > 0 ? 'Chained dependency' : 'Depends on',
        });
      }
    }

    const id = this.nextCommitmentId++;
    const formattedUsd = formatCentsToUsd(bountyCents);
    const commitment: Commitment = {
      id,
      sourceRepoId: sourceRepo.id,
      targetRepoId: targetRepo.id,
      sourceNodeHash: sourceRepo.repoHash,
      targetRepoHash: targetRepo.repoHash,
      triggerEventName: input.triggerEventName,
      triggerEventType: computeEventHash(input.triggerEventName),
      actionHook: input.actionHook,
      creator,
      authorizedMaintainer: maintainer,
      bountyAmountUsd: formattedUsd,
      bountyAmountCents: bountyCents.toString(),
      parentCommitmentId: parentId,
      status: 'PENDING',
      nonce: 0,
      createdAt: new Date().toISOString(),
      signalMessage: input.signalMessage,
    };

    this.commitments.push(commitment);

    this.appendEvent({
      eventName: 'CommitmentCreated',
      contractName: 'CommitmentEngine',
      commitmentId: id,
      details: `Commitment #${id}: ${targetRepo.displayName} watches ${sourceRepo.displayName} (${input.triggerEventName}) · $${commitment.bountyAmountUsd} USD locked`,
      args: {
        id,
        sourceNodeHash: commitment.sourceNodeHash,
        targetRepoHash: commitment.targetRepoHash,
        triggerEventType: commitment.triggerEventType,
        bountyAmountUsd: commitment.bountyAmountUsd,
        parentCommitmentId: parentId,
      },
    });

    if (this.currentPhase < 1) {
      this.currentPhase = 1;
    }

    return commitment;
  }

  public cancelCommitment(id: number): Commitment {
    const commitment = this.commitments.find((c) => c.id === id);
    if (!commitment) {
      throw new Error(`Commitment #${id} not found.`);
    }
    if (commitment.status !== 'PENDING') {
      throw new Error(`Only PENDING commitments can be cancelled (current status: ${commitment.status}).`);
    }

    commitment.status = 'CANCELLED';
    this.appendEvent({
      eventName: 'CommitmentCancelled',
      contractName: 'EscrowVault',
      commitmentId: commitment.id,
      details: `Commitment #${commitment.id} cancelled; $${commitment.bountyAmountUsd} USD refunded to creator`,
      args: {
        id: commitment.id,
        creator: commitment.creator,
        refundedUsd: commitment.bountyAmountUsd,
      },
    });
    return commitment;
  }

  public computeWebhookHmac(rawBody: string): string {
    const digest = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawBody, 'utf8')
      .digest('hex');
    return `sha256=${digest}`;
  }

  public verifyWebhookHmac(rawBody: string, signatureHeader: string): boolean {
    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
      return false;
    }
    const expected = this.computeWebhookHmac(rawBody);
    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(signatureHeader, 'utf8');
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }

  public async ingestWebhook(params: {
    eventType: WebhookEventType;
    rawBody: string;
    signatureHeader: string;
    deliveryId?: string;
  }): Promise<{ ok: boolean; status: number; log: WebhookLog; error?: string }> {
    const deliveryId = params.deliveryId || crypto.randomUUID();
    const hmacValid = this.verifyWebhookHmac(params.rawBody, params.signatureHeader);

    let parsedPayload: Record<string, unknown> = {};
    try {
      parsedPayload = JSON.parse(params.rawBody) as Record<string, unknown>;
    } catch {
      const badLog: WebhookLog = {
        id: `wh-${crypto.randomBytes(4).toString('hex')}`,
        eventType: params.eventType,
        deliveryId,
        targetRepoCanonical: 'unknown',
        signatureHeader: params.signatureHeader || '(missing)',
        hmacVerified: false,
        httpStatus: 400,
        summary: 'Rejected malformed JSON webhook payload',
        payload: {},
        errorMessage: 'Malformed JSON body',
        timestamp: new Date().toISOString(),
      };
      this.webhookLogs.unshift(badLog);
      return { ok: false, status: 400, log: badLog, error: 'Malformed JSON body' };
    }

    const repoObj = (parsedPayload.repository as Record<string, unknown> | undefined) ?? {};
    const canonicalRepo =
      typeof repoObj.full_name === 'string'
        ? `github.com/${repoObj.full_name.toLowerCase().replace(/^github\.com\//, '')}`
        : typeof parsedPayload.repositoryCanonical === 'string'
          ? parsedPayload.repositoryCanonical.toLowerCase()
          : 'github.com/org/library-a';

    if (!hmacValid) {
      const rejectedLog: WebhookLog = {
        id: `wh-${crypto.randomBytes(4).toString('hex')}`,
        eventType: params.eventType,
        deliveryId,
        targetRepoCanonical: canonicalRepo,
        signatureHeader: params.signatureHeader || '(missing)',
        hmacVerified: false,
        httpStatus: 401,
        summary: `Rejected ${params.eventType} webhook for ${canonicalRepo}: invalid X-Hub-Signature-256`,
        payload: parsedPayload,
        errorMessage: 'HMAC-SHA256 verification failed (timingSafeEqual mismatch)',
        timestamp: new Date().toISOString(),
      };
      this.webhookLogs.unshift(rejectedLog);
      return {
        ok: false,
        status: 401,
        log: rejectedLog,
        error: 'Invalid X-Hub-Signature-256 HMAC signature',
      };
    }

    if (params.eventType === 'release' || params.eventType === 'security_advisory') {
      const releaseObj = (parsedPayload.release as Record<string, unknown> | undefined) ?? {};
      const advisoryObj = (parsedPayload.security_advisory as Record<string, unknown> | undefined) ?? {};
      const releaseTag =
        typeof releaseObj.tag_name === 'string'
          ? releaseObj.tag_name
          : typeof advisoryObj.ghsa_id === 'string'
            ? advisoryObj.ghsa_id
            : 'v2.0.0-security';

      const upstreamRepo = this.repositories.find((r) => r.canonicalId === canonicalRepo);
      if (!upstreamRepo) {
        const notFoundLog: WebhookLog = {
          id: `wh-${crypto.randomBytes(4).toString('hex')}`,
          eventType: params.eventType,
          deliveryId,
          targetRepoCanonical: canonicalRepo,
          signatureHeader: params.signatureHeader,
          hmacVerified: true,
          httpStatus: 404,
          summary: `Verified HMAC, but repository ${canonicalRepo} is not registered`,
          payload: parsedPayload,
          errorMessage: 'Repository not registered in DependencyRegistry',
          timestamp: new Date().toISOString(),
        };
        this.webhookLogs.unshift(notFoundLog);
        return { ok: false, status: 404, log: notFoundLog, error: notFoundLog.errorMessage };
      }

      upstreamRepo.lastReleaseTag = releaseTag;
      const expectedTrigger: TriggerEventName =
        params.eventType === 'security_advisory' ? 'SECURITY_ADVISORY' : 'CRITICAL_RELEASE';

      const matchingCommitments = this.commitments.filter(
        (c) =>
          c.sourceRepoId === upstreamRepo.id &&
          c.status === 'PENDING' &&
          (c.triggerEventName === expectedTrigger ||
            (params.eventType === 'release' && c.triggerEventName === 'CRITICAL_RELEASE'))
      );

      let lastAttestationId: string | undefined;
      for (const commitment of matchingCommitments) {
        const att = await this.triggerWhenCondition(commitment.id, releaseTag);
        lastAttestationId = att.id;
      }

      if (matchingCommitments.length > 0 && this.currentPhase < 3) {
        this.currentPhase = 3;
      }

      const log: WebhookLog = {
        id: `wh-${crypto.randomBytes(4).toString('hex')}`,
        eventType: params.eventType,
        deliveryId,
        targetRepoCanonical: canonicalRepo,
        signatureHeader: params.signatureHeader,
        hmacVerified: true,
        httpStatus: 200,
        summary: `Verified ${params.eventType} (${releaseTag}) on ${upstreamRepo.displayName}; activated ${matchingCommitments.length} commitment(s)`,
        payload: parsedPayload,
        attestationId: lastAttestationId,
        timestamp: new Date().toISOString(),
      };
      this.webhookLogs.unshift(log);
      return { ok: true, status: 200, log };
    }

    if (params.eventType === 'pull_request') {
      const prObj = (parsedPayload.pull_request as Record<string, unknown> | undefined) ?? {};
      const prNumber = typeof prObj.number === 'number' ? prObj.number : 42;
      const merged = Boolean(prObj.merged ?? true);
      const contributor =
        typeof parsedPayload.contributorAddress === 'string' &&
        isAddress(parsedPayload.contributorAddress)
          ? parsedPayload.contributorAddress
          : this.contributorWallet.address;

      const targetRepo = this.repositories.find((r) => r.canonicalId === canonicalRepo);
      if (!targetRepo) {
        const notFoundLog: WebhookLog = {
          id: `wh-${crypto.randomBytes(4).toString('hex')}`,
          eventType: params.eventType,
          deliveryId,
          targetRepoCanonical: canonicalRepo,
          signatureHeader: params.signatureHeader,
          hmacVerified: true,
          httpStatus: 404,
          summary: `Verified HMAC, but target repository ${canonicalRepo} not found`,
          payload: parsedPayload,
          errorMessage: 'Target repository not registered',
          timestamp: new Date().toISOString(),
        };
        this.webhookLogs.unshift(notFoundLog);
        return { ok: false, status: 404, log: notFoundLog, error: notFoundLog.errorMessage };
      }

      if (!merged) {
        const skipLog: WebhookLog = {
          id: `wh-${crypto.randomBytes(4).toString('hex')}`,
          eventType: params.eventType,
          deliveryId,
          targetRepoCanonical: canonicalRepo,
          signatureHeader: params.signatureHeader,
          hmacVerified: true,
          httpStatus: 202,
          summary: `PR #${prNumber} on ${targetRepo.displayName} is open and awaiting maintainer merge`,
          payload: parsedPayload,
          timestamp: new Date().toISOString(),
        };
        this.webhookLogs.unshift(skipLog);
        return { ok: true, status: 202, log: skipLog };
      }

      const triggeredCommitment = this.commitments.find(
        (c) => c.targetRepoId === targetRepo.id && c.status === 'TRIGGERED'
      );

      if (!triggeredCommitment) {
        const noRuleLog: WebhookLog = {
          id: `wh-${crypto.randomBytes(4).toString('hex')}`,
          eventType: params.eventType,
          deliveryId,
          targetRepoCanonical: canonicalRepo,
          signatureHeader: params.signatureHeader,
          hmacVerified: true,
          httpStatus: 200,
          summary: `PR #${prNumber} merged on ${targetRepo.displayName}; no TRIGGERED commitment pending settlement`,
          payload: parsedPayload,
          timestamp: new Date().toISOString(),
        };
        this.webhookLogs.unshift(noRuleLog);
        return { ok: true, status: 200, log: noRuleLog };
      }

      const result = await this.verifyAndExecute({
        commitmentId: triggeredCommitment.id,
        prNumber,
        contributorAddress: contributor,
      });

      const log: WebhookLog = {
        id: `wh-${crypto.randomBytes(4).toString('hex')}`,
        eventType: params.eventType,
        deliveryId,
        targetRepoCanonical: canonicalRepo,
        signatureHeader: params.signatureHeader,
        hmacVerified: true,
        httpStatus: 200,
        summary: `PR #${prNumber} approved & merged on ${targetRepo.displayName}; executed Commitment #${triggeredCommitment.id}`,
        payload: parsedPayload,
        attestationId: result.attestation.id,
        timestamp: new Date().toISOString(),
      };
      this.webhookLogs.unshift(log);
      return { ok: true, status: 200, log };
    }

    throw new Error(`Unsupported webhook event type: ${String(params.eventType)}`);
  }

  public async simulateSignedWebhook(input: {
    eventType: WebhookEventType;
    repoId: string;
    releaseTag?: string;
    prNumber?: number;
    contributorAddress?: string;
    tamperSignature?: boolean;
  }): Promise<{ ok: boolean; status: number; log: WebhookLog; error?: string }> {
    const repo = this.repositories.find((r) => r.id === input.repoId);
    if (!repo) {
      throw new Error('Selected repository not found.');
    }

    const cleanFullName = repo.canonicalId.replace(/^github\.com\//, '');
    let payload: Record<string, unknown>;

    if (input.eventType === 'release') {
      payload = {
        action: 'published',
        repository: { full_name: cleanFullName },
        release: {
          tag_name: input.releaseTag?.trim() || 'v2.0.0-security',
          name: 'Critical Security Patch',
          prerelease: false,
        },
        sender: { login: 'upstream-maintainer' },
      };
    } else if (input.eventType === 'security_advisory') {
      payload = {
        action: 'published',
        repository: { full_name: cleanFullName },
        security_advisory: {
          ghsa_id: input.releaseTag?.trim() || 'GHSA-9x4q-77mv-22cp',
          severity: 'critical',
          summary: 'Remote execution vulnerability in upstream dependency',
        },
      };
    } else {
      payload = {
        action: 'closed',
        repository: { full_name: cleanFullName },
        pull_request: {
          number: input.prNumber ?? 142,
          merged: true,
          title: 'chore(deps): migrate to safe upstream release',
          base: { ref: 'main' },
          approved_by: repo.authorizedMaintainer,
        },
        contributorAddress:
          input.contributorAddress && isAddress(input.contributorAddress)
            ? input.contributorAddress
            : this.contributorWallet.address,
      };
    }

    const rawBody = JSON.stringify(payload);
    const validSig = this.computeWebhookHmac(rawBody);
    const signatureHeader = input.tamperSignature
      ? `sha256=${'0'.repeat(64)}`
      : validSig;

    return this.ingestWebhook({
      eventType: input.eventType,
      rawBody,
      signatureHeader,
      deliveryId: crypto.randomUUID(),
    });
  }

  public async triggerWhenCondition(
    commitmentId: number,
    releaseTag: string
  ): Promise<AttestationRecord> {
    const commitment = this.commitments.find((c) => c.id === commitmentId);
    if (!commitment) {
      throw new Error(`Commitment #${commitmentId} not found.`);
    }
    if (commitment.status !== 'PENDING') {
      throw new Error(`Commitment #${commitmentId} is not PENDING.`);
    }

    const nonce = commitment.nonce;
    const message = {
      commitmentId: commitment.id,
      repoHash: commitment.sourceNodeHash,
      eventType: commitment.triggerEventType,
      releaseTag,
      nonce,
    };

    const signature = await this.oracleWallet.signTypedData(
      this.domain,
      RELEASE_ATTESTATION_TYPES,
      message
    );

    const recoveredSigner = verifyTypedData(
      this.domain,
      RELEASE_ATTESTATION_TYPES,
      message,
      signature
    );

    const structHash = TypedDataEncoder.hashStruct(
      'ReleaseAttestation',
      RELEASE_ATTESTATION_TYPES,
      message
    );
    const digest = TypedDataEncoder.hash(
      this.domain,
      RELEASE_ATTESTATION_TYPES,
      message
    );

    const signatureValid =
      recoveredSigner.toLowerCase() === this.contracts.trustedOracle.toLowerCase();

    const attestation: AttestationRecord = {
      id: `att-${crypto.randomBytes(4).toString('hex')}`,
      kind: 'ReleaseAttestation',
      commitmentId: commitment.id,
      domain: { ...this.domain },
      types: RELEASE_ATTESTATION_TYPES,
      message,
      structHash,
      digest,
      signature,
      expectedSigner: this.contracts.trustedOracle,
      recoveredSigner,
      signatureValid,
      timestamp: new Date().toISOString(),
    };

    this.attestations.unshift(attestation);

    if (!signatureValid) {
      throw new Error('ECDSA.recover signer did not match trustedOracle.');
    }

    commitment.nonce += 1;
    commitment.status = 'TRIGGERED';
    commitment.triggeredAt = new Date().toISOString();
    commitment.triggerTag = releaseTag;

    this.appendEvent({
      eventName: 'BountyActivated',
      contractName: 'CommitmentEngine',
      commitmentId: commitment.id,
      details: `Commitment #${commitment.id} transitioned PENDING -> TRIGGERED (${releaseTag}); $${commitment.bountyAmountUsd} USD bounty live`,
      args: {
        id: commitment.id,
        releaseTag,
        oracleSigner: recoveredSigner,
      },
    });

    return attestation;
  }

  public async verifyAndExecute(input: {
    commitmentId: number;
    prNumber?: number;
    contributorAddress?: string;
  }): Promise<{ commitment: Commitment; attestation: AttestationRecord; cascadedIds: number[] }> {
    const commitment = this.commitments.find((c) => c.id === input.commitmentId);
    if (!commitment) {
      throw new Error(`Commitment #${input.commitmentId} not found.`);
    }
    if (commitment.status !== 'TRIGGERED') {
      throw new Error(`Commitment #${input.commitmentId} must be TRIGGERED before execution.`);
    }

    const prNumber = input.prNumber ?? 142;
    const contributor =
      input.contributorAddress && isAddress(input.contributorAddress)
        ? input.contributorAddress
        : this.contributorWallet.address;

    const maintainerWallet = this.maintainerWallets.get(commitment.targetRepoId);
    const signerWallet = maintainerWallet ?? this.oracleWallet;
    const expectedSigner = maintainerWallet
      ? commitment.authorizedMaintainer
      : this.contracts.trustedOracle;

    const nonce = commitment.nonce;
    const message = {
      commitmentId: commitment.id,
      targetRepoHash: commitment.targetRepoHash,
      prNumber,
      contributor,
      maintainer: commitment.authorizedMaintainer,
      nonce,
    };

    const signature = await signerWallet.signTypedData(
      this.domain,
      PR_APPROVAL_ATTESTATION_TYPES,
      message
    );

    const recoveredSigner = verifyTypedData(
      this.domain,
      PR_APPROVAL_ATTESTATION_TYPES,
      message,
      signature
    );

    const structHash = TypedDataEncoder.hashStruct(
      'PRApprovalAttestation',
      PR_APPROVAL_ATTESTATION_TYPES,
      message
    );
    const digest = TypedDataEncoder.hash(
      this.domain,
      PR_APPROVAL_ATTESTATION_TYPES,
      message
    );

    const signatureValid =
      recoveredSigner.toLowerCase() === expectedSigner.toLowerCase();

    const attestation: AttestationRecord = {
      id: `att-${crypto.randomBytes(4).toString('hex')}`,
      kind: 'PRApprovalAttestation',
      commitmentId: commitment.id,
      domain: { ...this.domain },
      types: PR_APPROVAL_ATTESTATION_TYPES,
      message,
      structHash,
      digest,
      signature,
      expectedSigner,
      recoveredSigner,
      signatureValid,
      timestamp: new Date().toISOString(),
    };

    this.attestations.unshift(attestation);

    if (!signatureValid) {
      throw new Error('PR approval ECDSA signature did not match authorizedMaintainer.');
    }

    commitment.nonce += 1;
    commitment.status = 'EXECUTED';
    commitment.executedAt = new Date().toISOString();
    commitment.prNumber = prNumber;
    commitment.contributorAddress = contributor;

    const targetRepo = this.repositories.find((r) => r.id === commitment.targetRepoId);

    if (commitment.actionHook === 'PAUSE_STREAM' && targetRepo) {
      targetRepo.streamStatus = 'PAUSED';
      this.appendEvent({
        eventName: 'StreamPaused',
        contractName: 'EscrowVault',
        commitmentId: commitment.id,
        details: `Paused recurring grant stream ($${targetRepo.monthlyGrantUsd}/mo) for ${targetRepo.displayName}`,
        args: {
          id: commitment.id,
          targetRepoHash: commitment.targetRepoHash,
        },
      });
    } else if (commitment.actionHook === 'EMIT_SIGNAL' && targetRepo) {
      this.appendEvent({
        eventName: 'SignalEmitted',
        contractName: 'CommitmentEngine',
        commitmentId: commitment.id,
        details: `Emitted downstream domino signal for ${targetRepo.displayName}`,
        args: {
          id: commitment.id,
          targetRepoHash: commitment.targetRepoHash,
        },
      });
    }

    this.appendEvent({
      eventName: 'ConsequenceExecuted',
      contractName: 'CommitmentEngine',
      commitmentId: commitment.id,
      details: `PR #${prNumber} verified; $${commitment.bountyAmountUsd} USD released from EscrowVault to ${contributor.slice(0, 10)}...`,
      args: {
        id: commitment.id,
        contributor,
        bountyAmountUsd: commitment.bountyAmountUsd,
        actionHook: commitment.actionHook,
      },
    });

    // Layer 4: Chained Automation Relayer catches ConsequenceExecuted
    const cascadedIds = this.runAutomationRelayer(commitment.id);
    if (this.currentPhase < 5) {
      this.currentPhase = 5;
    }

    return { commitment, attestation, cascadedIds };
  }

  private runAutomationRelayer(parentId: number): number[] {
    const parent = this.commitments.find((c) => c.id === parentId);
    if (!parent || parent.status !== 'EXECUTED') return [];

    const children = this.commitments.filter(
      (c) => c.parentCommitmentId === parentId && c.status === 'PENDING'
    );

    const activated: number[] = [];
    for (const child of children) {
      const targetRepo = this.repositories.find((r) => r.id === child.targetRepoId);
      if (child.actionHook === 'PAUSE_STREAM' || child.actionHook === 'EMIT_SIGNAL') {
        child.status = 'EXECUTED';
        child.executedAt = new Date().toISOString();
        child.triggerTag = `PARENT_#${parentId}_SETTLED`;
        if (child.actionHook === 'PAUSE_STREAM' && targetRepo) {
          targetRepo.streamStatus = 'PAUSED';
        }
      } else {
        child.status = 'TRIGGERED';
        child.triggeredAt = new Date().toISOString();
        child.triggerTag = `PARENT_#${parentId}_SETTLED`;
      }

      activated.push(child.id);

      this.appendEvent({
        eventName: 'RelayerCascadeTriggered',
        contractName: 'AutomationRelayer',
        commitmentId: child.id,
        details: `Relayer called reactToUpstreamConsequence(${child.id}, ${parentId}); ${targetRepo?.displayName ?? 'Downstream'} rule -> ${child.status}`,
        args: {
          childId: child.id,
          parentId,
          newStatus: child.status,
        },
      });
    }

    return activated;
  }

  public async runPhase(targetPhase: number): Promise<ProtocolStateSnapshot> {
    if (targetPhase === 0) {
      return this.reset(0);
    }

    if (targetPhase === 1) {
      return this.reset(1);
    }

    if (targetPhase === 2 || targetPhase === 3) {
      this.reset(1);
      await this.simulateSignedWebhook({
        eventType: 'release',
        repoId: 'repo-lib-a',
        releaseTag: 'v2.0.0-security',
      });
      this.currentPhase = targetPhase;
      return this.getSnapshot();
    }

    if (targetPhase === 4) {
      this.reset(1);
      await this.simulateSignedWebhook({
        eventType: 'release',
        repoId: 'repo-lib-a',
        releaseTag: 'v2.0.0-security',
      });
      // Phase 4: Contributor submits migration PR & maintainer approves (before final Phase 5 relayer cascade view)
      const c1 = this.commitments.find((c) => c.id === 1);
      if (c1) {
        await this.simulateSignedWebhook({
          eventType: 'pull_request',
          repoId: 'repo-proj-b',
          prNumber: 142,
        });
      }
      this.currentPhase = 4;
      return this.getSnapshot();
    }

    if (targetPhase === 5) {
      this.reset(1);
      await this.simulateSignedWebhook({
        eventType: 'release',
        repoId: 'repo-lib-a',
        releaseTag: 'v2.0.0-security',
      });
      await this.simulateSignedWebhook({
        eventType: 'pull_request',
        repoId: 'repo-proj-b',
        prNumber: 142,
      });
      this.currentPhase = 5;
      return this.getSnapshot();
    }

    throw new Error(`Unsupported phase number: ${targetPhase}`);
  }

  private appendEvent(input: {
    eventName: ProtocolEventLog['eventName'];
    contractName: ProtocolEventLog['contractName'];
    commitmentId?: number;
    details: string;
    args: Record<string, string | number>;
  }) {
    this.blockNumber += 1;
    this.eventLogs.unshift({
      id: `evt-${crypto.randomBytes(4).toString('hex')}`,
      eventName: input.eventName,
      contractName: input.contractName,
      commitmentId: input.commitmentId,
      txHash: makeTxHash(`${input.eventName}-${this.blockNumber}`),
      blockNumber: this.blockNumber,
      details: input.details,
      args: input.args,
      timestamp: new Date().toISOString(),
    });
  }
}
