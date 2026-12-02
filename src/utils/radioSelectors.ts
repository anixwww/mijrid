import { useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '../store/useAuthStore.ts';
import { useCatalogStore } from '../store/useCatalogStore.ts';
import { useRadioStore } from '../store/useRadioStore.ts';
import type { GuestUser, RadioStationId, RadioTrack } from '../types.ts';
import {
  annotateAllRadioTracksWithRepertoire,
  getAllStationTracksOrdered,
  getRadioDailyDateKey,
  getSavedRadioTracks,
  selectRadioStationRepertoire,
} from './radioRepertoire.ts';

export function useRadioDailyDateKey(): string {
  const [dateKey, setDateKey] = useState<string>(() => getRadioDailyDateKey());

  useEffect(() => {
    const syncDateKey = () => {
      const next = getRadioDailyDateKey();
      setDateKey((prev) => (prev === next ? prev : next));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncDateKey();
      }
    };
    const intervalId = window.setInterval(syncDateKey, 60_000);
    window.addEventListener('focus', syncDateKey);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', syncDateKey);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return dateKey;
}

export function buildAllRadioTracks(
  firestoreRadioTracks: RadioTrack[] | null,
  hasHydratedFirestoreRadio: boolean,
  serverTracks: RadioTrack[],
  guestUser: GuestUser | null,
  dateKey: string = getRadioDailyDateKey()
): RadioTrack[] {
  const serverById = new Map(serverTracks.map((t) => [t.id, t]));
  const likedSet = new Set(guestUser?.likedRadioTrackIds ?? []);
  const baseTracks =
    firestoreRadioTracks !== null &&
    (firestoreRadioTracks.length > 0 || hasHydratedFirestoreRadio)
      ? firestoreRadioTracks
      : serverTracks;

  const annotatedInput = baseTracks.map((track) => {
    const serverTrack = serverById.get(track.id);
    const likesCount =
      typeof track.likesCount === 'number'
        ? track.likesCount
        : (serverTrack?.likesCount ?? 0);
    const playsCount =
      typeof serverTrack?.playsCount === 'number'
        ? serverTrack.playsCount
        : typeof track.playsCount === 'number'
          ? track.playsCount
          : undefined;
    const isLiked = guestUser
      ? guestUser.likedRadioTrackIds !== undefined
        ? likedSet.has(track.id)
        : Boolean(track.isLiked ?? serverTrack?.isLiked)
      : false;
    const hasServerRepertoire =
      playsCount === undefined &&
      serverTrack !== undefined &&
      typeof serverTrack.inRepertoire === 'boolean';
    return {
      ...track,
      likesCount,
      isLiked,
      ...(playsCount !== undefined ? { playsCount } : {}),
      ...(hasServerRepertoire
        ? {
            inRepertoire: serverTrack.inRepertoire,
            repertoireBucket: serverTrack.repertoireBucket ?? null,
          }
        : {}),
    };
  });

  return annotateAllRadioTracksWithRepertoire(annotatedInput, dateKey);
}

export function resolveActiveRadioTrack(
  guestUser: GuestUser | null,
  radioPlaybackScope: 'repertoire' | 'wave' | 'saved',
  savedRadioTracks: RadioTrack[],
  radioTracks: RadioTrack[],
  stationAllTracks: RadioTrack[],
  allRadioTracks: RadioTrack[],
  radioCurrentTrackId: string | null,
  activeRadioStation: RadioStationId
): RadioTrack | null {
  if (!guestUser) return null;
  const preferredList =
    radioPlaybackScope === 'saved' && savedRadioTracks.length > 0
      ? savedRadioTracks
      : radioPlaybackScope === 'wave' && stationAllTracks.length > 0
        ? stationAllTracks
        : radioTracks;
  if (radioCurrentTrackId) {
    const inPreferred = preferredList.find((t) => t.id === radioCurrentTrackId);
    if (inPreferred) return inPreferred;
    const inAll = allRadioTracks.find((t) => t.id === radioCurrentTrackId);
    if (
      inAll &&
      (radioPlaybackScope === 'saved' || (inAll.station || 'indie') === activeRadioStation)
    ) {
      return inAll;
    }
  }
  return preferredList[0] ?? radioTracks[0] ?? stationAllTracks[0] ?? null;
}

export function useAllRadioTracks(dateKeyOverride?: string): RadioTrack[] {
  const firestoreRadioTracks = useRadioStore((s) => s.firestoreRadioTracks);
  const hasHydratedFirestoreRadio = useRadioStore((s) => s.hasHydratedFirestoreRadio);
  const serverTracks = useCatalogStore((s) => s.catalog?.radioTracks);
  const guestUser = useAuthStore((s) => s.guestUser);
  const liveDateKey = useRadioDailyDateKey();
  const dateKey = dateKeyOverride ?? liveDateKey;

  return useMemo(
    () =>
      buildAllRadioTracks(
        firestoreRadioTracks,
        hasHydratedFirestoreRadio,
        serverTracks ?? [],
        guestUser,
        dateKey
      ),
    [firestoreRadioTracks, hasHydratedFirestoreRadio, serverTracks, guestUser, dateKey]
  );
}

export function useRadioDerivedState() {
  const dailyDateKey = useRadioDailyDateKey();
  const allRadioTracks = useAllRadioTracks(dailyDateKey);
  const guestUser = useAuthStore((s) => s.guestUser);
  const activeRadioStation = useRadioStore((s) => s.activeRadioStation);
  const radioPlaybackScope = useRadioStore((s) => s.radioPlaybackScope);
  const radioCurrentTrackId = useRadioStore((s) => s.radioCurrentTrackId);
  const firestoreWeeklyMusic = useRadioStore((s) => s.firestoreWeeklyMusic);
  const serverWeeklyMusic = useCatalogStore((s) => s.catalog?.weeklyMusicSelections);
  const catalogPoems = useCatalogStore((s) => s.catalog?.poems);

  const effectiveWeeklySelections = useMemo(() => {
    if (!firestoreWeeklyMusic) return serverWeeklyMusic;
    if (firestoreWeeklyMusic.length === 0 && serverWeeklyMusic && serverWeeklyMusic.length > 0) {
      return serverWeeklyMusic;
    }
    return firestoreWeeklyMusic;
  }, [firestoreWeeklyMusic, serverWeeklyMusic]);

  const radioTracks = useMemo(
    () =>
      selectRadioStationRepertoire(allRadioTracks, activeRadioStation, dailyDateKey)
        .repertoireTracks,
    [allRadioTracks, activeRadioStation, dailyDateKey]
  );

  const stationAllTracks = useMemo(
    () => getAllStationTracksOrdered(allRadioTracks, activeRadioStation, dailyDateKey),
    [allRadioTracks, activeRadioStation, dailyDateKey]
  );

  const savedRadioTracks = useMemo(
    () =>
      getSavedRadioTracks(
        allRadioTracks,
        guestUser?.likedRadioTrackIds,
        effectiveWeeklySelections,
        catalogPoems
      ),
    [allRadioTracks, guestUser?.likedRadioTrackIds, effectiveWeeklySelections, catalogPoems]
  );

  const activeRadioTrack = useMemo(
    () =>
      resolveActiveRadioTrack(
        guestUser,
        radioPlaybackScope,
        savedRadioTracks,
        radioTracks,
        stationAllTracks,
        allRadioTracks,
        radioCurrentTrackId,
        activeRadioStation
      ),
    [
      guestUser,
      radioPlaybackScope,
      savedRadioTracks,
      radioTracks,
      stationAllTracks,
      allRadioTracks,
      radioCurrentTrackId,
      activeRadioStation,
    ]
  );

  return {
    allRadioTracks,
    radioTracks,
    stationAllTracks,
    savedRadioTracks,
    activeRadioTrack,
  };
}

