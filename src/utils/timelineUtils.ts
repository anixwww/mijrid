import { Person } from '../types/tree';
import { extractBirthYear, extractDeathYear } from './dateUtils';

export { extractBirthYear, extractDeathYear };

export const DEFAULT_START_YEAR = 1750;
export const DEFAULT_END_YEAR = 2030;
export const DEFAULT_PIXELS_PER_YEAR = 6; // 10 years = 60px, 25 years = 150px
const TIMELINE_TOP_OFFSET = 80;

/**
 * Checks if a person lived or was active during a given year range [minYear, maxYear]
 */
export function isPersonInYearRange(person: Person, minYear: number, maxYear: number): boolean {
  const bYr = extractBirthYear(person);
  const dYr = extractDeathYear(person);

  if (bYr !== null && dYr !== null) {
    return bYr <= maxYear && dYr >= minYear;
  }

  if (bYr !== null) {
    if (!person.isDeceased) {
      return bYr <= maxYear && 2026 >= minYear;
    } else {
      const estEnd = bYr + 75;
      return bYr <= maxYear && estEnd >= minYear;
    }
  }

  if (dYr !== null) {
    const estStart = dYr - 75;
    return estStart <= maxYear && dYr >= minYear;
  }

  if (person.yearsDisplay) {
    const matchedYears = person.yearsDisplay.match(/\b(1[6-9]\d{2}|20\d{2})\b/g);
    if (matchedYears) {
      return matchedYears.some((yStr) => {
        const y = parseInt(yStr, 10);
        return y >= minYear && y <= maxYear;
      });
    }
  }

  return false;
}

/**
 * Converts a year to Y coordinate on canvas
 */
export function yearToY(
  year: number,
  startYear: number = DEFAULT_START_YEAR,
  pixelsPerYear: number = DEFAULT_PIXELS_PER_YEAR
): number {
  return TIMELINE_TOP_OFFSET + (year - startYear) * pixelsPerYear;
}

export interface TimelineTick {
  year: number;
  y: number;
  isMajor: boolean; // e.g. every 50 or 25 years
  isCentury: boolean;
}

/**
 * Generates ticks for the timeline
 */
export function generateTimelineTicks(
  startYear: number = DEFAULT_START_YEAR,
  endYear: number = DEFAULT_END_YEAR,
  stepYears: number = 10,
  pixelsPerYear: number = DEFAULT_PIXELS_PER_YEAR
): TimelineTick[] {
  const ticks: TimelineTick[] = [];

  // Round startYear down to multiple of stepYears
  const firstYear = Math.floor(startYear / stepYears) * stepYears;
  const lastYear = Math.ceil(endYear / stepYears) * stepYears;

  for (let yr = firstYear; yr <= lastYear; yr += stepYears) {
    ticks.push({
      year: yr,
      y: yearToY(yr, startYear, pixelsPerYear),
      isMajor: yr % 25 === 0,
      isCentury: yr % 100 === 0,
    });
  }

  return ticks;
}

export interface GenerationChronologyLine {
  id: string;
  y: number;
  avgYear: number;
  bandStart: number;
  bandEnd: number;
  label: string;
  approxLabel: string;
  minYear: number;
  maxYear: number;
  personCount: number;
  minX: number;
  maxX: number;
}

/**
 * Groups persons arranged on horizontal rows into clear generations and computes
 * each generation's average birth year and ~5-year period label (e.g. "1930–1935 рр.").
 */
export function computeGenerationChronologyLines(
  persons: Record<string, Person>,
  cardWidth: number = 132,
  cardHeight: number = 142
): GenerationChronologyLine[] {
  const candidates = Object.values(persons)
    .filter(
      (p) =>
        !p.isGhost &&
        !p.isBlankScreenshot &&
        Number.isFinite(p.x) &&
        Number.isFinite(p.y)
    )
    .sort((a, b) => a.y - b.y);

  if (candidates.length < 2) return [];

  // 1. Cluster cards by horizontal row (close Y coordinates)
  const clusters: Person[][] = [];
  let currentCluster: Person[] = [candidates[0]];
  let clusterMinY = candidates[0].y;
  let lastY = candidates[0].y;

  for (let i = 1; i < candidates.length; i++) {
    const p = candidates[i];
    if (p.y - lastY <= 115 && p.y - clusterMinY <= 155) {
      currentCluster.push(p);
      lastY = p.y;
    } else {
      clusters.push(currentCluster);
      currentCluster = [p];
      clusterMinY = p.y;
      lastY = p.y;
    }
  }
  clusters.push(currentCluster);

  const lines: GenerationChronologyLine[] = [];

  clusters.forEach((row, idx) => {
    const dated = row
      .map((p) => ({ person: p, year: extractBirthYear(p) }))
      .filter((item): item is { person: Person; year: number } =>
        item.year !== null && item.year >= 1500 && item.year <= 2035
      );

    if (dated.length < 2) return;

    const sortedYears = dated.map((d) => d.year).sort((a, b) => a - b);
    const totalSpread = sortedYears[sortedYears.length - 1] - sortedYears[0];
    const medianYear = sortedYears[Math.floor(sortedYears.length / 2)];

    let activeDated = dated;
    if (totalSpread > 45) {
      // Keep dense core around median if there are stray unrelated dates on the same Y
      const core = dated.filter((d) => Math.abs(d.year - medianYear) <= 20);
      if (core.length >= 2 && core.length >= Math.ceil(dated.length * 0.6)) {
        activeDated = core;
      } else {
        return;
      }
    }

    const activeYears = activeDated.map((d) => d.year);
    const minYear = Math.min(...activeYears);
    const maxYear = Math.max(...activeYears);
    const avgFloat = activeYears.reduce((sum, y) => sum + y, 0) / activeYears.length;
    const avgYear = Math.round(avgFloat);

    // Build 5-year approximate band (e.g. 1932, 1934, 1935 -> avg 1933.7 -> 1930–1935 рр.)
    const bandStart =
      avgYear % 5 === 0 && avgFloat < avgYear
        ? avgYear - 5
        : Math.floor(avgYear / 5) * 5;
    const bandEnd = bandStart + 5;
    const label = `${bandStart}–${bandEnd} рр.`;
    const approxLabel = `~${label}`;

    const meanCardY =
      activeDated.reduce((sum, d) => sum + d.person.y, 0) / activeDated.length;
    const lineY = Math.round(meanCardY + cardHeight / 2);

    const minX = Math.min(...row.map((p) => p.x));
    const maxX = Math.max(...row.map((p) => p.x + cardWidth));

    lines.push({
      id: `gen-line-${idx}-${bandStart}-${lineY}`,
      y: lineY,
      avgYear,
      bandStart,
      bandEnd,
      label,
      approxLabel,
      minYear,
      maxYear,
      personCount: activeDated.length,
      minX,
      maxX,
    });
  });

  return lines;
}
