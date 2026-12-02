import { Award, Tag } from 'lucide-react';
import { memo } from 'react';
import {
  getEffectivePriceUah,
  parseStoreProductPromo,
  type StoreProduct,
} from '../types.ts';
import { PromoCountdown, type PromoBadgeSize } from './PromoCountdown.tsx';

export interface ProductPromoSummary {
  basePriceUah: number;
  finalPriceUah: number;
  discountPct: number;
  hasDiscount: boolean;
  isBestseller: boolean;
  promoLabel: string;
  promoEndsAt: string;
  hasFutureCountdown: boolean;
  hasAnyBadge: boolean;
}

export function getProductPromoSummary(
  product: StoreProduct,
  nowMs = Date.now()
): ProductPromoSummary {
  const basePriceUah = Math.max(0, Math.round(Number(product.priceUah) || 0));
  const finalPriceUah = getEffectivePriceUah(product);
  const discountPct =
    finalPriceUah < basePriceUah
      ? Math.max(0, Math.min(90, Math.round(Number(product.discountPercent) || 0)))
      : 0;
  const hasDiscount = discountPct > 0 && finalPriceUah < basePriceUah;
  const parsed = parseStoreProductPromo(product);
  const promoLabel = product.promoActive
    ? parsed.cleanPromoLabel || (!parsed.isBestseller && !hasDiscount ? 'Акція' : '')
    : '';
  const promoEndsAt = product.promoActive ? parsed.promoEndsAt : '';
  const hasFutureCountdown = Boolean(
    promoEndsAt && Number.isFinite(Date.parse(promoEndsAt)) && Date.parse(promoEndsAt) > nowMs
  );
  const hasAnyBadge =
    parsed.isBestseller || Boolean(promoLabel) || hasDiscount || hasFutureCountdown;

  return {
    basePriceUah,
    finalPriceUah,
    discountPct,
    hasDiscount,
    isBestseller: parsed.isBestseller,
    promoLabel,
    promoEndsAt,
    hasFutureCountdown,
    hasAnyBadge,
  };
}

export const ProductPromoBadges = memo(function ProductPromoBadges({
  product,
  size = 'card',
  className = '',
}: {
  product: StoreProduct;
  size?: PromoBadgeSize;
  className?: string;
}) {
  const summary = getProductPromoSummary(product);
  if (!summary.hasAnyBadge) return null;

  const badgeSizeClass =
    size === 'modal'
      ? 'px-2.5 py-0.5 text-[11px] gap-1'
      : size === 'compact'
        ? 'px-1.5 py-0.5 text-[9.5px] gap-1'
        : 'px-2 py-0.5 text-[10px] gap-1';

  const discountSizeClass =
    size === 'modal'
      ? 'px-2 py-0.5 text-[11px]'
      : size === 'compact'
        ? 'px-1.5 py-0.5 text-[9.5px]'
        : 'px-2 py-0.5 text-[10px]';

  const iconClass = size === 'modal' ? 'w-3 h-3' : 'w-2.5 h-2.5';

  return (
    <div
      className={`flex flex-wrap items-center ${
        size === 'compact' ? 'gap-1' : 'gap-1.5'
      } ${className}`}
    >
      {summary.isBestseller && (
        <span
          className={`inline-flex items-center rounded-md bg-[#2A2012]/95 text-[#F7DF9C] border border-[#F7DF9C]/25 font-semibold leading-tight tracking-wide shadow-sm whitespace-nowrap ${badgeSizeClass}`}
        >
          <Award className={`${iconClass} shrink-0`} strokeWidth={2.1} />
          <span>Бестселлер</span>
        </span>
      )}

      {summary.promoLabel && (
        <span
          className={`inline-flex items-center rounded-md bg-[#18291F]/95 text-[#E8F1C8] border border-[#BCD369]/30 font-semibold leading-tight tracking-wide shadow-sm max-w-full truncate ${badgeSizeClass}`}
        >
          <Tag className={`${iconClass} shrink-0 text-[#BCD369]`} strokeWidth={2.1} />
          <span className="truncate">{summary.promoLabel}</span>
        </span>
      )}

      {summary.hasDiscount && (
        <span
          className={`inline-flex items-center rounded-md bg-[#BCD369] text-[#122218] font-mono font-bold leading-tight tabular-nums shadow-sm whitespace-nowrap ${discountSizeClass}`}
        >
          −{summary.discountPct}%
        </span>
      )}

      {summary.hasFutureCountdown && (
        <PromoCountdown endsAtIso={summary.promoEndsAt} size={size} />
      )}
    </div>
  );
});

export type PriceDisplaySize = 'repeater' | 'compact' | 'card' | 'modal';

export const ProductPriceDisplay = memo(function ProductPriceDisplay({
  product,
  size = 'card',
  hasCustomSurface = false,
  isLightCustomSurface = false,
}: {
  product: StoreProduct;
  size?: PriceDisplaySize;
  hasCustomSurface?: boolean;
  isLightCustomSurface?: boolean;
}) {
  const { basePriceUah, finalPriceUah, hasDiscount } = getProductPromoSummary(product);

  const newBadgeClass =
    size === 'modal'
      ? 'px-2.5 py-1 text-xl sm:text-2xl leading-none'
      : size === 'repeater'
        ? 'px-1.5 py-0.5 text-[11.5px] sm:text-[12px] leading-tight'
        : size === 'compact'
          ? 'px-1.5 py-0.5 text-xs sm:text-sm leading-tight'
          : 'px-2 py-0.5 text-sm sm:text-[15px] leading-tight';

  const oldPriceClass =
    size === 'modal'
      ? 'text-sm sm:text-base'
      : size === 'repeater'
        ? 'text-[11px]'
        : 'text-[11px] sm:text-xs';

  const plainPriceClass =
    size === 'modal'
      ? 'text-2xl font-bold'
      : size === 'repeater'
        ? 'text-[13px] sm:text-[13.5px] font-bold'
        : size === 'compact'
          ? 'text-xs sm:text-sm font-bold'
          : 'text-sm sm:text-base font-bold';

  const plainPriceColorClass = hasCustomSurface
    ? isLightCustomSurface
      ? 'text-[#B45309]'
      : 'text-[#FBBF24]'
    : 'text-[#B45309] dark:text-[#FBBF24]';

  if (hasDiscount) {
    return (
      <div className="inline-flex flex-wrap items-baseline gap-1.5 font-mono tabular-nums min-w-0 shrink-0">
        <span
          className={`inline-flex items-center rounded-md bg-emerald-500 text-white font-bold shadow-[0_2px_8px_rgba(16,185,129,0.32)] whitespace-nowrap ${newBadgeClass}`}
        >
          {finalPriceUah} ₴
        </span>
        <span
          className={`line-through whitespace-nowrap ${oldPriceClass} ${
            hasCustomSurface ? 'opacity-70' : 'text-ink-muted dark:text-stone-warm'
          }`}
        >
          {basePriceUah} ₴
        </span>
      </div>
    );
  }

  return (
    <span
      className={`font-mono tabular-nums whitespace-nowrap shrink-0 ${plainPriceClass} ${plainPriceColorClass}`}
    >
      {finalPriceUah} ₴
    </span>
  );
});
