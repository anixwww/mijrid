import assert from 'node:assert';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { WebSocket } from 'ws';
import { issueGuestSessionToken } from './auth.ts';
import { ensureDatabase } from './db.ts';
import {
  attachRadioWebSocket,
  getActiveRadioListenersCount,
  registerRadioPresenceRoutes,
  resetRadioPresenceForTest,
} from './radioPresence.ts';
import type { GuestAccountRecord } from './seedData.ts';

async function startRadioTestServer(): Promise<{
  baseUrl: string;
  wsUrl: string;
  close: () => Promise<void>;
}> {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  registerRadioPresenceRoutes(app);

  const server = http.createServer(app);
  attachRadioWebSocket(server);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object', 'Expected ephemeral port');

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    wsUrl: `ws://127.0.0.1:${addr.port}/ws/radio`,
    close: async () => {
      resetRadioPresenceForTest();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function connectRadioWs(wsUrl: string): Promise<{
  ws: WebSocket;
  waitForCount: (expected: number, timeoutMs?: number) => Promise<number>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const counts: number[] = [];
    const waiters: Array<{
      expected: number;
      resolve: (val: number) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }> = [];

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; count?: number };
        if (msg.type === 'radio:listeners' && typeof msg.count === 'number') {
          counts.push(msg.count);
          for (let i = waiters.length - 1; i >= 0; i -= 1) {
            const waiter = waiters[i];
            if (msg.count === waiter.expected) {
              clearTimeout(waiter.timer);
              waiters.splice(i, 1);
              waiter.resolve(msg.count);
            }
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.once('open', () => {
      resolve({
        ws,
        waitForCount: (expected: number, timeoutMs = 2000) => {
          if (counts.length > 0 && counts[counts.length - 1] === expected) {
            return Promise.resolve(expected);
          }
          return new Promise<number>((resWait, rejWait) => {
            const timer = setTimeout(() => {
              const idx = waiters.findIndex((w) => w.resolve === resWait);
              if (idx >= 0) waiters.splice(idx, 1);
              rejWait(
                new Error(
                  `Timed out waiting for radio listener count=${expected}. Seen: [${counts.join(', ')}]`
                )
              );
            }, timeoutMs);
            waiters.push({ expected, resolve: resWait, reject: rejWait, timer });
          });
        },
      });
    });

    ws.once('error', reject);
  });
}

test('radio presence tracks live listeners across WebSockets, deduplicates multi-tab users, and handles disconnect', async () => {
  resetRadioPresenceForTest();
  const db = ensureDatabase();

  const nowIso = new Date().toISOString();
  const aliceAccount: GuestAccountRecord = {
    uid: 'radio_test_alice_1',
    displayName: 'Аліса',
    email: 'alice.radio.test@example.com',
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSeenAt: nowIso,
  };
  const bobAccount: GuestAccountRecord = {
    uid: 'radio_test_bob_2',
    displayName: 'Боб',
    email: 'bob.radio.test@example.com',
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSeenAt: nowIso,
  };

  db.guestAccounts = db.guestAccounts.filter(
    (a) => a.uid !== aliceAccount.uid && a.uid !== bobAccount.uid
  );
  db.guestAccounts.push(aliceAccount, bobAccount);

  const aliceToken = issueGuestSessionToken(aliceAccount, 'google');
  const bobToken = issueGuestSessionToken(bobAccount, 'google');

  const srv = await startRadioTestServer();
  try {
    // Public GET works for all users without auth/admin
    const initialRes = await fetch(`${srv.baseUrl}/api/radio/listeners`);
    assert.strictEqual(initialRes.status, 200);
    const initialJson = (await initialRes.json()) as { count: number };
    assert.strictEqual(initialJson.count, 0);

    const c1 = await connectRadioWs(srv.wsUrl);
    const c2 = await connectRadioWs(srv.wsUrl);
    const c3 = await connectRadioWs(srv.wsUrl);
    await c1.waitForCount(0);

    // Alice starts listening on tab 1 -> count becomes 1
    c1.ws.send(
      JSON.stringify({
        type: 'radio:state',
        listening: true,
        clientId: 'tab_alice_111111',
        token: aliceToken,
      })
    );
    await Promise.all([c1.waitForCount(1), c2.waitForCount(1), c3.waitForCount(1)]);
    assert.strictEqual(getActiveRadioListenersCount(), 1);

    // Alice opens tab 2 and also plays -> still 1 unique listener!
    c2.ws.send(
      JSON.stringify({
        type: 'radio:state',
        listening: true,
        clientId: 'tab_alice_222222',
        token: aliceToken,
      })
    );
    await new Promise((r) => setTimeout(r, 80));
    assert.strictEqual(getActiveRadioListenersCount(), 1);

    // Bob starts listening -> count becomes 2 for everyone
    c3.ws.send(
      JSON.stringify({
        type: 'radio:state',
        listening: true,
        clientId: 'tab_bob_33333333',
        token: bobToken,
      })
    );
    await Promise.all([c1.waitForCount(2), c2.waitForCount(2), c3.waitForCount(2)]);
    assert.strictEqual(getActiveRadioListenersCount(), 2);

    // Alice pauses tab 1 -> tab 2 is still playing, so count remains 2
    c1.ws.send(
      JSON.stringify({
        type: 'radio:state',
        listening: false,
        clientId: 'tab_alice_111111',
        token: aliceToken,
      })
    );
    await new Promise((r) => setTimeout(r, 80));
    assert.strictEqual(getActiveRadioListenersCount(), 2);

    // Alice closes tab 2 -> drops to 1 (Bob)
    c2.ws.close();
    await Promise.all([c1.waitForCount(1), c3.waitForCount(1)]);
    assert.strictEqual(getActiveRadioListenersCount(), 1);

    // Bob pauses -> drops to 0
    c3.ws.send(
      JSON.stringify({
        type: 'radio:state',
        listening: false,
        clientId: 'tab_bob_33333333',
        token: bobToken,
      })
    );
    await Promise.all([c1.waitForCount(0), c3.waitForCount(0)]);
    assert.strictEqual(getActiveRadioListenersCount(), 0);

    c1.ws.close();
    c3.ws.close();
  } finally {
    db.guestAccounts = db.guestAccounts.filter(
      (a) => a.uid !== aliceAccount.uid && a.uid !== bobAccount.uid
    );
    await srv.close();
  }
});

test('POST /api/radio/listeners validates clientId and supports HTTP fallback updates', async () => {
  resetRadioPresenceForTest();
  const srv = await startRadioTestServer();
  try {
    const watcher = await connectRadioWs(srv.wsUrl);
    await watcher.waitForCount(0);

    const invalidRes = await fetch(`${srv.baseUrl}/api/radio/listeners`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ listening: true, clientId: 'bad!' }),
    });
    assert.strictEqual(invalidRes.status, 400);

    const startRes = await fetch(`${srv.baseUrl}/api/radio/listeners`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ listening: true, clientId: 'http_fallback_client_1' }),
    });
    assert.strictEqual(startRes.status, 200);
    const startJson = (await startRes.json()) as { ok: boolean; count: number };
    assert.strictEqual(startJson.ok, true);
    assert.strictEqual(startJson.count, 1);
    await watcher.waitForCount(1);

    const stopRes = await fetch(`${srv.baseUrl}/api/radio/listeners`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ listening: false, clientId: 'http_fallback_client_1' }),
    });
    assert.strictEqual(stopRes.status, 200);
    const stopJson = (await stopRes.json()) as { ok: boolean; count: number };
    assert.strictEqual(stopJson.count, 0);
    await watcher.waitForCount(0);

    watcher.ws.close();
  } finally {
    await srv.close();
  }
});
