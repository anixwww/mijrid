import React from 'react';
import { TimelineTick, GenerationChronologyLine } from '../utils/timelineUtils';
import { Person } from '../types/tree';

interface TimelineRulerProps {
  ticks: TimelineTick[];
  generationLines?: GenerationChronologyLine[];
  viewportY: number;
  zoom: number;
  showGuidelines?: boolean;
  trackRef?: React.RefObject<HTMLDivElement | null>;
}

const TimelineRulerComponent: React.FC<TimelineRulerProps> = ({
  ticks,
  generationLines = [],
  viewportY,
  zoom,
  trackRef,
}) => {
  const hasGenerationLines = generationLines.length > 0;

  return (
    <div
      className="absolute top-0 left-0 bottom-0 w-20 sm:w-24 bg-[#f4f7f4]/95 dark:bg-zinc-900/95 border-r border-[#cad8cc] dark:border-zinc-800 z-30 select-none overflow-hidden pointer-events-none shadow-[2px_0_6px_rgba(0,0,0,0.03)]"
    >
      {/* Top Header Badge */}
      <div className="h-7 border-b border-[#cad8cc] dark:border-zinc-800 bg-[#e8efe9] dark:bg-zinc-800/90 flex items-center justify-center text-[9.5px] font-bold text-stone-700 dark:text-zinc-200 tracking-wider uppercase px-1 text-center">
        {hasGenerationLines ? 'Покоління' : 'Роки'}
      </div>

      {/* Synchronized Vertical Ruler Container */}
      <div
        ref={trackRef}
        className="relative w-full h-full"
        style={{
          transform: `translate3d(0px, ${viewportY}px, 0px)`,
          transformOrigin: '0 0',
        }}
      >
        {hasGenerationLines
          ? generationLines.map((gen) => {
              const scaledY = gen.y * zoom;

              return (
                <div
                  key={gen.id}
                  style={{
                    position: 'absolute',
                    top: `${scaledY}px`,
                    right: 0,
                    left: 0,
                    transform: 'translateY(-50%)',
                  }}
                  className="flex items-center justify-between pl-1.5 pr-0"
                >
                  <div className="min-w-0 flex-1 pr-1 leading-tight text-right">
                    <div className="font-mono tabular-nums text-[10px] sm:text-[10.5px] font-bold text-emerald-900 dark:text-emerald-300 truncate">
                      {gen.bandStart}–{String(gen.bandEnd).slice(-2)}
                    </div>
                    <div className="font-mono tabular-nums text-[8.5px] text-stone-500 dark:text-zinc-400">
                      ~{gen.avgYear} р.
                    </div>
                  </div>
                  <div className="w-2.5 h-0.5 rounded-full bg-emerald-700 dark:bg-emerald-400 shrink-0" />
                </div>
              );
            })
          : ticks.map((tick) => {
              const scaledY = tick.y * zoom;

              return (
                <div
                  key={tick.year}
                  style={{
                    position: 'absolute',
                    top: `${scaledY}px`,
                    right: 0,
                    left: 0,
                    transform: 'translateY(-50%)',
                  }}
                  className="flex items-center justify-between pr-2 pl-2"
                >
                  {/* Year Label */}
                  <span
                    className={`font-mono text-right ${
                      tick.isCentury
                        ? 'text-[11px] font-bold text-emerald-950 dark:text-emerald-400'
                        : tick.isMajor
                        ? 'text-[10px] font-semibold text-stone-700 dark:text-zinc-300'
                        : 'text-[9px] font-normal text-stone-600 dark:text-zinc-500'
                    }`}
                  >
                    {tick.year}
                  </span>

                  {/* Tick Mark on Right Border */}
                  <div
                    className={`h-0.5 rounded-full ${
                      tick.isCentury
                        ? 'w-3.5 bg-emerald-800 dark:bg-emerald-400'
                        : tick.isMajor
                        ? 'w-2.5 bg-stone-600 dark:bg-zinc-400'
                        : 'w-1.5 bg-stone-400 dark:bg-zinc-600'
                    }`}
                  />
                </div>
              );
            })}
      </div>
    </div>
  );
};

