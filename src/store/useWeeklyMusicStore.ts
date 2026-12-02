import { create } from 'zustand';
import type { WeeklyMusicSelection, WeeklyMusicTrack } from '../types.ts';

export type WeeklyMusicRepeatMode = 'off' | 'all' | 'one';

export type PendingWeeklyMusicAction =
  | { type: 'toggleTrackInSelection'; selection: WeeklyMusicSelection; trackIndex: number }
  | { type: 'togglePlay' }
  | { type: 'nextTrack' }
  | { type: 'prevTrack' }
  | { type: 'seekTo'; ms: number }
  | { type: 'pause' }
  | { type: 'dismiss' };

let pendingWeeklyMusicActionsQueue: PendingWeeklyMusicAction[] = [];

export function consumePendingWeeklyMusicActions(): PendingWeeklyMusicAction[] {
  if (pendingWeeklyMusicActionsQueue.length === 0) return [];
  const drained = pendingWeeklyMusicActionsQueue;
  pendingWeeklyMusicActionsQueue = [];
  return drained;
}

export interface WeeklyMusicHandlers {
  toggleTrackInSelection: (selection: WeeklyMusicSelection, trackIndex: number) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (ms: number) => void;
  pause: () => void;
  dismiss: () => void;
}

interface WeeklyMusicState {
  engineRequested: boolean;
  minimizedVisible: boolean;
  playingSelectionId: string | null;
  playingPeriodLabel: string | null;
  playingTracks: WeeklyMusicTrack[];
  playingTrackIndex: number;
  isPlaying: boolean;
  isLoadingTrack: boolean;
  positionMs: number;
  durationMs: number;
  playerError: string | null;
  bootstrapSrc: string | null;
  repeatMode: WeeklyMusicRepeatMode;
  handlers: WeeklyMusicHandlers;
  setEngineRequested: (requested: boolean) => void;
  setMinimizedVisible: (visible: boolean) => void;
  setPlayingSelection: (
    selectionId: string | null,
    periodLabel: string | null,
    tracks: WeeklyMusicTrack[],
    trackIndex: number
  ) => void;
  setPlayingTrackIndex: (index: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setIsLoadingTrack: (loading: boolean) => void;
  setPositionMs: (ms: number) => void;
  setDurationMs: (ms: number) => void;
  setPlayerError: (err: string | null) => void;
  setBootstrapSrc: (src: string | null) => void;
  setRepeatMode: (mode: WeeklyMusicRepeatMode) => void;
  toggleRepeat: (trackCountHint?: number) => void;
  setHandlers: (handlers: WeeklyMusicHandlers) => void;
}

export const useWeeklyMusicStore = create<WeeklyMusicState>((set) => ({
  engineRequested: false,
  minimizedVisible: false,
  playingSelectionId: null,
  playingPeriodLabel: null,
  playingTracks: [],
  playingTrackIndex: 0,
  isPlaying: false,
  isLoadingTrack: false,
  positionMs: 0,
  durationMs: 0,
  playerError: null,
  bootstrapSrc: null,
  repeatMode: 'all',
  handlers: {
    toggleTrackInSelection: (selection, trackIndex) => {
      const tracks = selection.tracks ?? [];
      if (trackIndex < 0 || trackIndex >= tracks.length) return;
      pendingWeeklyMusicActionsQueue.push({
        type: 'toggleTrackInSelection',
        selection,
        trackIndex,
      });
      set({
        engineRequested: true,
        minimizedVisible: true,
        playingSelectionId: selection.id,
        playingPeriodLabel: selection.periodLabel,
        playingTracks: tracks,
        playingTrackIndex: trackIndex,
        isLoadingTrack: true,
        playerError: null,
      });
    },
    togglePlay: () => {
      pendingWeeklyMusicActionsQueue.push({ type: 'togglePlay' });
      set({ engineRequested: true, isLoadingTrack: true });
    },
    nextTrack: () => {
      pendingWeeklyMusicActionsQueue.push({ type: 'nextTrack' });
      set({ engineRequested: true, isLoadingTrack: true });
    },
    prevTrack: () => {
      pendingWeeklyMusicActionsQueue.push({ type: 'prevTrack' });
      set({ engineRequested: true, isLoadingTrack: true });
    },
    seekTo: (ms) => {
      pendingWeeklyMusicActionsQueue.push({ type: 'seekTo', ms });
      set({ positionMs: ms });
    },
    pause: () => {
      pendingWeeklyMusicActionsQueue = pendingWeeklyMusicActionsQueue.filter(
        (action) => action.type === 'dismiss'
      );
      set({ isPlaying: false, isLoadingTrack: false });
    },
    dismiss: () => {
      pendingWeeklyMusicActionsQueue = [];
      set({
        minimizedVisible: false,
        isPlaying: false,
        isLoadingTrack: false,
        positionMs: 0,
        durationMs: 0,
        playerError: null,
        bootstrapSrc: null,
      });
    },
  },

  setEngineRequested: (engineRequested) => set({ engineRequested }),
  setMinimizedVisible: (minimizedVisible) => set({ minimizedVisible }),
  setPlayingSelection: (playingSelectionId, playingPeriodLabel, playingTracks, playingTrackIndex) =>
    set({ playingSelectionId, playingPeriodLabel, playingTracks, playingTrackIndex }),
  setPlayingTrackIndex: (playingTrackIndex) => set({ playingTrackIndex }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setIsLoadingTrack: (isLoadingTrack) => set({ isLoadingTrack }),
  setPositionMs: (positionMs) => set({ positionMs }),
  setDurationMs: (durationMs) => set({ durationMs }),
  setPlayerError: (playerError) => set({ playerError }),
  setBootstrapSrc: (bootstrapSrc) => set({ bootstrapSrc }),
  setRepeatMode: (repeatMode) => set({ repeatMode }),
  toggleRepeat: (trackCountHint) =>
    set((state) => {
      const count =
        state.playingTracks.length > 0 ? state.playingTracks.length : (trackCountHint ?? 0);
      let nextMode: WeeklyMusicRepeatMode;
      if (count <= 1) {
        nextMode = state.repeatMode === 'off' ? 'one' : 'off';
      } else {
        nextMode =
          state.repeatMode === 'off'
            ? 'all'
            : state.repeatMode === 'all'
              ? 'one'
              : 'off';
      }
      return { repeatMode: nextMode };
    }),
  setHandlers: (handlers) => set({ handlers }),
}));
