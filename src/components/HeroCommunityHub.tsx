import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, Crown, SendHorizontal, User } from 'lucide-react';
import type {
  ChatMessageAttachment,
  ChatMetaState,
  ChatMutedUserEntry,
  GlobalChatMessage,
  GuestUser,
  UserLeaderboardResponse,
  UserTopBadges,
} from '../types.ts';
import { useAuthStore } from '../store/useAuthStore.ts';
import { useRadioStore } from '../store/useRadioStore.ts';
import { useUiStore } from '../store/useUiStore.ts';
import {
  clearCachedGlobalChatState,
  generateChatMessageId,
  getCachedGlobalChatState,
  prewarmChatFirestore,
  saveCachedGlobalChatState,
  sendChatMessageDirectToFirestore,
  subscribeGlobalChatMessages,
  type ChatAuthorMeta,
} from '../utils/chatFirestore.ts';
import { LEADERBOARD_REFRESH_EVENT } from '../utils/pendingPayments.ts';
import { useAllRadioTracks } from '../utils/radioSelectors.ts';
import { extractSafeApiError, fetchJsonWithRetry } from '../utils/safeFetchJson.ts';
import {
  AttachmentBadgeIcon,
  ChatAvatar,
  formatMessageTime,
  getAttachmentTypeLabel,
  renderHighlightedText,
} from './chat/chatHelpers.tsx';
import { UserRankBadges } from './UserRankBadges.tsx';

interface HeroCommunityHubProps {
  guestUser: GuestUser;
  isAdmin: boolean;
  getGuestToken?: (forceRefresh?: boolean) => Promise<string | null>;
  onOpenChat: () => void;
  onOpenLeaderboard: () => void;
  onOpenRadio: () => void;
}

type LeaderboardTab = 'activity' | 'donors';

function LeaderboardMiniAvatar({ photoUrl }: { photoUrl?: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);

  return (
    <span className="w-6 h-6 rounded-full bg-ink/8 dark:bg-white/10 inline-flex items-center justify-center overflow-hidden text-ink-muted dark:text-silver shrink-0">
      {photoUrl && !failed ? (
        <img
          src={photoUrl}
          alt=""
          width={24}
          height={24}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <User className="w-3 h-3 opacity-75" aria-hidden="true" />
      )}
    </span>
  );
}

function getRankNumberClass(rank: number): string {
  if (rank === 1) return 'text-amber-600 dark:text-amber-300 font-semibold';
  if (rank === 2) return 'text-slate-600 dark:text-slate-200 font-semibold';
  if (rank === 3) return 'text-orange-700 dark:text-orange-300 font-semibold';
  return 'text-ink-muted/80 dark:text-parchment/60 font-normal';
}

