import type { Poem, RadioStationId, RadioTrack, WeeklyMusicSelection } from '../types.ts';

export const RADIO_TOP_LIKED_LIMIT = 10;
export const RADIO_LEAST_PLAYED_LIMIT = 10;
export const RADIO_NEWEST_ADMIN_LIMIT = RADIO_LEAST_PLAYED_LIMIT;
export const RADIO_REPERTOIRE_TARGET = RADIO_TOP_LIKED_LIMIT + RADIO_LEAST_PLAYED_LIMIT;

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

function fnv1a32(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleTracksWithSeed(tracks: readonly RadioTrack[], seed: string): RadioTrack[] {
  const canonical = [...tracks].sort((a, b) => a.id.localeCompare(b.id));
  const rng = mulberry32(fnv1a32(seed));
  for (let i = canonical.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [canonical[i], canonical[j]] = [canonical[j], canonical[i]];
  }
  return canonical;
}

function parseAddedAtMs(addedAt?: string): number {
  if (!addedAt) return 0;
  const ms = Date.parse(addedAt);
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

/**
 * Forms the active daily repertoire for a single radio wave:
 * - Up to 10 tracks with likes > 0 and highest likes count (top-liked)
 * - Remaining rotation slots (at least 10, up to 20 total) filled with the least-played tracks
 *   (lowest playsCount first, daily seeded tie-breaker for equal play counts)
 * - When called on a non-admin client where playsCount is stripped for privacy and server
 *   already supplied repertoire annotations, preserves the server's repertoire picks
 * - Active ether order shuffled daily
 */
export function selectRadioStationRepertoire(
  allTracks: readonly RadioTrack[],
  station: RadioStationId,
  dateKey: string = getRadioDailyDateKey()
): RadioStationRepertoireResult {
  const stationTracks = allTracks.filter(
    (track) => (track.station === 'electronic' ? 'electronic' : 'indie') === station
  );

  const hasAnyPlaysCount = stationTracks.some((t) => typeof t.playsCount === 'number');
  const hasServerAssignedRepertoire =
    !hasAnyPlaysCount &&
    stationTracks.some((t) => typeof t.inRepertoire === 'boolean');

  if (hasServerAssignedRepertoire) {
    const topLikedIds = new Set<string>();
    const leastPlayedIds = new Set<string>();
    const bucketById = new Map<string, RadioRepertoireBucket>();
    const taggedTracks: RadioTrack[] = [];
    const topLikedScores: number[] = [];

    for (const track of stationTracks) {
      if (track.inRepertoire === true) {
        const bucket: RadioRepertoireBucket =
          track.repertoireBucket === 'top_liked'
            ? 'top_liked'
            : track.repertoireBucket === 'random' || track.repertoireBucket === 'newest'
              ? track.repertoireBucket
              : 'least_played';
        bucketById.set(track.id, bucket);
        if (bucket === 'top_liked') {
          topLikedIds.add(track.id);
          topLikedScores.push(normalizedLikes(track));
        } else {
          leastPlayedIds.add(track.id);
        }
        taggedTracks.push({
          ...track,
          inRepertoire: true,
          repertoireBucket: bucket,
        });
      }
    }

    // If a brand-new track arrived from Firestore before catalog polling caught up, allow it in
    if (taggedTracks.length < RADIO_REPERTOIRE_TARGET) {
      for (const track of stationTracks) {
        if (taggedTracks.length >= RADIO_REPERTOIRE_TARGET) break;
        if (track.inRepertoire === undefined && !bucketById.has(track.id)) {
          bucketById.set(track.id, 'least_played');
          leastPlayedIds.add(track.id);
          taggedTracks.push({
            ...track,
            inRepertoire: true,
            repertoireBucket: 'least_played',
          });
        }
      }
    }

    topLikedScores.sort((a, b) => b - a);
    const tenthTopLikesThreshold =
      topLikedScores.length >= RADIO_TOP_LIKED_LIMIT
        ? topLikedScores[RADIO_TOP_LIKED_LIMIT - 1]
        : 0;

    const repertoireTracks = shuffleTracksWithSeed(taggedTracks, `${dateKey}:${station}:ether`);
    return {
      repertoireTracks,
      topLikedIds,
      leastPlayedIds,
      randomIds: leastPlayedIds,
      newestIds: leastPlayedIds,
      bucketById,
      tenthTopLikesThreshold,
    };
  }

  const byLikes = [...stationTracks]
    .filter((track) => normalizedLikes(track) > 0)
    .sort((a, b) => {
      const likesDiff = normalizedLikes(b) - normalizedLikes(a);
      if (likesDiff !== 0) return likesDiff;
      const addedDiff = parseAddedAtMs(b.addedAt) - parseAddedAtMs(a.addedAt);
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

  const remainingTracks = stationTracks.filter((t) => !topLikedIds.has(t.id));
  const tieOrderById = new Map<string, number>();
  for (const track of remainingTracks) {
    tieOrderById.set(track.id, fnv1a32(`${dateKey}:${station}:least:${track.id}`));
  }

  const sortedByLeastPlayed = [...remainingTracks].sort((a, b) => {
    const playsDiff = normalizedPlays(a) - normalizedPlays(b);
    if (playsDiff !== 0) return playsDiff;
    const tieDiff = (tieOrderById.get(a.id) ?? 0) - (tieOrderById.get(b.id) ?? 0);
    if (tieDiff !== 0) return tieDiff;
    return a.id.localeCompare(b.id);
  });

  const leastPlayedLimit = Math.max(
    RADIO_LEAST_PLAYED_LIMIT,
    RADIO_REPERTOIRE_TARGET - topLikedSlice.length
  );
  const leastPlayedSlice = sortedByLeastPlayed.slice(0, leastPlayedLimit);
  const leastPlayedIds = new Set(leastPlayedSlice.map((t) => t.id));

  const bucketById = new Map<string, RadioRepertoireBucket>();
  const taggedTracks: RadioTrack[] = [];

  for (const track of leastPlayedSlice) {
    bucketById.set(track.id, 'least_played');
    taggedTracks.push({
      ...track,
      inRepertoire: true,
      repertoireBucket: 'least_played',
    });
  }

  for (const track of topLikedSlice) {
    bucketById.set(track.id, 'top_liked');
    taggedTracks.push({
      ...track,
      inRepertoire: true,
      repertoireBucket: 'top_liked',
    });
  }

  const repertoireTracks = shuffleTracksWithSeed(taggedTracks, `${dateKey}:${station}:ether`);

  return {
    repertoireTracks,
    topLikedIds,
    leastPlayedIds,
    randomIds: leastPlayedIds,
    newestIds: leastPlayedIds,
    bucketById,
    tenthTopLikesThreshold,
  };
}

export function annotateAllRadioTracksWithRepertoire(
  allTracks: readonly RadioTrack[],
  dateKey: string = getRadioDailyDateKey()
): RadioTrack[] {
  const indieRep = selectRadioStationRepertoire(allTracks, 'indie', dateKey);
  const electronicRep = selectRadioStationRepertoire(allTracks, 'electronic', dateKey);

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
    return parseAddedAtMs(b.addedAt) - parseAddedAtMs(a.addedAt);
  });
}

export function getAllStationTracksOrdered(
  allTracks: readonly RadioTrack[],
  station: RadioStationId,
  dateKey: string = getRadioDailyDateKey()
): RadioTrack[] {
  const rep = selectRadioStationRepertoire(allTracks, station, dateKey);
  const stationTracks = allTracks.filter(
    (track) => (track.station === 'electronic' ? 'electronic' : 'indie') === station
  );
  const offRotation = stationTracks
    .filter((track) => !rep.bucketById.has(track.id))
    .sort((a, b) => {
      const likesDiff = normalizedLikes(b) - normalizedLikes(a);
      if (likesDiff !== 0) return likesDiff;
      const addedDiff = parseAddedAtMs(b.addedAt) - parseAddedAtMs(a.addedAt);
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

