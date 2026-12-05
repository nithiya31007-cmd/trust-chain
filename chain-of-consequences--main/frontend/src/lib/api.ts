import type {
  ActionHookType,
  ProtocolStateSnapshot,
  TriggerEventName,
  WebhookEventType,
  WebhookLog,
} from '../types/protocol';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = (await res.json()) as T & { error?: string; snapshot?: ProtocolStateSnapshot };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed with status ${res.status}`) as Error & {
      snapshot?: ProtocolStateSnapshot;
      status?: number;
    };
    err.snapshot = data.snapshot;
    err.status = res.status;
    throw err;
  }
  return data;
}

export function fetchProtocolState(): Promise<ProtocolStateSnapshot> {
  return requestJson<ProtocolStateSnapshot>('/api/protocol/state');
}

export function runProtocolPhase(phase: number): Promise<ProtocolStateSnapshot> {
  return requestJson<ProtocolStateSnapshot>(`/api/simulator/phase/${phase}`, {
    method: 'POST',
  });
}

export function resetProtocolDemo(phase: 0 | 1 = 1): Promise<ProtocolStateSnapshot> {
  return requestJson<ProtocolStateSnapshot>('/api/simulator/reset', {
    method: 'POST',
    body: JSON.stringify({ phase }),
  });
}

export function simulateWebhook(input: {
  eventType: WebhookEventType;
  repoId: string;
  releaseTag?: string;
  prNumber?: number;
  contributorAddress?: string;
  tamperSignature?: boolean;
}): Promise<{ ok: boolean; status: number; log: WebhookLog; snapshot: ProtocolStateSnapshot }> {
  return requestJson('/api/simulator/webhook', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function registerRepository(input: {
  canonicalId: string;
  displayName: string;
  role: 'UPSTREAM' | 'DOWNSTREAM';
  description?: string;
  authorizedMaintainer?: string;
  upstreamRepoId?: string;
}): Promise<{ snapshot: ProtocolStateSnapshot }> {
  return requestJson('/api/protocol/repositories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function linkRepositories(input: {
  sourceRepoId: string;
  targetRepoId: string;
}): Promise<{ snapshot: ProtocolStateSnapshot }> {
  return requestJson('/api/protocol/edges', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createCommitment(input: {
  sourceRepoId: string;
  targetRepoId: string;
  triggerEventName: TriggerEventName;
  actionHook: ActionHookType;
  bountyAmountUsd: string;
  parentCommitmentId?: number;
  authorizedMaintainer?: string;
  signalMessage?: string;
}): Promise<{ snapshot: ProtocolStateSnapshot }> {
  return requestJson('/api/protocol/commitments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function cancelCommitment(id: number): Promise<{ snapshot: ProtocolStateSnapshot }> {
  return requestJson(`/api/protocol/commitments/${id}/cancel`, {
    method: 'POST',
  });
}

export function executeCommitmentPr(
  id: number,
  input?: { prNumber?: number; contributorAddress?: string }
): Promise<{ snapshot: ProtocolStateSnapshot }> {
  return requestJson(`/api/protocol/commitments/${id}/execute-pr`, {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
}
