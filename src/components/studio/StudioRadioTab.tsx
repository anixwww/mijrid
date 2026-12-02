import { ArrowDown, ArrowUp, ExternalLink, Headphones, ListMusic, Loader2, MoreHorizontal, Play, Radio, Search, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useCatalogStore } from '../../store/useCatalogStore.ts';
import {
  RADIO_STATIONS,
  type RadioDailyPlaylist,
  type RadioStationId,
  type RadioTrack,
} from '../../types.ts';
import {
  deleteRadioTrackFromFirestore,
  reorderRadioTracksInFirestore,
  saveRadioTracksToFirestore,
} from '../../utils/radioFirestore.ts';
import { selectRadioStationRepertoire } from '../../utils/radioRepertoire.ts';
import { useRadioDailyDateKey } from '../../utils/radioSelectors.ts';
import { STUDIO_INPUT_CLASS, type GetAuthHeadersFn } from './studioShared.ts';

interface StudioRadioTabProps {
  radioTracks: RadioTrack[];
  setRadioTracks: (tracks: RadioTrack[]) => void;
  radioDailyPlaylists?: Partial<Record<RadioStationId, RadioDailyPlaylist>>;
  onRadioDailyPlaylistsChange?: (
    playlists?: Partial<Record<RadioStationId, RadioDailyPlaylist>>
  ) => void;
  getAuthHeaders: GetAuthHeadersFn;
  setFeedback: (msg: string | null) => void;
  onRadioTracksChanged?: (
    tracks: RadioTrack[],
    activateTrackId?: string | null,
    station?: RadioStationId
  ) => void;
  onCatalogUpdated: () => void;
}

interface ExtractedPlaylistPreview {
  playlistTitle: string | null;
  tracks: RadioTrack[];
  selectedIds: string[];
}

function mergeTrackLists(current: RadioTrack[], added: RadioTrack[]): RadioTrack[] {
  const byId = new Map<string, RadioTrack>();
  for (const t of current) byId.set(t.id, t);
  for (const t of added) byId.set(t.id, t);
  return Array.from(byId.values());
}

