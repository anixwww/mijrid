import React, { useState, useEffect, useCallback } from 'react';
import { Calculator, Delete, X } from 'lucide-react';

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

export const AdminCalculatorPopover: React.FC<AdminCalculatorPopoverProps> = ({ onClose }) => {
  const [display, setDisplay] = useState<string>('0');
  const [accumulator, setAccumulator] = useState<number | null>(null);
  const [pendingOp, setPendingOp] = useState<CalcOperator | null>(null);
  const [waitingForOperand, setWaitingForOperand] = useState<boolean>(false);
  const [expression, setExpression] = useState<string>('');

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

  return (
    <div
      role="dialog"
      aria-label="Простий калькулятор"
      className="absolute bottom-full mb-2.5 right-0 sm:left-1/2 sm:-translate-x-1/2 sm:right-auto w-[264px] max-w-[calc(100vw-24px)] bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-stone-200/90 dark:border-zinc-800 p-3 z-50 space-y-2.5 animate-in fade-in zoom-in-95 duration-150"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-0.5">
        <span className="inline-flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider font-bold text-stone-500 dark:text-zinc-400">
          <Calculator size={13} className="text-emerald-600 dark:text-emerald-400" />
          <span>Калькулятор</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
          aria-label="Закрити калькулятор"
        >
          <X size={13} />
        </button>
      </div>

      {/* Display */}
      <div className="rounded-xl bg-stone-100/90 dark:bg-zinc-950/80 border border-stone-200/80 dark:border-zinc-800 px-3 py-2 text-right">
        <div className="h-4 text-[11px] font-mono text-stone-500 dark:text-zinc-400 truncate">
          {expression || '\u00A0'}
        </div>
        <div
          className="text-2xl font-mono font-bold tracking-tight text-stone-900 dark:text-zinc-100 truncate tabular-nums"
          title={display}
        >
          {display}
        </div>
      </div>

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
};
