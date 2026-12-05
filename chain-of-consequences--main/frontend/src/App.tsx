import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Play, ShieldAlert, X } from 'lucide-react';
import { EcosystemGraphView } from './components/EcosystemGraphView';
import { InspectorView } from './components/InspectorView';
import { RuleBuilderView } from './components/RuleBuilderView';
import { SolidityContractsView } from './components/SolidityContractsView';
import {
  cancelCommitment,
  createCommitment,
  executeCommitmentPr,
  fetchProtocolState,
  linkRepositories,
  registerRepository,
  resetProtocolDemo,
  runProtocolPhase,
  simulateWebhook,
} from './lib/api';
import type {
  ActionHookType,
  ProtocolStateSnapshot,
  TriggerEventName,
  WebhookEventType,
} from './types/protocol';

type WorkspaceView = 'graph' | 'builder' | 'inspector' | 'contracts';

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('graph');
  const [snapshot, setSnapshot] = useState<ProtocolStateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyCommitmentId, setBusyCommitmentId] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ kind: 'error' | 'info'; message: string } | null>(null);

  const loadState = useCallback(async () => {
    try {
      const data = await fetchProtocolState();
      setSnapshot(data);
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to connect to the TrustChain server.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleRunPhase = async (phase: number) => {
    setBusy(true);
    setBanner(null);
    try {
      const next = await runProtocolPhase(phase);
      setSnapshot(next);
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Could not advance walkthrough step.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async (phase: 0 | 1 = 1) => {
    setBusy(true);
    setBanner(null);
    try {
      const next = await resetProtocolDemo(phase);
      setSnapshot(next);
      setBanner({
        kind: 'info',
        message: 'Workspace reset to initial funded commitments ($1,500.00 and $600.00 in escrow).',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to reset demo state.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateRelease = async (repoId: string, releaseTag = 'v2.0.0-security') => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await simulateWebhook({
        eventType: 'release',
        repoId,
        releaseTag,
      });
      setSnapshot(res.snapshot);
      setBanner({
        kind: 'info',
        message: `Critical release ${releaseTag} verified — matching downstream bounties are now open.`,
      });
    } catch (err) {
      const e = err as Error & { snapshot?: ProtocolStateSnapshot };
      if (e.snapshot) setSnapshot(e.snapshot);
      setBanner({ kind: 'error', message: e.message });
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchWebhook = async (input: {
    eventType: WebhookEventType;
    repoId: string;
    releaseTag?: string;
    prNumber?: number;
    tamperSignature?: boolean;
  }) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await simulateWebhook(input);
      setSnapshot(res.snapshot);
      setBanner({ kind: 'info', message: res.log.summary });
    } catch (err) {
      const e = err as Error & { snapshot?: ProtocolStateSnapshot };
      if (e.snapshot) setSnapshot(e.snapshot);
      setBanner({ kind: 'error', message: e.message });
    } finally {
      setBusy(false);
    }
  };

  const handleApprovePr = async (commitmentId: number) => {
    setBusy(true);
    setBusyCommitmentId(commitmentId);
    setBanner(null);
    try {
      const res = await executeCommitmentPr(commitmentId, { prNumber: 142 });
      setSnapshot(res.snapshot);
      setBanner({
        kind: 'info',
        message: `Pull request approved for Rule #${commitmentId}. Escrow released and downstream chain updated.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof Error ? err.message : 'PR approval verification failed.',
      });
    } finally {
      setBusy(false);
      setBusyCommitmentId(null);
    }
  };

  const handleCreateCommitment = async (input: {
    sourceRepoId: string;
    targetRepoId: string;
    triggerEventName: TriggerEventName;
    actionHook: ActionHookType;
    bountyAmountUsd: string;
    parentCommitmentId?: number;
    authorizedMaintainer?: string;
    signalMessage?: string;
  }) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await createCommitment(input);
      setSnapshot(res.snapshot);
      setBanner({
        kind: 'info',
        message: 'New rule created and funds safely locked in EscrowVault.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to create rule.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelCommitment = async (commitmentId: number) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await cancelCommitment(commitmentId);
      setSnapshot(res.snapshot);
      setBanner({
        kind: 'info',
        message: `Rule #${commitmentId} cancelled and locked USD refunded.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to cancel rule.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterRepository = async (input: {
    canonicalId: string;
    displayName: string;
    role: 'UPSTREAM' | 'DOWNSTREAM';
    upstreamRepoId?: string;
  }) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await registerRepository(input);
      setSnapshot(res.snapshot);
      setBanner({
        kind: 'info',
        message: `Added ${input.displayName} to the dependency graph.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to add repository.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLinkRepositories = async (input: { sourceRepoId: string; targetRepoId: string }) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await linkRepositories(input);
      setSnapshot(res.snapshot);
      setBanner({ kind: 'info', message: 'Connected dependency link on the graph.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to link repositories.',
      });
    } finally {
      setBusy(false);
    }
  };

  const hasPendingRoot = snapshot?.commitments.some((c) => c.status === 'PENDING' && c.parentCommitmentId === 0);
  const primaryUpstreamId = snapshot?.repositories[0]?.id ?? 'repo-lib-a';

  return (
    <div className="h-screen flex flex-col bg-white text-slate-900 overflow-hidden">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 px-6 border-b border-slate-200 bg-white flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveView('graph');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          TrustChain
        </a>

        <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
          {(
            [
              { id: 'graph', label: 'Ecosystem' },
              { id: 'builder', label: 'Rule Builder' },
              { id: 'inspector', label: 'Activity' },
              { id: 'contracts', label: 'Contracts' },
            ] as const
          ).map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-emerald-600 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            disabled={busy || !snapshot}
            onClick={() =>
              hasPendingRoot
                ? void handleSimulateRelease(primaryUpstreamId, 'v2.0.0-security')
                : void handleRunPhase(5)
            }
            className={`py-2 px-4 rounded-lg disabled:opacity-50 text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              hasPendingRoot
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            {hasPendingRoot ? (
              <>
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>Simulate Release</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 shrink-0" />
                <span>Replay Cascade</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Non-blocking Action/Error Notification */}
      {banner && (
        <div
          className={`px-6 py-2.5 border-b text-xs flex items-center justify-between gap-4 shrink-0 ${
            banner.kind === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.kind === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            )}
            <span>{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="p-0.5 hover:opacity-75 cursor-pointer shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Viewport */}
      {loading || !snapshot ? (
        <div className="flex-1 flex items-center justify-center p-6 bg-white">
          <div className="w-full max-w-md space-y-3">
            <div className="h-4 w-48 bg-slate-200 rounded animate-pulse" />
            <div className="h-24 w-full bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
          </div>
        </div>
      ) : (
        <main className="flex-1 min-h-0 flex flex-col">
          {activeView === 'graph' && (
            <EcosystemGraphView
              snapshot={snapshot}
              busy={busy}
              busyCommitmentId={busyCommitmentId}
              onRunPhase={handleRunPhase}
              onResetDemo={handleResetDemo}
              onSimulateRelease={handleSimulateRelease}
              onApprovePr={handleApprovePr}
              onCancelCommitment={handleCancelCommitment}
              onOpenRuleBuilder={() => setActiveView('builder')}
              onOpenActivity={() => setActiveView('inspector')}
              onRegisterRepository={handleRegisterRepository}
            />
          )}

          {activeView === 'builder' && (
            <RuleBuilderView
              snapshot={snapshot}
              busy={busy}
              onCreateCommitment={handleCreateCommitment}
              onLinkRepositories={handleLinkRepositories}
              onApprovePr={handleApprovePr}
              onCancelCommitment={handleCancelCommitment}
            />
          )}

          {activeView === 'inspector' && (
            <InspectorView
              snapshot={snapshot}
              busy={busy}
              onDispatchWebhook={handleDispatchWebhook}
            />
          )}

          {activeView === 'contracts' && <SolidityContractsView />}
        </main>
      )}
    </div>
  );
}