export function StudioRadioTab({
  radioTracks,
  setRadioTracks,
  radioDailyPlaylists,
  onRadioDailyPlaylistsChange,
  getAuthHeaders,
  setFeedback,
  onRadioTracksChanged,
  onCatalogUpdated,
}: StudioRadioTabProps) {
  const dailyDateKey = useRadioDailyDateKey();
  const catalogDailyPlaylists = useCatalogStore((s) => s.catalog?.radioDailyPlaylists);
  const effectiveDailyPlaylists = radioDailyPlaylists ?? catalogDailyPlaylists;
  const [selectedStation, setSelectedStation] = useState<RadioStationId>('indie');
  const [radioUrlDraft, setRadioUrlDraft] = useState('');
  const [radioImporting, setRadioImporting] = useState(false);
  const [extractingPlaylist, setExtractingPlaylist] = useState(false);
  const [playlistPreview, setPlaylistPreview] = useState<ExtractedPlaylistPreview | null>(null);
  const [deletingTrackId, setDeletingTrackId] = useState<string | null>(null);
  const [openTrackMenuId, setOpenTrackMenuId] = useState<string | null>(null);
  const [confirmDeleteTrackId, setConfirmDeleteTrackId] = useState<string | null>(null);
  const [showAllWaves, setShowAllWaves] = useState(false);
  const [rotationFilter, setRotationFilter] = useState<'all' | 'in_rotation' | 'off_rotation'>('all');
  const [sortByLeastPlayed, setSortByLeastPlayed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const stationCounts = useMemo(() => {
    let indie = 0;
    let electronic = 0;
    for (const track of radioTracks) {
      if ((track.station || 'indie') === 'electronic') electronic += 1;
      else indie += 1;
    }
    return { indie, electronic };
  }, [radioTracks]);

  const stationTracks = useMemo(
    () => radioTracks.filter((t) => (t.station || 'indie') === selectedStation),
    [radioTracks, selectedStation]
  );

  const indieRepertoire = useMemo(
    () =>
      selectRadioStationRepertoire(
        radioTracks,
        'indie',
        dailyDateKey,
        effectiveDailyPlaylists?.indie
      ),
    [radioTracks, dailyDateKey, effectiveDailyPlaylists?.indie]
  );
  const electronicRepertoire = useMemo(
    () =>
      selectRadioStationRepertoire(
        radioTracks,
        'electronic',
        dailyDateKey,
        effectiveDailyPlaylists?.electronic
      ),
    [radioTracks, dailyDateKey, effectiveDailyPlaylists?.electronic]
  );

  const stationRepertoire =
    selectedStation === 'electronic' ? electronicRepertoire : indieRepertoire;

  const baseDisplayedTracks = useMemo(
    () => (showAllWaves ? radioTracks : stationTracks),
    [showAllWaves, radioTracks, stationTracks]
  );

  const filteredDisplayedTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = baseDisplayedTracks.filter((track) => {
      const rep = (track.station || 'indie') === 'electronic' ? electronicRepertoire : indieRepertoire;
      const inRotation = rep.bucketById.has(track.id);
      if (rotationFilter === 'in_rotation' && !inRotation) return false;
      if (rotationFilter === 'off_rotation' && inRotation) return false;
      if (q) {
        const hay = `${track.title} ${track.artist}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (!sortByLeastPlayed) return list;
    return [...list].sort((a, b) => (a.playsCount ?? 0) - (b.playsCount ?? 0));
  }, [baseDisplayedTracks, electronicRepertoire, indieRepertoire, rotationFilter, searchQuery, sortByLeastPlayed]);

  const activeStationLabel =
    RADIO_STATIONS.find((s) => s.id === selectedStation)?.label ?? 'Інді';

  const submitUrlsToStation = async (payloadBody: { url?: string; urls?: string[] }) => {
    if (radioImporting) return;
    setRadioImporting(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers) return;
      const res = await fetch('/api/author/radio/tracks', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...payloadBody, station: selectedStation }),
      });
      const data = (await res.json()) as {
        error?: string;
        addedTracks?: RadioTrack[];
        skippedDuplicates?: number;
        playlistTitle?: string | null;
        activatedTrackId?: string | null;
        radioTracks?: RadioTrack[];
        radioDailyPlaylists?: Partial<Record<RadioStationId, RadioDailyPlaylist>>;
      };
      if (!res.ok) {
        setFeedback(data.error || 'Не вдалося додати трек або плейлист із SoundCloud.');
        return;
      }

      const added = Array.isArray(data.addedTracks) ? data.addedTracks : [];
      const mergedTracks =
        added.length > 0
          ? mergeTrackLists(radioTracks, added)
          : Array.isArray(data.radioTracks) && data.radioTracks.length >= radioTracks.length
            ? data.radioTracks
            : radioTracks;

      if (added.length > 0) {
        try {
          await saveRadioTracksToFirestore(added, radioTracks);
        } catch {
          // Handled via structured Firestore logger; server copy remains saved
        }
      }

      if (data.radioDailyPlaylists) {
        onRadioDailyPlaylistsChange?.(data.radioDailyPlaylists);
        useCatalogStore.getState().setRadioTracksInCatalog(mergedTracks, data.radioDailyPlaylists);
      }

      setRadioTracks(mergedTracks);
      setRadioUrlDraft('');
      setPlaylistPreview(null);

      const playlistTitle = typeof data.playlistTitle === 'string' ? data.playlistTitle.trim() : '';
      if (playlistTitle) {
        setFeedback(
          added.length > 0
            ? `Витягнуто та додано ${added.length} пісень із плейлиста «${playlistTitle}» у хвилю «${activeStationLabel}».`
            : `Усі пісні з плейлиста «${playlistTitle}» уже є у хвилі «${activeStationLabel}».`
        );
      } else if (added.length > 1) {
        setFeedback(`Додано ${added.length} пісень у хвилю «${activeStationLabel}» та збережено в базі.`);
      } else if (added.length === 1) {
        setFeedback(`«${added[0].title}» додано до хвилі «${activeStationLabel}» та збережено в базі.`);
      } else {
        setFeedback(`Обрані треки уже є у хвилі «${activeStationLabel}».`);
      }

      onRadioTracksChanged?.(mergedTracks, data.activatedTrackId || null, selectedStation);
      onCatalogUpdated();
    } catch {
      setFeedback('Помилка мережі під час імпорту треку SoundCloud.');
    } finally {
      setRadioImporting(false);
    }
  };

  const handleImport = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = radioUrlDraft.trim();
    if (!trimmed || radioImporting) return;
    await submitUrlsToStation({ url: trimmed });
  };

  const handleExtractPlaylistPreview = async () => {
    const firstLine = radioUrlDraft
      .trim()
      .split(/[\r\n]+/)
      .map((s) => s.trim())
      .find(Boolean);
    if (!firstLine || extractingPlaylist || radioImporting) return;

    setExtractingPlaylist(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers) return;
      const res = await fetch('/api/author/radio/resolve-playlist', {
        method: 'POST',
        headers,
        body: JSON.stringify({ url: firstLine, station: selectedStation }),
      });
      const data = (await res.json()) as {
        error?: string;
        kind?: 'playlist' | 'track';
        playlistTitle?: string | null;
        tracks?: RadioTrack[];
      };
      if (!res.ok || !Array.isArray(data.tracks) || data.tracks.length === 0) {
        setFeedback(data.error || 'Не вдалося витягти пісні з цього посилання SoundCloud.');
        return;
      }

      setPlaylistPreview({
        playlistTitle: data.playlistTitle || null,
        tracks: data.tracks,
        selectedIds: data.tracks.map((t) => t.id),
      });
      setFeedback(
        data.playlistTitle
          ? `Знайдено ${data.tracks.length} пісень у плейлисті «${data.playlistTitle}». Оберіть потрібні та додайте в хвилю.`
          : `Знайдено ${data.tracks.length} трек за посиланням.`
      );
    } catch {
      setFeedback('Помилка мережі під час розбору плейлиста SoundCloud.');
    } finally {
      setExtractingPlaylist(false);
    }
  };

  const handleTogglePreviewTrack = (trackId: string) => {
    setPlaylistPreview((prev) => {
      if (!prev) return prev;
      const exists = prev.selectedIds.includes(trackId);
      return {
        ...prev,
        selectedIds: exists
          ? prev.selectedIds.filter((id) => id !== trackId)
          : [...prev.selectedIds, trackId],
      };
    });
  };

  const handleInsertExtractedUrlsToInput = () => {
    if (!playlistPreview) return;
    const selectedUrls = playlistPreview.tracks
      .filter((t) => playlistPreview.selectedIds.includes(t.id))
      .map((t) => t.soundcloudUrl);
    if (selectedUrls.length === 0) return;
    setRadioUrlDraft(selectedUrls.join('\n'));
    setPlaylistPreview(null);
    setFeedback(`Посилання на ${selectedUrls.length} пісень вставлено в поле.`);
  };

  const handleAddSelectedFromPreview = async () => {
    if (!playlistPreview) return;
    const selectedUrls = playlistPreview.tracks
      .filter((t) => playlistPreview.selectedIds.includes(t.id))
      .map((t) => t.soundcloudUrl);
    if (selectedUrls.length === 0) {
      setFeedback('Оберіть принаймні одну пісню зі списку.');
      return;
    }
    await submitUrlsToStation({ urls: selectedUrls });
  };

  const handleReorder = async (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= stationTracks.length) return;
    const reorderedStation = [...stationTracks];
    const [moved] = reorderedStation.splice(idx, 1);
    reorderedStation.splice(target, 0, moved);

    const otherTracks = radioTracks.filter((t) => (t.station || 'indie') !== selectedStation);
    const nextAll = [...reorderedStation, ...otherTracks].map((t, i) => ({ ...t, order: i }));

    setRadioTracks(nextAll);
    onRadioTracksChanged?.(nextAll);

    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    if (headers) {
      await fetch('/api/author/radio/tracks/reorder', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          orderedIds: reorderedStation.map((t) => t.id),
          station: selectedStation,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const body = (await res.json().catch(() => null)) as {
            radioTracks?: RadioTrack[];
            radioDailyPlaylists?: Partial<Record<RadioStationId, RadioDailyPlaylist>>;
          } | null;
          if (body?.radioDailyPlaylists) {
            onRadioDailyPlaylistsChange?.(body.radioDailyPlaylists);
            useCatalogStore
              .getState()
              .setRadioTracksInCatalog(body.radioTracks ?? nextAll, body.radioDailyPlaylists);
          }
        })
        .catch(() => {});
    }

    try {
      await reorderRadioTracksInFirestore(nextAll);
    } catch {
      // Structured Firestore error already logged
    }
    onCatalogUpdated();
  };

  const handleDelete = async (trackId: string) => {
    if (deletingTrackId) return;
    setDeletingTrackId(trackId);
    setFeedback(null);
    const nextAll = radioTracks
      .filter((t) => t.id !== trackId)
      .map((t, i) => ({ ...t, order: i }));
    setRadioTracks(nextAll);
    onRadioTracksChanged?.(nextAll);

    try {
      const headers = await getAuthHeaders();
      const serverDeletePromise = headers
        ? fetch(`/api/author/radio/tracks/${encodeURIComponent(trackId)}`, {
            method: 'DELETE',
            headers,
          })
            .then(async (res) => {
              if (!res.ok) return false;
              const body = (await res.json().catch(() => null)) as {
                radioTracks?: RadioTrack[];
                radioDailyPlaylists?: Partial<Record<RadioStationId, RadioDailyPlaylist>>;
              } | null;
              if (body?.radioDailyPlaylists) {
                onRadioDailyPlaylistsChange?.(body.radioDailyPlaylists);
                useCatalogStore
                  .getState()
                  .setRadioTracksInCatalog(body.radioTracks ?? nextAll, body.radioDailyPlaylists);
              }
              return true;
            })
            .catch(() => false)
        : Promise.resolve(false);

      const firestoreDeletePromise = deleteRadioTrackFromFirestore(trackId).catch(() => false);

      const [serverOk, firestoreOk] = await Promise.all([
        serverDeletePromise,
        firestoreDeletePromise,
      ]);

      if (serverOk || firestoreOk) {
        setFeedback('Трек видалено.');
      } else {
        setFeedback('Не вдалося видалити трек із бази.');
      }
      onCatalogUpdated();
    } finally {
      setDeletingTrackId(null);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Wave / Station Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Хвилі радіостанції"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-paper-sand dark:bg-night-panel"
        >
          {RADIO_STATIONS.map((station) => {
            const active = selectedStation === station.id;
            const count = stationCounts[station.id];
            return (
              <button
                key={station.id}
                type="button"
                role="tab"
                aria-selected={!showAllWaves && active}
                onClick={() => {
                  setShowAllWaves(false);
                  setSelectedStation(station.id);
                }}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                  !showAllWaves && active
                    ? 'bg-white dark:bg-night-elevated text-ink dark:text-cream-soft shadow-xs'
                    : 'text-ink-muted dark:text-parchment hover:text-ink dark:hover:text-cream-soft'
                }`}
              >
                <span>{station.label}</span>
                <span className="font-mono text-xs opacity-75 tabular-nums">{count}</span>
              </button>
            );
          })}
          <button
            type="button"
            role="tab"
            aria-selected={showAllWaves}
            onClick={() => setShowAllWaves(true)}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              showAllWaves
                ? 'bg-white dark:bg-night-elevated text-ink dark:text-cream-soft shadow-xs'
                : 'text-ink-muted dark:text-parchment hover:text-ink dark:hover:text-cream-soft'
            }`}
          >
            <span>Усі пісні</span>
            <span className="font-mono text-xs opacity-75 tabular-nums">{radioTracks.length}</span>
          </button>
        </div>
      </div>

      <form
        onSubmit={handleImport}
        className="pb-6 space-y-3"
      >
        <label
          htmlFor="studio-radio-url"
          className="block text-xs font-semibold text-ink dark:text-cream-soft"
        >
          Додати пісні або цілий плейлист у хвилю «{activeStationLabel}» (посилання SoundCloud, по одному на рядок)
        </label>
        <textarea
          id="studio-radio-url"
          rows={3}
          value={radioUrlDraft}
          onChange={(e) => setRadioUrlDraft(e.target.value)}
          placeholder={
            'https://soundcloud.com/artist/sets/my-playlist\nhttps://soundcloud.com/artist/song-1'
          }
          className={`${STUDIO_INPUT_CLASS} font-mono text-xs`}
        />
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-xs text-ink-muted dark:text-sandstone">
            Можна вставити посилання на плейлист (/sets/...) — сайт сам витягне всі пісні.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExtractPlaylistPreview}
              disabled={extractingPlaylist || radioImporting || !radioUrlDraft.trim()}
              className="btn-editorial-secondary whitespace-nowrap shrink-0"
            >
              {extractingPlaylist ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ListMusic className="w-3.5 h-3.5" />
              )}
              <span>{extractingPlaylist ? 'Витягуємо...' : 'Витягти пісні з плейлиста'}</span>
            </button>
            <button
              type="submit"
              disabled={radioImporting || extractingPlaylist || !radioUrlDraft.trim()}
              className="btn-editorial-primary whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{radioImporting ? 'Зберігаємо...' : `Додати у «${activeStationLabel}»`}</span>
            </button>
          </div>
        </div>

        {playlistPreview && (
          <div className="mt-3 rounded-xl bg-paper dark:bg-night-panel p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-ink dark:text-cream-soft">
                  {playlistPreview.playlistTitle
                    ? `Плейлист «${playlistPreview.playlistTitle}»`
                    : 'Витягнуті пісні'}{' '}
                  ({playlistPreview.selectedIds.length} / {playlistPreview.tracks.length})
                </p>
                <p className="text-xs text-ink-muted dark:text-sandstone">
                  Позначте треки, які хочете додати до хвилі «{activeStationLabel}».
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setPlaylistPreview((prev) =>
                      prev
                        ? {
                            ...prev,
                            selectedIds:
                              prev.selectedIds.length === prev.tracks.length
                                ? []
                                : prev.tracks.map((t) => t.id),
                          }
                        : prev
                    )
                  }
                  className="btn-editorial-ghost text-pine dark:text-silver"
                >
                  {playlistPreview.selectedIds.length === playlistPreview.tracks.length
                    ? 'Зняти всі'
                    : 'Вибрати всі'}
                </button>
                <button
                  type="button"
                  onClick={() => setPlaylistPreview(null)}
                  className="btn-editorial-ghost"
                >
                  Закрити
                </button>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto rounded-lg bg-white dark:bg-night">
              {playlistPreview.tracks.map((track, idx) => {
                const checked = playlistPreview.selectedIds.includes(track.id);
                return (
                  <label
                    key={track.id}
                    className="flex items-center gap-3 min-h-[44px] px-3 py-2 text-xs cursor-pointer hover:bg-paper dark:hover:bg-night-card"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleTogglePreviewTrack(track.id)}
                      className="rounded w-4 h-4 accent-pine dark:accent-silver"
                    />
                    <span className="font-mono text-xs text-ink-subtle dark:text-parchment w-6 shrink-0 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink dark:text-cream-soft truncate">
                        {track.title}
                      </p>
                      <p className="text-xs text-ink-muted dark:text-sandstone truncate">
                        {track.artist} · {track.soundcloudUrl}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleInsertExtractedUrlsToInput}
                disabled={playlistPreview.selectedIds.length === 0 || radioImporting}
                className="btn-editorial-secondary text-xs whitespace-nowrap shrink-0"
              >
                Вставити посилання в поле
              </button>
              <button
                type="button"
                onClick={handleAddSelectedFromPreview}
                disabled={playlistPreview.selectedIds.length === 0 || radioImporting}
                className="btn-editorial-primary text-xs whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {radioImporting
                    ? 'Додаємо...'
                    : `Додати вибрані (${playlistPreview.selectedIds.length})`}
                </span>
              </button>
            </div>
          </div>
        )}
      </form>

      {baseDisplayedTracks.length === 0 ? (
        <div className="py-12 text-center space-y-2 bg-paper dark:bg-night-card rounded-xl">
          <Radio className="w-7 h-7 text-ink-muted dark:text-sandstone mx-auto" strokeWidth={1.5} />
          <p className="text-sm font-medium text-ink dark:text-cream-soft">
            {showAllWaves
              ? 'На радіостанції поки немає пісень'
              : `У хвилі «${activeStationLabel}» поки немає треків`}
          </p>
          <p className="text-xs text-ink-muted dark:text-sandstone">
            Вставте посилання на пісню або плейлист SoundCloud вище, щоб додати їх до цієї хвилі.
          </p>
        </div>
      ) : (
        <div className="rounded-xl bg-paper dark:bg-night-card overflow-visible">
          <div className="px-4 py-3 text-xs text-ink-muted dark:text-sandstone border-b border-black/[0.06] dark:border-white/[0.06] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {showAllWaves ? (
                <span>
                  Усі треки обох хвиль: <strong>{radioTracks.length}</strong> (в ефірі{' '}
                  <strong>
                    {indieRepertoire.repertoireTracks.length + electronicRepertoire.repertoireTracks.length}
                  </strong>
                  )
                </span>
              ) : (
                <span>
                  В активному ефірі: <strong>{stationRepertoire.repertoireTracks.length}</strong> треків (щоденний плейлист із БД, формується раз на добу)
                </span>
              )}
              {!showAllWaves && (
                <span className="font-mono tabular-nums">
                  Поріг Топ-10: {stationRepertoire.tenthTopLikesThreshold} лайк.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-paper-sand/80 dark:bg-night-panel">
                  {(
                    [
                      { id: 'all', label: 'Усі' },
                      { id: 'in_rotation', label: 'У ротації' },
                      { id: 'off_rotation', label: 'Поза ротацією' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRotationFilter(item.id)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        rotationFilter === item.id
                          ? 'bg-white dark:bg-night-elevated text-ink dark:text-cream-soft shadow-xs'
                          : 'text-ink-muted dark:text-parchment hover:text-ink dark:hover:text-cream-soft'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setSortByLeastPlayed((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sortByLeastPlayed
                      ? 'bg-pine/15 text-pine dark:bg-emerald-500/20 dark:text-emerald-300'
                      : 'bg-paper-sand/80 dark:bg-night-panel text-ink-muted dark:text-parchment hover:text-ink dark:hover:text-cream-soft'
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Мін. прослуховувань</span>
                </button>
              </div>

              <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
                <Search className="w-4 h-4 text-ink-subtle dark:text-sandstone absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Пошук пісні або виконавця..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg bg-white dark:bg-night-panel text-xs text-ink dark:text-cream-soft placeholder:text-ink-subtle dark:placeholder:text-sandstone/70 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {filteredDisplayedTracks.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-ink-muted dark:text-sandstone">
              За обраними фільтрами пісень не знайдено.
            </p>
          ) : (
            filteredDisplayedTracks.map((track, idx) => {
              const trackStation: RadioStationId =
                (track.station || 'indie') === 'electronic' ? 'electronic' : 'indie';
              const rep =
                trackStation === 'electronic' ? electronicRepertoire : indieRepertoire;
              const bucket = rep.bucketById.get(track.id) ?? null;
              const likesCount = track.likesCount ?? 0;
              const playsCount = track.playsCount ?? 0;
              const stationTitle =
                RADIO_STATIONS.find((s) => s.id === trackStation)?.label ?? 'Інді';
              const stationIdx = showAllWaves
                ? -1
                : stationTracks.findIndex((t) => t.id === track.id);
              const isMenuOpen = openTrackMenuId === track.id;
              const isConfirmingDelete = confirmDeleteTrackId === track.id;

              return (
                <div
                  key={track.id}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 px-4 py-3 hover:bg-paper-warm/50 dark:hover:bg-night-hover transition-colors"
                >
                  <span className="w-6 font-mono text-xs text-ink-subtle dark:text-parchment tabular-nums shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-medium text-ink dark:text-cream-soft truncate">
                        {track.title}
                      </p>
                      {showAllWaves && (
                        <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-paper-sand dark:bg-night-elevated text-ink-muted dark:text-parchment shrink-0">
                          {stationTitle}
                        </span>
                      )}
                      {bucket === 'top_liked' && (
                        <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-rose-500/12 text-rose-700 dark:text-rose-300 shrink-0">
                          Топ-10 ({likesCount})
                        </span>
                      )}
                      {(bucket === 'least_played' || bucket === 'newest' || bucket === 'random') && (
                        <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-pine/12 text-pine dark:bg-emerald-500/15 dark:text-emerald-300 shrink-0">
                          У ротації ({likesCount})
                        </span>
                      )}
                      {bucket === null && (
                        <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-black/[0.06] dark:bg-white/[0.08] text-ink-muted dark:text-sandstone shrink-0">
                          Поза ефіром ({likesCount})
                        </span>
                      )}
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-mono tabular-nums bg-black/[0.04] dark:bg-white/[0.06] text-ink-muted dark:text-parchment shrink-0"
                        title="Кількість прослуховувань"
                      >
                        <Headphones className="w-3 h-3 opacity-80" />
                        <span>{playsCount} просл.</span>
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted dark:text-sandstone truncate">
                      {track.artist}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 ml-auto shrink-0 relative">
                    <a
                      href={track.soundcloudUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-ink-muted dark:text-sandstone hover:bg-paper-warm dark:hover:bg-night-elevated transition-colors shrink-0"
                      title="Відкрити на SoundCloud"
                      aria-label={`Відкрити ${track.title} на SoundCloud`}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    {!showAllWaves && stationIdx >= 0 && (
                      <>
                        <button
                          type="button"
                          disabled={stationIdx === 0}
                          onClick={() => handleReorder(stationIdx, -1)}
                          aria-label="Підняти вище"
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-ink-muted dark:text-sandstone hover:bg-paper-warm dark:hover:bg-night-elevated disabled:opacity-30 cursor-pointer shrink-0"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={stationIdx === stationTracks.length - 1}
                          onClick={() => handleReorder(stationIdx, 1)}
                          aria-label="Опустити нижче"
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-ink-muted dark:text-sandstone hover:bg-paper-warm dark:hover:bg-night-elevated disabled:opacity-30 cursor-pointer shrink-0"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={deletingTrackId === track.id}
                      onClick={() => {
                        setOpenTrackMenuId((prev) => (prev === track.id ? null : track.id));
                        setConfirmDeleteTrackId(null);
                      }}
                      aria-label={`Дії для треку ${track.title}`}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-ink-muted dark:text-sandstone hover:text-ink dark:hover:text-cream-soft hover:bg-paper-warm dark:hover:bg-night-elevated cursor-pointer shrink-0 disabled:opacity-40"
                    >
                      {deletingTrackId === track.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <MoreHorizontal className="w-4 h-4" />
                      )}
                    </button>

                    {isMenuOpen && (
                      <div className="absolute right-0 top-full mt-1.5 z-30 w-56 rounded-xl bg-paper dark:bg-night-elevated border border-paper-sand dark:border-night-hover shadow-lg p-1.5">
                        {!isConfirmingDelete ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTrackId(track.id)}
                            className="w-full min-h-[40px] px-3 py-2 rounded-lg text-left text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-2 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Видалити трек</span>
                          </button>
                        ) : (
                          <div className="p-2 space-y-2">
                            <p className="text-xs text-ink dark:text-cream-soft">
                              Видалити «{track.title}» з ротації та бази?
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenTrackMenuId(null);
                                  setConfirmDeleteTrackId(null);
                                  void handleDelete(track.id);
                                }}
                                className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 cursor-pointer"
                              >
                                Підтвердити
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteTrackId(null);
                                  setOpenTrackMenuId(null);
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs text-ink-muted dark:text-sandstone hover:bg-paper-oat dark:hover:bg-night-hover cursor-pointer"
                              >
                                Скасувати
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
