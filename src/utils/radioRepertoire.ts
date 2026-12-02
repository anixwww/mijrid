import type {
  Poem,
  RadioDailyPlaylist,
  RadioStationId,
  RadioTrack,
  WeeklyMusicSelection,
} from '../types.ts';

export const RADIO_TOP_LIKED_LIMIT = 10;
export const RADIO_LEAST_PLAYED_LIMIT = 10;
export const RADIO_NEWEST_ADMIN_LIMIT = RADIO_LEAST_PLAYED_LIMIT;
export const RADIO_REPERTOIRE_TARGET = RADIO_TOP_LIKED_LIMIT + RADIO_LEAST_PLAYED_LIMIT;

export const RADIO_SCORE_WEIGHT_LIKES = 0.4;
export const RADIO_SCORE_WEIGHT_PLAYS = 0.35;
export const RADIO_SCORE_WEIGHT_STALENESS = 0.25;
export const RADIO_SCORE_FLOOR = 0.05;
export const RADIO_STALENESS_CAP_DAYS = 30;

export type RadioRepertoireBucket = 'top_liked' | 'least_played' | 'random' | 'newest';

export interface RadioStationRepertoireResult {
  repertoireTracks: RadioTrack[];
  topLikedIds: Set<string>;
  leastPlayedIds: Set<string>;
  randomIds: Set<string>;
  newestIds: Set<string>;
  bucketById: Map<string, RadioRepertoireBucket>;
  tenthTopLikesThreshold: number;
}