export const HeroCommunityHub = memo(function HeroCommunityHub({
  guestUser,
  isAdmin,
  getGuestToken,
  onOpenChat,
  onOpenLeaderboard,
  onOpenRadio,
}: HeroCommunityHubProps) {
  const chatModalOpen = useUiStore((s) => s.chatOpen);
  const setActiveSection = useUiStore((s) => s.setActiveSection);
  const setDeepLinkItemId = useUiStore((s) => s.setDeepLinkItemId);
  const selectRadioTrack = useRadioStore((s) => s.handlers.selectTrack);
  const changeRadioStation = useRadioStore((s) => s.handlers.changeStation);
  const allRadioTracks = useAllRadioTracks();

  const initialCache = useMemo(() => getCachedGlobalChatState(), []);
  const [messages, setMessages] = useState<GlobalChatMessage[]>(initialCache.messages);
  const [loadingChat, setLoadingChat] = useState(initialCache.messages.length === 0);
  const [onlineCount, setOnlineCount] = useState<number>(0);
  const [draft, setDraft] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [slowModeCooldownSec, setSlowModeCooldownSec] = useState(0);
  const [myMute, setMyMute] = useState<ChatMutedUserEntry | null>(null);
  const [liveBadges, setLiveBadges] = useState<UserTopBadges | undefined>(guestUser.badges);
  const [savedDonorText, setSavedDonorText] = useState<string>(guestUser.donorChatText || '');

  const [leaderboardTab, setLeaderboardTab] = useState<LeaderboardTab>('activity');
  const [leaderboard, setLeaderboard] = useState<UserLeaderboardResponse | null>(null);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const pendingSendTimersRef = useRef<Map<string, number>>(new Map());
  const authorMetaByUidRef = useRef<Record<string, ChatAuthorMeta>>(initialCache.authorMetaByUid);
  const chatMetaRef = useRef<ChatMetaState>(initialCache.chatMeta ?? {});
  const messagesRefSnapshot = useRef<GlobalChatMessage[]>(initialCache.messages);
  messagesRefSnapshot.current = messages;

  const getGuestTokenRef = useRef(getGuestToken);
  getGuestTokenRef.current = getGuestToken;
  const guestUserRef = useRef(guestUser);
  guestUserRef.current = guestUser;

  const resolveToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    const token = await getGuestTokenRef.current?.(forceRefresh).catch(() => null);
    return token ?? useAuthStore.getState().guestSessionToken ?? null;
  }, []);

  const clearPendingTimer = useCallback((messageId?: string) => {
    if (!messageId) return;
    const timer = pendingSendTimersRef.current.get(messageId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      pendingSendTimersRef.current.delete(messageId);
    }
  }, []);

  const scrollChatToBottom = useCallback(() => {
    const el = listContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  const mergeIncomingMessages = useCallback(
    (incoming: GlobalChatMessage[], mode: 'merge' | 'server-full' | 'firestore' = 'merge') => {
      setMessages((prev) => {
        const byId = new Map<string, GlobalChatMessage>();
        const metaMap = authorMetaByUidRef.current;
        const incomingIds = new Set<string>();

        const captureAuthorMeta = (msg: GlobalChatMessage) => {
          if (!msg.authorUid) return;
          const prevMeta = metaMap[msg.authorUid] || {};
          const nextBadges = msg.authorBadges ?? prevMeta.badges;
          const nextDonor = msg.authorDonorText ?? prevMeta.donorText;
          const nextPhoto = msg.authorPhotoUrl ?? prevMeta.photoUrl;
          if (nextBadges || nextDonor || nextPhoto) {
            metaMap[msg.authorUid] = {
              ...(nextBadges ? { badges: nextBadges } : {}),
              ...(nextDonor ? { donorText: nextDonor } : {}),
              ...(nextPhoto ? { photoUrl: nextPhoto } : {}),
            };
          }
        };

        const enrichWithMeta = (msg: GlobalChatMessage): GlobalChatMessage => {
          const cachedMeta = msg.authorUid ? metaMap[msg.authorUid] : undefined;
          if (!cachedMeta) return msg;
          return {
            ...msg,
            ...(!msg.authorBadges && cachedMeta.badges ? { authorBadges: cachedMeta.badges } : {}),
            ...(!msg.authorDonorText && cachedMeta.donorText
              ? { authorDonorText: cachedMeta.donorText }
              : {}),
            ...(!msg.authorPhotoUrl && cachedMeta.photoUrl
              ? { authorPhotoUrl: cachedMeta.photoUrl }
              : {}),
          };
        };

        for (const rawMsg of incoming) {
          if (rawMsg?.id) {
            incomingIds.add(rawMsg.id);
            captureAuthorMeta(rawMsg);
          }
        }

        for (const existing of prev) {
          if (!existing?.id || deletedIdsRef.current.has(existing.id)) continue;
          if (mode === 'server-full' && !incomingIds.has(existing.id)) {
            if (!pendingIdsRef.current.has(existing.id)) continue;
          }
          captureAuthorMeta(existing);
          byId.set(existing.id, enrichWithMeta(existing));
        }

        for (const rawMsg of incoming) {
          if (!rawMsg?.id || deletedIdsRef.current.has(rawMsg.id)) continue;
          const prevEntry = byId.get(rawMsg.id);
          const preserveExtras = mode === 'firestore' && Boolean(prevEntry);
          const merged: GlobalChatMessage = enrichWithMeta({
            ...rawMsg,
            text:
              preserveExtras && prevEntry?.editedAt && !rawMsg.editedAt
                ? prevEntry.text
                : rawMsg.text,
            ...(rawMsg.editedAt ?? (preserveExtras ? prevEntry?.editedAt : undefined)
              ? { editedAt: rawMsg.editedAt ?? prevEntry?.editedAt }
              : {}),
            ...((rawMsg.reactions ?? (preserveExtras ? prevEntry?.reactions : undefined))
              ? { reactions: rawMsg.reactions ?? prevEntry?.reactions }
              : {}),
            ...(rawMsg.attachment ?? prevEntry?.attachment
              ? { attachment: rawMsg.attachment ?? prevEntry?.attachment }
              : {}),
            ...(rawMsg.authorPhotoUrl || prevEntry?.authorPhotoUrl
              ? { authorPhotoUrl: rawMsg.authorPhotoUrl || prevEntry?.authorPhotoUrl }
              : {}),
            ...(rawMsg.authorBadges || prevEntry?.authorBadges
              ? { authorBadges: rawMsg.authorBadges || prevEntry?.authorBadges }
              : {}),
            ...(rawMsg.authorDonorText || prevEntry?.authorDonorText
              ? { authorDonorText: rawMsg.authorDonorText || prevEntry?.authorDonorText }
              : {}),
          });
          byId.set(rawMsg.id, merged);
          pendingIdsRef.current.delete(rawMsg.id);
        }

        const sorted = Array.from(byId.values())
          .sort((a, b) => {
            const ta = Date.parse(a.createdAt) || 0;
            const tb = Date.parse(b.createdAt) || 0;
            if (ta !== tb) return ta - tb;
            return a.id.localeCompare(b.id);
          })
          .slice(-250);

        saveCachedGlobalChatState(sorted, metaMap, chatMetaRef.current);
        return sorted;
      });
    },
    []
  );

  const mergeIncomingRef = useRef(mergeIncomingMessages);
  mergeIncomingRef.current = mergeIncomingMessages;

  // Countdown slow-mode cooldown
  useEffect(() => {
    if (slowModeCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setSlowModeCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [slowModeCooldownSec]);

  // Sync chat messages via Firestore + snapshot + WebSocket (pauses when full GlobalChatModal is open)
  useEffect(() => {
    if (chatModalOpen) {
      const cached = getCachedGlobalChatState();
      if (cached.messages.length > 0) {
        setMessages(cached.messages);
      }
      return;
    }

    const cached = getCachedGlobalChatState();
    if (cached.messages.length > 0) {
      setMessages(cached.messages);
      setLoadingChat(false);
    }

    let unmounted = false;
    let attempt = 0;
    let unsubscribeFirestore: () => void = () => {};
    prewarmChatFirestore();

    void subscribeGlobalChatMessages({
      limitCount: 60,
      onConnected: () => {
        if (!unmounted) setLoadingChat(false);
      },
      onMessages: (fsMessages) => {
        if (unmounted) return;
        setLoadingChat(false);
        mergeIncomingRef.current(fsMessages, 'firestore');
        if (shouldAutoScrollRef.current) {
          window.requestAnimationFrame(scrollChatToBottom);
        }
      },
      onError: () => {},
    }).then((unsub) => {
      if (unmounted) {
        unsub();
      } else {
        unsubscribeFirestore = unsub;
      }
    });

    const fetchSnapshot = async () => {
      try {
        const headers: Record<string, string> = {};
        const token = await resolveToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch('/api/chat/messages', { headers });
        if (!res.ok || unmounted) return;
        const json = (await res.json()) as {
          messages?: GlobalChatMessage[];
          hasMore?: boolean;
          onlineCount?: number;
          chatMeta?: ChatMetaState;
          currentUserBadges?: UserTopBadges;
          currentUserDonorText?: string;
          myMute?: ChatMutedUserEntry | null;
        };
        if (unmounted) return;
        if (Array.isArray(json.messages)) {
          mergeIncomingRef.current(json.messages, json.hasMore ? 'merge' : 'server-full');
        }
        if (json.chatMeta) {
          chatMetaRef.current = json.chatMeta;
          saveCachedGlobalChatState(
            messagesRefSnapshot.current,
            authorMetaByUidRef.current,
            json.chatMeta
          );
        }
        if (typeof json.onlineCount === 'number') {
          setOnlineCount(Math.max(1, json.onlineCount));
        }
        if (json.currentUserBadges !== undefined) {
          setLiveBadges(json.currentUserBadges);
        }
        if (typeof json.currentUserDonorText === 'string') {
          setSavedDonorText(json.currentUserDonorText);
        }
        if (json.myMute !== undefined) {
          setMyMute(json.myMute);
        }
      } catch {
        // Ignore transient network errors
      } finally {
        if (!unmounted) {
          setLoadingChat(false);
          if (shouldAutoScrollRef.current) {
            window.requestAnimationFrame(scrollChatToBottom);
          }
        }
      }
    };

    void fetchSnapshot();

    const connectWs = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${protocol}//${window.location.host}/ws/chat`);
      wsRef.current = socket;

      socket.onopen = () => {
        if (unmounted) {
          socket.close();
          return;
        }
        attempt = 0;
        void resolveToken().then((token) => {
          if (unmounted || socket.readyState !== WebSocket.OPEN) return;
          socket.send(JSON.stringify({ type: 'auth', token: token || '' }));
        });

        if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (document.visibilityState === 'hidden') return;
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      socket.onmessage = (event) => {
        if (unmounted) return;
        try {
          const payload = JSON.parse(event.data as string) as {
            type?: string;
            messages?: GlobalChatMessage[];
            hasMore?: boolean;
            message?: GlobalChatMessage;
            chatMeta?: ChatMetaState;
            clientMessageId?: string;
            id?: string;
            reactions?: Record<string, string[]>;
            onlineCount?: number;
            badges?: UserTopBadges;
            donorChatText?: string;
            authenticated?: boolean;
            myMute?: ChatMutedUserEntry | null;
            retryAfterSec?: number;
            error?: string;
          };

          if (payload.type === 'chat:init' || payload.type === 'chat:refresh') {
            if (Array.isArray(payload.messages)) {
              mergeIncomingRef.current(
                payload.messages,
                payload.hasMore ? 'merge' : 'server-full'
              );
              setLoadingChat(false);
              if (shouldAutoScrollRef.current) {
                window.requestAnimationFrame(scrollChatToBottom);
              }
            }
            if (payload.chatMeta) {
              chatMetaRef.current = payload.chatMeta;
            }
            if (typeof payload.onlineCount === 'number') {
              setOnlineCount(Math.max(1, payload.onlineCount));
            }
            return;
          }

          if (payload.type === 'chat:presence' && typeof payload.onlineCount === 'number') {
            setOnlineCount(Math.max(1, payload.onlineCount));
            return;
          }

          if (payload.type === 'chat:auth') {
            if (payload.authenticated) {
              setLiveBadges(payload.badges);
              if (typeof payload.donorChatText === 'string') {
                setSavedDonorText(payload.donorChatText);
              }
              if (payload.myMute !== undefined) {
                setMyMute(payload.myMute);
              }
            }
            return;
          }

          if (payload.type === 'chat:self-mute') {
            setMyMute(payload.myMute ?? null);
            return;
          }

          if (payload.type === 'chat:meta' && payload.chatMeta) {
            chatMetaRef.current = payload.chatMeta;
            return;
          }

          if (payload.type === 'chat:cleared') {
            deletedIdsRef.current.clear();
            pendingIdsRef.current.clear();
            for (const timer of pendingSendTimersRef.current.values()) {
              window.clearTimeout(timer);
            }
            pendingSendTimersRef.current.clear();
            setMessages([]);
            const nextMeta: ChatMetaState = payload.chatMeta || {
              pinnedMessage: null,
              slowModeSeconds: chatMetaRef.current.slowModeSeconds || 0,
            };
            chatMetaRef.current = nextMeta;
            clearCachedGlobalChatState(nextMeta);
            return;
          }

          if (payload.type === 'chat:message' && payload.message) {
            clearPendingTimer(payload.clientMessageId);
            clearPendingTimer(payload.message.id);
            pendingIdsRef.current.delete(payload.message.id);
            if (payload.clientMessageId) {
              pendingIdsRef.current.delete(payload.clientMessageId);
            }
            mergeIncomingRef.current([payload.message], 'merge');
            setChatError(null);
            if (shouldAutoScrollRef.current) {
              window.requestAnimationFrame(scrollChatToBottom);
            }
            return;
          }

          if (payload.type === 'chat:edited' && payload.message) {
            mergeIncomingRef.current([payload.message], 'merge');
            return;
          }

          if (payload.type === 'chat:reacted' && payload.id) {
            const nextReactions = payload.reactions || {};
            setMessages((prev) => {
              const next = prev.map((msg) =>
                msg.id === payload.id
                  ? {
                      ...msg,
                      ...(Object.keys(nextReactions).length > 0
                        ? { reactions: nextReactions }
                        : { reactions: undefined }),
                    }
                  : msg
              );
              saveCachedGlobalChatState(next, authorMetaByUidRef.current);
              return next;
            });
            return;
          }

          if (payload.type === 'chat:deleted' && payload.id) {
            deletedIdsRef.current.add(payload.id);
            pendingIdsRef.current.delete(payload.id);
            setMessages((prev) => {
              const next = prev.filter((msg) => msg.id !== payload.id);
              saveCachedGlobalChatState(next, authorMetaByUidRef.current);
              return next;
            });
            return;
          }

          if (payload.type === 'chat:error' && payload.error) {
            if (payload.clientMessageId) {
              clearPendingTimer(payload.clientMessageId);
              pendingIdsRef.current.delete(payload.clientMessageId);
              setMessages((prev) => prev.filter((msg) => msg.id !== payload.clientMessageId));
            }
            if (typeof payload.retryAfterSec === 'number' && payload.retryAfterSec > 0) {
              setSlowModeCooldownSec(payload.retryAfterSec);
            }
            setChatError(payload.error);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        if (pingTimerRef.current) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (wsRef.current === socket) {
          wsRef.current = null;
        }
        if (unmounted) return;
        attempt += 1;
        const delayMs = Math.min(8000, 800 * Math.pow(1.5, Math.min(attempt, 5)));
        reconnectTimerRef.current = window.setTimeout(connectWs, delayMs);
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connectWs();

    return () => {
      unmounted = true;
      unsubscribeFirestore();
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      for (const timer of pendingSendTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      pendingSendTimersRef.current.clear();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [chatModalOpen, clearPendingTimer, resolveToken, scrollChatToBottom]);

  // Fetch Top-10 Leaderboard
  const fetchLeaderboard = useCallback(async () => {
    try {
      const token = await resolveToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const result = await fetchJsonWithRetry<UserLeaderboardResponse>('/api/leaderboard', {
        headers,
        credentials: 'include',
        cache: 'no-store',
        retries: 1,
      });
      if (!result.ok || !result.data) {
        throw new Error(extractSafeApiError(result, 'Не вдалося завантажити рейтинг'));
      }
      setLeaderboard(result.data);
      setLeaderboardError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Не вдалося завантажити рейтинг';
      setLeaderboardError(msg);
    } finally {
      setLoadingLeaderboard(false);
    }
  }, [resolveToken]);

  useEffect(() => {
    void fetchLeaderboard();
    const onRefresh = () => {
      void fetchLeaderboard();
    };
    window.addEventListener(LEADERBOARD_REFRESH_EVENT, onRefresh);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchLeaderboard();
      }
    }, 30000);
    return () => {
      window.removeEventListener(LEADERBOARD_REFRESH_EVENT, onRefresh);
      window.clearInterval(interval);
    };
  }, [fetchLeaderboard]);

  const sendViaHttp = async (params: {
    id: string;
    cleanText: string;
    token: string;
    skipFirestoreSync?: boolean;
  }) => {
    const res = await fetch('/api/chat/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({
        id: params.id,
        text: params.cleanText,
        clientMessageId: params.id,
        ...(params.skipFirestoreSync ? { skipFirestoreSync: true } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      message?: GlobalChatMessage;
      retryAfterSec?: number;
      error?: string;
    };
    if (!res.ok) {
      pendingIdsRef.current.delete(params.id);
      if (typeof data.retryAfterSec === 'number' && data.retryAfterSec > 0) {
        setSlowModeCooldownSec(data.retryAfterSec);
      }
      if (!params.skipFirestoreSync) {
        setMessages((prev) => prev.filter((msg) => msg.id !== params.id));
        setChatError(data.error || 'Не вдалося надіслати повідомлення.');
      }
      return;
    }
    if (data.message) {
      pendingIdsRef.current.delete(params.id);
      mergeIncomingRef.current([data.message], 'merge');
      window.requestAnimationFrame(scrollChatToBottom);
    }
  };

  const isUserMutedActive = Boolean(
    !isAdmin &&
      myMute &&
      (!myMute.mutedUntil ||
        (Number.isFinite(Date.parse(myMute.mutedUntil)) && Date.parse(myMute.mutedUntil) > Date.now()))
  );

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (isUserMutedActive) {
      setChatError('Вам обмежено можливість писати в чат.');
      return;
    }
    if (slowModeCooldownSec > 0 && !isAdmin) {
      setChatError(`Зачекайте ${slowModeCooldownSec} с.`);
      return;
    }
    const cleanText = draft.trim().slice(0, 600);
    if (!cleanText) return;

    setChatError(null);
    shouldAutoScrollRef.current = true;
    const messageId = generateChatMessageId();
    pendingIdsRef.current.add(messageId);

    const optimistic: GlobalChatMessage = {
      id: messageId,
      authorUid: guestUser.firebaseUid || guestUser.uid,
      authorName: guestUser.displayName || 'Читач',
      ...(guestUser.photoUrl ? { authorPhotoUrl: guestUser.photoUrl } : {}),
      ...(isAdmin ? { isAdmin: true } : {}),
      ...(liveBadges || guestUser.badges ? { authorBadges: liveBadges || guestUser.badges } : {}),
      ...(savedDonorText ? { authorDonorText: savedDonorText } : {}),
      text: cleanText,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => {
      const next = [...prev, optimistic].slice(-250);
      saveCachedGlobalChatState(next, authorMetaByUidRef.current, chatMetaRef.current);
      return next;
    });
    setDraft('');
    if ((chatMetaRef.current.slowModeSeconds || 0) > 0 && !isAdmin) {
      setSlowModeCooldownSec(chatMetaRef.current.slowModeSeconds || 0);
    }
    window.requestAnimationFrame(scrollChatToBottom);

    try {
      const directPromise = sendChatMessageDirectToFirestore({
        id: messageId,
        text: cleanText,
        authorName: guestUser.displayName || 'Читач',
        authorPhotoUrl: guestUser.photoUrl,
        isAdmin,
      });
      const tokenPromise = (async () => {
        let token = await resolveToken();
        if (token?.startsWith('guest_v1.')) {
          const refreshed = await resolveToken(true);
          if (refreshed) token = refreshed;
        }
        return token;
      })();

      const [directResult, token] = await Promise.all([directPromise, tokenPromise]);

      if (directResult.ok) {
        pendingIdsRef.current.delete(messageId);
        if (token) {
          const socket = wsRef.current;
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(
              JSON.stringify({
                type: 'chat:send',
                id: messageId,
                text: cleanText,
                clientMessageId: messageId,
                skipFirestoreSync: true,
                token,
              })
            );
          } else {
            void sendViaHttp({
              id: messageId,
              cleanText,
              token,
              skipFirestoreSync: true,
            });
          }
        }
        return;
      }

      if (directResult.permissionDenied) {
        pendingIdsRef.current.delete(messageId);
        setMessages((prev) => prev.filter((msg) => msg.id !== messageId));
        setDraft(cleanText);
        setChatError('Немає прав на надсилання повідомлення.');
        return;
      }

      if (!token) {
        pendingIdsRef.current.delete(messageId);
        setMessages((prev) => prev.filter((msg) => msg.id !== messageId));
        setDraft(cleanText);
        setChatError('Сесія входу застаріла. Увійдіть повторно.');
        return;
      }

      const socket = wsRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        const fallbackTimer = window.setTimeout(() => {
          pendingSendTimersRef.current.delete(messageId);
          void sendViaHttp({ id: messageId, cleanText, token });
        }, 450);
        pendingSendTimersRef.current.set(messageId, fallbackTimer);

        socket.send(
          JSON.stringify({
            type: 'chat:send',
            id: messageId,
            text: cleanText,
            clientMessageId: messageId,
            token,
          })
        );
      } else {
        await sendViaHttp({ id: messageId, cleanText, token });
      }
    } catch {
      clearPendingTimer(messageId);
      pendingIdsRef.current.delete(messageId);
      setMessages((prev) => prev.filter((msg) => msg.id !== messageId));
      setChatError('Помилка мережі при надсиланні.');
    }
  };

  const handleAttachmentClick = useCallback(
    (attachment: ChatMessageAttachment) => {
      if (attachment.type === 'poem') {
        setActiveSection('poetry');
        setDeepLinkItemId(attachment.id);
        window.history.pushState(null, '', `#poetry/${encodeURIComponent(attachment.id)}`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (attachment.type === 'prose') {
        setActiveSection('prose');
        setDeepLinkItemId(attachment.id);
        window.history.pushState(null, '', `#prose/${encodeURIComponent(attachment.id)}`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const track = allRadioTracks.find((t) => t.id === attachment.id);
      if (track?.station) {
        changeRadioStation(track.station);
      }
      selectRadioTrack(attachment.id, true, 'repertoire');
      onOpenRadio();
    },
    [allRadioTracks, changeRadioStation, onOpenRadio, selectRadioTrack, setActiveSection, setDeepLinkItemId]
  );

  const handleChatScroll = useCallback(() => {
    const el = listContainerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceToBottom < 48;
  }, []);

  const visibleMessages = useMemo(() => messages.slice(-60), [messages]);
  const topActivity = useMemo(() => (leaderboard?.activity ?? []).slice(0, 10), [leaderboard]);
  const topDonors = useMemo(() => (leaderboard?.donors ?? []).slice(0, 10), [leaderboard]);

  return (
    <div className="relative z-10 w-full max-w-5xl mx-auto px-3 sm:px-6 pt-3 sm:pt-4 pb-6 sm:pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-7 lg:gap-10 items-start">
        {/* Global Chat (Frameless & Simplified) */}
        <div className="min-w-0 flex flex-col">
          <div className="flex items-center justify-between gap-3 pb-2 border-b border-ink/10 dark:border-white/10">
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="text-sm sm:text-[15px] font-semibold text-pine-night dark:text-cream tracking-tight whitespace-nowrap">
                Глобальний чат
              </h2>
              {onlineCount > 0 && (
                <span className="text-xs text-ink-muted dark:text-parchment/70 tabular-nums whitespace-nowrap">
                  · {onlineCount} онлайн
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex items-center gap-1 py-1 text-xs font-medium text-ink-muted dark:text-parchment/80 hover:text-pine-night dark:hover:text-cream transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Увесь чат</span>
              <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </div>

          <div
            ref={listContainerRef}
            onScroll={handleChatScroll}
            className="h-[280px] sm:h-[320px] overflow-y-auto overscroll-contain py-3 pr-1 space-y-2.5"
          >
            {loadingChat && visibleMessages.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-muted dark:text-parchment/60">
                Завантаження повідомлень...
              </p>
            ) : visibleMessages.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-muted dark:text-parchment/60">
                Поки тихо. Напишіть перше повідомлення.
              </p>
            ) : (
              visibleMessages.map((msg) => {
                const isOwn =
                  msg.authorUid === guestUser.uid ||
                  (Boolean(guestUser.firebaseUid) && msg.authorUid === guestUser.firebaseUid);
                return (
                  <div key={msg.id} className="flex items-start gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-ink/8 dark:bg-white/10 flex items-center justify-center overflow-hidden shrink-0 mt-0.5">
                      <ChatAvatar photoUrl={msg.authorPhotoUrl} displayName={msg.authorName} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap text-xs leading-tight">
                        <span
                          className={`font-semibold truncate max-w-[180px] sm:max-w-[240px] ${
                            msg.isAdmin
                              ? 'text-amber-700 dark:text-amber-300'
                              : isOwn
                              ? 'text-pine dark:text-emerald-300'
                              : 'text-pine-night dark:text-cream'
                          }`}
                        >
                          {msg.authorName}
                        </span>
                        {msg.isAdmin && (
                          <Crown
                            className="w-3 h-3 text-amber-500 dark:text-amber-300 shrink-0"
                            aria-label="Автор"
                          />
                        )}
                        <UserRankBadges badges={msg.authorBadges} size="xs" />
                        <span className="text-[11px] text-ink-muted/75 dark:text-parchment/55 tabular-nums">
                          · {formatMessageTime(msg.createdAt)}
                        </span>
                      </div>

                      {msg.replyTo && (
                        <p className="mt-0.5 text-[11px] text-ink-muted dark:text-parchment/60 truncate">
                          ↳ {msg.replyTo.authorName}: {msg.replyTo.text}
                        </p>
                      )}

                      <p className="mt-0.5 text-[13.5px] leading-snug text-ink/90 dark:text-cream/90 break-words whitespace-pre-wrap">
                        {renderHighlightedText(msg.text, '', guestUser.displayName)}
                      </p>

                      {msg.attachment && (
                        <button
                          type="button"
                          onClick={() => handleAttachmentClick(msg.attachment!)}
                          className="mt-1 inline-flex items-center gap-1.5 text-xs text-pine dark:text-emerald-300 hover:underline underline-offset-2 cursor-pointer max-w-full"
                        >
                          <AttachmentBadgeIcon type={msg.attachment.type} />
                          <span className="truncate">
                            {getAttachmentTypeLabel(msg.attachment.type)}: {msg.attachment.title}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSend}
            className="pt-2 border-t border-ink/10 dark:border-white/10 flex items-center gap-2"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, 600))}
              placeholder={
                isUserMutedActive
                  ? 'Можливість писати тимчасово обмежено'
                  : slowModeCooldownSec > 0 && !isAdmin
                  ? `Зачекайте ${slowModeCooldownSec} с...`
                  : 'Написати в чат...'
              }
              disabled={isUserMutedActive}
              maxLength={600}
              className="min-w-0 flex-1 bg-transparent border-0 py-2 text-sm text-pine-night dark:text-cream placeholder:text-ink-muted/65 dark:placeholder:text-parchment/50 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim() || isUserMutedActive || (slowModeCooldownSec > 0 && !isAdmin)}
              aria-label="Надіслати повідомлення"
              className="inline-flex items-center justify-center w-9 h-9 text-pine-night dark:text-cream hover:text-pine dark:hover:text-emerald-300 disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default shrink-0"
            >
              <SendHorizontal className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </form>

          {chatError && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">{chatError}</p>
          )}
        </div>

        {/* Top-10 Leaderboard (Frameless & Simplified) */}
        <div className="min-w-0 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-ink/10 dark:border-white/10">
            <h2 className="text-sm sm:text-[15px] font-semibold text-pine-night dark:text-cream tracking-tight whitespace-nowrap">
              Рейтинг топ-10
            </h2>

            <div className="flex items-center gap-3 shrink-0">
              <div className="flex items-center gap-2.5 text-xs" role="tablist" aria-label="Категорія рейтингу">
                <button
                  type="button"
                  role="tab"
                  aria-selected={leaderboardTab === 'activity'}
                  onClick={() => setLeaderboardTab('activity')}
                  className={`py-1 transition-colors whitespace-nowrap cursor-pointer ${
                    leaderboardTab === 'activity'
                      ? 'font-semibold text-pine-night dark:text-cream underline underline-offset-4'
                      : 'text-ink-muted dark:text-parchment/60 hover:text-pine-night dark:hover:text-cream'
                  }`}
                >
                  Активність
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={leaderboardTab === 'donors'}
                  onClick={() => setLeaderboardTab('donors')}
                  className={`py-1 transition-colors whitespace-nowrap cursor-pointer ${
                    leaderboardTab === 'donors'
                      ? 'font-semibold text-pine-night dark:text-cream underline underline-offset-4'
                      : 'text-ink-muted dark:text-parchment/60 hover:text-pine-night dark:hover:text-cream'
                  }`}
                >
                  Донатери
                </button>
              </div>

              <button
                type="button"
                onClick={onOpenLeaderboard}
                aria-label="Відкрити повний рейтинг"
                className="inline-flex items-center gap-0.5 py-1 text-xs font-medium text-ink-muted dark:text-parchment/80 hover:text-pine-night dark:hover:text-cream transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Усі</span>
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
            </div>
          </div>

          <div className="py-2">
            {loadingLeaderboard && !leaderboard ? (
              <p className="py-10 text-center text-xs text-ink-muted dark:text-parchment/60">
                Завантаження рейтингу...
              </p>
            ) : leaderboardError && !leaderboard ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-xs text-red-600 dark:text-red-400">{leaderboardError}</p>
                <button
                  type="button"
                  onClick={() => void fetchLeaderboard()}
                  className="text-xs font-medium text-pine-night dark:text-cream underline underline-offset-2 cursor-pointer"
                >
                  Спробувати знову
                </button>
              </div>
            ) : leaderboardTab === 'activity' ? (
              topActivity.length === 0 ? (
                <p className="py-10 text-center text-xs text-ink-muted dark:text-parchment/60">
                  Ще немає активності учасників
                </p>
              ) : (
                <ol className="space-y-0.5">
                  {topActivity.map((item) => {
                    const isCurrent = Boolean(
                      (leaderboard?.currentUserUid && leaderboard.currentUserUid === item.uid) ||
                        guestUser.uid === item.uid ||
                        (guestUser.firebaseUid && guestUser.firebaseUid === item.uid)
                    );
                    return (
                      <li
                        key={item.uid}
                        className={`flex items-center justify-between gap-2.5 py-1.5 px-1.5 rounded-md transition-colors ${
                          isCurrent
                            ? 'bg-ink/[0.05] dark:bg-white/[0.06]'
                            : 'hover:bg-ink/[0.03] dark:hover:bg-white/[0.03]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className={`w-5 text-xs font-mono tabular-nums text-right shrink-0 ${getRankNumberClass(
                              item.rank
                            )}`}
                          >
                            {item.rank}
                          </span>
                          <LeaderboardMiniAvatar photoUrl={item.photoUrl} />
                          <span className="text-[13px] font-medium text-pine-night dark:text-cream truncate">
                            {item.displayName}
                          </span>
                          <UserRankBadges badges={item.badges} size="xs" />
                          {isCurrent && (
                            <span className="text-[11px] text-pine dark:text-emerald-300 shrink-0">
                              · ви
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-mono tabular-nums text-ink-muted dark:text-parchment whitespace-nowrap shrink-0">
                          {item.points} б.
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )
            ) : topDonors.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-muted dark:text-parchment/60">
                Ще немає зареєстрованих донатів
              </p>
            ) : (
              <ol className="space-y-0.5">
                {topDonors.map((item) => {
                  const isCurrent = Boolean(
                    item.guestUid &&
                      (item.guestUid === guestUser.uid ||
                        (guestUser.firebaseUid && item.guestUid === guestUser.firebaseUid))
                  );
                  return (
                    <li
                      key={item.id}
                      className={`flex items-center justify-between gap-2.5 py-1.5 px-1.5 rounded-md transition-colors ${
                        isCurrent
                          ? 'bg-ink/[0.05] dark:bg-white/[0.06]'
                          : 'hover:bg-ink/[0.03] dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className={`w-5 text-xs font-mono tabular-nums text-right shrink-0 ${getRankNumberClass(
                            item.rank
                          )}`}
                        >
                          {item.rank}
                        </span>
                        <LeaderboardMiniAvatar photoUrl={item.photoUrl} />
                        <span className="text-[13px] font-medium text-pine-night dark:text-cream truncate">
                          {item.displayName}
                        </span>
                        <UserRankBadges badges={item.badges} size="xs" />
                        {isCurrent && (
                          <span className="text-[11px] text-pine dark:text-emerald-300 shrink-0">
                            · ви
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-mono tabular-nums text-ink-muted dark:text-parchment whitespace-nowrap shrink-0">
                        {item.totalAmountUah.toLocaleString('uk-UA')} ₴
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
