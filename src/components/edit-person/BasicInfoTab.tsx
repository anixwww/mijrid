import React, { useState } from 'react';
import { SilhouetteAvatar } from '../SilhouetteAvatar';
import { formatSingleDate, UKRAINIAN_MONTHS } from '../../utils/dateUtils';
import { getResolvedMediaSrc, handleUploadImageError } from '../../utils/mediaSync';
import { CardAppearanceControls } from './CardAppearanceControls';
import {
  EditPersonDraft,
  LiveCardWarning,
  formatDraftYearsDisplay,
} from './types';
import {
  Upload,
  Calendar,
  Sparkles,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Home,
  Trash2,
  StickyNote,
  Check,
  Camera,
  Palette,
} from 'lucide-react';

interface BasicInfoTabProps {
  draft: EditPersonDraft;
  clanSuggestions: string[];
  warnings: LiveCardWarning[];
  isUploadingAvatar: boolean;
  isUploadingScreenshot?: boolean;
  onUpdateField: <K extends keyof EditPersonDraft>(key: K, value: EditPersonDraft[K]) => void;
  onUploadAvatarFile: (file: File) => void;
  onUploadScreenshotFile?: (file: File) => void;
}

type CardMode = 'person' | 'ghost' | 'screenshot';

const inputBaseClass =
  'w-full min-w-0 text-sm px-3 py-2 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/35 focus:border-emerald-600 dark:focus:border-emerald-500 transition-colors';

const compactInputClass =
  'w-full min-w-0 text-xs px-2.5 py-2 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/35 focus:border-emerald-600 dark:focus:border-emerald-500 transition-colors';

