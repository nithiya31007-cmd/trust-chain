import { useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  type NodeMouseHandler,
} from '@xyflow/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  GitPullRequest,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { formatUsd } from '../lib/format';
import type {
  ActionHookType,
  Commitment,
  ProtocolStateSnapshot,
  RepositoryNode,
  TriggerEventName,
} from '../types/protocol';
import { ConsequenceFlowEdge, type ConsequenceFlowEdgeType } from './ConsequenceFlowEdge';
import { RepositoryFlowNode, type RepositoryFlowNodeType } from './RepositoryFlowNode';

interface EcosystemGraphViewProps {
  snapshot: ProtocolStateSnapshot;
  busy: boolean;
  busyCommitmentId: number | null;
  onRunPhase: (phase: number) => Promise<void>;
  onResetDemo: (phase?: 0 | 1) => Promise<void>;
  onSimulateRelease: (repoId: string, releaseTag?: string) => Promise<void>;
  onApprovePr: (commitmentId: number) => Promise<void>;
  onCancelCommitment: (commitmentId: number) => Promise<void>;
  onOpenRuleBuilder: () => void;
  onOpenActivity: () => void;
  onRegisterRepository: (input: {
    canonicalId: string;
    displayName: string;
    role: 'UPSTREAM' | 'DOWNSTREAM';
    upstreamRepoId?: string;
  }) => Promise<void>;
}

const PHASE_STEPS = [
  {
    phase: 1,
    title: '01. Fund Commitments',
    summary: 'Project B locks $1,500.00 watching Library A; Project C chains $600.00 on Project B.',
  },
  {
    phase: 2,
    title: '02. Upstream Release',
    summary: 'Library A ships v2.0.0-security and sends a signed webhook alert.',
  },
  {
    phase: 3,
    title: '03. Open Migration Bounty',
    summary: 'TrustChain verifies the release signature and opens Project B’s $1,500.00 bounty.',
  },
  {
    phase: 4,
    title: '04. Approve Fix PR',
    summary: 'A contributor submits PR #142 and Project B’s maintainer approves the merge.',
  },
  {
    phase: 5,
    title: '05. Payout & Domino Cascade',
    summary: 'Escrow releases $1,500.00 and automatically activates Project C’s downstream rule.',
  },
];

const EVENT_LABELS: Record<TriggerEventName, string> = {
  CRITICAL_RELEASE: 'Critical Release',
  SECURITY_ADVISORY: 'Security Advisory',
  COMMITMENT_SETTLED: 'Upstream Rule Settled',
};

const ACTION_LABELS: Record<ActionHookType, string> = {
  RELEASE_BOUNTY: 'Pay migration bounty',
  PAUSE_STREAM: 'Pause funding stream',
  EMIT_SIGNAL: 'Emit downstream alert',
};

const nodeTypes = { repository: RepositoryFlowNode };
const edgeTypes = { consequence: ConsequenceFlowEdge };

