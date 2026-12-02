import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../store/useAuthStore.ts';
import { useCatalogStore } from '../store/useCatalogStore.ts';
import { useRadioStore } from '../store/useRadioStore.ts';
import {
  consumePendingWeeklyMusicActions,
  useWeeklyMusicStore,
} from '../store/useWeeklyMusicStore.ts';
import type { WeeklyMusicSelection, WeeklyMusicTrack } from '../types.ts';
import { resolveClientGuestToken } from '../utils/guestToken.ts';
import {
  getSoundCloudPlayerSrc,
  loadSoundCloudWidgetApi,
  type SCPlayProgressPayload,
  type SCWidgetInstance,
} from '../utils/soundcloudWidget.ts';

function getTrackEmbedUrl(track?: WeeklyMusicTrack | null): string | null {
  if (!track) return null;
  return track.embedTargetUrl || track.soundcloudUrl || null;
}

export const WeeklyMusicPlayerEngine = memo(function WeeklyMusicPlayerEngine() {
  const playingSelectionId = useWeeklyMusicStore((s) => s.playingSelectionId);
  const playingTracks = useWeeklyMusicStore((s) => s.playingTracks);
  const playingTrackIndex = useWeeklyMusicStore((s) => s.playingTrackIndex);
  const isPlaying = useWeeklyMusicStore((s) => s.isPlaying);
  const isLoadingTrack = useWeeklyMusicStore((s) => s.isLoadingTrack);
  const bootstrapSrc = useWeeklyMusicStore((s) => s.bootstrapSrc);

  const setMinimizedVisible = useWeeklyMusicStore((s) => s.setMinimizedVisible);
  const setPlayingSelection = useWeeklyMusicStore((s) => s.setPlayingSelection);
  const setPlayingTrackIndex = useWeeklyMusicStore((s) => s.setPlayingTrackIndex);
  const setIsPlaying = useWeeklyMusicStore((s) => s.setIsPlaying);
  const setIsLoadingTrack = useWeeklyMusicStore((s) => s.setIsLoadingTrack);
  const setPositionMs = useWeeklyMusicStore((s) => s.setPositionMs);
  const setDurationMs = useWeeklyMusicStore((s) => s.setDurationMs);
  const setPlayerError = useWeeklyMusicStore((s) => s.setPlayerError);
  const setBootstrapSrc = useWeeklyMusicStore((s) => s.setBootstrapSrc);
  const setHandlers = useWeeklyMusicStore((s) => s.setHandlers);

  const [iframeReloadKey, setIframeReloadKey] = useState(0);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const widgetRef = useRef<SCWidgetInstance | null>(null);
  const widgetReadyRef = useRef(false);
  const bootstrapInFlightRef = useRef(false);
  const loadInProgressRef = useRef(false);
  const loadedUrlRef = useRef<string | null>(null);
  const pendingAutoPlayRef = useRef(false);
  const finishingTransitionUntilRef = useRef(0);
  const finishHandledUntilRef = useRef(0);
  const userInitiatedPauseRef = useRef(false);
  const lastPlayAttemptAtRef = useRef(0);
  const playConfirmedProgressRef = useRef(false);
  const playBounceRetryRef = useRef(0);
  const consecutiveErrorsRef = useRef(0);
  const durationMsRef = useRef(0);
  const lastProgressPositionRef = useRef(0);
  const lastRelativePositionRef = useRef(0);
  const pendingPlayTimerRef = useRef<number | null>(null);
  const recordedSelectionViewsRef = useRef<Set<string>>(new Set());
  const inFlightSelectionViewsRef = useRef<Set<string>>(new Set());

  const bootstrapSrcRef = useRef(bootstrapSrc);
  bootstrapSrcRef.current = bootstrapSrc;
  const playingSelectionIdRef = useRef(playingSelectionId);
  playingSelectionIdRef.current = playingSelectionId;
  const playingTracksRef = useRef(playingTracks);
  playingTracksRef.current = playingTracks;
  const playingTrackIndexRef = useRef(playingTrackIndex);
  playingTrackIndexRef.current = playingTrackIndex;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const clearPendingPlayTimer = useCallback(() => {
    if (pendingPlayTimerRef.current !== null) {
      window.clearTimeout(pendingPlayTimerRef.current);
      pendingPlayTimerRef.current = null;
    }
  }, []);

  const pauseRadioIfActive = useCallback(() => {
    useRadioStore.getState().handlers.pauseRadio();
  }, []);

  const recordSelectionView = useCallback((selectionId: string | null | undefined) => {
    if (!selectionId) return;
    const guestUid = useAuthStore.getState().guestUser?.uid;
    if (!guestUid) return;
    const dedupeKey = `${guestUid}:${selectionId}`;
    if (
      recordedSelectionViewsRef.current.has(dedupeKey) ||
      inFlightSelectionViewsRef.current.has(dedupeKey)
    ) {
      return;
    }
    inFlightSelectionViewsRef.current.add(dedupeKey);

    void (async () => {
      try {
        const postView = async (token: string | null) => {
          const headers: Record<string, string> = {
            'X-Requested-With': 'XMLHttpRequest',
          };
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
          return fetch(`/api/weekly-music/${encodeURIComponent(selectionId)}/view`, {
            method: 'POST',
            credentials: 'include',
            headers,
          });
        };

        let token = await resolveClientGuestToken(false);
        let res = await postView(token);
        if (res.status === 401) {
          const refreshed = await resolveClientGuestToken(true);
          if (refreshed && refreshed !== token) {
            token = refreshed;
            res = await postView(token);
          }
        }
        if (res.ok) {
          recordedSelectionViewsRef.current.add(dedupeKey);
          const data = (await res.json()) as { viewsCount?: unknown };
          if (typeof data.viewsCount === 'number' && Number.isFinite(data.viewsCount)) {
            const nextCount = data.viewsCount;
            useCatalogStore.getState().setWeeklyMusicSelectionViews(selectionId, nextCount);
            const radioState = useRadioStore.getState();
            if (Array.isArray(radioState.firestoreWeeklyMusic)) {
              radioState.setFirestoreWeeklyMusic(
                radioState.firestoreWeeklyMusic.map((sel) =>
                  sel.id === selectionId ? { ...sel, viewsCount: nextCount } : sel
                )
              );
            }
          }
        } else if (res.status === 404) {
          recordedSelectionViewsRef.current.add(dedupeKey);
        }
      } catch {
        // Ignore transient network errors so user playback is unaffected
      } finally {
        inFlightSelectionViewsRef.current.delete(dedupeKey);
      }
    })();
  }, []);

  const scheduleDelayedPlay = useCallback(
    (widget: SCWidgetInstance, expectedUrl: string, delayMs = 100) => {
      clearPendingPlayTimer();
      pendingPlayTimerRef.current = window.setTimeout(() => {
        pendingPlayTimerRef.current = null;
        if (
          widgetRef.current !== widget ||
          loadedUrlRef.current !== expectedUrl ||
          !pendingAutoPlayRef.current ||
          isPlayingRef.current ||
          userInitiatedPauseRef.current
        ) {
          return;
        }
        lastPlayAttemptAtRef.current = Date.now();
        try {
          widget.play();
        } catch {
          pendingAutoPlayRef.current = false;
          setIsLoadingTrack(false);
          setPlayerError('Не вдалося запустити трек — відкрийте на SoundCloud.');
        }
      }, delayMs);
    },
    [clearPendingPlayTimer, setIsLoadingTrack, setPlayerError]
  );

  const bootstrapIframe = useCallback(
    (targetUrl: string, autoPlay: boolean, forceRemount = false) => {
      const src = getSoundCloudPlayerSrc(targetUrl, autoPlay);
      if (!src) return;
      clearPendingPlayTimer();
      loadInProgressRef.current = false;
      loadedUrlRef.current = targetUrl;
      pendingAutoPlayRef.current = autoPlay;
      durationMsRef.current = 0;
      lastProgressPositionRef.current = 0;
      lastRelativePositionRef.current = 0;
      if (autoPlay) {
        userInitiatedPauseRef.current = false;
        lastPlayAttemptAtRef.current = Date.now();
        playConfirmedProgressRef.current = false;
        playBounceRetryRef.current = 0;
        pauseRadioIfActive();
        setIsLoadingTrack(true);
      }
      if (forceRemount) {
        widgetReadyRef.current = false;
        widgetRef.current = null;
        setIframeReloadKey((n) => n + 1);
      }
      if (bootstrapInFlightRef.current) return;
      bootstrapInFlightRef.current = true;
      void loadSoundCloudWidgetApi()
        .then(() => {
          bootstrapInFlightRef.current = false;
          const latestTarget = loadedUrlRef.current || targetUrl;
          const latestSrc = getSoundCloudPlayerSrc(latestTarget, pendingAutoPlayRef.current);
          if (latestSrc) {
            setBootstrapSrc(latestSrc);
          }
        })
        .catch(() => {
          bootstrapInFlightRef.current = false;
          pendingAutoPlayRef.current = false;
          setIsLoadingTrack(false);
          setPlayerError('Не вдалося завантажити плеєр SoundCloud.');
        });
    },
    [clearPendingPlayTimer, pauseRadioIfActive, setBootstrapSrc, setIsLoadingTrack, setPlayerError]
  );

  const loadTrackIntoWidget = useCallback(
    (targetUrl: string, autoPlay: boolean) => {
      clearPendingPlayTimer();
      durationMsRef.current = 0;
      lastProgressPositionRef.current = 0;
      lastRelativePositionRef.current = 0;
      const widget = widgetRef.current;
      if (!widget || !widgetReadyRef.current) {
        loadedUrlRef.current = targetUrl;
        pendingAutoPlayRef.current = autoPlay;
        if (autoPlay) {
          userInitiatedPauseRef.current = false;
          lastPlayAttemptAtRef.current = Date.now();
          playConfirmedProgressRef.current = false;
          playBounceRetryRef.current = 0;
          pauseRadioIfActive();
          setIsLoadingTrack(true);
        }
        return;
      }

      loadInProgressRef.current = true;
      widgetReadyRef.current = false;
      loadedUrlRef.current = targetUrl;
      pendingAutoPlayRef.current = autoPlay;
      if (autoPlay) {
        userInitiatedPauseRef.current = false;
        lastPlayAttemptAtRef.current = Date.now();
        playConfirmedProgressRef.current = false;
        playBounceRetryRef.current = 0;
        pauseRadioIfActive();
      }
      setIsLoadingTrack(true);
      setPositionMs(0);
      setDurationMs(0);
      setPlayerError(null);
      widget.load(targetUrl, {
        auto_play: autoPlay,
        hide_related: true,
        show_comments: false,
        show_user: true,
        show_reposts: false,
        show_teaser: false,
        show_artwork: true,
        visual: false,
        buying: false,
        sharing: false,
        download: false,
        callback: () => {
          if (widgetRef.current !== widget || loadedUrlRef.current !== targetUrl) {
            return;
          }
          loadInProgressRef.current = false;
          widgetReadyRef.current = true;
          widget.setVolume(85);
          widget.getDuration((dur) => {
            if (widgetRef.current !== widget || loadedUrlRef.current !== targetUrl) return;
            if (Number.isFinite(dur) && dur > 0) {
              durationMsRef.current = dur;
              setDurationMs(dur);
            }
          });
          if (autoPlay || pendingAutoPlayRef.current) {
            pauseRadioIfActive();
            setIsLoadingTrack(true);
            scheduleDelayedPlay(widget, targetUrl, 100);
          } else {
            setIsLoadingTrack(false);
          }
        },
      });
    },
    [
      clearPendingPlayTimer,
      pauseRadioIfActive,
      scheduleDelayedPlay,
      setDurationMs,
      setIsLoadingTrack,
      setPlayerError,
      setPositionMs,
    ]
  );

  const playTrackFromList = useCallback(
    (
      selectionId: string,
      periodLabel: string | null,
      tracks: WeeklyMusicTrack[],
      index: number
    ) => {
      if (index < 0 || index >= tracks.length) return;
      const track = tracks[index];
      const targetUrl = getTrackEmbedUrl(track);
      if (!targetUrl) return;

      recordSelectionView(selectionId);
      finishingTransitionUntilRef.current = Date.now() + 2500;
      playingSelectionIdRef.current = selectionId;
      playingTracksRef.current = tracks;
      playingTrackIndexRef.current = index;
      setMinimizedVisible(true);
      setPlayingSelection(selectionId, periodLabel, tracks, index);
      setPositionMs(0);
      setDurationMs(0);
      setPlayerError(null);
      pauseRadioIfActive();

      if (!bootstrapSrcRef.current) {
        bootstrapIframe(targetUrl, true);
      } else {
        loadTrackIntoWidget(targetUrl, true);
      }
    },
    [
      bootstrapIframe,
      loadTrackIntoWidget,
      pauseRadioIfActive,
      recordSelectionView,
      setDurationMs,
      setMinimizedVisible,
      setPlayerError,
      setPlayingSelection,
      setPositionMs,
    ]
  );

  const handleToggleTrackInSelection = useCallback(
    (selection: WeeklyMusicSelection, trackIndex: number) => {
      const tracks = selection.tracks ?? [];
      if (trackIndex < 0 || trackIndex >= tracks.length) return;
      consecutiveErrorsRef.current = 0;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        playingSelectionIdRef.current = selection.id;
        playingTracksRef.current = tracks;
        playingTrackIndexRef.current = trackIndex;
        setMinimizedVisible(true);
        setPlayingSelection(selection.id, selection.periodLabel, tracks, trackIndex);
        setPlayerError('Для прослуховування з SoundCloud потрібен інтернет.');
        return;
      }

      const isSameTrack =
        playingSelectionIdRef.current === selection.id &&
        playingTrackIndexRef.current === trackIndex;

      if (isSameTrack) {
        const widget = widgetRef.current;
        if (bootstrapSrcRef.current && widget && widgetReadyRef.current) {
          if (isPlayingRef.current || pendingAutoPlayRef.current) {
            clearPendingPlayTimer();
            pendingAutoPlayRef.current = false;
            userInitiatedPauseRef.current = true;
            widget.pause();
            setIsPlaying(false);
            setIsLoadingTrack(false);
          } else {
            recordSelectionView(selection.id);
            pauseRadioIfActive();
            userInitiatedPauseRef.current = false;
            lastPlayAttemptAtRef.current = Date.now();
            playConfirmedProgressRef.current = false;
            playBounceRetryRef.current = 0;
            pendingAutoPlayRef.current = true;
            setMinimizedVisible(true);
            setIsLoadingTrack(true);
            setPlayerError(null);
            try {
              widget.play();
            } catch {
              pendingAutoPlayRef.current = false;
              setIsLoadingTrack(false);
              setPlayerError('Не вдалося запустити трек.');
            }
          }
          return;
        }
        playTrackFromList(selection.id, selection.periodLabel, tracks, trackIndex);
        return;
      }

      playTrackFromList(selection.id, selection.periodLabel, tracks, trackIndex);
    },
    [
      clearPendingPlayTimer,
      pauseRadioIfActive,
      playTrackFromList,
      recordSelectionView,
      setIsLoadingTrack,
      setIsPlaying,
      setMinimizedVisible,
      setPlayerError,
      setPlayingSelection,
    ]
  );

  const handleTogglePlay = useCallback(() => {
    const tracks = playingTracksRef.current;
    const idx = playingTrackIndexRef.current;
    const activeTrack = tracks[idx] ?? null;
    const targetUrl = getTrackEmbedUrl(activeTrack);
    if (!targetUrl) return;

    consecutiveErrorsRef.current = 0;
    setPlayerError(null);
    const widget = widgetRef.current;
    if (bootstrapSrcRef.current && widget && widgetReadyRef.current) {
      if (isPlayingRef.current || pendingAutoPlayRef.current) {
        clearPendingPlayTimer();
        pendingAutoPlayRef.current = false;
        userInitiatedPauseRef.current = true;
        widget.pause();
        setIsPlaying(false);
        setIsLoadingTrack(false);
      } else {
        recordSelectionView(playingSelectionIdRef.current);
        pauseRadioIfActive();
        userInitiatedPauseRef.current = false;
        lastPlayAttemptAtRef.current = Date.now();
        playConfirmedProgressRef.current = false;
        playBounceRetryRef.current = 0;
        pendingAutoPlayRef.current = true;
        setMinimizedVisible(true);
        setIsLoadingTrack(true);
        try {
          widget.play();
        } catch {
          pendingAutoPlayRef.current = false;
          setIsLoadingTrack(false);
          setPlayerError('Не вдалося запустити трек.');
        }
      }
      return;
    }

    if (playingSelectionIdRef.current) {
      playTrackFromList(
        playingSelectionIdRef.current,
        useWeeklyMusicStore.getState().playingPeriodLabel,
        tracks,
        idx
      );
    }
  }, [
    clearPendingPlayTimer,
    pauseRadioIfActive,
    playTrackFromList,
    recordSelectionView,
    setIsLoadingTrack,
    setIsPlaying,
    setMinimizedVisible,
    setPlayerError,
  ]);

  const handleNextTrack = useCallback(() => {
    const tracks = playingTracksRef.current;
    const selId = playingSelectionIdRef.current;
    if (!selId || tracks.length === 0) return;
    consecutiveErrorsRef.current = 0;
    const nextIdx = (playingTrackIndexRef.current + 1) % tracks.length;
    playTrackFromList(
      selId,
      useWeeklyMusicStore.getState().playingPeriodLabel,
      tracks,
      nextIdx
    );
  }, [playTrackFromList]);

  const handlePrevTrack = useCallback(() => {
    const tracks = playingTracksRef.current;
    const selId = playingSelectionIdRef.current;
    if (!selId || tracks.length === 0) return;
    consecutiveErrorsRef.current = 0;
    const prevIdx = (playingTrackIndexRef.current - 1 + tracks.length) % tracks.length;
    playTrackFromList(
      selId,
      useWeeklyMusicStore.getState().playingPeriodLabel,
      tracks,
      prevIdx
    );
  }, [playTrackFromList]);

  const handleSeekTo = useCallback(
    (ms: number) => {
      setPositionMs(ms);
      lastProgressPositionRef.current = ms;
      if (widgetRef.current && widgetReadyRef.current) {
        try {
          widgetRef.current.seekTo(ms);
        } catch {
          // Ignore seek errors
        }
      }
    },
    [setPositionMs]
  );

  const handlePause = useCallback(() => {
    clearPendingPlayTimer();
    pendingAutoPlayRef.current = false;
    userInitiatedPauseRef.current = true;
    setIsPlaying(false);
    setIsLoadingTrack(false);
    if (widgetRef.current && widgetReadyRef.current) {
      try {
        widgetRef.current.pause();
      } catch {
        // Ignore pause errors
      }
    }
  }, [clearPendingPlayTimer, setIsLoadingTrack, setIsPlaying]);

  const handleDismiss = useCallback(() => {
    clearPendingPlayTimer();
    pendingAutoPlayRef.current = false;
    loadInProgressRef.current = false;
    widgetReadyRef.current = false;
    loadedUrlRef.current = null;
    userInitiatedPauseRef.current = false;
    playConfirmedProgressRef.current = false;
    durationMsRef.current = 0;
    lastProgressPositionRef.current = 0;
    lastRelativePositionRef.current = 0;
    consecutiveErrorsRef.current = 0;
    if (widgetRef.current) {
      try {
        widgetRef.current.pause();
      } catch {
        // Ignore pause errors
      }
    }
    widgetRef.current = null;
    setBootstrapSrc(null);
    setMinimizedVisible(false);
    setIsPlaying(false);
    setIsLoadingTrack(false);
    setPositionMs(0);
    setDurationMs(0);
    setPlayerError(null);
  }, [
    clearPendingPlayTimer,
    setBootstrapSrc,
    setDurationMs,
    setIsLoadingTrack,
    setIsPlaying,
    setMinimizedVisible,
    setPlayerError,
    setPositionMs,
  ]);

  useEffect(() => {
    const nextHandlers = {
      toggleTrackInSelection: handleToggleTrackInSelection,
      togglePlay: handleTogglePlay,
      nextTrack: handleNextTrack,
      prevTrack: handlePrevTrack,
      seekTo: handleSeekTo,
      pause: handlePause,
      dismiss: handleDismiss,
    };
    setHandlers(nextHandlers);
    const pending = consumePendingWeeklyMusicActions();
    for (const action of pending) {
      if (action.type === 'toggleTrackInSelection') {
        nextHandlers.toggleTrackInSelection(action.selection, action.trackIndex);
      } else if (action.type === 'togglePlay') {
        nextHandlers.togglePlay();
      } else if (action.type === 'nextTrack') {
        nextHandlers.nextTrack();
      } else if (action.type === 'prevTrack') {
        nextHandlers.prevTrack();
      } else if (action.type === 'seekTo') {
        nextHandlers.seekTo(action.ms);
      } else if (action.type === 'pause') {
        nextHandlers.pause();
      } else if (action.type === 'dismiss') {
        nextHandlers.dismiss();
      }
    }
  }, [
    setHandlers,
    handleToggleTrackInSelection,
    handleTogglePlay,
    handleNextTrack,
    handlePrevTrack,
    handleSeekTo,
    handlePause,
    handleDismiss,
  ]);

  const bootstrapIframeRef = useRef(bootstrapIframe);
  bootstrapIframeRef.current = bootstrapIframe;
  const playTrackFromListRef = useRef(playTrackFromList);
  playTrackFromListRef.current = playTrackFromList;
  const loadTrackIntoWidgetRef = useRef(loadTrackIntoWidget);
  loadTrackIntoWidgetRef.current = loadTrackIntoWidget;
  const pauseRadioIfActiveRef = useRef(pauseRadioIfActive);
  pauseRadioIfActiveRef.current = pauseRadioIfActive;
  const scheduleDelayedPlayRef = useRef(scheduleDelayedPlay);
  scheduleDelayedPlayRef.current = scheduleDelayedPlay;

  useEffect(() => {
    if (!isLoadingTrack) return;
    const retryTimer = window.setTimeout(() => {
      if (isPlayingRef.current || !pendingAutoPlayRef.current || userInitiatedPauseRef.current) {
        return;
      }
      const targetUrl =
        loadedUrlRef.current ||
        getTrackEmbedUrl(playingTracksRef.current[playingTrackIndexRef.current]);
      if (!targetUrl) return;
      if (widgetRef.current && widgetReadyRef.current) {
        lastPlayAttemptAtRef.current = Date.now();
        try {
          widgetRef.current.play();
          return;
        } catch {
          // Fall through to clean iframe reload
        }
      }
      bootstrapIframeRef.current(targetUrl, true, true);
    }, 4500);

    const failTimer = window.setTimeout(() => {
      if (isPlayingRef.current) return;
      const tracks = playingTracksRef.current;
      const curIdx = playingTrackIndexRef.current;
      const selId = playingSelectionIdRef.current;
      if (
        pendingAutoPlayRef.current &&
        !userInitiatedPauseRef.current &&
        selId &&
        tracks.length > 1 &&
        consecutiveErrorsRef.current < tracks.length - 1
      ) {
        consecutiveErrorsRef.current += 1;
        const nextIdx = (curIdx + 1) % tracks.length;
        setPlayingTrackIndex(nextIdx);
        playTrackFromListRef.current(
          selId,
          useWeeklyMusicStore.getState().playingPeriodLabel,
          tracks,
          nextIdx
        );
        return;
      }
      pendingAutoPlayRef.current = false;
      setIsLoadingTrack(false);
      setPlayerError('Не вдалося запустити трек — відкрийте на SoundCloud.');
    }, 10500);

    return () => {
      window.clearTimeout(retryTimer);
      window.clearTimeout(failTimer);
    };
  }, [
    isLoadingTrack,
    playingSelectionId,
    playingTrackIndex,
    setIsLoadingTrack,
    setPlayerError,
    setPlayingTrackIndex,
  ]);

  useEffect(() => {
    if (!bootstrapSrc || !iframeRef.current) return;
    let cancelled = false;
    let widget: SCWidgetInstance | null = null;
    let scEvents: {
      READY: string;
      PLAY: string;
      PAUSE: string;
      FINISH: string;
      PLAY_PROGRESS: string;
      ERROR: string;
    } | null = null;

    const advanceAfterTrackEnded = () => {
      if (cancelled) return;
      const now = Date.now();
      if (now < finishHandledUntilRef.current) return;
      finishHandledUntilRef.current = now + 1200;
      finishingTransitionUntilRef.current = now + 2600;
      clearPendingPlayTimer();
      setIsPlaying(false);
      setPositionMs(0);
      lastProgressPositionRef.current = 0;
      lastRelativePositionRef.current = 0;
      playConfirmedProgressRef.current = false;
      userInitiatedPauseRef.current = false;

      const mode = useWeeklyMusicStore.getState().repeatMode;
      const tracks = playingTracksRef.current;
      const curIdx = playingTrackIndexRef.current;
      const selId = playingSelectionIdRef.current;

      const replayCurrentViaWidget = () => {
        if (widget && widgetReadyRef.current) {
          pendingAutoPlayRef.current = true;
          lastPlayAttemptAtRef.current = Date.now();
          pauseRadioIfActiveRef.current();
          setIsLoadingTrack(true);
          try {
            widget.seekTo(0);
            const activeTargetUrl =
              loadedUrlRef.current || getTrackEmbedUrl(tracks[curIdx]) || '';
            scheduleDelayedPlayRef.current(widget, activeTargetUrl, 100);
            return true;
          } catch {
            return false;
          }
        }
        return false;
      };

      if (mode === 'one' && selId && tracks[curIdx]) {
        if (replayCurrentViaWidget()) return;
        playTrackFromListRef.current(
          selId,
          useWeeklyMusicStore.getState().playingPeriodLabel,
          tracks,
          curIdx
        );
        return;
      }

      const nextIdx = curIdx + 1;
      if (selId && nextIdx < tracks.length) {
        pendingAutoPlayRef.current = true;
        playingTrackIndexRef.current = nextIdx;
        setPlayingTrackIndex(nextIdx);
        playTrackFromListRef.current(
          selId,
          useWeeklyMusicStore.getState().playingPeriodLabel,
          tracks,
          nextIdx
        );
      } else if (mode === 'all' && selId && tracks.length > 0) {
        if (tracks.length === 1 && replayCurrentViaWidget()) {
          return;
        }
        pendingAutoPlayRef.current = true;
        playingTrackIndexRef.current = 0;
        setPlayingTrackIndex(0);
        playTrackFromListRef.current(
          selId,
          useWeeklyMusicStore.getState().playingPeriodLabel,
          tracks,
          0
        );
      } else {
        pendingAutoPlayRef.current = false;
        setIsLoadingTrack(false);
      }
    };

    loadSoundCloudWidgetApi()
      .then((WidgetFactory) => {
        if (cancelled || !iframeRef.current) return;
        scEvents = WidgetFactory.Events;
        widget = WidgetFactory(iframeRef.current);
        widgetRef.current = widget;

        widget.bind(scEvents.READY, () => {
          if (cancelled || !widget) return;
          // When widget.load() is driving track switching, let its completion callback take over cleanly
          if (loadInProgressRef.current) return;

          widgetReadyRef.current = true;
          widget.setVolume(85);
          widget.getDuration((dur) => {
            if (!cancelled && Number.isFinite(dur) && dur > 0) {
              durationMsRef.current = dur;
              setDurationMs(dur);
            }
          });
          const desired = playingTracksRef.current[playingTrackIndexRef.current];
          const desiredUrl = getTrackEmbedUrl(desired);
          if (desiredUrl && desiredUrl !== loadedUrlRef.current) {
            loadTrackIntoWidgetRef.current(desiredUrl, pendingAutoPlayRef.current);
          } else if (pendingAutoPlayRef.current && desiredUrl) {
            pauseRadioIfActiveRef.current();
            scheduleDelayedPlayRef.current(widget, desiredUrl, 80);
          } else {
            setIsLoadingTrack(false);
          }
        });

        widget.bind(scEvents.PLAY, () => {
          if (cancelled || !widget) return;
          clearPendingPlayTimer();
          pendingAutoPlayRef.current = false;
          userInitiatedPauseRef.current = false;
          playBounceRetryRef.current = 0;
          consecutiveErrorsRef.current = 0;
          recordSelectionView(playingSelectionIdRef.current);
          pauseRadioIfActiveRef.current();
          setIsPlaying(true);
          setIsLoadingTrack(false);
          setPlayerError(null);
          try {
            widget.setVolume(85);
          } catch {
            // Ignore setVolume errors
          }
          widget.getDuration((dur) => {
            if (!cancelled && Number.isFinite(dur) && dur > 0) {
              durationMsRef.current = dur;
              setDurationMs(dur);
            }
          });
        });

        widget.bind(scEvents.PAUSE, () => {
          if (cancelled) return;
          if (!widgetReadyRef.current || Date.now() < finishingTransitionUntilRef.current) {
            return;
          }

          const nearTrackEnd =
            !userInitiatedPauseRef.current &&
            durationMsRef.current > 3000 &&
            (lastProgressPositionRef.current >= durationMsRef.current - 1200 ||
              lastRelativePositionRef.current >= 0.99);
          if (nearTrackEnd) {
            advanceAfterTrackEnded();
            return;
          }

          const bouncedOnStart =
            !userInitiatedPauseRef.current &&
            (pendingAutoPlayRef.current ||
              (!playConfirmedProgressRef.current && Date.now() - lastPlayAttemptAtRef.current < 2400));
          if (bouncedOnStart) {
            const activeUrl =
              loadedUrlRef.current ||
              getTrackEmbedUrl(playingTracksRef.current[playingTrackIndexRef.current]);
            if (widget && activeUrl && playBounceRetryRef.current < 1) {
              playBounceRetryRef.current += 1;
              pendingAutoPlayRef.current = true;
              setIsPlaying(false);
              setIsLoadingTrack(true);
              scheduleDelayedPlayRef.current(widget, activeUrl, 180);
              return;
            }
            if (activeUrl && playBounceRetryRef.current === 1) {
              playBounceRetryRef.current += 1;
              pendingAutoPlayRef.current = true;
              setIsPlaying(false);
              setIsLoadingTrack(true);
              bootstrapIframeRef.current(activeUrl, true, true);
              return;
            }
          }

          pendingAutoPlayRef.current = false;
          userInitiatedPauseRef.current = false;
          setIsPlaying(false);
          setIsLoadingTrack(false);
        });

        widget.bind(scEvents.FINISH, () => {
          advanceAfterTrackEnded();
        });

        widget.bind(scEvents.PLAY_PROGRESS, (rawPayload?: unknown) => {
          if (cancelled || !rawPayload || typeof rawPayload !== 'object') return;
          const p = rawPayload as SCPlayProgressPayload;
          if (Number.isFinite(p.currentPosition)) {
            lastProgressPositionRef.current = p.currentPosition;
            if (p.currentPosition > 120) {
              playConfirmedProgressRef.current = true;
              playBounceRetryRef.current = 0;
              consecutiveErrorsRef.current = 0;
            }
            setPositionMs(p.currentPosition);
          }
          if (typeof p.relativePosition === 'number' && Number.isFinite(p.relativePosition)) {
            lastRelativePositionRef.current = p.relativePosition;
          }
        });

        widget.bind(scEvents.ERROR, () => {
          if (cancelled) return;
          const tracks = playingTracksRef.current;
          const curIdx = playingTrackIndexRef.current;
          const selId = playingSelectionIdRef.current;
          if (
            (pendingAutoPlayRef.current || isPlayingRef.current) &&
            selId &&
            tracks.length > 1 &&
            consecutiveErrorsRef.current < tracks.length - 1
          ) {
            consecutiveErrorsRef.current += 1;
            pendingAutoPlayRef.current = true;
            const nextIdx = (curIdx + 1) % tracks.length;
            playingTrackIndexRef.current = nextIdx;
            setPlayingTrackIndex(nextIdx);
            playTrackFromListRef.current(
              selId,
              useWeeklyMusicStore.getState().playingPeriodLabel,
              tracks,
              nextIdx
            );
            return;
          }
          pendingAutoPlayRef.current = false;
          setIsPlaying(false);
          setIsLoadingTrack(false);
          setPlayerError('Не вдалося запустити трек — відкрийте на SoundCloud.');
        });
      })
      .catch(() => {
        if (cancelled) return;
        pendingAutoPlayRef.current = false;
        setIsLoadingTrack(false);
        setPlayerError('Не вдалося завантажити плеєр SoundCloud.');
      });

    return () => {
      cancelled = true;
      clearPendingPlayTimer();
      loadInProgressRef.current = false;
      widgetReadyRef.current = false;
      if (widget && scEvents) {
        try {
          widget.unbind(scEvents.READY);
          widget.unbind(scEvents.PLAY);
          widget.unbind(scEvents.PAUSE);
          widget.unbind(scEvents.FINISH);
          widget.unbind(scEvents.PLAY_PROGRESS);
          widget.unbind(scEvents.ERROR);
        } catch {
          // Ignore cleanup errors
        }
      }
      widgetRef.current = null;
    };
  }, [
    bootstrapSrc,
    iframeReloadKey,
    clearPendingPlayTimer,
    recordSelectionView,
    setDurationMs,
    setIsLoadingTrack,
    setIsPlaying,
    setPlayerError,
    setPlayingTrackIndex,
    setPositionMs,
  ]);

  if (!bootstrapSrc) return null;

  return (
    <iframe
      key={iframeReloadKey}
      ref={iframeRef}
      title="SoundCloud monthly selection player"
      src={bootstrapSrc}
      allow="autoplay; encrypted-media; fullscreen"
      aria-hidden="true"
      tabIndex={-1}
      className="fixed bottom-0 right-0 w-[300px] h-[166px] opacity-[0.01] pointer-events-none z-0"
    />
  );
});
