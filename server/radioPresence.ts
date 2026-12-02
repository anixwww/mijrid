import crypto from 'crypto';
import type express from 'express';
import type { Request, Response } from 'express';
import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  authenticateGuestTokenFast,
  extractBearerToken,
  extractCookieGuestSessionToken,
} from './auth.ts';
import {
  createEndpointRateLimiter,
  ensureDatabase,
  verifySameOrigin,
} from './db.ts';

interface RadioWsClientMeta {
  clientId: string;
  uid?: string;
  listening: boolean;
  isAlive: boolean;
}

interface RadioHttpListenerEntry {
  uid?: string;
  expiresAtMs: number;
}

const CLIENT_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;
const HTTP_LISTENER_TTL_MS = 45_000;
const WS_HEARTBEAT_INTERVAL_MS = 30_000;

const radioWsClients = new Map<WebSocket, RadioWsClientMeta>();
const httpRadioListeners = new Map<string, RadioHttpListenerEntry>();
let lastBroadcastCount = 0;

function sanitizeClientId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return CLIENT_ID_PATTERN.test(trimmed) ? trimmed : null;
}

function pruneExpiredHttpListeners(nowMs = Date.now()): boolean {
  let removed = false;
  for (const [key, entry] of httpRadioListeners.entries()) {
    if (entry.expiresAtMs <= nowMs) {
      httpRadioListeners.delete(key);
      removed = true;
    }
  }
  return removed;
}

export function getActiveRadioListenersCount(): number {
  pruneExpiredHttpListeners();
  const uniqueKeys = new Set<string>();

  for (const [ws, meta] of radioWsClients.entries()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (!meta.listening) continue;
    uniqueKeys.add(meta.uid ? `u:${meta.uid}` : `c:${meta.clientId}`);
  }

  for (const [clientId, entry] of httpRadioListeners.entries()) {
    uniqueKeys.add(entry.uid ? `u:${entry.uid}` : `c:${clientId}`);
  }

  return uniqueKeys.size;
}

function broadcastRadioListenersCount(force = false): void {
  const count = getActiveRadioListenersCount();
  if (!force && count === lastBroadcastCount) return;
  lastBroadcastCount = count;

  const payload = JSON.stringify({
    type: 'radio:listeners',
    count,
  });

  for (const ws of radioWsClients.keys()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    try {
      ws.send(payload);
    } catch {
      // Ignore closed/broken sockets; cleaned up by close/heartbeat
    }
  }
}

export function resetRadioPresenceForTest(): void {
  for (const ws of radioWsClients.keys()) {
    try {
      ws.close();
    } catch {
      // Ignore close errors in test teardown
    }
  }
  radioWsClients.clear();
  httpRadioListeners.clear();
  lastBroadcastCount = 0;
}

export function registerRadioPresenceRoutes(app: express.Express): void {
  const radioPresenceLimiter = createEndpointRateLimiter(
    'radio-presence',
    120,
    60 * 1000,
    'Забагато оновлень статусу радіо. Спробуйте трохи пізніше.'
  );

  app.get('/api/radio/listeners', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ count: getActiveRadioListenersCount() });
  });

  app.post('/api/radio/listeners', radioPresenceLimiter, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'Запит із стороннього джерела заблоковано.' });
      return;
    }

    const body = (req.body || {}) as {
      listening?: unknown;
      clientId?: unknown;
    };
    const listening = body.listening === true;
    const clientId = sanitizeClientId(body.clientId);
    if (!clientId) {
      res.status(400).json({ error: 'Некоректний ідентифікатор клієнта.' });
      return;
    }

    let uid: string | undefined;
    const token = extractBearerToken(req) || extractCookieGuestSessionToken(req);
    if (token) {
      const db = ensureDatabase();
      const auth = await authenticateGuestTokenFast(token, db);
      if (auth.ok) {
        uid = auth.account.uid;
      } else if (auth.blocked) {
        httpRadioListeners.delete(clientId);
        broadcastRadioListenersCount();
        res.status(403).json({ error: auth.error });
        return;
      }
    }

    if (listening) {
      httpRadioListeners.set(clientId, {
        uid,
        expiresAtMs: Date.now() + HTTP_LISTENER_TTL_MS,
      });
    } else {
      httpRadioListeners.delete(clientId);
    }

    broadcastRadioListenersCount();
    res.json({ ok: true, count: getActiveRadioListenersCount() });
  });
}

export function attachRadioWebSocket(httpServer: http.Server): void {
  const radioWss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname !== '/ws/radio') {
        return;
      }
      radioWss.handleUpgrade(request, socket, head, (ws) => {
        radioWss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  radioWss.on('connection', (ws) => {
    const meta: RadioWsClientMeta = {
      clientId: crypto.randomUUID(),
      listening: false,
      isAlive: true,
    };
    radioWsClients.set(ws, meta);

    try {
      ws.send(
        JSON.stringify({
          type: 'radio:listeners',
          count: getActiveRadioListenersCount(),
        })
      );
    } catch {
      // Ignore initial send failures
    }

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as {
          type?: unknown;
          listening?: unknown;
          clientId?: unknown;
          token?: unknown;
        };
        if (!parsed || typeof parsed.type !== 'string') return;

        if (parsed.type === 'ping') {
          meta.isAlive = true;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'pong' }));
          }
          return;
        }

        if (parsed.type === 'radio:state') {
          const nextClientId = sanitizeClientId(parsed.clientId);
          if (nextClientId) {
            meta.clientId = nextClientId;
          }

          let nextListening = parsed.listening === true;

          if (parsed.token === null || parsed.token === '') {
            meta.uid = undefined;
          } else if (typeof parsed.token === 'string' && parsed.token.trim()) {
            const db = ensureDatabase();
            const auth = await authenticateGuestTokenFast(parsed.token.trim(), db);
            if (auth.ok) {
              meta.uid = auth.account.uid;
            } else {
              meta.uid = undefined;
              if (auth.blocked) {
                nextListening = false;
              }
            }
          }

          meta.listening = nextListening;
          if (httpRadioListeners.has(meta.clientId)) {
            httpRadioListeners.delete(meta.clientId);
          }

          broadcastRadioListenersCount();
        }
      } catch {
        // Ignore malformed frames
      }
    });

    const cleanupSocket = () => {
      const existed = radioWsClients.delete(ws);
      if (existed) {
        broadcastRadioListenersCount();
      }
    };

    ws.on('close', cleanupSocket);
    ws.on('error', cleanupSocket);
  });

  const heartbeatInterval = setInterval(() => {
    let changed = pruneExpiredHttpListeners();
    for (const [ws, meta] of radioWsClients.entries()) {
      if (!meta.isAlive) {
        radioWsClients.delete(ws);
        if (meta.listening) changed = true;
        try {
          ws.terminate();
        } catch {
          // Ignore terminate error
        }
        continue;
      }
      meta.isAlive = false;
      try {
        ws.ping();
      } catch {
        radioWsClients.delete(ws);
        if (meta.listening) changed = true;
      }
    }
    if (changed) {
      broadcastRadioListenersCount();
    }
  }, WS_HEARTBEAT_INTERVAL_MS);
  heartbeatInterval.unref();
}
