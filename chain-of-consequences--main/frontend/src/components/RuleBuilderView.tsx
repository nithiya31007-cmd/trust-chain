import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  GitPullRequest,
  Link2,
  Plus,
  Search,
  XCircle,
} from 'lucide-react';
import { formatUsd } from '../lib/format';
import type {
  ActionHookType,
  CommitmentStatus,
  ProtocolStateSnapshot,
  TriggerEventName,
} from '../types/protocol';

interface RuleBuilderViewProps {
  snapshot: ProtocolStateSnapshot;
  busy: boolean;
  onCreateCommitment: (input: {
    sourceRepoId: string;
    targetRepoId: string;
    triggerEventName: TriggerEventName;
    actionHook: ActionHookType;
    bountyAmountUsd: string;
    parentCommitmentId?: number;
    authorizedMaintainer?: string;
    signalMessage?: string;
  }) => Promise<void>;
  onLinkRepositories: (input: { sourceRepoId: string; targetRepoId: string }) => Promise<void>;
  onApprovePr: (commitmentId: number) => Promise<void>;
  onCancelCommitment: (commitmentId: number) => Promise<void>;
}

const STATUS_FILTERS: Array<'ALL' | CommitmentStatus> = [
  'ALL',
  'PENDING',
  'TRIGGERED',
  'EXECUTED',
  'CANCELLED',
];

const STATUS_LABELS: Record<'ALL' | CommitmentStatus, string> = {
  ALL: 'All Rules',
  PENDING: 'Waiting',
  TRIGGERED: 'Bounty Open',
  EXECUTED: 'Settled',
  CANCELLED: 'Cancelled',
};

const TRIGGER_LABELS: Record<TriggerEventName, string> = {
  CRITICAL_RELEASE: 'Critical Release',
  SECURITY_ADVISORY: 'Security Advisory',
  COMMITMENT_SETTLED: 'Upstream Rule Settled',
};

const ACTION_LABELS: Record<ActionHookType, string> = {
  RELEASE_BOUNTY: 'Pay Migration Bounty',
  PAUSE_STREAM: 'Pause Grant Stream',
  EMIT_SIGNAL: 'Emit Downstream Alert',
};

