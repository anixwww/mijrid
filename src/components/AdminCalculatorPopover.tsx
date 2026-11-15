import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, Delete, X, Copy, Check, GripHorizontal } from 'lucide-react';

interface AdminCalculatorPopoverProps {
  onClose: () => void;
}

type CalcOperator = '+' | '-';

function computeSafe(a: number, b: number, op: CalcOperator): number {
  const raw = op === '+' ? a + b : a - b;
  return Math.round(raw * 1e10) / 1e10;
}

function formatNumber(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return String(val);
}

const CALC_WIDTH = 264;
const CALC_EST_HEIGHT = 310;

export const AdminCalculatorPopover: React.FC<AdminCalculatorPopoverProps> = ({ onClose }) => {
  const [display, setDisplay] = useState<string>('0');
  const [accumulator, setAccumulator] = useState<number | null>(null);
  const [pendingOp, setPendingOp] = useState<CalcOperator | null>(null);
  const [waitingForOperand, setWaitingForOperand] = useState<boolean>(false);
  const [expression, setExpression] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 120 };
    return {
      x: Math.max(12, Math.round((window.innerWidth - CALC_WIDTH) / 2)),
      y: Math.max(64, window.innerHeight - CALC_EST_HEIGHT - 88),
    };
  });

  const panelRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    startPointerX: number;
    startPointerY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);

  const clampPosition = useCallback((x: number, y: number) => {
    if (typeof window === 'undefined') return { x, y };
    const width = panelRef.current?.offsetWidth || CALC_WIDTH;
    const height = panelRef.current?.offsetHeight || CALC_EST_HEIGHT;
    const maxX = Math.max(12, window.innerWidth - width - 12);
    const maxY = Math.max(12, window.innerHeight - height - 12);
    return {
      x: Math.min(Math.max(12, x), maxX),
      y: Math.min(Math.max(12, y), maxY),
    };
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => clampPosition(prev.x, prev.y));
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [clampPosition]);

  const handleHeaderPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      dragStateRef.current = {
        startPointerX: e.clientX,
        startPointerY: e.clientY,
        startPosX: position.x,
        startPosY: position.y,
      };
      setIsDragging(true);
    },
    [position.x, position.y]
  );

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const dx = e.clientX - ds.startPointerX;
      const dy = e.clientY - ds.startPointerY;
      setPosition(clampPosition(ds.startPosX + dx, ds.startPosY + dy));
    };

    const handlePointerUp = () => {
      dragStateRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDragging, clampPosition]);

  const handleCopyResult = useCallback(async () => {
    const textToCopy = display;
    let success = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(textToCopy);
        success = true;
      }
    } catch {
      success = false;
    }

    if (!success && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        success = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 1500);
    }
  }, [display]);

  const handleClear = useCallback(() => {
    setDisplay('0');
    setAccumulator(null);
    setPendingOp(null);
    setWaitingForOperand(false);
    setExpression('');
  }, []);

  const handleDigit = useCallback(
    (digit: string) => {
      if (waitingForOperand) {
        if (pendingOp === null) {
          setExpression('');
          setAccumulator(null);
        }
        setDisplay(digit);
        setWaitingForOperand(false);
        return;
      }
      setDisplay((prev) => {
        if (prev === '0') return digit;
        if (prev.length >= 14) return prev;
        return prev + digit;
      });
    },
    [waitingForOperand, pendingOp]
  );

  const handleDecimal = useCallback(() => {
    if (waitingForOperand) {
      if (pendingOp === null) {
        setExpression('');
        setAccumulator(null);
      }
      setDisplay('0.');
      setWaitingForOperand(false);
      return;
    }
    setDisplay((prev) => (prev.includes('.') ? prev : `${prev}.`));
  }, [waitingForOperand, pendingOp]);

  const handleBackspace = useCallback(() => {
    if (waitingForOperand) {
      if (pendingOp === null) {
        setExpression('');
      }
      return;
    }
    setDisplay((prev) => {
      if (prev.length <= 1 || (prev.length === 2 && prev.startsWith('-'))) {
        return '0';
      }
      return prev.slice(0, -1);
    });
  }, [waitingForOperand, pendingOp]);

  const handleOperator = useCallback(
    (nextOp: CalcOperator) => {
      const current = parseFloat(display);
      const safeCurrent = Number.isFinite(current) ? current : 0;
      const opSymbol = nextOp === '+' ? '+' : '−';

      if (pendingOp !== null && accumulator !== null && !waitingForOperand) {
        const result = computeSafe(accumulator, safeCurrent, pendingOp);
        const formatted = formatNumber(result);
        setDisplay(formatted);
        setAccumulator(result);
        setPendingOp(nextOp);
        setWaitingForOperand(true);
        setExpression(`${formatted} ${opSymbol}`);
        return;
      }

      setAccumulator(safeCurrent);
      setPendingOp(nextOp);
      setWaitingForOperand(true);
      setExpression(`${formatNumber(safeCurrent)} ${opSymbol}`);
    },
    [display, pendingOp, accumulator, waitingForOperand]
  );

  const handleEquals = useCallback(() => {
    if (pendingOp === null || accumulator === null) return;
    const current = parseFloat(display);
    const safeCurrent = Number.isFinite(current) ? current : 0;
    const opSymbol = pendingOp === '+' ? '+' : '−';
    const result = computeSafe(accumulator, safeCurrent, pendingOp);
    const formatted = formatNumber(result);

    setExpression(`${formatNumber(accumulator)} ${opSymbol} ${formatNumber(safeCurrent)} =`);
    setDisplay(formatted);
    setAccumulator(null);
    setPendingOp(null);
    setWaitingForOperand(true);
  }, [display, pendingOp, accumulator]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      const isInputFocused =
        activeTag === 'input' ||
        activeTag === 'textarea' ||
        activeTag === 'select' ||
        (document.activeElement as HTMLElement | null)?.isContentEditable;
      if (isInputFocused) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
        return;
      }
      if (e.key === '.' || e.key === ',') {
        e.preventDefault();
        handleDecimal();
        return;
      }
      if (e.key === '+') {
        e.preventDefault();
        handleOperator('+');
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        handleOperator('-');
        return;
      }
      if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEquals();
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }
      if (e.key === 'Delete' || e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleClear();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, handleDigit, handleDecimal, handleOperator, handleEquals, handleBackspace, handleClear]);

  const numBtnClass =
    'h-10 rounded-xl bg-stone-100 hover:bg-stone-200 active:scale-95 text-stone-800 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-100 font-mono text-sm font-semibold transition-all cursor-pointer flex items-center justify-center select-none';

  const opBtnClass = (active: boolean) =>
    `h-10 rounded-xl active:scale-95 font-mono text-base font-bold transition-all cursor-pointer flex items-center justify-center select-none border ${
      active
        ? 'bg-emerald-600 text-white border-emerald-500 shadow-2xs'
        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/70 dark:text-emerald-300 dark:border-emerald-800/80'
    }`;

  const content = (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Простий калькулятор"
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
      }}
      className={`fixed w-[264px] max-w-[calc(100vw-24px)] bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-stone-200/90 dark:border-zinc-800 p-3 z-[60] space-y-2.5 ${
        isDragging ? 'ring-2 ring-emerald-500/40 select-none' : 'animate-in fade-in zoom-in-95 duration-150'
      }`}
    >
      {/* Draggable Header */}
      <div
        onPointerDown={handleHeaderPointerDown}
        className={`flex items-center justify-between px-0.5 py-0.5 -mx-0.5 rounded-lg touch-none select-none ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        title="Перетягніть, щоб перемістити калькулятор"
      >
        <span className="inline-flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider font-bold text-stone-500 dark:text-zinc-400">
          <GripHorizontal size={13} className="text-stone-400 dark:text-zinc-500 shrink-0" />
          <Calculator size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Калькулятор</span>
        </span>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
          className="p-1 rounded-lg text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
          aria-label="Закрити калькулятор"
        >
          <X size={13} />
        </button>
      </div>

      {/* Clickable Display — Copies Result to Clipboard */}
      <button
        type="button"
        onClick={handleCopyResult}
        className="w-full rounded-xl bg-stone-100/90 hover:bg-stone-200/75 dark:bg-zinc-950/80 dark:hover:bg-zinc-950 border border-stone-200/80 hover:border-emerald-400/70 dark:border-zinc-800 dark:hover:border-emerald-600/70 px-3 py-2 text-right transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-emerald-600"
        title="Натисніть, щоб скопіювати результат у буфер обміну"
        aria-label={`Результат ${display}. Натисніть, щоб скопіювати`}
      >
        <div className="h-4 flex items-center justify-between gap-2 text-[11px] font-mono">
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-sans font-semibold transition-opacity shrink-0 ${
              copied
                ? 'text-emerald-700 dark:text-emerald-400 opacity-100'
                : 'text-stone-400 dark:text-zinc-500 opacity-75 group-hover:opacity-100'
            }`}
          >
            {copied ? (
              <>
                <Check size={11} />
                <span>Скопійовано</span>
              </>
            ) : (
              <>
                <Copy size={10.5} />
                <span>Копіювати</span>
              </>
            )}
          </span>
          <span className="text-stone-500 dark:text-zinc-400 truncate">
            {expression || '\u00A0'}
          </span>
        </div>
        <div className="text-2xl font-mono font-bold tracking-tight text-stone-900 dark:text-zinc-100 truncate tabular-nums">
          {display}
        </div>
      </button>

      {/* Keypad: digits, clear, backspace, +, -, = only */}
      <div className="grid grid-cols-4 gap-1.5">
        <button type="button" onClick={() => handleDigit('7')} className={numBtnClass}>
          7
        </button>
        <button type="button" onClick={() => handleDigit('8')} className={numBtnClass}>
          8
        </button>
        <button type="button" onClick={() => handleDigit('9')} className={numBtnClass}>
          9
        </button>
        <button
          type="button"
          onClick={handleClear}
          className="h-10 rounded-xl bg-rose-50 hover:bg-rose-100 active:scale-95 text-rose-700 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60 font-mono text-xs font-bold transition-all cursor-pointer flex items-center justify-center select-none"
          title="Очистити (C)"
          aria-label="Очистити"
        >
          C
        </button>

        <button type="button" onClick={() => handleDigit('4')} className={numBtnClass}>
          4
        </button>
        <button type="button" onClick={() => handleDigit('5')} className={numBtnClass}>
          5
        </button>
        <button type="button" onClick={() => handleDigit('6')} className={numBtnClass}>
          6
        </button>
        <button
          type="button"
          onClick={() => handleOperator('-')}
          className={opBtnClass(pendingOp === '-' && waitingForOperand)}
          title="Відняти (-)"
          aria-label="Відняти"
        >
          −
        </button>

        <button type="button" onClick={() => handleDigit('1')} className={numBtnClass}>
          1
        </button>
        <button type="button" onClick={() => handleDigit('2')} className={numBtnClass}>
          2
        </button>
        <button type="button" onClick={() => handleDigit('3')} className={numBtnClass}>
          3
        </button>
        <button
          type="button"
          onClick={() => handleOperator('+')}
          className={opBtnClass(pendingOp === '+' && waitingForOperand)}
          title="Додати (+)"
          aria-label="Додати"
        >
          +
        </button>

        <button
          type="button"
          onClick={handleBackspace}
          className={numBtnClass}
          title="Стерти символ (Backspace)"
          aria-label="Стерти символ"
        >
          <Delete size={16} />
        </button>
        <button type="button" onClick={() => handleDigit('0')} className={numBtnClass}>
          0
        </button>
        <button type="button" onClick={handleDecimal} className={numBtnClass}>
          .
        </button>
        <button
          type="button"
          onClick={handleEquals}
          className="h-10 rounded-xl bg-stone-900 hover:bg-stone-800 active:scale-95 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500 font-mono text-base font-bold transition-all cursor-pointer flex items-center justify-center select-none shadow-2xs"
          title="Дорівнює (Enter)"
          aria-label="Дорівнює"
        >
          =
        </button>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
};
