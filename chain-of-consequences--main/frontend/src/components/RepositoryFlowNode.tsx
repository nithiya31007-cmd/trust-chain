import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  GitBranch,
  PauseCircle,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { formatUsd } from '../lib/format';
import type { ActionHookType, Commitment, RepositoryNode } from '../types/protocol';

export interface RepositoryFlowNodeData extends Record<string, unknown> {
  repo: RepositoryNode;
  incomingCommitments: Commitment[];
  outgoingCommitments: Commitment[];
  isSelected: boolean;
  onApprovePr: (commitmentId: number) => void;
  onTriggerRelease: (repoId: string) => void;
  busyCommitmentId: number | null;
}

export type RepositoryFlowNodeType = Node<RepositoryFlowNodeData, 'repository'>;

const ACTION_LABELS: Record<ActionHookType, string> = {
  RELEASE_BOUNTY: 'Migration Bounty',
  PAUSE_STREAM: 'Pause Grant Stream',
  EMIT_SIGNAL: 'Ecosystem Alert',
};

export function RepositoryFlowNode({ data }: NodeProps<RepositoryFlowNodeType>) {
  const {
    repo,
    incomingCommitments,
    outgoingCommitments,
    isSelected,
    onApprovePr,
    onTriggerRelease,
    busyCommitmentId,
  } = data;

  const hasTriggeredIncoming = incomingCommitments.some((c) => c.status === 'TRIGGERED');
  const hasExecutedIncoming =
    !hasTriggeredIncoming && incomingCommitments.some((c) => c.status === 'EXECUTED');
  const hasCancelledOnlyIncoming =
    !hasTriggeredIncoming &&
    !hasExecutedIncoming &&
    incomingCommitments.length > 0 &&
    incomingCommitments.every((c) => c.status === 'CANCELLED');
  const hasPendingOutgoing = outgoingCommitments.some((c) => c.status === 'PENDING');
  const hasTriggeredOutgoing = outgoingCommitments.some((c) => c.status === 'TRIGGERED');

  let borderClass = 'border-slate-200 hover:border-slate-300';
  let statusSummary = 'Monitoring';
  let statusTextColor = 'text-emerald-700';
  let cardTint = '';

  if (hasTriggeredIncoming) {
    borderClass = 'border-amber-400 shadow-[0_4px_20px_rgba(245,158,11,0.14)]';
    statusSummary = 'Bounty Open';
    statusTextColor = 'text-amber-700';
    cardTint = 'bg-gradient-to-b from-amber-50/90 to-white';
  } else if (hasExecutedIncoming) {
    borderClass = 'border-emerald-400 shadow-[0_4px_20px_rgba(16,185,129,0.12)]';
    statusSummary = 'Paid & Settled';
    statusTextColor = 'text-emerald-700';
    cardTint = 'bg-gradient-to-b from-emerald-50/90 to-white';
  } else if (hasCancelledOnlyIncoming) {
    borderClass = 'border-red-400 shadow-[0_4px_18px_rgba(239,68,68,0.12)]';
    statusSummary = 'Cancelled';
    statusTextColor = 'text-red-700';
    cardTint = 'bg-gradient-to-b from-red-50/90 to-white';
  } else if (repo.role === 'UPSTREAM' && hasTriggeredOutgoing) {
    borderClass = 'border-red-400 shadow-[0_4px_20px_rgba(239,68,68,0.12)]';
    statusSummary = 'Release Alert Sent';
    statusTextColor = 'text-red-700';
    cardTint = 'bg-gradient-to-b from-red-50/90 to-white';
  } else if (isSelected) {
    borderClass = 'border-emerald-500 ring-2 ring-emerald-500/15';
    cardTint = 'bg-gradient-to-b from-emerald-50/70 to-white';
  }

  const triggeredCommitment = incomingCommitments.find((c) => c.status === 'TRIGGERED');

  return (
    <div
      className={`w-[288px] rounded-xl bg-white border ${borderClass} shadow-xs transition-all duration-150 text-left overflow-hidden`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2.5 !h-2.5 !bg-slate-400 !border-2 !border-white"
      />

      <div className={`p-4 ${cardTint}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <span>{repo.role === 'UPSTREAM' ? 'Upstream Library' : 'Downstream App'}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${statusTextColor}`}>{statusSummary}</span>
            </div>
            <h3 className="mt-1 text-base font-semibold text-slate-900 truncate">
              {repo.displayName}
            </h3>
          </div>

          {hasTriggeredIncoming ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          ) : hasExecutedIncoming ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : repo.streamStatus === 'PAUSED' ? (
            <PauseCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          ) : repo.role === 'UPSTREAM' && hasTriggeredOutgoing ? (
            <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          ) : (
            <GitBranch className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          )}
        </div>

        <p className="mt-1 text-xs font-mono text-slate-500 truncate">{repo.canonicalId}</p>

        <div className="mt-3 pt-3 border-t border-slate-200 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Current Version</span>
            <span className="font-mono text-slate-800">{repo.lastReleaseTag ?? 'v1.0.0'}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Funding Stream</span>
            <span
              className={`font-mono tabular-nums ${
                repo.streamStatus === 'PAUSED' ? 'text-red-600 font-semibold' : 'text-emerald-700 font-medium'
              }`}
            >
              {repo.streamStatus === 'PAUSED' ? 'Paused' : `${formatUsd(repo.monthlyGrantUsd)}/mo`}
            </span>
          </div>
        </div>

        {incomingCommitments.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
            {incomingCommitments.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  {c.status === 'PENDING' && <Clock className="w-3.5 h-3.5 text-yellow-600 shrink-0" />}
                  {c.status === 'TRIGGERED' && (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  )}
                  {c.status === 'EXECUTED' && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  )}
                  {c.status === 'CANCELLED' && (
                    <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                  )}
                  <span className="text-slate-700 truncate">{ACTION_LABELS[c.actionHook]}</span>
                </div>
                <span
                  className={`font-mono tabular-nums shrink-0 ${
                    c.status === 'TRIGGERED'
                      ? 'text-amber-700 font-semibold'
                      : c.status === 'EXECUTED'
                        ? 'text-emerald-700 font-semibold'
                        : c.status === 'CANCELLED'
                          ? 'text-red-600 line-through'
                          : 'text-yellow-700 font-medium'
                  }`}
                >
                  {formatUsd(c.bountyAmountUsd)}
                </span>
              </div>
            ))}
          </div>
        )}

        {triggeredCommitment && (
          <button
            type="button"
            disabled={busyCommitmentId === triggeredCommitment.id}
            onClick={(e) => {
              e.stopPropagation();
              onApprovePr(triggeredCommitment.id);
            }}
            className="mt-3 w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            {busyCommitmentId === triggeredCommitment.id
              ? 'Verifying Merge...'
              : 'Approve & Merge Fix PR'}
          </button>
        )}

        {repo.role === 'UPSTREAM' && hasPendingOutgoing && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTriggerRelease(repo.id);
            }}
            className="mt-3 w-full py-2 px-3 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-medium text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
            <span>Fire Critical Release</span>
          </button>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!w-2.5 !h-2.5 !bg-slate-400 !border-2 !border-white"
      />
    </div>
  );
}