export function getRadioDailyDateKey(now: Date | number = Date.now()): string {
  const date = now instanceof Date ? now : new Date(now);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Kyiv',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function fnv1a32(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseTimestampMs(raw?: string): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

function normalizedLikes(track: RadioTrack): number {
  const n = Number(track.likesCount ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function normalizedPlays(track: RadioTrack): number {
  const n = Number(track.playsCount ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function computeTopLikedMeta(stationTracks: readonly RadioTrack[]): {
  topLikedIds: Set<string>;
  tenthTopLikesThreshold: number;
} {
  const byLikes = [...stationTracks]
    .filter((track) => normalizedLikes(track) > 0)
    .sort((a, b) => {
      const likesDiff = normalizedLikes(b) - normalizedLikes(a);
      if (likesDiff !== 0) return likesDiff;
      const addedDiff = parseTimestampMs(b.addedAt) - parseTimestampMs(a.addedAt);
      if (addedDiff !== 0) return addedDiff;
      const orderDiff = (a.order ?? 0) - (b.order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return a.id.localeCompare(b.id);
    });

  const topLikedSlice = byLikes.slice(0, RADIO_TOP_LIKED_LIMIT);
  const topLikedIds = new Set(topLikedSlice.map((t) => t.id));
  const tenthTopLikesThreshold =
    topLikedSlice.length >= RADIO_TOP_LIKED_LIMIT
      ? normalizedLikes(topLikedSlice[RADIO_TOP_LIKED_LIMIT - 1])
      : 0;

  return { topLikedIds, tenthTopLikesThreshold };
}

function resolveReferenceNowMs(dateKey: string, nowMs?: number): number {
  if (typeof nowMs === 'number' && Number.isFinite(nowMs)) {
    return nowMs;
  }
  if (dateKey === getRadioDailyDateKey()) {
    return Date.now();
  }
  const parsed = Date.parse(`${dateKey}T12:00:00.000Z`);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function computeTrackDaysSinceLastPlay(track: RadioTrack, refNowMs: number): number {
  const lastPlayedMs = parseTimestampMs(track.lastPlayedAt);
  if (lastPlayedMs > 0) {
    return Math.min(
      RADIO_STALENESS_CAP_DAYS,
      Math.max(0, (refNowMs - lastPlayedMs) / 86_400_000)
    );
  }
  const plays = normalizedPlays(track);
  if (plays === 0) {
    return RADIO_STALENESS_CAP_DAYS;
  }
  const addedMs = parseTimestampMs(track.addedAt);
  if (addedMs > 0) {
    return Math.min(
      RADIO_STALENESS_CAP_DAYS,
      Math.max(0, (refNowMs - addedMs) / 86_400_000)
    );
  }
  return RADIO_STALENESS_CAP_DAYS / 2;
}

export function computeWeightedDailyRepertoire(
  allTracks: readonly RadioTrack[],
  station: RadioStationId,
  dateKey: string = getRadioDailyDateKey(),
  nowMs?: number
): RadioStationRepertoireResult {
  const stationTracks = allTracks.filter(
    (track) => (track.station === 'electronic' ? 'electronic' : 'indie') === station
  );
  const { topLikedIds, tenthTopLikesThreshold } = computeTopLikedMeta(stationTracks);

  if (stationTracks.length === 0) {
    return {
      repertoireTracks: [],
      topLikedIds,
      leastPlayedIds: new Set(),
      randomIds: new Set(),
      newestIds: new Set(),
      bucketById: new Map(),
      tenthTopLikesThreshold,
    };
  }

  const refNowMs = resolveReferenceNowMs(dateKey, nowMs);
  const canonical = [...stationTracks].sort((a, b) => a.id.localeCompare(b.id));

  let maxLikes = 0;
  let maxDays = 1;
  const daysById = new Map<string, number>();

  for (const track of canonical) {
    const likes = normalizedLikes(track);
    if (likes > maxLikes) maxLikes = likes;
    const days = computeTrackDaysSinceLastPlay(track, refNowMs);
    daysById.set(track.id, days);
    if (days > maxDays) maxDays = days;
  }

  const pool = canonical.map((track) => {
    const likesNorm = maxLikes > 0 ? normalizedLikes(track) / maxLikes : 0;
    const playsInv = 1 / (1 + normalizedPlays(track));
    const daysNorm = (daysById.get(track.id) ?? 0) / maxDays;
    const score =
      RADIO_SCORE_WEIGHT_LIKES * likesNorm +
      RADIO_SCORE_WEIGHT_PLAYS * playsInv +
      RADIO_SCORE_WEIGHT_STALENESS * daysNorm +
      RADIO_SCORE_FLOOR;
    return {
      track,
      weight: Number.isFinite(score) && score > 0 ? score : RADIO_SCORE_FLOOR,
    };
  });

  const targetCount = Math.min(RADIO_REPERTOIRE_TARGET, pool.length);
  const rng = mulberry32(fnv1a32(`${dateKey}:${station}:daily-playlist`));
  const selectedRaw: RadioTrack[] = [];

  while (selectedRaw.length < targetCount && pool.length > 0) {
    let totalWeight = 0;
    for (const item of pool) {
      totalWeight += item.weight;
    }
    if (totalWeight <= 0) {
      const idx = Math.floor(rng() * pool.length);
      selectedRaw.push(pool.splice(idx, 1)[0].track);
      continue;
    }
    let threshold = rng() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i += 1) {
      threshold -= pool[i].weight;
      if (threshold <= 0) {
        chosenIdx = i;
        break;
      }
    }
    selectedRaw.push(pool.splice(chosenIdx, 1)[0].track);
  }

  const bucketById = new Map<string, RadioRepertoireBucket>();
  const selectedTopLikedIds = new Set<string>();
  const rotationOtherIds = new Set<string>();

  const repertoireTracks: RadioTrack[] = selectedRaw.map((track) => {
    const bucket: RadioRepertoireBucket = topLikedIds.has(track.id) ? 'top_liked' : 'random';
    bucketById.set(track.id, bucket);
    if (bucket === 'top_liked') {
      selectedTopLikedIds.add(track.id);
    } else {
      rotationOtherIds.add(track.id);
    }
    return {
      ...track,
      inRepertoire: true,
      repertoireBucket: bucket,
    };
  });

  return {
    repertoireTracks,
    topLikedIds: selectedTopLikedIds,
    leastPlayedIds: rotationOtherIds,
    randomIds: rotationOtherIds,
    newestIds: rotationOtherIds,
    bucketById,
    tenthTopLikesThreshold,
  };
}

/**
 * Resolves the daily playlist for a station:
 * 1. If the server-persisted daily playlist ({ dateKey, station, trackIds[] }) matches today's dateKey,
 *    uses it directly (in exact trackIds order) for EVERY client, including admin.
 * 2. Else if tracks carry server-assigned inRepertoire annotations, preserves the server selection
 *    without recomputing client-side (even for admin when playsCount is present).
 * 3. Only when no server daily playlist / annotations exist (offline/fallback), computes locally
 *    using the weighted score + seeded weighted random selection.
 */
export function selectRadioStationRepertoire(
  allTracks: readonly RadioTrack[],
  station: RadioStationId,
  dateKey: string = getRadioDailyDateKey(),
  serverDailyPlaylist?: RadioDailyPlaylist | null,
  nowMs?: number
): RadioStationRepertoireResult {
  const stationTracks = allTracks.filter(
    (track) => (track.station === 'electronic' ? 'electronic' : 'indie') === station
  );

  // 1. Server-persisted daily playlist snapshot ({ dateKey, station, trackIds[] })
  if (
    serverDailyPlaylist &&
    serverDailyPlaylist.station === station &&
    serverDailyPlaylist.dateKey === dateKey &&
    Array.isArray(serverDailyPlaylist.trackIds)
  ) {
    const { topLikedIds: stationTopLikedIds, tenthTopLikesThreshold } =
      computeTopLikedMeta(stationTracks);
    const trackById = new Map(stationTracks.map((t) => [t.id, t]));
    const bucketById = new Map<string, RadioRepertoireBucket>();
    const topLikedIds = new Set<string>();
    const rotationOtherIds = new Set<string>();
    const repertoireTracks: RadioTrack[] = [];
    const seen = new Set<string>();

    for (const trackId of serverDailyPlaylist.trackIds) {
      if (seen.has(trackId)) continue;
      const track = trackById.get(trackId);
      if (!track) continue;
      seen.add(trackId);
      const bucket: RadioRepertoireBucket =
        track.repertoireBucket === 'top_liked' || stationTopLikedIds.has(track.id)
          ? 'top_liked'
          : track.repertoireBucket === 'least_played' || track.repertoireBucket === 'newest'
            ? track.repertoireBucket
            : 'random';
      bucketById.set(track.id, bucket);
      if (bucket === 'top_liked') {
        topLikedIds.add(track.id);
      } else {
        rotationOtherIds.add(track.id);
      }
      repertoireTracks.push({
        ...track,
        inRepertoire: true,
        repertoireBucket: bucket,
      });
    }

    return {
      repertoireTracks,
      topLikedIds,
      leastPlayedIds: rotationOtherIds,
      randomIds: rotationOtherIds,
      newestIds: rotationOtherIds,
      bucketById,
      tenthTopLikesThreshold,
    };
  }

  // 2. Server-annotated repertoire flags (for both regular users and admins)
  const hasServerAssignedRepertoire = stationTracks.some(
    (t) => typeof t.inRepertoire === 'boolean'
  );

  if (hasServerAssignedRepertoire) {
    const { tenthTopLikesThreshold } = computeTopLikedMeta(stationTracks);
    const topLikedIds = new Set<string>();
    const rotationOtherIds = new Set<string>();
    const bucketById = new Map<string, RadioRepertoireBucket>();
    const repertoireTracks: RadioTrack[] = [];

    for (const track of stationTracks) {
      if (track.inRepertoire === true) {
        const bucket: RadioRepertoireBucket =
          track.repertoireBucket === 'top_liked'
            ? 'top_liked'
            : track.repertoireBucket === 'least_played' || track.repertoireBucket === 'newest'
              ? track.repertoireBucket
              : 'random';
        bucketById.set(track.id, bucket);
        if (bucket === 'top_liked') {
          topLikedIds.add(track.id);
        } else {
          rotationOtherIds.add(track.id);
        }
        repertoireTracks.push({
          ...track,
          inRepertoire: true,
          repertoireBucket: bucket,
        });
      }
    }

    return {
      repertoireTracks,
      topLikedIds,
      leastPlayedIds: rotationOtherIds,
      randomIds: rotationOtherIds,
      newestIds: rotationOtherIds,
      bucketById,
      tenthTopLikesThreshold,
    };
  }

  // 3. Fallback-only client calculation when server playlist is unavailable
  return computeWeightedDailyRepertoire(stationTracks, station, dateKey, nowMs);
}

export function annotateAllRadioTracksWithRepertoire(
  allTracks: readonly RadioTrack[],
  dateKey: string = getRadioDailyDateKey(),
  serverDailyPlaylists?: Partial<Record<RadioStationId, RadioDailyPlaylist>>
): RadioTrack[] {
  const indieRep = selectRadioStationRepertoire(
    allTracks,
    'indie',
    dateKey,
    serverDailyPlaylists?.indie
  );
  const electronicRep = selectRadioStationRepertoire(
    allTracks,
    'electronic',
    dateKey,
    serverDailyPlaylists?.electronic
  );

  return allTracks.map((track) => {
    const rep =
      (track.station === 'electronic' ? 'electronic' : 'indie') === 'electronic'
        ? electronicRep
        : indieRep;
    const bucket = rep.bucketById.get(track.id) ?? null;
    return {
      ...track,
      inRepertoire: bucket !== null,
      repertoireBucket: bucket,
    };
  });
}

export function normalizeSoundCloudTrackUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function resolveTrackFavoriteId(
  track: { id: string; soundcloudUrl?: string },
  allRadioTracks: readonly RadioTrack[]
): string {
  if (allRadioTracks.some((rt) => rt.id === track.id)) {
    return track.id;
  }
  const normalizedUrl = normalizeSoundCloudTrackUrl(track.soundcloudUrl);
  if (normalizedUrl) {
    const byUrl = allRadioTracks.find(
      (rt) => normalizeSoundCloudTrackUrl(rt.soundcloudUrl) === normalizedUrl
    );
    if (byUrl) return byUrl.id;
  }
  return track.id;
}

export function isTrackFavorite(
  track: { id: string; soundcloudUrl?: string; isLiked?: boolean },
  likedTrackIds: readonly string[] | undefined,
  allRadioTracks: readonly RadioTrack[]
): boolean {
  if (track.isLiked) return true;
  if (!Array.isArray(likedTrackIds) || likedTrackIds.length === 0) return false;
  const likedSet = new Set(likedTrackIds);
  if (likedSet.has(track.id)) return true;
  const canonicalId = resolveTrackFavoriteId(track, allRadioTracks);
  if (canonicalId !== track.id && likedSet.has(canonicalId)) return true;
  const normalizedUrl = normalizeSoundCloudTrackUrl(track.soundcloudUrl);
  if (normalizedUrl) {
    const radioMatch = allRadioTracks.find(
      (rt) =>
        normalizeSoundCloudTrackUrl(rt.soundcloudUrl) === normalizedUrl &&
        (likedSet.has(rt.id) || Boolean(rt.isLiked))
    );
    if (radioMatch) return true;
  }
  return false;
}

export function getSavedRadioTracks(
  allTracks: readonly RadioTrack[],
  likedTrackIds?: readonly string[],
  weeklySelections?: readonly WeeklyMusicSelection[],
  poems?: readonly Poem[]
): RadioTrack[] {
  const likedOrder = Array.isArray(likedTrackIds) ? likedTrackIds : [];
  const likedSet = new Set(likedOrder);
  const orderIndex = new Map<string, number>();
  likedOrder.forEach((id, idx) => orderIndex.set(id, idx));

  // Include URL cross-links if a liked ID originates from a weekly selection or poem
  const likedNormalizedUrls = new Map<string, number>();
  if (Array.isArray(weeklySelections)) {
    for (const sel of weeklySelections) {
      for (const track of sel.tracks ?? []) {
        if (likedSet.has(track.id)) {
          const normUrl = normalizeSoundCloudTrackUrl(track.soundcloudUrl);
          const idx = orderIndex.get(track.id) ?? Number.MAX_SAFE_INTEGER;
          if (normUrl && (!likedNormalizedUrls.has(normUrl) || idx < likedNormalizedUrls.get(normUrl)!)) {
            likedNormalizedUrls.set(normUrl, idx);
          }
        }
      }
    }
  }
  if (Array.isArray(poems)) {
    for (const poem of poems) {
      const pTracks = [
        ...(Array.isArray(poem.soundcloudTracks) ? poem.soundcloudTracks : []),
        ...(poem.soundcloudTrack ? [poem.soundcloudTrack] : []),
      ];
      for (const track of pTracks) {
        if (likedSet.has(track.id)) {
          const normUrl = normalizeSoundCloudTrackUrl(track.soundcloudUrl);
          const idx = orderIndex.get(track.id) ?? Number.MAX_SAFE_INTEGER;
          if (normUrl && (!likedNormalizedUrls.has(normUrl) || idx < likedNormalizedUrls.get(normUrl)!)) {
            likedNormalizedUrls.set(normUrl, idx);
          }
        }
      }
    }
  }

  const results: RadioTrack[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const orderByResolvedId = new Map<string, number>(orderIndex);

  for (const track of allTracks) {
    const normUrl = normalizeSoundCloudTrackUrl(track.soundcloudUrl);
    const matchesByUrl = normUrl ? likedNormalizedUrls.has(normUrl) : false;
    if (Boolean(track.isLiked) || likedSet.has(track.id) || matchesByUrl) {
      const normalizedTrack: RadioTrack = {
        ...track,
        isLiked: true,
        likesCount: Math.max(1, track.likesCount ?? 1),
      };
      results.push(normalizedTrack);
      seenIds.add(track.id);
      if (normUrl) seenUrls.add(normUrl);
      if (!orderByResolvedId.has(track.id) && normUrl && likedNormalizedUrls.has(normUrl)) {
        orderByResolvedId.set(track.id, likedNormalizedUrls.get(normUrl)!);
      }
    }
  }

  if (Array.isArray(weeklySelections)) {
    for (const sel of weeklySelections) {
      const selTracks = sel.tracks ?? [];
      for (let i = 0; i < selTracks.length; i++) {
        const track = selTracks[i];
        if (!likedSet.has(track.id)) continue;
        const normUrl = normalizeSoundCloudTrackUrl(track.soundcloudUrl);
        if (seenIds.has(track.id) || (normUrl && seenUrls.has(normUrl))) continue;
        seenIds.add(track.id);
        if (normUrl) seenUrls.add(normUrl);
        results.push({
          id: track.id,
          title: track.title,
          artist: track.artist,
          soundcloudUrl: track.soundcloudUrl,
          embedTargetUrl: track.embedTargetUrl || track.soundcloudUrl,
          artworkUrl: track.artworkUrl,
          station: 'indie',
          order: i,
          addedAt: sel.createdAt || '',
          likesCount: 1,
          isLiked: true,
          sourceLabel: sel.periodLabel ? `Підбірка · ${sel.periodLabel}` : 'Підбірка',
        });
      }
    }
  }

  if (Array.isArray(poems)) {
    for (const poem of poems) {
      const pTracks = [
        ...(Array.isArray(poem.soundcloudTracks) ? poem.soundcloudTracks : []),
        ...(poem.soundcloudTrack ? [poem.soundcloudTrack] : []),
      ];
      for (let i = 0; i < pTracks.length; i++) {
        const track = pTracks[i];
        if (!likedSet.has(track.id)) continue;
        const normUrl = normalizeSoundCloudTrackUrl(track.soundcloudUrl);
        if (seenIds.has(track.id) || (normUrl && seenUrls.has(normUrl))) continue;
        seenIds.add(track.id);
        if (normUrl) seenUrls.add(normUrl);
        results.push({
          id: track.id,
          title: track.title,
          artist: track.artist,
          soundcloudUrl: track.soundcloudUrl,
          embedTargetUrl: track.embedTargetUrl || track.soundcloudUrl,
          artworkUrl: track.artworkUrl,
          station: 'indie',
          order: i,
          addedAt: poem.createdAt || '',
          likesCount: 1,
          isLiked: true,
          sourceLabel: poem.title ? `Вірші · ${poem.title}` : 'Вірші',
        });
      }
    }
  }

  return results.sort((a, b) => {
    const idxA = orderByResolvedId.has(a.id)
      ? orderByResolvedId.get(a.id)!
      : Number.MAX_SAFE_INTEGER;
    const idxB = orderByResolvedId.has(b.id)
      ? orderByResolvedId.get(b.id)!
      : Number.MAX_SAFE_INTEGER;
    if (idxA !== idxB) return idxA - idxB;
    return parseTimestampMs(b.addedAt) - parseTimestampMs(a.addedAt);
  });
}

export function getAllStationTracksOrdered(
  allTracks: readonly RadioTrack[],
  station: RadioStationId,
  dateKey: string = getRadioDailyDateKey(),
  serverDailyPlaylist?: RadioDailyPlaylist | null
): RadioTrack[] {
  const rep = selectRadioStationRepertoire(
    allTracks,
    station,
    dateKey,
    serverDailyPlaylist
  );
  const stationTracks = allTracks.filter(
    (track) => (track.station === 'electronic' ? 'electronic' : 'indie') === station
  );
  const offRotation = stationTracks
    .filter((track) => !rep.bucketById.has(track.id))
    .sort((a, b) => {
      const likesDiff = normalizedLikes(b) - normalizedLikes(a);
      if (likesDiff !== 0) return likesDiff;
      const addedDiff = parseTimestampMs(b.addedAt) - parseTimestampMs(a.addedAt);
      if (addedDiff !== 0) return addedDiff;
      const orderDiff = (a.order ?? 0) - (b.order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return a.id.localeCompare(b.id);
    })
    .map((track) => ({
      ...track,
      inRepertoire: false,
      repertoireBucket: null,
    }));

  return [...rep.repertoireTracks, ...offRotation];
}