export function EcosystemGraphView({
  snapshot,
  busy,
  busyCommitmentId,
  onRunPhase,
  onResetDemo,
  onSimulateRelease,
  onApprovePr,
  onCancelCommitment,
  onOpenRuleBuilder,
  onOpenActivity,
  onRegisterRepository,
}: EcosystemGraphViewProps) {
  const [selectedRepoId, setSelectedRepoId] = useState<string>('repo-proj-b');
  const [showAddRepoModal, setShowAddRepoModal] = useState(false);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [newCanonical, setNewCanonical] = useState('github.com/org/analytics-sdk');
  const [newDisplayName, setNewDisplayName] = useState('Analytics SDK');
  const [newRole, setNewRole] = useState<'UPSTREAM' | 'DOWNSTREAM'>('DOWNSTREAM');
  const [newUpstreamId, setNewUpstreamId] = useState<string>('repo-proj-c');
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const selectedRepo: RepositoryNode | undefined =
    snapshot.repositories.find((r) => r.id === selectedRepoId) ?? snapshot.repositories[0];

  const flowNodes: RepositoryFlowNodeType[] = useMemo(() => {
    return snapshot.repositories.map((repo) => ({
      id: repo.id,
      type: 'repository',
      position: repo.position,
      data: {
        repo,
        incomingCommitments: snapshot.commitments.filter((c) => c.targetRepoId === repo.id),
        outgoingCommitments: snapshot.commitments.filter((c) => c.sourceRepoId === repo.id),
        isSelected: selectedRepo?.id === repo.id,
        onApprovePr,
        onTriggerRelease: (repoId: string) => void onSimulateRelease(repoId, 'v2.0.0-security'),
        busyCommitmentId,
      },
    }));
  }, [snapshot, selectedRepo?.id, onApprovePr, onSimulateRelease, busyCommitmentId]);

  const flowEdges: ConsequenceFlowEdgeType[] = useMemo(() => {
    return snapshot.edges.map((edge) => {
      const linkedCommitments = snapshot.commitments.filter(
        (c) => c.sourceRepoId === edge.sourceRepoId && c.targetRepoId === edge.targetRepoId
      );

      let dominantStatus = linkedCommitments[0]?.status;
      if (linkedCommitments.some((c) => c.status === 'TRIGGERED')) {
        dominantStatus = 'TRIGGERED';
      } else if (linkedCommitments.some((c) => c.status === 'EXECUTED')) {
        dominantStatus = 'EXECUTED';
      } else if (linkedCommitments.some((c) => c.status === 'PENDING')) {
        dominantStatus = 'PENDING';
      } else if (linkedCommitments.some((c) => c.status === 'CANCELLED')) {
        dominantStatus = 'CANCELLED';
      }

      const primary =
        linkedCommitments.find((c) => c.status === dominantStatus) ?? linkedCommitments[0];

      return {
        id: edge.id,
        source: edge.sourceRepoId,
        target: edge.targetRepoId,
        type: 'consequence',
        data: {
          label: edge.label,
          dominantStatus,
          bountySummary: primary
            ? `${EVENT_LABELS[primary.triggerEventName]} · ${formatUsd(primary.bountyAmountUsd)}`
            : undefined,
        },
      };
    });
  }, [snapshot.edges, snapshot.commitments]);

  const handleNodeClick: NodeMouseHandler<RepositoryFlowNodeType> = (_event, node) => {
    setSelectedRepoId(node.id);
  };

  const handleCopy = (value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedHash(value);
    setTimeout(() => setCopiedHash(null), 1500);
  };

  const selectedCommitments: Commitment[] = useMemo(() => {
    if (!selectedRepo) return [];
    return snapshot.commitments.filter(
      (c) => c.targetRepoId === selectedRepo.id || c.sourceRepoId === selectedRepo.id
    );
  }, [snapshot.commitments, selectedRepo]);

  // Compute friendly next-step prompt
  const nextTriggered = snapshot.commitments.find((c) => c.status === 'TRIGGERED');
  const nextPendingRoot = snapshot.commitments.find(
    (c) => c.status === 'PENDING' && c.parentCommitmentId === 0
  );

  const handleCreateRepoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onRegisterRepository({
      canonicalId: newCanonical,
      displayName: newDisplayName,
      role: newRole,
      upstreamRepoId: newUpstreamId || undefined,
    });
    setShowAddRepoModal(false);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col lg:flex-row bg-white">
      {/* Left Rail: Guided Walkthrough */}
      <aside className="w-full lg:w-[292px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/80 flex flex-col overflow-y-auto">
        <div className="p-4 border-b border-slate-200">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Guided Walkthrough</h2>
            <span className="text-xs font-mono tabular-nums font-semibold text-emerald-700">
              Step {snapshot.currentPhase} of 5
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
            Click any step below to jump straight there, or run the full automated sequence.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onRunPhase(5)}
              className="py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>Run Full Demo</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onResetDemo(1)}
              className="py-2 px-3 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 text-slate-700 font-medium text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Stepper List */}
        <div className="p-3 space-y-1.5">
          {PHASE_STEPS.map((step) => {
            const isComplete = snapshot.currentPhase >= step.phase;
            const isCurrent = snapshot.currentPhase === step.phase;
            return (
              <button
                key={step.phase}
                type="button"
                disabled={busy}
                onClick={() => void onRunPhase(step.phase)}
                className={`w-full text-left py-2.5 px-2.5 rounded-lg border transition-colors cursor-pointer ${
                  isCurrent
                    ? snapshot.currentPhase === 5
                      ? 'bg-emerald-50 border-emerald-300'
                      : 'bg-amber-50 border-amber-300'
                    : isComplete
                      ? 'bg-emerald-50/50 border-emerald-200 hover:bg-emerald-50'
                      : 'border-transparent hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      isCurrent
                        ? snapshot.currentPhase === 5
                          ? 'text-emerald-800'
                          : 'text-amber-800'
                        : isComplete
                          ? 'text-emerald-700'
                          : 'text-slate-800'
                    }`}
                  >
                    {step.title}
                  </span>
                  {isComplete ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">{step.summary}</p>
              </button>
            );
          })}
        </div>

        {/* Escrow Summary */}
        <div className="mt-auto p-4 border-t border-slate-200 space-y-3 text-xs bg-white/60">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-slate-500">Funds in Escrow</div>
              <div
                className={`mt-0.5 text-base font-mono font-semibold tabular-nums ${
                  nextTriggered
                    ? 'text-amber-700'
                    : Number(snapshot.totalEscrowLockedUsd) > 0
                      ? 'text-yellow-700'
                      : 'text-slate-700'
                }`}
              >
                {formatUsd(snapshot.totalEscrowLockedUsd)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Bounties Paid</div>
              <div className="mt-0.5 text-base font-mono font-semibold tabular-nums text-emerald-700">
                {formatUsd(snapshot.totalEscrowReleasedUsd)}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenActivity}
            className="w-full py-1.5 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-medium transition-colors text-center cursor-pointer"
          >
            View Signatures & Logs ({snapshot.attestations.length})
          </button>
        </div>
      </aside>

      {/* Center: Interactive Dependency Graph */}
      <div className="flex-1 min-w-0 relative flex flex-col bg-white min-h-[460px]">
        {/* Contextual Next-Step Prompt Bar */}
        <div
          className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 transition-colors ${
            nextPendingRoot
              ? 'bg-yellow-50 border-yellow-200'
              : nextTriggered
                ? 'bg-amber-50 border-amber-200'
                : 'bg-emerald-50 border-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2 text-xs min-w-0">
            {nextPendingRoot ? (
              <>
                <Clock className="w-3.5 h-3.5 text-yellow-600 shrink-0" />
                <span className="text-yellow-800 font-semibold shrink-0">Next Step:</span>
                <span className="text-slate-700 truncate">
                  Fire a critical release on Library A to unlock Project B’s bounty.
                </span>
              </>
            ) : nextTriggered ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="text-amber-800 font-semibold shrink-0">Action Needed:</span>
                <span className="text-slate-700 truncate">
                  {snapshot.repositories.find((r) => r.id === nextTriggered.targetRepoId)?.displayName} has an open {formatUsd(nextTriggered.bountyAmountUsd)} bounty. Approve the migration PR.
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="text-emerald-800 font-semibold shrink-0">All Settled:</span>
                <span className="text-slate-700 truncate">
                  All triggered rules have settled. Reset or add new rules to test another cascade.
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {nextPendingRoot && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSimulateRelease(nextPendingRoot.sourceRepoId, 'v2.0.0-security')}
                className="py-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                Next: Fire Release
              </button>
            )}
            {nextTriggered && (
              <button
                type="button"
                disabled={busy || busyCommitmentId === nextTriggered.id}
                onClick={() => void onApprovePr(nextTriggered.id)}
                className="py-1.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                Next: Merge Fix PR
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddRepoModal(true)}
              className="py-1.5 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Add Project</span>
            </button>
            <button
              type="button"
              onClick={onOpenRuleBuilder}
              className="py-1.5 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              New Rule
            </button>
          </div>
        </div>

        <div className="flex-1 relative bg-white">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodeClick={handleNodeClick}
            fitView
            fitViewOptions={{ padding: 0.24 }}
            minZoom={0.45}
            maxZoom={1.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={22}
              size={1.2}
              color="rgba(15, 23, 42, 0.14)"
            />
            <Controls showInteractive={false} />
          </ReactFlow>

          {/* Legend */}
          <div className="absolute bottom-4 left-14 hidden sm:flex items-center gap-4 px-3 py-1.5 rounded-lg bg-white/95 border border-slate-200 shadow-xs text-xs text-slate-700">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-yellow-500 inline-block" />
              <span>Waiting</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-amber-500 inline-block" />
              <span>Bounty Open</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-600 inline-block" />
              <span>Paid & Settled</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-red-600 inline-block" />
              <span>Cancelled</span>
            </span>
          </div>
        </div>
      </div>

      {/* Right Contextual Drawer: Selected Project */}
      <aside className="w-full lg:w-[348px] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50/80 flex flex-col overflow-y-auto">
        {selectedRepo ? (
          <div className="p-4 space-y-5">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>{selectedRepo.role === 'UPSTREAM' ? 'Upstream Library' : 'Downstream App'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-700">{selectedRepo.lastReleaseTag ?? 'v1.0.0'}</span>
              </div>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">
                {selectedRepo.displayName}
              </h2>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {selectedRepo.description}
              </p>
            </div>

            {/* Quick Action for Selected Node */}
            <div className="pt-4 border-t border-slate-200">
              <h3 className="text-xs font-semibold text-slate-800">Quick Actions</h3>
              <div className="mt-2.5 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onSimulateRelease(selectedRepo.id, 'v2.0.0-security')}
                  className="w-full py-2 px-3 rounded-lg bg-red-50 hover:bg-red-100 disabled:opacity-50 border border-red-200 text-red-700 text-xs font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
                  <span>Simulate Security Release</span>
                </button>
              </div>
            </div>

            {/* Active Rules */}
            <div className="pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800">Active Rules</h3>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {selectedCommitments.length}
                </span>
              </div>

              {selectedCommitments.length === 0 ? (
                <div className="mt-3 py-6 text-center border border-dashed border-slate-300 rounded-lg bg-white">
                  <p className="text-xs text-slate-600">No automated rules attached yet.</p>
                  <button
                    type="button"
                    onClick={onOpenRuleBuilder}
                    className="mt-2 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                  >
                    Create a Rule
                  </button>
                </div>
              ) : (
                <div className="mt-3 divide-y divide-slate-200">
                  {selectedCommitments.map((c) => {
                    const src = snapshot.repositories.find((r) => r.id === c.sourceRepoId);
                    const dst = snapshot.repositories.find((r) => r.id === c.targetRepoId);
                    return (
                      <div key={c.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900">Rule #{c.id}</span>
                          <span
                            className={`flex items-center gap-1 font-semibold ${
                              c.status === 'TRIGGERED'
                                ? 'text-amber-700'
                                : c.status === 'EXECUTED'
                                  ? 'text-emerald-700'
                                  : c.status === 'CANCELLED'
                                    ? 'text-red-700'
                                    : 'text-yellow-700'
                            }`}
                          >
                            {c.status === 'PENDING' && <Clock className="w-3 h-3" />}
                            {c.status === 'TRIGGERED' && <AlertTriangle className="w-3 h-3" />}
                            {c.status === 'EXECUTED' && <CheckCircle2 className="w-3 h-3" />}
                            {c.status === 'CANCELLED' && <XCircle className="w-3 h-3" />}
                            <span>
                              {c.status === 'PENDING'
                                ? 'Waiting'
                                : c.status === 'TRIGGERED'
                                  ? 'Bounty Open'
                                  : c.status === 'EXECUTED'
                                    ? 'Settled'
                                    : 'Cancelled'}
                            </span>
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 leading-relaxed">
                          When <span className="text-slate-900 font-medium">{src?.displayName}</span> has a{' '}
                          <span className="text-slate-900 font-medium">{EVENT_LABELS[c.triggerEventName]}</span>,{' '}
                          <span className="text-slate-900 font-medium">{dst?.displayName}</span> will{' '}
                          <span className="text-slate-900 font-medium">{ACTION_LABELS[c.actionHook].toLowerCase()}</span>{' '}
                          (<span className="font-mono tabular-nums font-semibold text-slate-900">{formatUsd(c.bountyAmountUsd)}</span>).
                        </div>

                        {c.parentCommitmentId > 0 && (
                          <div className="text-[11px] text-slate-500">
                            Automatically follows Rule #{c.parentCommitmentId}
                          </div>
                        )}

                        {c.status === 'TRIGGERED' && (
                          <button
                            type="button"
                            disabled={busy || busyCommitmentId === c.id}
                            onClick={() => void onApprovePr(c.id)}
                            className="w-full py-1.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <GitPullRequest className="w-3.5 h-3.5 shrink-0" />
                            <span>Approve & Merge Fix PR</span>
                          </button>
                        )}

                        {c.status === 'PENDING' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void onCancelCommitment(c.id)}
                            className="text-[11px] font-medium text-red-600 hover:text-red-700 transition-colors cursor-pointer"
                          >
                            Cancel rule & refund {formatUsd(c.bountyAmountUsd)}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Collapsible On-Chain Technical Details */}
            <div className="pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowTechDetails((prev) => !prev)}
                className="w-full flex items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <span>Technical & On-Chain IDs</span>
                {showTechDetails ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>

              {showTechDetails && (
                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Repository Path</span>
                    <span className="font-mono text-slate-800 truncate max-w-[185px]">
                      {selectedRepo.canonicalId}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">keccak256 ID</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(selectedRepo.repoHash)}
                      className="font-mono text-emerald-700 hover:text-emerald-800 flex items-center gap-1 cursor-pointer"
                    >
                      <span>
                        {selectedRepo.repoHash.slice(0, 10)}...{selectedRepo.repoHash.slice(-6)}
                      </span>
                      <Copy className="w-3 h-3 shrink-0" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Maintainer</span>
                    <span className="font-mono text-slate-700">
                      {selectedRepo.authorizedMaintainer.slice(0, 8)}...
                      {selectedRepo.authorizedMaintainer.slice(-6)}
                    </span>
                  </div>
                  {copiedHash === selectedRepo.repoHash && (
                    <div className="text-[11px] text-emerald-700 font-medium text-right">
                      Copied ID hash to clipboard
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </aside>

      {/* Add Project Modal */}
      {showAddRepoModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">Add Project to Graph</h3>
              <button
                type="button"
                onClick={() => setShowAddRepoModal(false)}
                className="text-slate-500 hover:text-slate-900 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateRepoSubmit(e)} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-medium mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="Analytics SDK"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">
                  GitHub Repository Path
                </label>
                <input
                  type="text"
                  required
                  value={newCanonical}
                  onChange={(e) => setNewCanonical(e.target.value)}
                  placeholder="github.com/org/analytics-sdk"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-medium mb-1">Role</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as 'UPSTREAM' | 'DOWNSTREAM')}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="DOWNSTREAM">Downstream App</option>
                    <option value="UPSTREAM">Upstream Library</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">Depends On</label>
                  <select
                    value={newUpstreamId}
                    onChange={(e) => setNewUpstreamId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="">None (Standalone)</option>
                    {snapshot.repositories.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddRepoModal(false)}
                  className="py-2 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                >
                  Add Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