export function RuleBuilderView({
  snapshot,
  busy,
  onCreateCommitment,
  onLinkRepositories,
  onApprovePr,
  onCancelCommitment,
}: RuleBuilderViewProps) {
  const defaultSource = snapshot.repositories[0]?.id ?? '';
  const defaultTarget = snapshot.repositories[1]?.id ?? snapshot.repositories[0]?.id ?? '';

  const [sourceRepoId, setSourceRepoId] = useState(defaultSource);
  const [targetRepoId, setTargetRepoId] = useState(defaultTarget);
  const [triggerEventName, setTriggerEventName] = useState<TriggerEventName>('CRITICAL_RELEASE');
  const [actionHook, setActionHook] = useState<ActionHookType>('RELEASE_BOUNTY');
  const [bountyAmountUsd, setBountyAmountUsd] = useState('500.00');
  const [parentCommitmentId, setParentCommitmentId] = useState<string>('0');
  const [authorizedMaintainer, setAuthorizedMaintainer] = useState('');
  const [signalMessage, setSignalMessage] = useState('');

  const [linkSourceId, setLinkSourceId] = useState(defaultSource);
  const [linkTargetId, setLinkTargetId] = useState(defaultTarget);

  const [statusFilter, setStatusFilter] = useState<'ALL' | CommitmentStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const sourceRepo = snapshot.repositories.find((r) => r.id === sourceRepoId);
  const targetRepo = snapshot.repositories.find((r) => r.id === targetRepoId);

  const filteredCommitments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.commitments.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (!q) return true;
      const src = snapshot.repositories.find((r) => r.id === c.sourceRepoId);
      const dst = snapshot.repositories.find((r) => r.id === c.targetRepoId);
      return (
        String(c.id).includes(q) ||
        TRIGGER_LABELS[c.triggerEventName].toLowerCase().includes(q) ||
        ACTION_LABELS[c.actionHook].toLowerCase().includes(q) ||
        (src?.displayName.toLowerCase().includes(q) ?? false) ||
        (dst?.displayName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [snapshot.commitments, snapshot.repositories, statusFilter, searchQuery]);

  const handleSubmitCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreateCommitment({
      sourceRepoId,
      targetRepoId,
      triggerEventName,
      actionHook,
      bountyAmountUsd: actionHook === 'RELEASE_BOUNTY' ? bountyAmountUsd : bountyAmountUsd || '0',
      parentCommitmentId: Number(parentCommitmentId) || 0,
      authorizedMaintainer: authorizedMaintainer.trim() || undefined,
      signalMessage: signalMessage.trim() || undefined,
    });
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onLinkRepositories({
      sourceRepoId: linkSourceId,
      targetRepoId: linkTargetId,
    });
  };

  return (
    <div className="flex-1 overflow-y-auto bg-white p-6">
      <div className="max-w-7xl mx-auto grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: 1-2-3 Guided Rule Builder + Linker */}
        <div className="xl:col-span-5 space-y-6">
          <section className="rounded-xl bg-white border border-slate-200 shadow-xs p-5">
            <h2 className="text-base font-semibold text-slate-900">Create Automated Rule</h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Define when an upstream change triggers a downstream bounty, stream pause, or ecosystem alert.
            </p>

            <form onSubmit={(e) => void handleSubmitCommitment(e)} className="mt-5 space-y-5 text-xs">
              {/* Step 1: Trigger */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-amber-700">
                  1. Choose What Triggers This Rule
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-700 font-medium mb-1">
                      Upstream Project
                    </label>
                    <select
                      value={sourceRepoId}
                      onChange={(e) => setSourceRepoId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                    >
                      {snapshot.repositories.map((repo) => (
                        <option key={repo.id} value={repo.id}>
                          {repo.displayName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-medium mb-1">
                      Event Type
                    </label>
                    <select
                      value={triggerEventName}
                      onChange={(e) => setTriggerEventName(e.target.value as TriggerEventName)}
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="CRITICAL_RELEASE">Critical Release (Security Patch)</option>
                      <option value="SECURITY_ADVISORY">Security Advisory (CVE)</option>
                      <option value="COMMITMENT_SETTLED">Upstream Rule Settled (Chained)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    Chain After Existing Rule (Optional)
                  </label>
                  <select
                    value={parentCommitmentId}
                    onChange={(e) => {
                      setParentCommitmentId(e.target.value);
                      if (e.target.value !== '0') {
                        setTriggerEventName('COMMITMENT_SETTLED');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="0">Standalone (triggered directly by GitHub release)</option>
                    {snapshot.commitments.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        Chain after Rule #{c.id} ({TRIGGER_LABELS[c.triggerEventName]} · {STATUS_LABELS[c.status]})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Step 2: Action */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="text-xs font-semibold text-emerald-700">
                  2. Choose Target & Reward
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-700 font-medium mb-1">
                      Downstream Project
                    </label>
                    <select
                      value={targetRepoId}
                      onChange={(e) => setTargetRepoId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                    >
                      {snapshot.repositories.map((repo) => (
                        <option key={repo.id} value={repo.id}>
                          {repo.displayName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-medium mb-1">
                      Automated Action
                    </label>
                    <select
                      value={actionHook}
                      onChange={(e) => setActionHook(e.target.value as ActionHookType)}
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="RELEASE_BOUNTY">Pay Migration Bounty (USD)</option>
                      <option value="PAUSE_STREAM">Pause Recurring Grant Stream</option>
                      <option value="EMIT_SIGNAL">Emit Downstream Alert</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-700 font-medium mb-1">
                      Escrow Deposit (USD)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-mono">
                        $
                      </span>
                      <input
                        type="number"
                        step="10"
                        min="0"
                        max="1000000"
                        value={bountyAmountUsd}
                        onChange={(e) => setBountyAmountUsd(e.target.value)}
                        className="w-full pl-7 pr-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-medium mb-1">
                      Maintainer Wallet (Optional)
                    </label>
                    <input
                      type="text"
                      value={authorizedMaintainer}
                      onChange={(e) => setAuthorizedMaintainer(e.target.value)}
                      placeholder="Auto-assigned from project"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {actionHook === 'EMIT_SIGNAL' && (
                  <div>
                    <label className="block text-slate-700 font-medium mb-1">
                      Alert Note (Optional)
                    </label>
                    <input
                      type="text"
                      value={signalMessage}
                      onChange={(e) => setSignalMessage(e.target.value)}
                      placeholder="DOWNSTREAM_MIGRATION_ALERT"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}
              </div>

              {/* Step 3: Live Summary */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Plain-English Summary
                </span>
                When <span className="text-yellow-700 font-semibold">{sourceRepo?.displayName}</span> emits a{' '}
                <span className="text-amber-700 font-semibold">{TRIGGER_LABELS[triggerEventName]}</span>
                {Number(parentCommitmentId) > 0
                  ? ` (after Rule #${parentCommitmentId} finishes)`
                  : ''}
                , <span className="text-slate-900 font-semibold">{targetRepo?.displayName}</span> will{' '}
                <span className="text-emerald-700 font-semibold">
                  {ACTION_LABELS[actionHook].toLowerCase()}
                </span>
                {actionHook === 'RELEASE_BOUNTY'
                  ? ` of ${formatUsd(bountyAmountUsd || '0')} once a maintainer merges the fix PR.`
                  : '.'}
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Fund Escrow & Save Rule</span>
              </button>
            </form>
          </section>

          {/* Connect Dependencies */}
          <section className="rounded-xl bg-white border border-slate-200 shadow-xs p-5">
            <h2 className="text-sm font-semibold text-slate-900">Connect Projects on Graph</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Add a dependency arrow from an upstream library to a downstream app.
            </p>
            <form onSubmit={(e) => void handleLinkSubmit(e)} className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <select
                value={linkSourceId}
                onChange={(e) => setLinkSourceId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
              >
                {snapshot.repositories.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    From: {repo.displayName}
                  </option>
                ))}
              </select>
              <select
                value={linkTargetId}
                onChange={(e) => setLinkTargetId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
              >
                {snapshot.repositories.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    To: {repo.displayName}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy}
                className="py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-medium flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span>Connect</span>
              </button>
            </form>
          </section>
        </div>

        {/* Right Column: Active Rules Table */}
        <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Active Rules & Escrow Ledger</h2>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                Locked:{' '}
                <span className="font-mono font-medium text-yellow-700">
                  {formatUsd(snapshot.totalEscrowLockedUsd)}
                </span>{' '}
                · Paid Out:{' '}
                <span className="font-mono font-medium text-emerald-700">
                  {formatUsd(snapshot.totalEscrowReleasedUsd)}
                </span>
              </p>
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by project or rule..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5 overflow-x-auto">
            {STATUS_FILTERS.map((status) => {
              const active = statusFilter === status;
              const activeStyles =
                status === 'TRIGGERED'
                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                  : status === 'EXECUTED'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : status === 'CANCELLED'
                      ? 'bg-red-100 text-red-800 border border-red-300'
                      : status === 'PENDING'
                        ? 'bg-yellow-100 text-yellow-800 border border-yellow-300'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-300';

              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? activeStyles : 'border border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {STATUS_LABELS[status]}
                </button>
              );
            })}
          </div>

          {filteredCommitments.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-700 font-medium">No rules match your current filter.</p>
              <p className="mt-1 text-xs text-slate-500">
                Create a new rule on the left or switch tabs above.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 bg-slate-50">
                    <th className="py-2.5 px-4 font-medium">Rule</th>
                    <th className="py-2.5 px-4 font-medium">Projects</th>
                    <th className="py-2.5 px-4 font-medium">Trigger & Action</th>
                    <th className="py-2.5 px-4 font-medium text-right">Escrow</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredCommitments.map((c) => {
                    const src = snapshot.repositories.find((r) => r.id === c.sourceRepoId);
                    const dst = snapshot.repositories.find((r) => r.id === c.targetRepoId);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-800">
                          #{c.id}
                          {c.parentCommitmentId > 0 && (
                            <span className="block text-[11px] font-sans text-slate-500">
                              after #{c.parentCommitmentId}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-900 font-medium">
                            {src?.displayName} → {dst?.displayName}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-800">{TRIGGER_LABELS[c.triggerEventName]}</div>
                          <div className="text-[11px] text-slate-500">
                            {ACTION_LABELS[c.actionHook]}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 font-medium">
                          {formatUsd(c.bountyAmountUsd)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              c.status === 'TRIGGERED'
                                ? 'text-amber-700'
                                : c.status === 'EXECUTED'
                                  ? 'text-emerald-700'
                                  : c.status === 'CANCELLED'
                                    ? 'text-red-700'
                                    : 'text-yellow-700'
                            }`}
                          >
                            {c.status === 'PENDING' && <Clock className="w-3.5 h-3.5 shrink-0" />}
                            {c.status === 'TRIGGERED' && (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            {c.status === 'EXECUTED' && (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            )}
                            {c.status === 'CANCELLED' && (
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{STATUS_LABELS[c.status]}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {c.status === 'TRIGGERED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onApprovePr(c.id)}
                              className="py-1.5 px-2.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <GitPullRequest className="w-3 h-3 shrink-0" />
                              <span>Merge PR</span>
                            </button>
                          )}
                          {c.status === 'PENDING' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onCancelCommitment(c.id)}
                              className="py-1.5 px-2.5 rounded bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-medium whitespace-nowrap cursor-pointer"
                            >
                              Refund
                            </button>
                          )}
                          {c.status === 'EXECUTED' && (
                            <span className="font-mono text-[11px] font-medium text-emerald-700">
                              {c.prNumber ? `PR #${c.prNumber}` : 'Relayed'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