export const TimelineRuler = React.memo(TimelineRulerComponent);

interface CanvasTimelineGuidelinesProps {
  ticks: TimelineTick[];
  generationLines?: GenerationChronologyLine[];
  selectedPerson?: Person | null;
  allPersons?: Record<string, Person>;
}

const CanvasTimelineGuidelinesComponent: React.FC<CanvasTimelineGuidelinesProps> = ({
  ticks,
  generationLines = [],
}) => {
  if (generationLines.length > 0) {
    return (
      <div
        className="absolute top-0 left-0 w-full h-full pointer-events-none select-none"
        style={{ zIndex: 26 }}
      >
        {generationLines.map((gen) => {
          const leftBadgeX = Math.max(20, gen.minX - 18);
          const rightBadgeX = Math.min(11960, gen.maxX + 18);

          return (
            <div
              key={gen.id}
              style={{
                position: 'absolute',
                top: `${gen.y}px`,
                left: 0,
                right: 0,
                transform: 'translateY(-50%)',
              }}
            >
              {/* Full-canvas horizontal dashed line passing through the generation's cards */}
              <div className="w-full border-t-[1.5px] border-dashed border-emerald-700/55 dark:border-emerald-400/45" />

              {/* Left generation period badge beside the leftmost card */}
              <div
                style={{ left: `${leftBadgeX}px` }}
                className="absolute top-0 -translate-x-full -translate-y-1/2 px-2.5 py-1 rounded-lg bg-white/92 dark:bg-zinc-900/92 border border-emerald-600/45 dark:border-emerald-400/45 shadow-sm backdrop-blur-xs flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                <span className="font-mono tabular-nums text-[11px] font-bold text-emerald-950 dark:text-emerald-200">
                  {gen.approxLabel}
                </span>
                <span className="font-mono tabular-nums text-[9.5px] text-stone-500 dark:text-zinc-400">
                  (сер. {gen.avgYear})
                </span>
              </div>

              {/* Right generation period badge beside the rightmost card */}
              <div
                style={{ left: `${rightBadgeX}px` }}
                className="absolute top-0 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-white/92 dark:bg-zinc-900/92 border border-emerald-600/45 dark:border-emerald-400/45 shadow-sm backdrop-blur-xs flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className="font-mono tabular-nums text-[11px] font-bold text-emerald-950 dark:text-emerald-200">
                  {gen.approxLabel}
                </span>
                <span className="font-mono tabular-nums text-[9.5px] text-stone-500 dark:text-zinc-400">
                  · {gen.personCount} ос.
                </span>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="absolute top-0 left-0 w-full h-full pointer-events-none select-none">
      {/* Fallback background timeline year ticks */}
      {ticks.map((tick) => {
        if (!tick.isMajor && !tick.isCentury) return null;

        return (
          <div
            key={tick.year}
            style={{
              position: 'absolute',
              top: `${tick.y}px`,
              left: 0,
              right: 0,
              transform: 'translateY(-50%)',
            }}
            className="flex items-center"
          >
            {/* Guide line across entire canvas */}
            <div
              className={`w-full border-t ${
                tick.isCentury
                  ? 'border-emerald-700/25 dark:border-emerald-400/25 border-dashed'
                  : 'border-stone-300/40 dark:border-zinc-700/40 border-dotted'
              }`}
            />
            {/* Subtle year marker inside canvas */}
            <span
              className={`text-[9px] font-mono select-none px-2 py-0.5 rounded opacity-40 ml-4 ${
                tick.isCentury
                  ? 'text-emerald-900 bg-emerald-100/40 font-bold'
                  : 'text-stone-500'
              }`}
            >
              {tick.year} р.
            </span>
          </div>
        );
      })}
    </div>
  );
};

export const CanvasTimelineGuidelines = React.memo(CanvasTimelineGuidelinesComponent);
