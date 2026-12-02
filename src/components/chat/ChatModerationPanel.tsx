import { memo } from 'react';
import { Clock, Trash2, X } from 'lucide-react';
import type { ChatMutedUserEntry, ChatReportRecord } from '../../types.ts';
import { SLOW_MODE_OPTIONS } from './chatHelpers.tsx';

interface ChatModerationPanelProps {
  slowModeSec: number;
  clearingChat: boolean;
  confirmClearChat: boolean;
  activeMutedList: ChatMutedUserEntry[];
  reports: ChatReportRecord[];
  unresolvedReportsCount: number;
  onSetSlowMode: (seconds: number) => void;
  onRequestClearChat: () => void;
  onCancelClearChat: () => void;
  onConfirmClearChat: () => void;
  onUnmuteUser: (uid: string, displayName: string) => void;
  onResolveReport: (reportId: string) => void;
  onJumpToMessage: (messageId: string) => void;
  onMuteUser: (uid: string, displayName: string, minutes: number) => void;
  onClose: () => void;
}

export const ChatModerationPanel = memo(function ChatModerationPanel({
  slowModeSec,
  clearingChat,
  confirmClearChat,
  activeMutedList,
  reports,
  unresolvedReportsCount,
  onSetSlowMode,
  onRequestClearChat,
  onCancelClearChat,
  onConfirmClearChat,
  onUnmuteUser,
  onResolveReport,
  onJumpToMessage,
  onMuteUser,
  onClose,
}: ChatModerationPanelProps) {
  return (
    <div className="px-4 sm:px-5 py-3.5 bg-night-deep border-b border-white/10 shrink-0 space-y-4 max-h-72 overflow-y-auto">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-parchment/80">
          Керування чатом
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрити панель модерації"
          className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-parchment hover:text-paper transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Slow Mode & Clear Chat */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium text-paper flex items-center gap-1.5 whitespace-nowrap">
            <Clock className="w-3.5 h-3.5 text-silver" />
            Повільний режим
          </span>
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.04] border border-white/10">
            {SLOW_MODE_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onSetSlowMode(sec)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  slowModeSec === sec
                    ? 'bg-silver text-night'
                    : 'text-parchment hover:text-paper hover:bg-white/[0.06]'
                }`}
              >
                {sec === 0 ? 'Вимк.' : `${sec}с`}
              </button>
            ))}
          </div>
        </div>

        {!confirmClearChat ? (
          <button
            type="button"
            onClick={onRequestClearChat}
            disabled={clearingChat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/22 border border-rose-400/25 text-xs font-medium text-rose-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Очистити чат</span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCancelClearChat}
              disabled={clearingChat}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-paper transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              Скасувати
            </button>
            <button
              type="button"
              onClick={onConfirmClearChat}
              disabled={clearingChat}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{clearingChat ? 'Очищення...' : 'Підтвердити'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Muted Users */}
      {activeMutedList.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-parchment">
            Обмежені читачі ({activeMutedList.length})
          </p>
          <div className="space-y-1">
            {activeMutedList.map((entry) => (
              <div
                key={entry.uid}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.04] border border-white/5 text-xs"
              >
                <span className="text-paper truncate">
                  {entry.displayName || entry.uid}
                  <span className="text-[11px] text-parchment/80 ml-2 tabular-nums">
                    {entry.mutedUntil
                      ? `до ${new Date(entry.mutedUntil).toLocaleTimeString('uk-UA', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : 'назавжди'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onUnmuteUser(entry.uid, entry.displayName || 'Читач')}
                  className="text-xs font-medium text-emerald-300 hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                >
                  Зняти мут
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reports */}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-parchment">
          Скарги ({unresolvedReportsCount} нових)
        </p>
        {reports.length === 0 ? (
          <p className="text-xs text-parchment/70">Скарг поки немає.</p>
        ) : (
          <div className="space-y-1.5">
            {reports.slice(0, 10).map((rep) => (
              <div
                key={rep.id}
                className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
                  rep.resolved
                    ? 'bg-white/[0.02] border-white/5 opacity-60'
                    : 'bg-amber-500/10 border-amber-400/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-paper truncate">
                    На {rep.messageAuthorName} · від {rep.reporterName}
                  </span>
                  {!rep.resolved && (
                    <button
                      type="button"
                      onClick={() => onResolveReport(rep.id)}
                      className="text-emerald-300 hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      Розглянуто
                    </button>
                  )}
                </div>
                <p className="text-cream/90 line-clamp-2">«{rep.messageText}»</p>
                <div className="flex items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onJumpToMessage(rep.messageId)}
                    className="text-silver hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Перейти
                  </button>
                  <button
                    type="button"
                    onClick={() => onMuteUser(rep.messageAuthorUid, rep.messageAuthorName, 60)}
                    className="text-amber-300 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Мут 1 год
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});
