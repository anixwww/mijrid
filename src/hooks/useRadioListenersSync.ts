import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../store/useAuthStore.ts';
import { useRadioStore } from '../store/useRadioStore.ts';

const RADIO_CLIENT_ID_STORAGE_KEY = 'dankiv_radio_client_id_v1';

function getOrCreateRadioClientId(): string {
  try {
    const existing = sessionStorage.getItem(RADIO_CLIENT_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `rc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    sessionStorage.setItem(RADIO_CLIENT_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `rc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

interface UseRadioListenersSyncOptions {
  getGuestToken: (forceRefresh?: boolean) => Promise<string | null>;
}

export function useRadioListenersSync({ getGuestToken }: UseRadioListenersSyncOptions) {
  const guestUser = useAuthStore((s) => s.guestUser);
  const radioIsPlaying = useRadioStore((s) => s.radioIsPlaying);
  const setRadioListenersCount = useRadioStore((s) => s.setRadioListenersCount);

  const isListening = Boolean(guestUser && radioIsPlaying);
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;

  const guestUid = guestUser?.uid ?? null;
  const guestUidRef = useRef<string | null>(guestUid);
  guestUidRef.current = guestUid;

  const getGuestTokenRef = useRef(getGuestToken);
  getGuestTokenRef.current = getGuestToken;

  const wsRef = useRef<WebSocket | null>(null);
  const [isWsOpen, setIsWsOpen] = useState(false);
  const wasWsOpenRef = useRef(false);
  const clientIdRef = useRef<string>('');
  if (!clientIdRef.current) {
    clientIdRef.current = getOrCreateRadioClientId();
  }

  useEffect(() => {
    let unmounted = false;
    let attempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const sendPresenceState = async (socket: WebSocket | null) => {
      if (!socket || socket.readyState !== WebSocket.OPEN || unmounted) return;
      let token: string | null = null;
      if (guestUidRef.current) {
        try {
          token = await getGuestTokenRef.current(false);
        } catch {
          token = null;
        }
      }
      if (socket.readyState !== WebSocket.OPEN || unmounted) return;
      socket.send(
        JSON.stringify({
          type: 'radio:state',
          listening: isListeningRef.current,
          clientId: clientIdRef.current,
          token: token ?? '',
        })
      );
    };

    const fetchInitialCount = async () => {
      try {
        const res = await fetch('/api/radio/listeners', { cache: 'no-store' });
        if (!res.ok || unmounted) return;
        const data = (await res.json()) as { count?: number };
        if (typeof data.count === 'number' && !unmounted) {
          setRadioListenersCount(data.count);
        }
      } catch {
        // WebSocket provides live updates
      }
    };

    void fetchInitialCount();

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/radio`;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        if (unmounted) {
          socket.close();
          return;
        }
        attempt = 0;
        wasWsOpenRef.current = true;
        setIsWsOpen(true);
        void sendPresenceState(socket);

        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
        }
        pingTimer = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      socket.onmessage = (event) => {
        if (unmounted) return;
        try {
          const payload = JSON.parse(event.data as string) as {
            type?: string;
            count?: number;
          };
          if (payload.type === 'radio:listeners' && typeof payload.count === 'number') {
            setRadioListenersCount(payload.count);
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      socket.onclose = () => {
        if (wsRef.current === socket) {
          wsRef.current = null;
        }
        setIsWsOpen(false);
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (unmounted) return;
        attempt += 1;
        const delayMs = Math.min(15_000, 1000 * Math.pow(1.6, Math.min(attempt - 1, 6)));
        reconnectTimer = window.setTimeout(connect, delayMs);
      };

      socket.onerror = () => {
        // onclose handles reconnect
      };
    };

    connect();

    const handlePageHide = () => {
      const socket = wsRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(
            JSON.stringify({
              type: 'radio:state',
              listening: false,
              clientId: clientIdRef.current,
              token: '',
            })
          );
        } catch {
          // Ignore send errors on unload
        }
      }
    };

    window.addEventListener('pagehide', handlePageHide);

    return () => {
      unmounted = true;
      wasWsOpenRef.current = false;
      window.removeEventListener('pagehide', handlePageHide);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
      }
      const socket = wsRef.current;
      wsRef.current = null;
      if (socket) {
        if (socket.readyState === WebSocket.OPEN) {
          try {
            socket.send(
              JSON.stringify({
                type: 'radio:state',
                listening: false,
                clientId: clientIdRef.current,
                token: '',
              })
            );
          } catch {
            // Ignore teardown send failure
          }
        }
        socket.close();
      }
    };
  }, [setRadioListenersCount]);

  useEffect(() => {
    let cancelled = false;
    const syncState = async () => {
      const socket = wsRef.current;
      let token: string | null = null;
      if (guestUid) {
        try {
          token = await getGuestTokenRef.current(false);
        } catch {
          token = null;
        }
      }
      if (cancelled) return;

      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: 'radio:state',
            listening: isListening,
            clientId: clientIdRef.current,
            token: token ?? '',
          })
        );
        return;
      }

      // Fallback sync via HTTP if socket is still connecting/reconnecting
      if (isListening || guestUid) {
        try {
          const res = await fetch('/api/radio/listeners', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              listening: isListening,
              clientId: clientIdRef.current,
            }),
          });
          if (res.ok && !cancelled) {
            const data = (await res.json()) as { count?: number };
            if (typeof data.count === 'number') {
              setRadioListenersCount(data.count);
            }
          }
        } catch {
          // Ignore HTTP fallback errors
        }
      }
    };

    void syncState();
    return () => {
      cancelled = true;
    };
  }, [isListening, guestUid, setRadioListenersCount]);

  useEffect(() => {
    if (!isListening || isWsOpen) return;
    let cancelled = false;

    const sendHttpHeartbeat = async () => {
      if (cancelled) return;
      const socket = wsRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) return;

      let token: string | null = null;
      if (guestUidRef.current) {
        try {
          token = await getGuestTokenRef.current(false);
        } catch {
          token = null;
        }
      }
      if (cancelled) return;
      const latestSocket = wsRef.current;
      if (latestSocket && latestSocket.readyState === WebSocket.OPEN) return;

      try {
        const res = await fetch('/api/radio/listeners', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            listening: true,
            clientId: clientIdRef.current,
          }),
        });
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { count?: number };
          if (typeof data.count === 'number') {
            setRadioListenersCount(data.count);
          }
        }
      } catch {
        // Ignore HTTP heartbeat errors
      }
    };

    if (wasWsOpenRef.current) {
      wasWsOpenRef.current = false;
      void sendHttpHeartbeat();
    }

    const heartbeatTimer = window.setInterval(() => {
      void sendHttpHeartbeat();
    }, 25_000);

    return () => {
      cancelled = true;
      window.clearInterval(heartbeatTimer);
    };
  }, [isListening, isWsOpen, setRadioListenersCount]);
}
