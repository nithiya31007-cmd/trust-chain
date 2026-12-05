import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ProtocolEngine } from './protocolEngine.ts';
import type { ActionHookType, TriggerEventName, WebhookEventType } from './types.ts';

interface RawBodyRequest extends Request {
  rawBody?: string;
}

const VALID_TRIGGER_EVENTS = new Set<TriggerEventName>([
  'CRITICAL_RELEASE',
  'SECURITY_ADVISORY',
  'COMMITMENT_SETTLED',
]);

const VALID_ACTION_HOOKS = new Set<ActionHookType>([
  'RELEASE_BOUNTY',
  'PAUSE_STREAM',
  'EMIT_SIGNAL',
]);

const VALID_WEBHOOK_EVENTS = new Set<WebhookEventType>([
  'release',
  'security_advisory',
  'pull_request',
]);

export function createProtocolApp() {
  const app = express();
  const engine = new ProtocolEngine();

  const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.header('Origin');
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-GitHub-Event, X-Hub-Signature-256, X-GitHub-Delivery'
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(
    express.json({
      limit: '256kb',
      verify: (req: RawBodyRequest, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'trustchain-backend' });
  });

  app.get('/api/protocol/state', (_req: Request, res: Response) => {
    res.json(engine.getSnapshot());
  });

  app.post('/api/protocol/repositories', (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const canonicalId = typeof body.canonicalId === 'string' ? body.canonicalId : '';
      const displayName = typeof body.displayName === 'string' ? body.displayName : '';
      const role = body.role === 'UPSTREAM' ? 'UPSTREAM' : 'DOWNSTREAM';
      const description = typeof body.description === 'string' ? body.description : undefined;
      const authorizedMaintainer =
        typeof body.authorizedMaintainer === 'string' ? body.authorizedMaintainer : undefined;
      const upstreamRepoId =
        typeof body.upstreamRepoId === 'string' && body.upstreamRepoId.trim()
          ? body.upstreamRepoId.trim()
          : undefined;

      const repo = engine.registerRepository({
        canonicalId,
        displayName,
        role,
        description,
        authorizedMaintainer,
        upstreamRepoId,
      });

      res.status(201).json({ repository: repo, snapshot: engine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid repository payload' });
    }
  });

  app.post('/api/protocol/edges', (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const sourceRepoId = typeof body.sourceRepoId === 'string' ? body.sourceRepoId : '';
      const targetRepoId = typeof body.targetRepoId === 'string' ? body.targetRepoId : '';
      const edge = engine.linkRepositories(sourceRepoId, targetRepoId);
      res.status(201).json({ edge, snapshot: engine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to link repositories' });
    }
  });

  app.post('/api/protocol/commitments', (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const sourceRepoId = typeof body.sourceRepoId === 'string' ? body.sourceRepoId : '';
      const targetRepoId = typeof body.targetRepoId === 'string' ? body.targetRepoId : '';
      const triggerEventName = body.triggerEventName as TriggerEventName;
      const actionHook = body.actionHook as ActionHookType;
      const bountyAmountUsd =
        typeof body.bountyAmountUsd === 'string' || typeof body.bountyAmountUsd === 'number'
          ? String(body.bountyAmountUsd)
          : '0';
      const parentCommitmentId =
        typeof body.parentCommitmentId === 'number'
          ? body.parentCommitmentId
          : Number(body.parentCommitmentId ?? 0);
      const authorizedMaintainer =
        typeof body.authorizedMaintainer === 'string' ? body.authorizedMaintainer : undefined;
      const signalMessage =
        typeof body.signalMessage === 'string' ? body.signalMessage : undefined;

      if (!VALID_TRIGGER_EVENTS.has(triggerEventName)) {
        res.status(400).json({ error: 'Unsupported trigger event type.' });
        return;
      }
      if (!VALID_ACTION_HOOKS.has(actionHook)) {
        res.status(400).json({ error: 'Unsupported action hook primitive.' });
        return;
      }

      const commitment = engine.createCommitment({
        sourceRepoId,
        targetRepoId,
        triggerEventName,
        actionHook,
        bountyAmountUsd,
        parentCommitmentId: Number.isFinite(parentCommitmentId) ? parentCommitmentId : 0,
        authorizedMaintainer,
        signalMessage,
      });

      res.status(201).json({ commitment, snapshot: engine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create commitment' });
    }
  });

  app.post('/api/protocol/commitments/:id/cancel', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid commitment ID.' });
        return;
      }
      const commitment = engine.cancelCommitment(id);
      res.json({ commitment, snapshot: engine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to cancel commitment' });
    }
  });

  app.post('/api/protocol/commitments/:id/execute-pr', async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid commitment ID.' });
        return;
      }
      const body = req.body as Record<string, unknown>;
      const prNumber = typeof body.prNumber === 'number' ? body.prNumber : Number(body.prNumber ?? 142);
      const contributorAddress =
        typeof body.contributorAddress === 'string' ? body.contributorAddress : undefined;

      const result = await engine.verifyAndExecute({
        commitmentId: id,
        prNumber: Number.isInteger(prNumber) && prNumber > 0 ? prNumber : 142,
        contributorAddress,
      });

      res.json({ ...result, snapshot: engine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to execute migration PR' });
    }
  });

  app.post('/api/webhooks/github', async (req: RawBodyRequest, res: Response) => {
    try {
      const eventHeader = req.header('X-GitHub-Event');
      const signatureHeader = req.header('X-Hub-Signature-256') ?? '';
      const deliveryId = req.header('X-GitHub-Delivery') ?? undefined;

      if (!eventHeader || !VALID_WEBHOOK_EVENTS.has(eventHeader as WebhookEventType)) {
        res.status(400).json({
          error: 'X-GitHub-Event header must be release, security_advisory, or pull_request.',
        });
        return;
      }

      const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
      const result = await engine.ingestWebhook({
        eventType: eventHeader as WebhookEventType,
        rawBody,
        signatureHeader,
        deliveryId,
      });

      res.status(result.status).json({
        ok: result.ok,
        log: result.log,
        error: result.error,
        snapshot: engine.getSnapshot(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook adapter error' });
    }
  });

  app.post('/api/simulator/webhook', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const eventType = body.eventType as WebhookEventType;
      const repoId = typeof body.repoId === 'string' ? body.repoId : '';
      const releaseTag = typeof body.releaseTag === 'string' ? body.releaseTag : undefined;
      const prNumber = typeof body.prNumber === 'number' ? body.prNumber : undefined;
      const contributorAddress =
        typeof body.contributorAddress === 'string' ? body.contributorAddress : undefined;
      const tamperSignature = Boolean(body.tamperSignature);

      if (!VALID_WEBHOOK_EVENTS.has(eventType)) {
        res.status(400).json({ error: 'Unsupported simulated webhook event type.' });
        return;
      }

      const result = await engine.simulateSignedWebhook({
        eventType,
        repoId,
        releaseTag,
        prNumber,
        contributorAddress,
        tamperSignature,
      });

      res.status(result.status).json({
        ok: result.ok,
        log: result.log,
        error: result.error,
        snapshot: engine.getSnapshot(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Simulation failed' });
    }
  });

  app.post('/api/simulator/phase/:phase', async (req: Request, res: Response) => {
    try {
      const phase = Number(req.params.phase);
      if (!Number.isInteger(phase) || phase < 0 || phase > 5) {
        res.status(400).json({ error: 'Phase must be an integer between 0 and 5.' });
        return;
      }
      const snapshot = await engine.runPhase(phase);
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Phase transition failed' });
    }
  });

  app.post('/api/simulator/reset', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const phase = body.phase === 0 ? 0 : 1;
    res.json(engine.reset(phase));
  });

  return app;
}

const isMainModule =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const app = createProtocolApp();
  const port = Number(process.env.PORT ?? 4000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Chain of Consequences backend API listening on http://0.0.0.0:${port}`);
  });
}
