import React from 'react';
import { CARD_FRAME_PRESETS } from '../../constants/cardFrames';
import { CARD_COLOR_PRESETS, EditPersonDraft } from './types';

interface CardAppearanceControlsProps {
  draft: EditPersonDraft;
  onUpdateField: <K extends keyof EditPersonDraft>(key: K, value: EditPersonDraft[K]) => void;
}

export const CardAppearanceControls: React.FC<CardAppearanceControlsProps> = ({
  draft,
  onUpdateField,
}) => {
  return (
    <div className="space-y-3">
      {/* Card Background Color */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold text-stone-600 dark:text-zinc-300">
            Колір картки роду
          </span>
          <span className="text-[10px] font-mono text-stone-400 dark:text-zinc-500 uppercase">
            {draft.cardBgColor}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {CARD_COLOR_PRESETS.map((c) => {
            const isActive = draft.cardBgColor.toLowerCase() === c.hex.toLowerCase();
            return (
              <button
                key={c.hex}
                type="button"
                onClick={() => onUpdateField('cardBgColor', c.hex)}
                style={{ backgroundColor: c.hex }}
                className={`w-6 h-6 rounded-full border transition-transform hover:scale-110 flex items-center justify-center cursor-pointer ${
                  isActive
                    ? 'ring-2 ring-emerald-700 dark:ring-emerald-400 ring-offset-1 dark:ring-offset-zinc-900 border-emerald-800'
                    : 'border-stone-300 dark:border-zinc-600'
                }`}
                title={c.name}
              >
                {isActive && <span className="w-1.5 h-1.5 rounded-full bg-emerald-900" />}
              </button>
            );
          })}

          <label
            className="w-6 h-6 rounded-full border border-dashed border-stone-400 dark:border-zinc-600 flex items-center justify-center cursor-pointer overflow-hidden bg-white dark:bg-zinc-800 hover:border-emerald-700"
            title="Власний колір"
          >
            <input
              type="color"
              value={draft.cardBgColor}
              onChange={(e) => onUpdateField('cardBgColor', e.target.value)}
              className="w-8 h-8 border-0 p-0 cursor-pointer opacity-90"
            />
          </label>
        </div>
      </div>

      {/* Card Frame Presets */}
      {!draft.isBlankScreenshot && (
        <div className="pt-2.5 border-t border-stone-200/70 dark:border-zinc-800">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold text-stone-600 dark:text-zinc-300">
              Зовнішня рамка
            </span>
            <span className="text-[10px] text-stone-400 dark:text-zinc-500 truncate max-w-[120px]">
              {CARD_FRAME_PRESETS.find((f) => f.id === draft.cardFrame)?.name || 'Класична'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {CARD_FRAME_PRESETS.map((preset) => {
              const active = draft.cardFrame === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onUpdateField('cardFrame', preset.id)}
                  className={`px-2 py-1 rounded-lg border text-[10.5px] font-medium text-left truncate transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-600 dark:border-emerald-500 text-emerald-900 dark:text-emerald-200'
                      : 'bg-white dark:bg-zinc-800 border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:border-stone-400'
                  }`}
                  title={preset.subtitle}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
