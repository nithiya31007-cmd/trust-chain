import { useState } from 'react';
import {
  CheckCircle2,
  Send,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { ProtocolStateSnapshot, WebhookEventType } from '../types/protocol';

interface InspectorViewProps {
  snapshot: ProtocolStateSnapshot;
  busy: boolean;
  onDispatchWebhook: (input: {
    eventType: WebhookEventType;
    repoId: string;
    releaseTag?: string;
    prNumber?: number;
    tamperSignature?: boolean;
  }) => Promise<void>;
}

type InspectorTab = 'webhooks' | 'eip712' | 'events';

export function InspectorView({ snapshot, busy, onDispatchWebhook }: InspectorViewProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('webhooks');
  const [eventType, setEventType] = useState<WebhookEventType>('release');
  const [repoId, setRepoId] = useState<string>(snapshot.repositories[0]?.id ?? 'repo-lib-a');
  const [releaseTag, setReleaseTag] = useState('v2.0.0-security');
  const [prNumber, setPrNumber] = useState('142');
  const [tamperSignature, setTamperSignature] = useState(false);

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    await onDispatchWebhook({
      eventType,
      repoId,
      releaseTag: eventType !== 'pull_request' ? releaseTag : undefined,
      prNumber: eventType === 'pull_request' ? Number(prNumber) || 142 : undefined,
      tamperSignature,
    });
  };

  return (
    <div className="flex-1 overflow-y-auto bg-white p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Sub-navigation Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Activity, Webhooks & Signature Proofs
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Send test repository events, inspect HMAC signature checks, and verify EIP-712 cryptographic proofs.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('webhooks')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'webhooks'
                  ? 'bg-white border-emerald-300 text-emerald-700 shadow-xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Webhook Deliveries ({snapshot.webhookLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('eip712')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'eip712'
                  ? 'bg-white border-emerald-300 text-emerald-700 shadow-xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Signature Proofs ({snapshot.attestations.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('events')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'events'
                  ? 'bg-white border-emerald-300 text-emerald-700 shadow-xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              On-Chain Events ({snapshot.eventLogs.length})
            </button>
          </div>
        </div>

        {/* Tab 1: Live Webhook Tester & Delivery Log */}
        {activeTab === 'webhooks' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={(e) => void handleDispatch(e)}
              className="lg:col-span-4 rounded-xl bg-white border border-slate-200 shadow-xs p-5 space-y-4 text-xs"
            >
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Send Test GitHub Event
                </h3>
                <p className="mt-1 text-slate-600">
                  Simulates an authenticated GitHub webhook sent to the TrustChain event adapter.
                </p>
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">Event Type</label>
                <select
                  value={eventType}
                  onChange={(e) => {
                    const next = e.target.value as WebhookEventType;
                    setEventType(next);
                    if (next === 'pull_request' && snapshot.repositories[1]) {
                      setRepoId(snapshot.repositories[1].id);
                    } else if (next !== 'pull_request' && snapshot.repositories[0]) {
                      setRepoId(snapshot.repositories[0].id);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                >
                  <option value="release">New Release Published</option>
                  <option value="security_advisory">Security Advisory Published</option>
                  <option value="pull_request">Migration Pull Request Merged</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">Project</label>
                <select
                  value={repoId}
                  onChange={(e) => setRepoId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-emerald-500"
                >
                  {snapshot.repositories.map((repo) => (
                    <option key={repo.id} value={repo.id}>
                      {repo.displayName} ({repo.canonicalId})
                    </option>
                  ))}
                </select>
              </div>

              {eventType === 'pull_request' ? (
                <div>
                  <label className="block text-slate-700 font-medium mb-1">Pull Request Number</label>
                  <input
                    type="number"
                    min="1"
                    value={prNumber}
                    onChange={(e) => setPrNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {eventType === 'security_advisory' ? 'Advisory ID' : 'Release Version Tag'}
                  </label>
                  <input
                    type="text"
                    value={releaseTag}
                    onChange={(e) => setReleaseTag(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              <label
                className={`flex items-start gap-2.5 p-3 rounded-lg border transition-colors cursor-pointer ${
                  tamperSignature
                    ? 'bg-red-50 border-red-300'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <input
                  type="checkbox"
                  checked={tamperSignature}
                  onChange={(e) => setTamperSignature(e.target.checked)}
                  className="mt-0.5 accent-red-600"
                />
                <span>
                  <span className="block font-medium text-slate-900">
                    Simulate Tampered Signature
                  </span>
                  <span className="block text-slate-600 mt-0.5">
                    Tests whether TrustChain rejects forged webhooks (HTTP 401).
                  </span>
                </span>
              </label>

              <button
                type="submit"
                disabled={busy}
                className={`w-full py-2.5 px-4 rounded-lg disabled:opacity-50 font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  tamperSignature
                    ? 'bg-red-600 hover:bg-red-500 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>{tamperSignature ? 'Send Forged Event' : 'Send Event'}</span>
              </button>
            </form>

            <div className="lg:col-span-8 rounded-xl bg-white border border-slate-200 shadow-xs divide-y divide-slate-200 overflow-hidden">
              {snapshot.webhookLogs.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  No repository events sent yet. Use the form on the left or run the guided demo from the Ecosystem tab.
                </div>
              ) : (
                snapshot.webhookLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`p-5 space-y-3 text-xs ${
                      log.hmacVerified ? 'bg-emerald-50/40' : 'bg-red-50/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-mono">
                        {log.hmacVerified ? (
                          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                        )}
                        <span className="font-semibold text-slate-900">{log.eventType}</span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="text-slate-700">{log.targetRepoCanonical}</span>
                      </div>

                      <div className="flex items-center gap-2 font-mono tabular-nums font-medium">
                        <span className={log.hmacVerified ? 'text-emerald-700' : 'text-red-700'}>
                          HTTP {log.httpStatus} ·{' '}
                          {log.hmacVerified ? 'HMAC Verified' : 'Signature Rejected'}
                        </span>
                      </div>
                    </div>

                    <p className="text-slate-700">{log.summary}</p>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 font-mono text-[11px] overflow-x-auto">
                      <div className="text-slate-600">
                        X-Hub-Signature-256:{' '}
                        <span className={log.hmacVerified ? 'text-emerald-700' : 'text-red-700'}>
                          {log.signatureHeader}
                        </span>
                      </div>
                      <pre className="text-slate-800 whitespace-pre-wrap break-all">
                        {JSON.stringify(log.payload, null, 2)}
                      </pre>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 2: EIP-712 Cryptographic Attestations */}
        {activeTab === 'eip712' && (
          <div className="space-y-4">
            {snapshot.attestations.length === 0 ? (
              <div className="rounded-xl bg-white border border-slate-200 shadow-xs p-10 text-center text-xs text-slate-500">
                No signature proofs generated yet. Trigger a release or merge a fix PR to view real EIP-712 signatures.
              </div>
            ) : (
              snapshot.attestations.map((att) => (
                <div
                  key={att.id}
                  className={`rounded-xl bg-white border shadow-xs p-5 space-y-4 text-xs ${
                    att.signatureValid ? 'border-emerald-300' : 'border-red-300'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {att.signatureValid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <h3 className="text-sm font-semibold text-slate-900">
                        {att.kind === 'ReleaseAttestation'
                          ? 'Release Event Signature'
                          : 'PR Merge Approval Signature'}
                      </h3>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="font-mono text-slate-600">Rule #{att.commitmentId}</span>
                    </div>

                    <span
                      className={`font-mono font-medium ${
                        att.signatureValid ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {att.signatureValid ? 'ECDSA.recover Verified' : 'ECDSA.recover Failed'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 font-mono text-[11px]">
                      <div className="text-slate-600 font-sans text-xs font-medium">
                        Signed EIP-712 Payload
                      </div>
                      <pre className="text-slate-800 whitespace-pre-wrap break-all">
                        {JSON.stringify({ domain: att.domain, message: att.message }, null, 2)}
                      </pre>
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 font-mono text-[11px] break-all">
                      <div className="text-slate-600 font-sans text-xs font-medium">
                        Verification Proof
                      </div>
                      <div>
                        <span className="text-slate-500">structHash: </span>
                        <span className="text-slate-900">{att.structHash}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">digest: </span>
                        <span className="text-yellow-700">{att.digest}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">signature (65 bytes): </span>
                        <span className="text-amber-700">{att.signature}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">expectedSigner: </span>
                        <span className="text-slate-900">{att.expectedSigner}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">recoveredSigner: </span>
                        <span className="text-emerald-700 font-semibold">{att.recoveredSigner}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: On-Chain Event Stream */}
        {activeTab === 'events' && (
          <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 bg-slate-50">
                    <th className="py-2.5 px-4 font-medium">Block</th>
                    <th className="py-2.5 px-4 font-medium">Contract</th>
                    <th className="py-2.5 px-4 font-medium">Event</th>
                    <th className="py-2.5 px-4 font-medium">Details</th>
                    <th className="py-2.5 px-4 font-medium text-right">Tx Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {snapshot.eventLogs.map((evt) => {
                    const eventColor =
                      evt.eventName === 'ConsequenceExecuted' ||
                      evt.eventName === 'RelayerCascadeTriggered' ||
                      evt.eventName === 'RepositoryRegistered'
                        ? 'text-emerald-700'
                        : evt.eventName === 'BountyActivated'
                          ? 'text-amber-700'
                          : evt.eventName === 'StreamPaused' ||
                              evt.eventName === 'CommitmentCancelled'
                            ? 'text-red-700'
                            : 'text-yellow-700';

                    return (
                      <tr key={evt.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                          #{evt.blockNumber}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700">{evt.contractName}</td>
                        <td className={`py-3 px-4 font-mono font-medium ${eventColor}`}>
                          {evt.eventName}
                        </td>
                        <td className="py-3 px-4 text-slate-800">{evt.details}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-500">
                          {evt.txHash.slice(0, 10)}...{evt.txHash.slice(-6)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