export const BasicInfoTab: React.FC<BasicInfoTabProps> = ({
  draft,
  clanSuggestions,
  warnings,
  isUploadingAvatar,
  isUploadingScreenshot = false,
  onUpdateField,
  onUploadAvatarFile,
  onUploadScreenshotFile,
}) => {
  const [showExtraIdentity, setShowExtraIdentity] = useState(() =>
    Boolean(draft.clanName.trim() || draft.nickname.trim() || draft.houseNumber.trim())
  );
  const [showCustomYearsLabel, setShowCustomYearsLabel] = useState(() => {
    const trimmed = draft.yearsDisplay.trim();
    if (!trimmed) return false;
    return trimmed !== formatDraftYearsDisplay(draft);
  });
  const [showMobileAppearance, setShowMobileAppearance] = useState(false);

  const cardMode: CardMode = draft.isBlankScreenshot
    ? 'screenshot'
    : draft.isGhost
    ? 'ghost'
    : 'person';

  const handleCardModeChange = (mode: CardMode) => {
    if (mode === 'person') {
      onUpdateField('isGhost', false);
      onUpdateField('isBlankScreenshot', false);
    } else if (mode === 'ghost') {
      onUpdateField('isGhost', true);
      onUpdateField('isBlankScreenshot', false);
      if (
        !draft.cardBgColor ||
        draft.cardBgColor === '#e8efe9' ||
        draft.cardBgColor === '#f1f5f9'
      ) {
        onUpdateField('cardBgColor', '#fef3c7');
      }
    } else {
      onUpdateField('isBlankScreenshot', true);
      onUpdateField('isGhost', false);
    }
  };

  const formattedBirthPreview = formatSingleDate(
    draft.birthDay,
    draft.birthMonth,
    draft.birthYear,
    '.',
    draft.birthDateType === 'period' ? draft.birthYearEnd : undefined,
    draft.birthDateType === 'about'
  );

  const formattedDeathPreview = draft.isDeceased
    ? formatSingleDate(draft.deathDay, draft.deathMonth, draft.deathYear, '.')
    : '';

  const handleMobileAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onUploadAvatarFile(file);
    e.target.value = '';
  };

  const handleAutoGenerateYears = () => {
    onUpdateField('yearsDisplay', formatDraftYearsDisplay(draft));
  };

  const extraIdentitySummary = [
    draft.clanName.trim() ? `Рід ${draft.clanName.trim()}` : null,
    draft.nickname.trim() ? `«${draft.nickname.trim()}»` : null,
    draft.houseNumber.trim() ? `№${draft.houseNumber.trim()}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-5 animate-in fade-in-50 duration-150">
      {/* Mobile-only live alerts (on desktop they live in the left rail) */}
      {warnings.length > 0 && (
        <div className="md:hidden space-y-1.5">
          {warnings.map((w) => (
            <div
              key={w.id}
              className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                w.severity === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
              }`}
            >
              {w.severity === 'error' ? (
                <AlertCircle size={14} className="text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
              )}
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Mobile-only Portrait Bar */}
      {cardMode !== 'ghost' && (
        <div className="md:hidden flex items-center gap-3.5 pb-4 border-b border-stone-200 dark:border-zinc-800">
          <SilhouetteAvatar
            gender={draft.gender}
            avatarUrl={draft.avatarUrl}
            name={`${draft.firstName} ${draft.lastName}`}
            size="lg"
          />
          <div className="flex-1 min-w-0 space-y-2">
            <div className="text-xs font-semibold text-stone-800 dark:text-zinc-200">Світлина</div>
            <div className="flex items-center gap-2 flex-wrap">
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-stone-50 dark:hover:bg-zinc-700 text-xs text-stone-800 dark:text-zinc-200 font-medium transition-colors">
                <Upload size={13} className="text-emerald-700 dark:text-emerald-400" />
                <span>
                  {isUploadingAvatar
                    ? 'Завантаження...'
                    : draft.avatarUrl
                    ? 'Змінити фото'
                    : 'Завантажити фото'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleMobileAvatarChange}
                  disabled={isUploadingAvatar}
                  className="hidden"
                />
              </label>
              {draft.avatarUrl && (
                <button
                  type="button"
                  onClick={() => onUpdateField('avatarUrl', undefined)}
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>Видалити</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Compact Top Control Bar: Card Type + Gender */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-4 border-b border-stone-200/80 dark:border-zinc-800">
        <div
          role="tablist"
          aria-label="Тип картки"
          className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-800/90 border border-stone-200 dark:border-zinc-700"
        >
          {(
            [
              { id: 'person', label: 'Картка особи' },
              { id: 'ghost', label: 'Стікер' },
              { id: 'screenshot', label: 'Скріншот' },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              role="tab"
              aria-selected={cardMode === mode.id}
              onClick={() => handleCardModeChange(mode.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-all cursor-pointer ${
                cardMode === mode.id
                  ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center bg-stone-100 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-lg p-0.5">
          <button
            type="button"
            onClick={() => onUpdateField('gender', 'male')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              draft.gender === 'male'
                ? 'bg-sky-800 text-white shadow-2xs'
                : 'text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            Чоловіча
          </button>
          <button
            type="button"
            onClick={() => onUpdateField('gender', 'female')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              draft.gender === 'female'
                ? 'bg-rose-800 text-white shadow-2xs'
                : 'text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            Жіноча
          </button>
        </div>
      </div>

      {/* Contextual Block: Sticky Note Mode */}
      {cardMode === 'ghost' && (
        <section className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/75 dark:bg-amber-950/20 space-y-2 animate-in fade-in-50 duration-150">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
            <StickyNote size={13} className="text-amber-600 dark:text-amber-400" />
            <span>Текст нотатки-стікера</span>
          </label>
          <textarea
            rows={3}
            value={draft.ghostNote}
            onChange={(e) => onUpdateField('ghostNote', e.target.value)}
            placeholder="Введіть текст нотатки, гіпотезу або згадку з метрики..."
            className="w-full min-w-0 text-xs px-3 py-2 rounded-lg border border-amber-300/90 dark:border-amber-800/70 bg-white dark:bg-zinc-950 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-500/35 focus:border-amber-500 resize-y"
          />
          <p className="text-[11px] text-amber-800/85 dark:text-amber-300/80">
            Відображається на полотні як жовтий стікер; усі зв&apos;язки з картками — пунктирною лінією.
          </p>
        </section>
      )}

      {/* Contextual Block: Undeciphered Screenshot Mode */}
      {cardMode === 'screenshot' && onUploadScreenshotFile && (
        <section className="p-3.5 rounded-xl border border-dashed border-amber-400 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/20 space-y-3 animate-in fade-in-50 duration-150">
          <div className="flex items-center gap-3 flex-wrap">
            {draft.screenshotUrl && (
              <img
                src={getResolvedMediaSrc(draft.screenshotUrl)}
                alt="Скріншот запису"
                onError={(e) => handleUploadImageError(e, draft.screenshotUrl)}
                className={`w-16 h-16 rounded-lg border border-amber-300 dark:border-amber-700 shrink-0 bg-zinc-900 ${
                  draft.screenshotFit === 'contain' ? 'object-contain' : 'object-cover'
                }`}
              />
            )}
            <div className="flex items-center gap-2 flex-wrap">
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-zinc-900 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-xs font-semibold text-amber-900 dark:text-amber-200 transition-colors">
                <Upload size={13} />
                <span>
                  {isUploadingScreenshot
                    ? 'Завантаження...'
                    : draft.screenshotUrl
                    ? 'Замінити фото'
                    : 'Завантажити скріншот'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={isUploadingScreenshot}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onUploadScreenshotFile(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
              {draft.screenshotUrl && (
                <button
                  type="button"
                  onClick={() => onUpdateField('screenshotUrl', undefined)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>Прибрати фото</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (
                    draft.screenshotUrl &&
                    !draft.metricDocuments.some((d) => d.url === draft.screenshotUrl)
                  ) {
                    onUpdateField('metricDocuments', [
                      ...draft.metricDocuments,
                      {
                        id: `doc-${Date.now()}`,
                        type: 'other',
                        url: draft.screenshotUrl,
                        title:
                          draft.firstName && draft.firstName !== 'Нерозшифрований запис'
                            ? `Фото: ${draft.firstName}`
                            : 'Фото нерозшифрованого запису',
                      },
                    ]);
                  }
                  if (draft.firstName === 'Нерозшифрований запис') {
                    onUpdateField('firstName', '');
                  }
                  onUpdateField('isBlankScreenshot', false);
                  onUpdateField('screenshotUrl', undefined);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold transition-colors cursor-pointer shadow-2xs"
                title="Перевести у звичайну картку особи (фото збережеться в документах)"
              >
                <Check size={12} />
                <span>Розшифровано → Картка</span>
              </button>
              {draft.screenshotUrl && (
                <button
                  type="button"
                  onClick={() => {
                    if (draft.firstName === 'Нерозшифрований запис') {
                      onUpdateField('firstName', '');
                    }
                    onUpdateField('avatarUrl', draft.screenshotUrl);
                    onUpdateField('isBlankScreenshot', false);
                    onUpdateField('screenshotUrl', undefined);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold transition-colors cursor-pointer shadow-2xs"
                  title="Перевести у звичайну картку особи і поставити це фото як портрет (аватар)"
                >
                  <Camera size={12} />
                  <span>Як аватар</span>
                </button>
              )}
            </div>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-200/70 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700">
              <button
                type="button"
                onClick={() => onUpdateField('screenshotFit', 'cover')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  draft.screenshotFit !== 'contain'
                    ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-2xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
                }`}
              >
                На всю картку
              </button>
              <button
                type="button"
                onClick={() => onUpdateField('screenshotFit', 'contain')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  draft.screenshotFit === 'contain'
                    ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-2xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
                }`}
              >
                Помістити цілком
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-300">
              <StickyNote size={12} className="text-amber-600 dark:text-amber-400" />
              <span>Нотатка / звідки фото</span>
            </label>
            <textarea
              rows={2}
              value={draft.ghostNote}
              onChange={(e) => onUpdateField('ghostNote', e.target.value)}
              placeholder="Напр.: Метрична книга 1906 р., аркуш 14..."
              className="w-full min-w-0 text-xs px-3 py-2 rounded-lg border border-amber-300/80 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-500/35 resize-y"
            />
          </div>
        </section>
      )}

      {/* SECTION 1: Identity & Names */}
      <section className="space-y-3.5">
        <h4 className="text-xs font-semibold tracking-wide text-stone-500 dark:text-zinc-400">
          01 · Ідентифікація та імена
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="min-w-0">
            <label className="block text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1">
              Ім&apos;я <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={draft.firstName}
              onChange={(e) => onUpdateField('firstName', e.target.value)}
              placeholder="напр. Тарас"
              className={inputBaseClass}
            />
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1">
              Прізвище
            </label>
            <input
              type="text"
              value={draft.lastName}
              onChange={(e) => onUpdateField('lastName', e.target.value)}
              placeholder="напр. Коваленко"
              className={inputBaseClass}
            />
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1">
              По батькові
            </label>
            <input
              type="text"
              value={draft.patronymic}
              onChange={(e) => onUpdateField('patronymic', e.target.value)}
              placeholder="напр. Григорович"
              className={inputBaseClass}
            />
          </div>

          {draft.gender === 'female' && (
            <div className="min-w-0">
              <label className="block text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1">
                Дівоче прізвище
              </label>
              <input
                type="text"
                value={draft.maidenName}
                onChange={(e) => onUpdateField('maidenName', e.target.value)}
                placeholder="напр. Коваль"
                className={inputBaseClass}
              />
            </div>
          )}
        </div>

        {/* Secondary Identity Group (Clan, Nickname, House Number) */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowExtraIdentity((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
          >
            {showExtraIdentity ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            <span>Рід, прізвисько та номер дому</span>
            {!showExtraIdentity && extraIdentitySummary && (
              <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 truncate max-w-[260px]">
                · {extraIdentitySummary}
              </span>
            )}
          </button>

          {showExtraIdentity && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3.5 animate-in fade-in-50 duration-150">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1">
                  Рід (родинна гілка)
                </label>
                <input
                  type="text"
                  list="edit-person-clan-suggestions"
                  value={draft.clanName}
                  onChange={(e) => onUpdateField('clanName', e.target.value)}
                  placeholder="напр. Кобилецький"
                  className={inputBaseClass}
                />
                {clanSuggestions.length > 0 && (
                  <datalist id="edit-person-clan-suggestions">
                    {clanSuggestions.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                )}
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1">
                  Прізвисько («придомок»)
                </label>
                <input
                  type="text"
                  value={draft.nickname}
                  onChange={(e) => onUpdateField('nickname', e.target.value)}
                  placeholder="напр. Чут або Кулинич"
                  className={inputBaseClass}
                />
              </div>

              <div className="min-w-0">
                <label
                  className="flex items-center gap-1.5 text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1 whitespace-nowrap"
                  title="Номер дому народження"
                >
                  <Home size={13} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Номер дому (№)</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    value={draft.houseNumber}
                    onChange={(e) => onUpdateField('houseNumber', e.target.value)}
                    placeholder="47 або 12а"
                    className={`${inputBaseClass} font-mono tabular-nums ${
                      draft.houseNumber.trim() ? 'pr-14' : ''
                    }`}
                  />
                  {draft.houseNumber.trim() && (
                    <span
                      className="absolute right-2 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-[10.5px] font-mono font-bold text-emerald-900 dark:text-emerald-300 pointer-events-none"
                      title="Відображатиметься на картці"
                    >
                      №{draft.houseNumber.trim()}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 2: Life Chronology */}
      <section className="pt-5 border-t border-stone-200 dark:border-zinc-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold tracking-wide text-stone-500 dark:text-zinc-400 flex items-center gap-1.5">
            <Calendar size={13} className="text-emerald-700 dark:text-emerald-400" />
            <span>02 · Хронологія життя</span>
          </h4>
          <button
            type="button"
            onClick={() => setShowCustomYearsLabel((prev) => !prev)}
            className="text-[11px] font-medium text-stone-500 dark:text-zinc-400 hover:text-emerald-800 dark:hover:text-emerald-400 underline decoration-dotted cursor-pointer"
          >
            {showCustomYearsLabel ? 'Сховати ручний напис' : 'Напис дат на картці'}
          </button>
        </div>

        {/* Birth Date Block */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
              Дата народження
            </span>
            <span className="text-xs font-mono tabular-nums text-emerald-800 dark:text-emerald-400 font-medium">
              {formattedBirthPreview || 'Не вказано'}
            </span>
          </div>

          <div className="flex items-center gap-1 bg-stone-100 dark:bg-zinc-800/90 p-0.5 rounded-lg text-[11px] border border-stone-200/80 dark:border-zinc-700/80">
            <button
              type="button"
              onClick={() => {
                onUpdateField('birthDateType', 'exact');
                onUpdateField('isBirthDateApproximate', false);
              }}
              className={`flex-1 py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                draft.birthDateType === 'exact'
                  ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
              }`}
            >
              Точна дата
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateField('birthDateType', 'period');
                onUpdateField('isBirthDateApproximate', true);
              }}
              className={`flex-1 py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                draft.birthDateType === 'period'
                  ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
              }`}
            >
              Період років
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateField('birthDateType', 'about');
                onUpdateField('isBirthDateApproximate', true);
              }}
              className={`flex-1 py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                draft.birthDateType === 'about'
                  ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
              }`}
            >
              Близько (бл.)
            </button>
          </div>

          {draft.birthDateType !== 'period' ? (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="min-w-0">
                <label className="block text-[11px] text-stone-500 dark:text-zinc-400 mb-1">
                  Число
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={draft.birthDay}
                  onChange={(e) => onUpdateField('birthDay', e.target.value)}
                  placeholder="1–31"
                  className={`${compactInputClass} font-mono tabular-nums`}
                />
              </div>
              <div className="min-w-0">
                <label className="block text-[11px] text-stone-500 dark:text-zinc-400 mb-1">
                  Місяць
                </label>
                <select
                  value={draft.birthMonth}
                  onChange={(e) => onUpdateField('birthMonth', e.target.value)}
                  className={compactInputClass}
                >
                  <option value="">Не обрано</option>
                  {UKRAINIAN_MONTHS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-[11px] text-stone-500 dark:text-zinc-400 mb-1">
                  {draft.birthDateType === 'about' ? 'Рік (бл.)' : 'Рік'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={draft.birthYear}
                  onChange={(e) => onUpdateField('birthYear', e.target.value)}
                  placeholder="1925"
                  className={`${compactInputClass} font-mono tabular-nums`}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <label className="block text-[11px] text-stone-500 dark:text-zinc-400 mb-1">
                    Рік від
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={draft.birthYear}
                    onChange={(e) => onUpdateField('birthYear', e.target.value)}
                    placeholder="1910"
                    className={`${compactInputClass} font-mono tabular-nums`}
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-[11px] text-stone-500 dark:text-zinc-400 mb-1">
                    Рік до
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={draft.birthYearEnd}
                    onChange={(e) => onUpdateField('birthYearEnd', e.target.value)}
                    placeholder="1912"
                    className={`${compactInputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>
              <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                Використовуйте діапазон, якщо в метриках або переписах рік зазначено орієнтовно.
              </p>
            </div>
          )}
        </div>

        {/* Death Date Block */}
        <div className="pt-3 border-t border-stone-100 dark:border-zinc-800/80 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-zinc-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.isDeceased}
                onChange={(e) => onUpdateField('isDeceased', e.target.checked)}
                className="w-4 h-4 rounded border-stone-300 text-stone-800 focus:ring-stone-600 accent-stone-800 cursor-pointer"
              />
              <span>Особа померла (вказати дату смерті)</span>
            </label>
            {draft.isDeceased && (
              <span className="text-xs font-mono tabular-nums text-stone-600 dark:text-zinc-400 font-medium">
                {formattedDeathPreview || 'Дата не вказана'}
              </span>
            )}
          </div>

          {draft.isDeceased && (
            <div className="grid grid-cols-3 gap-2.5 animate-in fade-in-50 duration-150">
              <div className="min-w-0">
                <label className="block text-[11px] text-stone-500 dark:text-zinc-400 mb-1">
                  Число
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={draft.deathDay}
                  onChange={(e) => onUpdateField('deathDay', e.target.value)}
                  placeholder="1–31"
                  className={`${compactInputClass} font-mono tabular-nums`}
                />
              </div>
              <div className="min-w-0">
                <label className="block text-[11px] text-stone-500 dark:text-zinc-400 mb-1">
                  Місяць
                </label>
                <select
                  value={draft.deathMonth}
                  onChange={(e) => onUpdateField('deathMonth', e.target.value)}
                  className={compactInputClass}
                >
                  <option value="">Не обрано</option>
                  {UKRAINIAN_MONTHS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-[11px] text-stone-500 dark:text-zinc-400 mb-1">
                  Рік
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={draft.deathYear}
                  onChange={(e) => onUpdateField('deathYear', e.target.value)}
                  placeholder="1994"
                  className={`${compactInputClass} font-mono tabular-nums`}
                />
              </div>
            </div>
          )}
        </div>

        {/* Custom Years Display Override (Hidden by default) */}
        {showCustomYearsLabel && (
          <div className="p-3 rounded-xl bg-stone-50/90 dark:bg-zinc-900/70 border border-stone-200 dark:border-zinc-800 space-y-1.5 animate-in fade-in-50 duration-150">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-medium text-stone-600 dark:text-zinc-400">
                Напис дат на картці (ручний формат)
              </label>
              <button
                type="button"
                onClick={handleAutoGenerateYears}
                className="text-[11px] font-medium text-emerald-800 dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                title="Сформувати напис на основі введених чисел, місяців та років"
              >
                <Sparkles size={12} />
                <span>Оновити з дат</span>
              </button>
            </div>
            <input
              type="text"
              value={draft.yearsDisplay}
              onChange={(e) => onUpdateField('yearsDisplay', e.target.value)}
              placeholder="напр. 08.07.1925 — 18.09.1994"
              className={`${compactInputClass} font-mono tabular-nums`}
            />
          </div>
        )}
      </section>

      {/* Mobile-only Appearance & Verification Settings (unified via CardAppearanceControls) */}
      <section className="md:hidden pt-4 border-t border-stone-200 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => setShowMobileAppearance((prev) => !prev)}
          className="w-full flex items-center justify-between py-1 text-left cursor-pointer"
        >
          <span className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-zinc-200">
            <Palette size={14} className="text-emerald-700 dark:text-emerald-400" />
            <span>Оформлення картки та статус</span>
          </span>
          {showMobileAppearance ? (
            <ChevronUp size={15} className="text-stone-400" />
          ) : (
            <ChevronDown size={15} className="text-stone-400" />
          )}
        </button>

        {showMobileAppearance && (
          <div className="mt-3 space-y-3.5 pl-4 border-l-2 border-stone-200 dark:border-zinc-700">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={14} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-medium text-stone-800 dark:text-zinc-200">
                  Перевірена картка
                </span>
              </div>
              <input
                type="checkbox"
                checked={draft.isFullyVerified}
                onChange={(e) => onUpdateField('isFullyVerified', e.target.checked)}
                className="w-4 h-4 rounded border-stone-300 text-emerald-700 accent-emerald-700"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="text-xs font-medium text-stone-800 dark:text-zinc-200">
                Шкала часу (вирівняти за роком)
              </div>
              <input
                type="checkbox"
                checked={draft.isChronologicallyPinned}
                onChange={(e) => onUpdateField('isChronologicallyPinned', e.target.checked)}
                className="w-4 h-4 rounded border-stone-300 text-emerald-700 accent-emerald-700"
              />
            </label>

            <div className="pt-2 border-t border-stone-200/70 dark:border-zinc-800">
              <CardAppearanceControls draft={draft} onUpdateField={onUpdateField} />
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
