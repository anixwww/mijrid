import {
  ExternalLink,
  Headphones,
  Heart,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { m } from 'motion/react';
import {
  memo,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { useToggleTrackLike } from '../hooks/useToggleTrackLike.ts';
import { useCatalogStore } from '../store/useCatalogStore.ts';
import type { RadioPlaybackScope } from '../store/useRadioStore.ts';
import {
  RADIO_STATIONS,
  type GuestUser,
  type RadioDailyPlaylist,
  type RadioStationId,
  type RadioTrack,
} from '../types.ts';
import { trackClick } from '../utils/analytics.ts';
import { triggerLikeHapticFeedback } from '../utils/haptics.ts';
import {
  deleteRadioTrackFromFirestore,
  saveRadioTracksToFirestore,
} from '../utils/radioFirestore.ts';
import {
  getAllStationTracksOrdered,
  getSavedRadioTracks,
  selectRadioStationRepertoire,
} from '../utils/radioRepertoire.ts';
import { useRadioDailyDateKey } from '../utils/radioSelectors.ts';
import { formatDurationMs } from '../utils/soundcloudWidget.ts';
import { EmptySectionState } from './EmptySectionState.tsx';
import { HeartBloomIcon } from './HeartBloomIcon.tsx';
import { LiveRadioEqualizer } from './LiveRadioEqualizer.tsx';

interface RadioSectionProps {
  allTracks: RadioTrack[];
  savedTracks?: RadioTrack[];
  activeStation: RadioStationId;
  onSelectStation: (station: RadioStationId) => void;
  playbackScope?: RadioPlaybackScope;
  onChangePlaybackScope?: (scope: RadioPlaybackScope) => void;
  guestUser: GuestUser | null;
  getGuestToken?: (forceRefresh?: boolean) => Promise<string | null>;
  isAdmin: boolean;
  getAdminToken: () => Promise<string | null>;
  onOpenAuthModal: () => void;
  onTracksUpdated: (
    tracks: RadioTrack[],
    activateTrackId?: string | null,
    station?: RadioStationId
  ) => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  isLoadingTrack: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  isMuted: boolean;
  playerError: string | null;
  showDirectEmbed?: boolean;
  onToggleDirectEmbed?: () => void;
  onTogglePlay: () => void;
  onSelectTrack?: (
    trackId: string,
    autoPlay?: boolean,
    scope?: RadioPlaybackScope
  ) => void;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onSeekTo: (ms: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
}

function getSafeExternalSoundCloudUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'soundcloud.com' ||
      host.endsWith('.soundcloud.com') ||
      host === 'snd.sc'
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function mergeTrackLists(current: RadioTrack[], added: RadioTrack[]): RadioTrack[] {
  const byId = new Map<string, RadioTrack>();
  for (const t of current) byId.set(t.id, t);
  for (const t of added) byId.set(t.id, t);
  return Array.from(byId.values());
}

function TrackArtwork({
  artworkUrl,
  title,
  size = 'md',
}: {
  artworkUrl?: string;
  title: string;
  size?: 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [artworkUrl]);

  const safeArtwork = useMemo(() => {
    if (!artworkUrl) return null;
    try {
      const parsed = new URL(artworkUrl);
      return parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  }, [artworkUrl]);

  const dimClass =
    size === 'lg' ? 'w-20 h-20 sm:w-24 sm:h-24 rounded-xl' : 'w-11 h-11 rounded-lg';
  const iconClass = size === 'lg' ? 'w-7 h-7' : 'w-4 h-4';

  if (safeArtwork && !failed) {
    return (
      <img
        src={safeArtwork}
        alt={title}
        width={size === 'lg' ? 96 : 44}
        height={size === 'lg' ? 96 : 44}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`${dimClass} object-cover shrink-0 bg-night-card`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${dimClass} shrink-0 flex items-center justify-center bg-paper-sand dark:bg-night-elevated text-ink-muted dark:text-parchment`}
    >
      <Music2 className={iconClass} strokeWidth={1.65} />
    </div>
  );
}

export const RadioSection = memo(function RadioSection({
  allTracks,
  savedTracks: savedTracksProp,
  activeStation,
  onSelectStation,
  playbackScope = 'repertoire',
  onChangePlaybackScope,
  guestUser,
  getGuestToken,
  isAdmin,
  getAdminToken,
  onOpenAuthModal,
  onTracksUpdated,
  currentTrackId,
  isPlaying,
  isLoadingTrack,
  positionMs,
  durationMs,
  volume,
  isMuted,
  playerError,
  showDirectEmbed = false,
  onToggleDirectEmbed,
  onTogglePlay,
  onSelectTrack,
  onNextTrack,
  onPrevTrack,
  onSeekTo,
  onVolumeChange,
  onToggleMute,
}: RadioSectionProps) {
  const [browseTab, setBrowseTab] = useState<'stream' | 'saved'>(
    playbackScope === 'saved' ? 'saved' : 'stream'
  );
  const [waveViewMode, setWaveViewMode] = useState<'repertoire' | 'wave'>(
    playbackScope === 'wave' ? 'wave' : 'repertoire'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [adminRotationFilter, setAdminRotationFilter] = useState<
    'all' | 'in_rotation' | 'off_rotation'
  >('all');
  const [urlInput, setUrlInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [adminMessage, setAdminMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [deletingTrackId, setDeletingTrackId] = useState<string | null>(null);
  const [seekDraftMs, setSeekDraftMs] = useState<number | null>(null);
  const [savedTabBloom, setSavedTabBloom] = useState<{
    key: number;
    phase: 'idle' | 'like' | 'unlike';
  }>({ key: 0, phase: 'idle' });

  const { likingTrackId, isTrackLiked, getTrackBloomState, toggleTrackLike } =
    useToggleTrackLike(getGuestToken);

  const isOnline = useOnlineStatus();
  const isAuthorized = Boolean(guestUser);
  const dailyDateKey = useRadioDailyDateKey();
  const serverDailyPlaylists = useCatalogStore((s) => s.catalog?.radioDailyPlaylists);

  useEffect(() => {
    if (playbackScope === 'wave') {
      setWaveViewMode('wave');
    } else if (playbackScope === 'repertoire') {
      setWaveViewMode('repertoire');
    }
    if (playbackScope === 'saved') {
      setBrowseTab('saved');
    } else if (playbackScope === 'repertoire' || playbackScope === 'wave') {
      setBrowseTab('stream');
    }
  }, [playbackScope]);

  const indieRepertoireResult = useMemo(
    () =>
      selectRadioStationRepertoire(
        allTracks,
        'indie',
        dailyDateKey,
        serverDailyPlaylists?.indie
      ),
    [allTracks, dailyDateKey, serverDailyPlaylists?.indie]
  );
  const electronicRepertoireResult = useMemo(
    () =>
      selectRadioStationRepertoire(
        allTracks,
        'electronic',
        dailyDateKey,
        serverDailyPlaylists?.electronic
      ),
    [allTracks, dailyDateKey, serverDailyPlaylists?.electronic]
  );

  const indieAllTracks = useMemo(
    () =>
      getAllStationTracksOrdered(
        allTracks,
        'indie',
        dailyDateKey,
        serverDailyPlaylists?.indie
      ),
    [allTracks, dailyDateKey, serverDailyPlaylists?.indie]
  );
  const electronicAllTracks = useMemo(
    () =>
      getAllStationTracksOrdered(
        allTracks,
        'electronic',
        dailyDateKey,
        serverDailyPlaylists?.electronic
      ),
    [allTracks, dailyDateKey, serverDailyPlaylists?.electronic]
  );

  const stationCounts = useMemo(
    () => ({
      indie: indieAllTracks.length,
      electronic: electronicAllTracks.length,
    }),
    [indieAllTracks.length, electronicAllTracks.length]
  );

  const activeWaveRepertoire =
    activeStation === 'electronic' ? electronicRepertoireResult : indieRepertoireResult;
  const repertoireTracks = activeWaveRepertoire.repertoireTracks;
  const stationAllTracks = useMemo(
    () => (activeStation === 'electronic' ? electronicAllTracks : indieAllTracks),
    [activeStation, indieAllTracks, electronicAllTracks]
  );

  const localSavedTracks = useMemo(
    () => getSavedRadioTracks(allTracks, guestUser?.likedRadioTrackIds),
    [allTracks, guestUser?.likedRadioTrackIds]
  );
  const savedTracks = savedTracksProp ?? localSavedTracks;

  const activeStationLabel =
    RADIO_STATIONS.find((s) => s.id === activeStation)?.label ?? 'Інді';

  const getTrackTopRank = useMemo(() => {
    const rankById = new Map<string, number>();
    for (const stationId of ['indie', 'electronic'] as const) {
      const stationList = allTracks
        .filter((t) => (t.station === 'electronic' ? 'electronic' : 'indie') === stationId)
        .sort((a, b) => {
          const likesDiff = Number(b.likesCount || 0) - Number(a.likesCount || 0);
          if (likesDiff !== 0) return likesDiff;
          return (a.order ?? 0) - (b.order ?? 0);
        });
      stationList.slice(0, 10).forEach((t, idx) => {
        rankById.set(t.id, idx + 1);
      });
    }
    return (trackId: string) => rankById.get(trackId) ?? null;
  }, [allTracks]);

  // Active playback queue & current playing track (always synced with RadioEngine)
  const activePlaybackList = useMemo(() => {
    if (playbackScope === 'saved' && savedTracks.length > 0) return savedTracks;
    if (playbackScope === 'wave' && stationAllTracks.length > 0) return stationAllTracks;
    return repertoireTracks.length > 0 ? repertoireTracks : stationAllTracks;
  }, [playbackScope, savedTracks, stationAllTracks, repertoireTracks]);

  const currentIndex = useMemo(() => {
    if (activePlaybackList.length === 0) return -1;
    const found = activePlaybackList.findIndex((t) => t.id === currentTrackId);
    return found >= 0 ? found : 0;
  }, [activePlaybackList, currentTrackId]);

  const activeTrack = useMemo(() => {
    if (currentTrackId) {
      const inPlayback = activePlaybackList.find((t) => t.id === currentTrackId);
      if (inPlayback) return inPlayback;
      const inAll = allTracks.find((t) => t.id === currentTrackId);
      if (inAll && (playbackScope === 'saved' || (inAll.station || 'indie') === activeStation)) {
        return inAll;
      }
    }
    return currentIndex >= 0 ? activePlaybackList[currentIndex] : null;
  }, [allTracks, activePlaybackList, currentTrackId, playbackScope, activeStation, currentIndex]);

  const activeTrackStationLabel = activeTrack
    ? RADIO_STATIONS.find((s) => s.id === (activeTrack.station || 'indie'))?.label ?? 'Інді'
    : activeStationLabel;

  const activeScopeDescriptor =
    playbackScope === 'saved'
      ? 'Мій список'
      : playbackScope === 'wave'
        ? `${activeTrackStationLabel} · Уся хвиля`
        : `${activeTrackStationLabel} · Ротація дня`;

  const displayedStreamTracks = useMemo(() => {
    const base = waveViewMode === 'repertoire' ? repertoireTracks : stationAllTracks;
    const q = searchQuery.trim().toLowerCase();
    return base.filter((track) => {
      const bucket = activeWaveRepertoire.bucketById.get(track.id) ?? null;
      if (isAdmin && waveViewMode === 'wave') {
        if (adminRotationFilter === 'in_rotation' && bucket === null) return false;
        if (adminRotationFilter === 'off_rotation' && bucket !== null) return false;
      }
      if (q) {
        const hay = `${track.title} ${track.artist}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    waveViewMode,
    repertoireTracks,
    stationAllTracks,
    searchQuery,
    isAdmin,
    adminRotationFilter,
    activeWaveRepertoire.bucketById,
  ]);

  const displayedSavedTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedTracks;
    return savedTracks.filter((track) =>
      `${track.title} ${track.artist}`.toLowerCase().includes(q)
    );
  }, [savedTracks, searchQuery]);

  const displayedPositionMs = seekDraftMs ?? positionMs;
  const maxDuration = Math.max(1000, durationMs || 1000);
  const progressPercent =
    durationMs > 0 ? Math.min(100, Math.max(0, (displayedPositionMs / durationMs) * 100)) : 0;

  const activeSafeHref = getSafeExternalSoundCloudUrl(activeTrack?.soundcloudUrl);

  const commitSeekDraft = (finalMs?: number) => {
    const target = finalMs ?? seekDraftMs;
    setSeekDraftMs(null);
    if (typeof target === 'number' && Number.isFinite(target)) {
      onSeekTo(target);
    }
  };

  const submitUrls = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed || importing) return;
    setImporting(true);
    setAdminMessage(null);
    try {
      const token = await getAdminToken();
      if (!token) {
        setAdminMessage({
          type: 'err',
          text: 'Сесія адміністратора закінчилась. Увійдіть повторно.',
        });
        return;
      }
      const res = await fetch('/api/author/radio/tracks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ url: trimmed, station: activeStation }),
      });
      const data = (await res.json()) as {
        error?: string;
        addedTracks?: RadioTrack[];
        playlistTitle?: string | null;
        activatedTrackId?: string | null;
        radioTracks?: RadioTrack[];
        radioDailyPlaylists?: Partial<Record<RadioStationId, RadioDailyPlaylist>>;
      };
      if (!res.ok) {
        setAdminMessage({
          type: 'err',
          text: data.error || 'Не вдалося імпортувати посилання із SoundCloud.',
        });
        return;
      }

      const added = Array.isArray(data.addedTracks) ? data.addedTracks : [];
      const mergedTracks =
        added.length > 0
          ? mergeTrackLists(allTracks, added)
          : Array.isArray(data.radioTracks) && data.radioTracks.length >= allTracks.length
            ? data.radioTracks
            : allTracks;

      if (added.length > 0) {
        try {
          await saveRadioTracksToFirestore(added, allTracks);
        } catch {
          // Structured error logged; server copy remains persisted
        }
      }

      if (data.radioDailyPlaylists) {
        useCatalogStore.getState().setRadioTracksInCatalog(mergedTracks, data.radioDailyPlaylists);
      }

      const activateId =
        data.activatedTrackId ||
        mergedTracks.find((t) => (t.station || 'indie') === activeStation)?.id ||
        null;
      setUrlInput('');
      const addedCount = added.length;
      const playlistTitle = typeof data.playlistTitle === 'string' ? data.playlistTitle.trim() : '';
      setAdminMessage({
        type: 'ok',
        text: playlistTitle
          ? addedCount > 0
            ? `Імпортовано ${addedCount} пісень із плейлиста «${playlistTitle}» у хвилю «${activeStationLabel}».`
            : `Усі пісні з плейлиста «${playlistTitle}» вже є у хвилі «${activeStationLabel}».`
          : addedCount > 1
            ? `Додано ${addedCount} треків у хвилю «${activeStationLabel}».`
            : addedCount === 1
              ? `«${added[0]?.title}» додано у хвилю «${activeStationLabel}».`
              : `Трек уже у хвилі «${activeStationLabel}» — перемкнено етер на нього.`,
      });
      setBrowseTab('stream');
      onTracksUpdated(mergedTracks, activateId, activeStation);
    } catch {
      setAdminMessage({ type: 'err', text: 'Помилка мережі під час додавання треку.' });
    } finally {
      setImporting(false);
    }
  };

  const handleImportSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitUrls();
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitUrls();
    }
  };

  const handleDeleteTrack = async (track: RadioTrack) => {
    if (!isAdmin || deletingTrackId) return;
    setDeletingTrackId(track.id);
    setAdminMessage(null);

    const prevAll = allTracks;
    const nextAll = allTracks
      .filter((t) => t.id !== track.id)
      .map((t, i) => ({ ...t, order: i }));
    onTracksUpdated(nextAll, undefined, activeStation);

    try {
      const serverDeletePromise = getAdminToken()
        .then(async (token) => {
          if (!token) return false;
          const res = await fetch(`/api/author/radio/tracks/${encodeURIComponent(track.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) return false;
          const body = (await res.json().catch(() => null)) as {
            radioTracks?: RadioTrack[];
            radioDailyPlaylists?: Partial<Record<RadioStationId, RadioDailyPlaylist>>;
          } | null;
          if (body?.radioDailyPlaylists) {
            useCatalogStore
              .getState()
              .setRadioTracksInCatalog(body.radioTracks ?? nextAll, body.radioDailyPlaylists);
          }
          return true;
        })
        .catch(() => false);

      const firestoreDeletePromise = deleteRadioTrackFromFirestore(track.id).catch(() => false);
      const [serverOk, firestoreOk] = await Promise.all([
        serverDeletePromise,
        firestoreDeletePromise,
      ]);

      if (!serverOk && !firestoreOk) {
        onTracksUpdated(prevAll, undefined, activeStation);
        setAdminMessage({ type: 'err', text: 'Не вдалося видалити трек із бази.' });
      } else {
        setAdminMessage({
          type: 'ok',
          text: `Трек «${track.title}» видалено з ротації та бази.`,
        });
      }
    } finally {
      setDeletingTrackId(null);
    }
  };

  const handleSelectWave = (stationId: RadioStationId) => {
    trackClick(`radio:wave:${stationId}`, `Хвиля: ${stationId}`, 'action');
    setBrowseTab('stream');
    setSearchQuery('');
    onSelectStation(stationId);
  };

  const handleOpenSavedTab = () => {
    const opening = browseTab !== 'saved';
    if (opening) {
      triggerLikeHapticFeedback(true);
      setSavedTabBloom((prev) => ({ key: prev.key + 1, phase: 'like' }));
      setBrowseTab('saved');
      setSearchQuery('');
      trackClick('radio:open_saved_list', 'Радіо: Мій список', 'action');
    } else {
      setBrowseTab('stream');
      setSearchQuery('');
    }
  };

  if (!isAuthorized) {
    return (
      <section aria-labelledby="radio-section-heading" className="space-y-6">
        <h1
          id="radio-section-heading"
          className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink dark:text-cream"
        >
          Радіо
        </h1>
        <div className="rounded-2xl bg-[var(--surface-card)] p-8 sm:p-10 text-center space-y-4">
          <p className="text-sm sm:text-base text-ink-muted dark:text-parchment max-w-md mx-auto leading-relaxed">
            Безперервний етер із двома хвилями — «Інді» та «Електроніка» — і власним списком збережених треків.
          </p>
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="btn-editorial-primary px-6 py-2.5 text-sm"
          >
            Увійти, щоб слухати
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="radio-section-heading" className="space-y-6">
      {/* Header & Wave / Saved Switcher */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1
            id="radio-section-heading"
            className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink dark:text-cream"
          >
            Радіо
          </h1>
        </div>

        <div
          role="tablist"
          aria-label="Хвилі радіо та збережені треки"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-paper-sand dark:bg-night-panel self-start md:self-auto overflow-x-auto max-w-full"
        >
          {RADIO_STATIONS.map((station) => {
            const isBrowsingThisWave = browseTab === 'stream' && activeStation === station.id;
            const isAudioOnThisWave =
              isPlaying &&
              playbackScope !== 'saved' &&
              (activeTrack?.station || activeStation) === station.id;
            const count = stationCounts[station.id];

            return (
              <button
                key={station.id}
                type="button"
                role="tab"
                aria-selected={isBrowsingThisWave}
                onClick={() => handleSelectWave(station.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-2 ${
                  isBrowsingThisWave
                    ? 'bg-white dark:bg-night-elevated text-ink dark:text-cream shadow-xs'
                    : 'text-ink-muted dark:text-parchment hover:text-ink dark:hover:text-cream'
                }`}
              >
                {isAudioOnThisWave && (
                  <LiveRadioEqualizer isPlaying={true} tone="muted" size="sm" />
                )}
                <span>{station.label}</span>
                <span className="font-mono text-[11px] opacity-65 tabular-nums">{count}</span>
              </button>
            );
          })}

          <span
            aria-hidden="true"
            className="w-px h-5 bg-black/[0.08] dark:bg-white/[0.1] mx-0.5 shrink-0"
          />

          <button
            type="button"
            role="tab"
            aria-selected={browseTab === 'saved'}
            data-haptic-like="true"
            onClick={handleOpenSavedTab}
            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-2 ${
              browseTab === 'saved'
                ? 'bg-white dark:bg-night-elevated text-ink dark:text-cream shadow-xs'
                : 'text-ink-muted dark:text-parchment hover:text-ink dark:hover:text-cream'
            }`}
          >
            <HeartBloomIcon
              liked={browseTab === 'saved' || playbackScope === 'saved'}
              bloomKey={savedTabBloom.key}
              phase={savedTabBloom.phase}
              className="w-3.5 h-3.5"
              strokeWidth={1.9}
              activeColorClass="fill-rose-500 text-rose-500"
            />
            <span>Мій список</span>
            <span className="font-mono text-[11px] opacity-65 tabular-nums">
              {savedTracks.length}
            </span>
          </button>
        </div>
      </div>

      {!isOnline && (
        <div
          role="status"
          className="rounded-xl bg-paper-sand/90 dark:bg-night-card px-4 py-3 flex items-center gap-3 text-xs sm:text-sm text-[#3F453E] dark:text-[#D4D4D4]"
        >
          <WifiOff className="w-4 h-4 text-pine dark:text-silver shrink-0" />
          <span>
            Для потокового радіо SoundCloud потрібне підключення до інтернету.
          </span>
        </div>
      )}

      {/* Now-Playing Acoustic Deck */}
      {stationAllTracks.length === 0 && savedTracks.length === 0 && !isAdmin ? (
        <EmptySectionState />
      ) : activeTrack ? (
        <m.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="rounded-2xl bg-night-panel text-cream p-5 sm:p-7 shadow-[0_20px_44px_-24px_rgba(0,0,0,0.7)] space-y-6"
        >
          {/* Active Track Header */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
            <TrackArtwork
              artworkUrl={activeTrack.artworkUrl}
              title={activeTrack.title}
              size="lg"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-[0.11em] text-silver/90">
                <span className="inline-flex items-center gap-1.5">
                  <LiveRadioEqualizer isPlaying={isPlaying} tone="accent" size="sm" />
                  <span>
                    {isLoadingTrack && !isPlaying
                      ? 'Завантаження'
                      : isPlaying
                        ? 'В ефірі'
                        : 'Пауза'}
                  </span>
                </span>
                <span className="text-[#5C5C5C]">·</span>
                <span>{activeScopeDescriptor}</span>
                <span className="text-[#5C5C5C]">·</span>
                <span className="tabular-nums text-paper-stone">
                  {String(currentIndex + 1).padStart(2, '0')} /{' '}
                  {String(Math.max(1, activePlaybackList.length)).padStart(2, '0')}
                </span>
              </div>

              <h2 className="text-xl sm:text-2xl font-semibold text-white truncate leading-snug">
                {activeTrack.title}
              </h2>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-[#B3B3B3] truncate">{activeTrack.artist}</p>
                <div className="flex items-center gap-3 shrink-0">
                  {onToggleDirectEmbed && (
                    <button
                      type="button"
                      onClick={onToggleDirectEmbed}
                      className="inline-flex items-center gap-1 text-xs font-medium text-silver/70 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>{showDirectEmbed ? 'Сховати плеєр' : 'Плеєр SoundCloud'}</span>
                    </button>
                  )}
                  {activeSafeHref && (
                    <a
                      href={activeSafeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-silver/80 hover:text-white transition-colors shrink-0 whitespace-nowrap"
                    >
                      <span>SoundCloud</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Seek Scrubber + Tabular Time */}
          <div className="space-y-2">
            <input
              type="range"
              aria-label="Позиція відтворення"
              min={0}
              max={maxDuration}
              value={Math.min(displayedPositionMs, maxDuration)}
              disabled={!durationMs}
              onChange={(e) => setSeekDraftMs(Number(e.target.value))}
              onPointerUp={(e) => commitSeekDraft(Number((e.target as HTMLInputElement).value))}
              onKeyUp={(e) => commitSeekDraft(Number((e.target as HTMLInputElement).value))}
              onBlur={() => {
                if (seekDraftMs !== null) commitSeekDraft();
              }}
              style={{
                background: `linear-gradient(to right, #E5E5E5 ${progressPercent}%, rgba(255,255,255,0.14) ${progressPercent}%)`,
              }}
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-silver disabled:opacity-45"
            />
            <div className="flex items-center justify-between font-mono text-[11px] text-parchment tabular-nums">
              <span>{formatDurationMs(displayedPositionMs)}</span>
              <span>{durationMs > 0 ? formatDurationMs(durationMs) : '--:--'}</span>
            </div>
          </div>

          {/* Transport Controls + Save + Volume */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-0.5">
            <div className="flex items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => {
                  trackClick('radio:prev_track', 'Радіо: Попередній трек', 'action');
                  onPrevTrack();
                }}
                disabled={activePlaybackList.length === 0}
                aria-label="Попередній трек"
                title="Попередній трек"
                className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/8 text-cream hover:bg-white/15 hover:text-white active:scale-[0.94] transition-all cursor-pointer disabled:opacity-35 shrink-0"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => {
                  trackClick(
                    isPlaying ? 'radio:pause_stream' : 'radio:play_stream',
                    isPlaying ? 'Радіо: Пауза' : 'Радіо: Слухати',
                    'action'
                  );
                  onTogglePlay();
                }}
                aria-label={
                  isLoadingTrack && !isPlaying
                    ? 'Скасувати завантаження'
                    : isPlaying
                      ? 'Пауза'
                      : 'Слухати етер'
                }
                className={`inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full text-xs sm:text-sm font-semibold transition-all active:scale-[0.96] cursor-pointer whitespace-nowrap shrink-0 ${
                  isPlaying
                    ? 'bg-white/14 text-white hover:bg-white/22 ring-1 ring-white/18'
                    : 'bg-cream text-night-panel hover:bg-white shadow-[0_8px_20px_-8px_rgba(255,255,255,0.35)]'
                }`}
              >
                {isLoadingTrack && !isPlaying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Завантаження...</span>
                  </>
                ) : isPlaying ? (
                  <>
                    <Pause className="w-4 h-4 fill-current" />
                    <span>Пауза</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>Слухати</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  trackClick('radio:next_track', 'Радіо: Наступний трек', 'action');
                  onNextTrack();
                }}
                disabled={activePlaybackList.length <= 1}
                aria-label="Наступний трек"
                title="Наступний трек"
                className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/8 text-cream hover:bg-white/15 hover:text-white active:scale-[0.94] transition-all cursor-pointer disabled:opacity-35 shrink-0"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>

              {(() => {
                const activeLiked = isTrackLiked(activeTrack);
                const activeBloom = getTrackBloomState(activeTrack);
                return (
                  <button
                    type="button"
                    data-haptic-like="true"
                    aria-busy={likingTrackId === activeTrack.id}
                    onClick={() => void toggleTrackLike(activeTrack, 'radio')}
                    aria-pressed={activeLiked}
                    aria-label={
                      activeLiked
                        ? `Прибрати «${activeTrack.title}» зі збережених`
                        : `Зберегти «${activeTrack.title}»`
                    }
                    title={activeLiked ? 'У вашому списку' : 'Зберегти трек (підняти в Топ-10)'}
                    className={`relative overflow-visible inline-flex items-center justify-center gap-2 h-11 px-4 rounded-full text-xs font-mono tabular-nums transition-all active:scale-[0.96] cursor-pointer whitespace-nowrap shrink-0 ${
                      activeLiked
                        ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                        : 'bg-white/8 text-cream hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    <HeartBloomIcon
                      liked={activeLiked}
                      bloomKey={activeBloom.bloomKey}
                      phase={activeBloom.phase}
                      className="w-4 h-4"
                      strokeWidth={1.9}
                      activeColorClass="fill-rose-400 text-rose-400"
                    />
                    <span>{activeTrack.likesCount ?? 0}</span>
                  </button>
                );
              })()}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted || volume === 0 ? 'Увімкнути звук' : 'Вимкнути звук'}
                className="w-10 h-10 rounded-full flex items-center justify-center text-[#C4C4C4] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                aria-label="Гучність"
                min={0}
                max={100}
                value={isMuted ? 0 : volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="w-20 sm:w-28 h-1.5 rounded-full appearance-none bg-white/15 accent-silver cursor-pointer"
              />
            </div>
          </div>

          {playerError && (
            <div className="rounded-xl bg-rose-950/50 px-4 py-3 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
              <span>{playerError}</span>
              <div className="flex flex-wrap items-center gap-3">
                {onToggleDirectEmbed && (
                  <button
                    type="button"
                    onClick={onToggleDirectEmbed}
                    className="underline font-semibold text-silver hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    {showDirectEmbed ? 'Сховати плеєр SoundCloud' : 'Плеєр SoundCloud'}
                  </button>
                )}
                {activeSafeHref && (
                  <a
                    href={activeSafeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-medium hover:text-white whitespace-nowrap"
                  >
                    Відкрити трек
                  </a>
                )}
                {activePlaybackList.length > 1 && (
                  <button
                    type="button"
                    onClick={onNextTrack}
                    className="underline font-medium hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Наступний трек
                  </button>
                )}
              </div>
            </div>
          )}
        </m.div>
      ) : null}

      {/* Admin Quick SoundCloud Importer */}
      {isAdmin && browseTab === 'stream' && (
        <form
          onSubmit={handleImportSubmit}
          className="rounded-2xl bg-[var(--surface-card)] p-4 sm:p-5 space-y-2.5"
        >
          <label
            htmlFor="radio-soundcloud-import"
            className="block text-xs font-medium text-ink-muted dark:text-parchment"
          >
            Додати трек або плейлист SoundCloud у хвилю «{activeStationLabel}»
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <textarea
              id="radio-soundcloud-import"
              rows={1}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="https://soundcloud.com/artist/track або .../sets/playlist"
              disabled={importing || !isOnline}
              className="input-editorial flex-1 min-h-[44px] resize-y font-mono text-xs sm:text-sm py-2.5"
            />
            <button
              type="submit"
              disabled={importing || !urlInput.trim() || !isOnline}
              className="btn-editorial-primary min-h-[44px] px-5 whitespace-nowrap shrink-0"
            >
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Зберігаємо...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Додати у «{activeStationLabel}»</span>
                </>
              )}
            </button>
          </div>

          {adminMessage && (
            <p
              className={`text-xs font-medium ${
                adminMessage.type === 'ok'
                  ? 'text-pine dark:text-silver'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {adminMessage.text}
            </p>
          )}
        </form>
      )}

      {/* Wave Queue / Archive Panel */}
      {browseTab === 'stream' && stationAllTracks.length === 0 && (
        <div className="rounded-2xl bg-[var(--surface-card)] px-6 py-12 text-center space-y-2">
          <Music2
            className="w-7 h-7 text-ink-subtle dark:text-sandstone mx-auto"
            strokeWidth={1.6}
          />
          <p className="text-sm font-medium text-ink dark:text-cream">
            У хвилі «{activeStationLabel}» поки немає треків
          </p>
          <p className="text-xs text-ink-muted dark:text-sandstone">
            Перемкніться на іншу хвилю або відкрийте «Мій список».
          </p>
        </div>
      )}

      {browseTab === 'stream' && stationAllTracks.length > 0 && (
        <div className="rounded-2xl bg-[var(--surface-card)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-black/[0.06] dark:border-white/[0.06] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Режим перегляду хвилі"
                className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-paper-sand/80 dark:bg-night-panel"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={waveViewMode === 'repertoire'}
                  onClick={() => {
                    setWaveViewMode('repertoire');
                    if (playbackScope !== 'saved') {
                      onChangePlaybackScope?.('repertoire');
                    }
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                    waveViewMode === 'repertoire'
                      ? 'bg-white dark:bg-night-elevated text-ink dark:text-cream shadow-xs'
                      : 'text-ink-muted dark:text-parchment hover:text-ink dark:hover:text-cream'
                  }`}
                >
                  <span>Ротація дня</span>
                  <span className="font-mono text-[11px] opacity-65 tabular-nums">
                    {repertoireTracks.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={waveViewMode === 'wave'}
                  onClick={() => {
                    setWaveViewMode('wave');
                    if (playbackScope !== 'saved') {
                      onChangePlaybackScope?.('wave');
                    }
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                    waveViewMode === 'wave'
                      ? 'bg-white dark:bg-night-elevated text-ink dark:text-cream shadow-xs'
                      : 'text-ink-muted dark:text-parchment hover:text-ink dark:hover:text-cream'
                  }`}
                >
                  <span>Уся хвиля</span>
                  <span className="font-mono text-[11px] opacity-65 tabular-nums">
                    {stationAllTracks.length}
                  </span>
                </button>
              </div>

              {stationAllTracks.length > 8 && (
                <div className="relative flex-1 min-w-[180px] sm:max-w-xs">
                  <Search className="w-3.5 h-3.5 text-ink-subtle dark:text-sandstone absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Пошук треку або виконавця..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-paper-warm dark:bg-night-panel text-xs text-ink dark:text-cream placeholder:text-ink-subtle dark:placeholder:text-sandstone/70 focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted dark:text-sandstone">
              <span>
                {waveViewMode === 'repertoire'
                  ? 'Щоденний етер оновлюється раз на добу з урахуванням вподобань, прослуховувань і давності відтворення.'
                  : `Повний каталог хвилі «${activeStationLabel}».`}
              </span>

              {isAdmin && waveViewMode === 'wave' && (
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'all', label: 'Усі' },
                      { id: 'in_rotation', label: 'У ротації' },
                      { id: 'off_rotation', label: 'Поза ротацією' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAdminRotationFilter(opt.id)}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        adminRotationFilter === opt.id
                          ? 'bg-black/[0.08] dark:bg-white/[0.14] text-ink dark:text-white'
                          : 'text-ink-muted dark:text-sandstone hover:text-ink dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {displayedStreamTracks.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2">
              <p className="text-xs sm:text-sm text-ink-muted dark:text-sandstone">
                За обраним фільтром треків не знайдено.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setAdminRotationFilter('all');
                }}
                className="text-xs font-medium text-pine dark:text-silver underline hover:opacity-80 cursor-pointer"
              >
                Скинути фільтр
              </button>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
              {displayedStreamTracks.map((track, idx) => {
                const isCurrent = track.id === activeTrack?.id;
                const bucket = activeWaveRepertoire.bucketById.get(track.id) ?? null;
                const topRank = bucket === 'top_liked' ? getTrackTopRank(track.id) : null;
                const href = getSafeExternalSoundCloudUrl(track.soundcloudUrl);
                const rowLiked = isTrackLiked(track);
                const rowBloom = getTrackBloomState(track);

                return (
                  <div
                    key={track.id}
                    className={`flex items-center gap-3 px-4 py-2.5 transition-colors ${
                      isCurrent
                        ? 'bg-paper-sand/75 dark:bg-night-elevated'
                        : 'hover:bg-paper dark:hover:bg-night-surface'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTrack?.(track.id, true, waveViewMode)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer py-0.5"
                    >
                      <span
                        className={`w-6 font-mono text-xs tabular-nums shrink-0 ${
                          isCurrent
                            ? 'text-pine dark:text-silver font-semibold'
                            : 'text-ink-subtle dark:text-parchment'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <TrackArtwork artworkUrl={track.artworkUrl} title={track.title} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <p
                            className={`text-sm truncate ${
                              isCurrent
                                ? 'font-semibold text-ink dark:text-white'
                                : 'font-medium text-ink dark:text-cream'
                            }`}
                          >
                            {track.title}
                          </p>
                          {isCurrent && isPlaying && (
                            <LiveRadioEqualizer isPlaying={true} tone="accent" size="sm" />
                          )}
                        </div>
                        <p className="text-xs text-ink-muted dark:text-sandstone truncate mt-0.5">
                          <span>{track.artist}</span>
                          {bucket === 'top_liked' && (
                            <>
                              <span className="mx-1.5 opacity-50">·</span>
                              <span className="text-rose-600 dark:text-rose-300 font-medium">
                                {topRank ? `Топ-${topRank}` : 'Топ-10'}
                              </span>
                            </>
                          )}
                          {(bucket === 'least_played' || bucket === 'random' || bucket === 'newest') && (
                            <>
                              <span className="mx-1.5 opacity-50">·</span>
                              <span className="text-pine dark:text-emerald-300/90 font-medium">
                                У ротації
                              </span>
                            </>
                          )}
                          {bucket === null && (
                            <>
                              <span className="mx-1.5 opacity-50">·</span>
                              <span className="opacity-70">Архів</span>
                            </>
                          )}
                          {isAdmin && (
                            <>
                              <span className="mx-1.5 opacity-50">·</span>
                              <span
                                className="inline-flex items-center gap-1 font-mono tabular-nums text-ink-subtle dark:text-parchment"
                                title="Кількість прослуховувань (видно лише адміну)"
                              >
                                <Headphones className="w-3 h-3 opacity-80" />
                                <span>{track.playsCount ?? 0}</span>
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-haptic-like="true"
                      aria-busy={likingTrackId === track.id}
                      onClick={() => void toggleTrackLike(track, 'radio')}
                      aria-pressed={rowLiked}
                      aria-label={
                        rowLiked
                          ? `Прибрати «${track.title}» зі збережених`
                          : `Зберегти «${track.title}»`
                      }
                      title={rowLiked ? 'У вашому списку' : 'Зберегти трек (підняти в Топ-10)'}
                      className={`relative overflow-visible inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-lg font-mono text-xs tabular-nums transition-colors cursor-pointer shrink-0 ${
                        rowLiked
                          ? 'text-rose-600 dark:text-rose-400 bg-rose-500/12 hover:bg-rose-500/20'
                          : 'text-ink-muted dark:text-sandstone hover:bg-black/[0.06] dark:hover:bg-white/[0.1] hover:text-ink dark:hover:text-white'
                      }`}
                    >
                      <HeartBloomIcon
                        liked={rowLiked}
                        bloomKey={rowBloom.bloomKey}
                        phase={rowBloom.phase}
                        className="w-3.5 h-3.5"
                        strokeWidth={1.85}
                        activeColorClass="fill-rose-600 text-rose-600 dark:fill-rose-400 dark:text-rose-400"
                      />
                      <span>{track.likesCount ?? 0}</span>
                    </button>

                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Відкрити ${track.title} на SoundCloud`}
                        title="Відкрити на SoundCloud"
                        className="p-2 rounded-lg text-ink-muted dark:text-sandstone hover:text-ink dark:hover:text-white hover:bg-paper-sand dark:hover:bg-night-soft transition-colors shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}

                    {isAdmin && (
                      <button
                        type="button"
                        disabled={deletingTrackId === track.id}
                        onClick={() => void handleDeleteTrack(track)}
                        aria-label={`Видалити «${track.title}»`}
                        title="Видалити трек"
                        className="p-2 rounded-lg text-rose-700 dark:text-rose-400 hover:bg-rose-700/10 disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
                      >
                        {deletingTrackId === track.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* User Saved Tracks List */}
      {browseTab === 'saved' && (
        <div className="rounded-2xl bg-[var(--surface-card)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <ListMusic className="w-4 h-4 text-rose-500 shrink-0" strokeWidth={1.9} />
              <h2 className="text-sm font-semibold text-ink dark:text-cream truncate">
                Збережені треки
              </h2>
              <span className="font-mono text-xs tabular-nums text-ink-subtle dark:text-parchment">
                {savedTracks.length}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {savedTracks.length > 8 && (
                <div className="relative min-w-[170px] sm:w-56">
                  <Search className="w-3.5 h-3.5 text-ink-subtle dark:text-sandstone absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Пошук у збережених..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-paper-warm dark:bg-night-panel text-xs text-ink dark:text-cream placeholder:text-ink-subtle dark:placeholder:text-sandstone/70 focus:outline-none"
                  />
                </div>
              )}

              {savedTracks.length > 0 && playbackScope !== 'saved' && (
                <button
                  type="button"
                  onClick={() => onSelectTrack?.(savedTracks[0].id, true, 'saved')}
                  className="btn-editorial-primary px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Слухати список</span>
                </button>
              )}
            </div>
          </div>

          {savedTracks.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-3">
              <Heart
                className="w-7 h-7 text-ink-subtle dark:text-sandstone mx-auto"
                strokeWidth={1.6}
              />
              <div className="space-y-1">
                <p className="text-sm font-medium text-ink dark:text-cream">
                  Ваш список збережених треків поки порожній
                </p>
                <p className="text-xs text-ink-muted dark:text-sandstone max-w-sm mx-auto">
                  Натискайте серце біля будь-якої пісні в етері, віршах або добірках — вона одразу з’явиться тут.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBrowseTab('stream');
                  setSearchQuery('');
                }}
                className="btn-editorial-secondary px-4 py-2 text-xs"
              >
                Перейти до ефіру
              </button>
            </div>
          ) : displayedSavedTracks.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2">
              <p className="text-xs sm:text-sm text-ink-muted dark:text-sandstone">
                У збереженому списку не знайдено треків за вашим запитом.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-medium text-pine dark:text-silver underline hover:opacity-80 cursor-pointer"
              >
                Показати всі
              </button>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
              {displayedSavedTracks.map((track, idx) => {
                const isCurrent = track.id === activeTrack?.id;
                const href = getSafeExternalSoundCloudUrl(track.soundcloudUrl);
                const stationLabel =
                  RADIO_STATIONS.find((s) => s.id === (track.station || 'indie'))?.label ?? 'Інді';
                const savedLiked = isTrackLiked(track);
                const savedBloom = getTrackBloomState(track);

                return (
                  <div
                    key={track.id}
                    className={`flex items-center gap-3 px-4 py-2.5 transition-colors ${
                      isCurrent
                        ? 'bg-paper-sand/75 dark:bg-night-elevated'
                        : 'hover:bg-paper dark:hover:bg-night-surface'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTrack?.(track.id, true, 'saved')}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer py-0.5"
                    >
                      <span
                        className={`w-6 font-mono text-xs tabular-nums shrink-0 ${
                          isCurrent
                            ? 'text-pine dark:text-silver font-semibold'
                            : 'text-ink-subtle dark:text-parchment'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <TrackArtwork artworkUrl={track.artworkUrl} title={track.title} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <p
                            className={`text-sm truncate ${
                              isCurrent
                                ? 'font-semibold text-ink dark:text-white'
                                : 'font-medium text-ink dark:text-cream'
                            }`}
                          >
                            {track.title}
                          </p>
                          {isCurrent && isPlaying && (
                            <LiveRadioEqualizer isPlaying={true} tone="accent" size="sm" />
                          )}
                        </div>
                        <p className="text-xs text-ink-muted dark:text-sandstone truncate mt-0.5">
                          {track.artist} · {track.sourceLabel || stationLabel}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-haptic-like="true"
                      aria-busy={likingTrackId === track.id}
                      onClick={() => void toggleTrackLike(track, 'radio')}
                      aria-pressed={savedLiked}
                      aria-label={`Прибрати «${track.title}» зі збережених`}
                      title="Прибрати зі списку"
                      className="relative overflow-visible inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-lg font-mono text-xs tabular-nums transition-colors cursor-pointer shrink-0 text-rose-600 dark:text-rose-400 bg-rose-500/12 hover:bg-rose-500/20"
                    >
                      <HeartBloomIcon
                        liked={savedLiked}
                        bloomKey={savedBloom.bloomKey}
                        phase={savedBloom.phase}
                        className="w-3.5 h-3.5"
                        strokeWidth={1.85}
                        activeColorClass="fill-rose-600 text-rose-600 dark:fill-rose-400 dark:text-rose-400"
                      />
                      {(track.likesCount ?? 0) > 0 && <span>{track.likesCount}</span>}
                    </button>

                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Відкрити ${track.title} на SoundCloud`}
                        title="Відкрити на SoundCloud"
                        className="p-2 rounded-lg text-ink-muted dark:text-sandstone hover:text-ink dark:hover:text-white hover:bg-paper-sand dark:hover:bg-night-soft transition-colors shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
});
