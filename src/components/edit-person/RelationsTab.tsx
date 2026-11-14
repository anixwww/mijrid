import React, { useState, useMemo, useEffect } from 'react';
import {
  BranchLink,
  BranchLinkCurveStyle,
  BranchLinkKind,
  BRANCH_LINK_COLOR_PRESETS,
  ConnectionMeta,
  CrossCanvasLink,
  Person,
} from '../../types/tree';
import { EditPersonDraft } from './types';
import { BranchLinkStyleEditor } from './BranchLinkStyleEditor';
import { getBranchLineShapeLabel, normalizeBranchLineShape } from '../../utils/branchLinkGeometry';
import { CrossCanvasSearchTree } from '../../utils/fileStorage';
import { getPersonCrossCanvasLinks, isSameCanvasId, upsertCrossCanvasLinkList } from '../../utils/crossCanvasLinks';
import { formatCardId, getPersonIdMatchScore } from '../../utils/cardIdUtils';
import { buildBranchOptions, getClanName } from '../../utils/lineageUtils';
import {
  UserCheck,
  Heart,
  HeartCrack,
  Users,
  UserMinus,
  CheckCircle2,
  HelpCircle,
  Info,
  ArrowUpRight,
  ExternalLink,
  Trash2,
  SlidersHorizontal,
  Plus,
  Search,
  X,
} from 'lucide-react';

interface RelationsTabProps {
  personId: string;
  draft: EditPersonDraft;
  allPersons: Record<string, Person>;
  currentTreeId?: string;
  serverCanvases?: { id: string; title: string }[];
  crossCanvasTrees?: CrossCanvasSearchTree[];
  connectionOverrides?: Record<string, ConnectionMeta>;
  onUpdateField?: <K extends keyof EditPersonDraft>(key: K, value: EditPersonDraft[K]) => void;
  onToggleRelationVerification: (relativeId: string) => void;
  onUnlinkRelative: (type: 'parent' | 'spouse' | 'child' | 'sibling', id: string) => void;
  onUpdateBranchLink?: (linkId: string, patch: Partial<BranchLink>) => void;
  onRemoveBranchLink?: (linkId: string) => void;
  onRemoveCrossCanvasLink?: (linkId: string) => void;
  pendingCrossCanvasGetterRef?: React.MutableRefObject<(() => CrossCanvasLink | null) | null>;
}

const compactInputClass =
  'w-full min-w-0 text-xs px-2.5 py-2 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/35 focus:border-emerald-600 dark:focus:border-emerald-500 transition-colors';

export const RelationsTab: React.FC<RelationsTabProps> = ({
  personId,
  draft,
  allPersons,
  currentTreeId,
  serverCanvases = [],
  crossCanvasTrees = [],
  connectionOverrides,
  onUpdateField,
  onToggleRelationVerification,
  onUnlinkRelative,
  onUpdateBranchLink,
  onRemoveBranchLink,
  onRemoveCrossCanvasLink,
  pendingCrossCanvasGetterRef,
}) => {
  const [editingBranchLinkId, setEditingBranchLinkId] = useState<string | null>(null);

  // Add Cross-Canvas Link inline form state
  const [showAddCrossCanvas, setShowAddCrossCanvas] = useState(false);
  const [crossCanvasTargetId, setCrossCanvasTargetId] = useState<string>('');
  const [crossCanvasCardSearch, setCrossCanvasCardSearch] = useState<string>('');
  const [crossCanvasTargetPersonId, setCrossCanvasTargetPersonId] = useState<string>('');
  const [crossCanvasLabel, setCrossCanvasLabel] = useState<string>('');
  const [crossCanvasColor, setCrossCanvasColor] = useState<string>('#047857');

  // Add Same-Canvas Branch/Godparent Link inline form state
  const [showAddBranchLink, setShowAddBranchLink] = useState(false);
  const [branchSearch, setBranchSearch] = useState('');
  const [selectedTargetBranch, setSelectedTargetBranch] = useState<string>('');
  const [newBranchTargetId, setNewBranchTargetId] = useState('');
  const [newBranchKind, setNewBranchKind] = useState<BranchLinkKind>('branch');
  const [newBranchLabel, setNewBranchLabel] = useState('');
  const [newBranchProbableRelation, setNewBranchProbableRelation] = useState('');
  const [newBranchColor, setNewBranchColor] = useState<string>(BRANCH_LINK_COLOR_PRESETS[0].hex);
  const [newBranchStrokeWidth, setNewBranchStrokeWidth] = useState<number>(2);
  const [newBranchLineShape, setNewBranchLineShape] = useState<BranchLinkCurveStyle>('curved');

  const otherCanvasTrees = useMemo(() => {
    const sourceTrees =
      crossCanvasTrees.length > 0
        ? crossCanvasTrees
        : serverCanvases.map((c) => ({
            treeId: c.id,
            treeTitle: c.title,
            isMain: false,
            updatedAt: '',
            persons: [],
          }));
    return sourceTrees
      .filter((t) => !currentTreeId || !isSameCanvasId(t.treeId, currentTreeId))
      .sort((a, b) => a.treeTitle.localeCompare(b.treeTitle, 'uk'));
  }, [crossCanvasTrees, serverCanvases, currentTreeId]);

  const effectiveCrossCanvasId =
    crossCanvasTargetId || (otherCanvasTrees.length === 1 ? otherCanvasTrees[0].treeId : '');

  const selectedCrossCanvasTree = useMemo(
    () => otherCanvasTrees.find((t) => isSameCanvasId(t.treeId, effectiveCrossCanvasId)) || null,
    [otherCanvasTrees, effectiveCrossCanvasId]
  );

  const availableCrossCanvasPersons = useMemo(() => {
    if (!selectedCrossCanvasTree) return [];
    const rawQ = crossCanvasCardSearch.trim();
    const q = rawQ.toLowerCase();
    return [...selectedCrossCanvasTree.persons]
      .filter((p) => {
        if (!q) return true;
        if (getPersonIdMatchScore(p, rawQ) > 0) return true;
        const full = `${p.firstName} ${p.lastName} ${p.patronymic || ''} ${p.maidenName || ''} ${p.nickname || ''} ${p.houseNumber || ''} ${p.yearsDisplay || ''}`.toLowerCase();
        return full.includes(q);
      })
      .sort((a, b) => {
        if (rawQ) {
          const sa = getPersonIdMatchScore(a, rawQ);
          const sb = getPersonIdMatchScore(b, rawQ);
          if (sa !== sb) return sb - sa;
        }
        return `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'uk');
      });
  }, [selectedCrossCanvasTree, crossCanvasCardSearch]);

  const buildPendingCrossCanvasLink = (): CrossCanvasLink | null => {
    if (!showAddCrossCanvas || !selectedCrossCanvasTree || !crossCanvasTargetPersonId) return null;
    const targetCard = selectedCrossCanvasTree.persons.find((p) => p.id === crossCanvasTargetPersonId);
    if (!targetCard) return null;
    const targetName = [targetCard.firstName, targetCard.lastName].filter(Boolean).join(' ').trim() || 'Картка';
    return {
      id: `ccl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      targetCanvasId: selectedCrossCanvasTree.treeId,
      targetCanvasTitle: selectedCrossCanvasTree.treeTitle,
      targetPersonId: targetCard.id,
      targetPersonName: targetName,
      targetCardId: formatCardId(targetCard),
      label: crossCanvasLabel.trim() || undefined,
      color: crossCanvasColor,
    };
  };

  useEffect(() => {
    if (!pendingCrossCanvasGetterRef) return;
    pendingCrossCanvasGetterRef.current = () => {
      if (!showAddCrossCanvas || !selectedCrossCanvasTree || !crossCanvasTargetPersonId) return null;
      const targetCard = selectedCrossCanvasTree.persons.find((p) => p.id === crossCanvasTargetPersonId);
      if (!targetCard) return null;
      const targetName = [targetCard.firstName, targetCard.lastName].filter(Boolean).join(' ').trim() || 'Картка';
      return {
        id: `ccl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        targetCanvasId: selectedCrossCanvasTree.treeId,
        targetCanvasTitle: selectedCrossCanvasTree.treeTitle,
        targetPersonId: targetCard.id,
        targetPersonName: targetName,
        targetCardId: formatCardId(targetCard),
        label: crossCanvasLabel.trim() || undefined,
        color: crossCanvasColor,
      };
    };
    return () => {
      pendingCrossCanvasGetterRef.current = null;
    };
  }, [
    pendingCrossCanvasGetterRef,
    showAddCrossCanvas,
    selectedCrossCanvasTree,
    crossCanvasTargetPersonId,
    crossCanvasLabel,
    crossCanvasColor,
  ]);

  const handleAddCrossCanvasLinkItem = () => {
    if (!onUpdateField) return;
    const pending = buildPendingCrossCanvasLink();
    if (!pending) return;
    const nextLinks = upsertCrossCanvasLinkList(draft.crossCanvasLinks, pending);
    onUpdateField('crossCanvasLinks', nextLinks);
    setCrossCanvasTargetPersonId('');
    setCrossCanvasLabel('');
    setShowAddCrossCanvas(false);
  };

  const branchOptions = useMemo(
    () => buildBranchOptions(allPersons, personId),
    [allPersons, personId]
  );

  const effectiveTargetBranch =
    selectedTargetBranch || (branchOptions.length === 1 ? branchOptions[0].name : '');

  const availableBranchTargets = useMemo(() => {
    const rawQ = branchSearch.trim();
    const q = rawQ.toLowerCase();
    if (!effectiveTargetBranch && !q) {
      return [];
    }
    return Object.values(allPersons)
      .filter((p) => p.id !== personId)
      .filter((p) => {
        if (
          effectiveTargetBranch &&
          effectiveTargetBranch !== '__ALL__' &&
          getClanName(p) !== effectiveTargetBranch
        ) {
          return false;
        }
        if (!q) return true;
        if (getPersonIdMatchScore(p, rawQ) > 0) return true;
        const text = `${p.firstName} ${p.lastName} ${p.patronymic || ''} ${p.maidenName || ''} ${p.nickname || ''} ${p.houseNumber || ''} ${p.yearsDisplay || ''} ${getClanName(p)}`.toLowerCase();
        return text.includes(q);
      })
      .sort((a, b) => {
        if (rawQ) {
          const sa = getPersonIdMatchScore(a, rawQ);
          const sb = getPersonIdMatchScore(b, rawQ);
          if (sa !== sb) return sb - sa;
        }
        return `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'uk');
      });
  }, [allPersons, personId, effectiveTargetBranch, branchSearch]);

  const handleSelectNewBranchKind = (kind: BranchLinkKind) => {
    setNewBranchKind(kind);
    if (kind === 'godparent') {
      setNewBranchLineShape('wavy');
      setNewBranchColor('#d97706');
      if (!newBranchLabel.trim()) {
        setNewBranchLabel(
          draft.gender === 'male'
            ? 'Хресний'
            : draft.gender === 'female'
            ? 'Хресна'
            : 'Хресний / Хресна'
        );
      }
    } else {
      setNewBranchLineShape('curved');
      setNewBranchColor(BRANCH_LINK_COLOR_PRESETS[0].hex);
      if (['Хресний', 'Хресна', 'Хресний / Хресна'].includes(newBranchLabel.trim())) {
        setNewBranchLabel('');
      }
    }
  };

  const handleAddBranchLinkItem = () => {
    if (!onUpdateField || !newBranchTargetId || newBranchTargetId === personId) return;
    const trimmedLabel =
      newBranchLabel.trim() || (newBranchKind === 'godparent' ? 'Хресний / Хресна' : undefined);
    const targetObj = allPersons[newBranchTargetId];
    const involvesNoteOrDraft = Boolean(
      draft.isGhost || draft.isBlankScreenshot || targetObj?.isGhost || targetObj?.isBlankScreenshot
    );
    const trimmedProbableRelation = involvesNoteOrDraft
      ? newBranchProbableRelation.trim() || undefined
      : undefined;
    const existingIdx = draft.branchLinks.findIndex(
      (bl) => bl.targetPersonId === newBranchTargetId && (bl.linkKind || 'branch') === newBranchKind
    );
    if (existingIdx !== -1) {
      const next = [...draft.branchLinks];
      next[existingIdx] = {
        ...next[existingIdx],
        ...(newBranchKind === 'godparent' ? { linkKind: 'godparent' as const } : {}),
        label: trimmedLabel !== undefined ? trimmedLabel : next[existingIdx].label,
        ...(trimmedProbableRelation !== undefined ? { probableRelation: trimmedProbableRelation } : {}),
        color: newBranchColor,
        strokeWidth: newBranchStrokeWidth,
        lineShape: newBranchLineShape,
      };
      onUpdateField('branchLinks', next);
    } else {
      onUpdateField('branchLinks', [
        ...draft.branchLinks,
        {
          id: `bl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          targetPersonId: newBranchTargetId,
          ...(newBranchKind === 'godparent' ? { linkKind: 'godparent' as const } : {}),
          label: trimmedLabel,
          ...(trimmedProbableRelation ? { probableRelation: trimmedProbableRelation } : {}),
          color: newBranchColor,
          strokeWidth: newBranchStrokeWidth,
          lineShape: newBranchLineShape,
        },
      ]);
    }
    setNewBranchTargetId('');
    setNewBranchLabel(newBranchKind === 'godparent' ? 'Хресний / Хресна' : '');
    setNewBranchProbableRelation('');
    setShowAddBranchLink(false);
  };

  const renderRelativeRow = (
    id: string,
    type: 'parent' | 'spouse' | 'child' | 'sibling',
    extraBadge?: React.ReactNode
  ) => {
    const rel = allPersons[id];
    const isUnverified = draft.unverifiedRelations.includes(id);
    const fullName = rel ? `${rel.firstName} ${rel.lastName}`.trim() || 'Без імені' : 'Невідома особа';
    const initial = (rel?.firstName?.[0] || rel?.lastName?.[0] || '?').toUpperCase();
    const dotBg =
      rel?.gender === 'female'
        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
        : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';

    return (
      <div
        key={id}
        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 py-2.5 px-3 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${dotBg}`}
          >
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
                {fullName}
              </span>
              {rel?.maidenName && (
                <span className="text-[11px] text-stone-500 dark:text-zinc-400">
                  ({rel.maidenName})
                </span>
              )}
              {extraBadge}
            </div>
            {rel?.yearsDisplay && (
              <div className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-zinc-400">
                {rel.yearsDisplay}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onToggleRelationVerification(id)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
              isUnverified
                ? 'bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 border-stone-300 dark:border-zinc-700 hover:bg-stone-200 dark:hover:bg-zinc-700'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
            }`}
            title="Перемкнути статус достовірності зв’язку"
          >
            {isUnverified ? (
              <>
                <HelpCircle size={12} />
                <span>Неперевірений</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={12} />
                <span>Достовірний</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onUnlinkRelative(type, id)}
            className="p-1.5 rounded-md text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
            title="Від'єднати зв'язок"
          >
            <UserMinus size={14} />
          </button>
        </div>
      </div>
    );
  };

  const uniqueParents = Array.from(new Set(draft.parents));
  const uniqueSpouses = Array.from(new Set(draft.spouses));
  const uniqueSiblings = Array.from(new Set(draft.siblings));
  const uniqueChildren = Array.from(new Set(draft.children));

  return (
    <div className="space-y-5 animate-in fade-in-50 duration-150">
      <div className="flex items-start gap-2.5 text-xs text-stone-600 dark:text-zinc-400 pb-3 border-b border-stone-200 dark:border-zinc-800">
        <Info size={15} className="text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
        <span>
          Усі зв&apos;язки особи: прямі родинні стосунки, міжгілкові переходи між полотнами та стрілки (хресні / посилання) на поточному полотні.
        </span>
      </div>

      {/* Parents */}
      <section className="space-y-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-zinc-300">
          <UserCheck size={14} className="text-emerald-700 dark:text-emerald-400" />
          <span>Батьки</span>
          <span className="font-mono tabular-nums text-stone-400 dark:text-zinc-500">
            · {uniqueParents.length}
          </span>
        </h4>
        {uniqueParents.length === 0 ? (
          <p className="text-xs text-stone-400 dark:text-zinc-500 italic py-1">
            Батьків не вказано
          </p>
        ) : (
          <div className="space-y-2">
            {uniqueParents.map((pId) => renderRelativeRow(pId, 'parent'))}
          </div>
        )}
      </section>

      {/* Spouses */}
      <section className="pt-4 border-t border-stone-200 dark:border-zinc-800 space-y-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-zinc-300">
          <Heart size={14} className="text-rose-600 dark:text-rose-400" />
          <span>Подружжя</span>
          <span className="font-mono tabular-nums text-stone-400 dark:text-zinc-500">
            · {uniqueSpouses.length}
          </span>
        </h4>
        {uniqueSpouses.length === 0 ? (
          <p className="text-xs text-stone-400 dark:text-zinc-500 italic py-1">
            Подружжя не вказано
          </p>
        ) : (
          <div className="space-y-2">
            {uniqueSpouses.map((sId) => {
              const mKey = [personId, sId].sort().join('::');
              const override = connectionOverrides?.[`marriage:${mKey}`];
              const isDivorced = override?.eventType === 'divorce';
              const isCohabitation = override?.eventType === 'cohabitation';

              const badge = isDivorced ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60">
                  <HeartCrack size={10} />
                  Розлучені{override?.eventDate ? ` (${override.eventDate})` : ''}
                </span>
              ) : isCohabitation ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                  Без шлюбу
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
                  <Heart size={10} />
                  Шлюб{override?.eventDate ? ` (${override.eventDate})` : ''}
                </span>
              );

              return renderRelativeRow(sId, 'spouse', badge);
            })}
          </div>
        )}
      </section>

      {/* Siblings */}
      <section className="pt-4 border-t border-stone-200 dark:border-zinc-800 space-y-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-zinc-300">
          <Users size={14} className="text-sky-700 dark:text-sky-400" />
          <span>Брати та сестри</span>
          <span className="font-mono tabular-nums text-stone-400 dark:text-zinc-500">
            · {uniqueSiblings.length}
          </span>
        </h4>
        {uniqueSiblings.length === 0 ? (
          <p className="text-xs text-stone-400 dark:text-zinc-500 italic py-1">
            Братів та сестер не вказано
          </p>
        ) : (
          <div className="space-y-2">
            {uniqueSiblings.map((sId) => renderRelativeRow(sId, 'sibling'))}
          </div>
        )}
      </section>

      {/* Children */}
      <section className="pt-4 border-t border-stone-200 dark:border-zinc-800 space-y-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-zinc-300">
          <Users size={14} className="text-sky-700 dark:text-sky-400" />
          <span>Діти</span>
          <span className="font-mono tabular-nums text-stone-400 dark:text-zinc-500">
            · {uniqueChildren.length}
          </span>
        </h4>
        {uniqueChildren.length === 0 ? (
          <p className="text-xs text-stone-400 dark:text-zinc-500 italic py-1">
            Дітей не вказано
          </p>
        ) : (
          <div className="space-y-2">
            {uniqueChildren.map((cId) => renderRelativeRow(cId, 'child'))}
          </div>
        )}
      </section>

      {/* Cross-Canvas Links (Between Different Canvases) */}
      {(() => {
        const incomingCross: Array<{
          treeId: string;
          treeTitle: string;
          sourcePerson: Person;
          label?: string;
          color?: string;
        }> = [];
        crossCanvasTrees.forEach((t) => {
          if (currentTreeId && isSameCanvasId(t.treeId, currentTreeId)) return;
          t.persons.forEach((src) => {
            const links = getPersonCrossCanvasLinks(src);
            const match = links.find(
              (l) =>
                (!currentTreeId || isSameCanvasId(l.targetCanvasId, currentTreeId)) &&
                l.targetPersonId === personId
            );
            if (match) {
              incomingCross.push({
                treeId: t.treeId,
                treeTitle: t.treeTitle,
                sourcePerson: src,
                label: match.label,
                color: match.color,
              });
            }
          });
        });

        return (
          <section className="pt-4 border-t border-stone-200 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-zinc-300">
                <ExternalLink size={14} className="text-emerald-600 dark:text-emerald-400" />
                <span>Міжгілкові зв&apos;язки (між полотнами)</span>
                <span className="font-mono tabular-nums text-stone-400 dark:text-zinc-500">
                  · {draft.crossCanvasLinks.length + incomingCross.length}
                </span>
              </h4>
              {onUpdateField && (
                <button
                  type="button"
                  onClick={() => setShowAddCrossCanvas((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  {showAddCrossCanvas ? <X size={12} /> : <Plus size={12} />}
                  <span>{showAddCrossCanvas ? 'Згорнути' : 'Додати'}</span>
                </button>
              )}
            </div>

            {showAddCrossCanvas && onUpdateField && (
              <div className="p-3 rounded-xl bg-stone-50/90 dark:bg-zinc-900/70 border border-stone-200 dark:border-zinc-800 space-y-2.5 animate-in fade-in-50 duration-150">
                {otherCanvasTrees.length === 0 ? (
                  <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                    Інших полотен (гілок) ще не створено. Створіть нове полотно через меню «Полотна / гілки».
                  </p>
                ) : (
                  <>
                    <div className="space-y-1">
                      <label className="block text-[10.5px] font-semibold text-stone-600 dark:text-zinc-400">
                        1. Спочатку оберіть гілку (полотно)
                      </label>
                      <select
                        value={effectiveCrossCanvasId}
                        onChange={(e) => {
                          setCrossCanvasTargetId(e.target.value);
                          setCrossCanvasTargetPersonId('');
                          setCrossCanvasCardSearch('');
                        }}
                        className={compactInputClass}
                      >
                        <option value="">— 1. Оберіть полотно —</option>
                        {otherCanvasTrees.map((t) => (
                          <option key={t.treeId} value={t.treeId}>
                            {t.treeTitle} ({t.persons.length} карток)
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedCrossCanvasTree && (
                      <>
                        <div className="relative">
                          <Search
                            size={12.5}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                          />
                          <input
                            type="text"
                            value={crossCanvasCardSearch}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCrossCanvasCardSearch(val);
                              const trimmed = val.trim();
                              if (trimmed) {
                                const exactMatch = selectedCrossCanvasTree.persons.find(
                                  (p) => getPersonIdMatchScore(p, trimmed) === 3
                                );
                                if (exactMatch) {
                                  setCrossCanvasTargetPersonId(exactMatch.id);
                                }
                              }
                            }}
                            placeholder="Пошук картки на полотні за ID (#12) або ПІБ..."
                            className={`${compactInputClass} pl-7 ${
                              crossCanvasCardSearch.trim() ? 'pr-20' : ''
                            }`}
                          />
                          {crossCanvasCardSearch.trim() && (
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono font-semibold text-stone-500 dark:text-zinc-400 pointer-events-none">
                              {availableCrossCanvasPersons.length} збіг.
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={crossCanvasTargetPersonId}
                            onChange={(e) => setCrossCanvasTargetPersonId(e.target.value)}
                            className={compactInputClass}
                          >
                            <option value="">— 2. Оберіть картку —</option>
                            {availableCrossCanvasPersons.map((p) => {
                              const pName =
                                [p.firstName, p.lastName].filter(Boolean).join(' ') || 'Без імені';
                              return (
                                <option key={p.id} value={p.id}>
                                  {formatCardId(p)} · {pName}
                                  {p.yearsDisplay ? ` (${p.yearsDisplay})` : ''}
                                </option>
                              );
                            })}
                          </select>

                          <input
                            type="text"
                            value={crossCanvasLabel}
                            onChange={(e) => setCrossCanvasLabel(e.target.value)}
                            placeholder="Підпис (необов'язково)"
                            className={compactInputClass}
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5">
                            {[
                              '#047857',
                              ...BRANCH_LINK_COLOR_PRESETS.slice(0, 5).map((c) => c.hex),
                            ].map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() => setCrossCanvasColor(hex)}
                                style={{ backgroundColor: hex }}
                                className={`w-5 h-5 rounded-full transition-transform hover:scale-110 cursor-pointer ${
                                  crossCanvasColor.toLowerCase() === hex.toLowerCase()
                                    ? 'ring-2 ring-offset-1 ring-stone-800 dark:ring-white'
                                    : 'opacity-80'
                                }`}
                              />
                            ))}
                          </div>
                          <button
                            type="button"
                            disabled={!crossCanvasTargetPersonId}
                            onClick={handleAddCrossCanvasLinkItem}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            <Plus size={12.5} />
                            <span>Додати зв&apos;язок</span>
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            )}

            {draft.crossCanvasLinks.length === 0 && incomingCross.length === 0 ? (
              !showAddCrossCanvas && (
                <p className="text-xs text-stone-400 dark:text-zinc-500 italic py-1">
                  Зв&apos;язків з іншими полотнами поки немає
                </p>
              )
            ) : (
              <div className="space-y-2">
                {draft.crossCanvasLinks.map((ccl) => (
                  <div
                    key={ccl.id}
                    className="flex items-center justify-between gap-2.5 py-2 px-3 rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: ccl.color || '#047857' }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate flex items-center gap-1.5">
                          <span className="px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold shrink-0">
                            {ccl.targetCanvasTitle || 'Полотно'}
                          </span>
                          {ccl.targetCardId && (
                            <span className="font-mono text-[10px] text-stone-600 dark:text-zinc-300 shrink-0">
                              {ccl.targetCardId}
                            </span>
                          )}
                          {ccl.targetPersonName && (
                            <span className="truncate">→ {ccl.targetPersonName}</span>
                          )}
                        </div>
                        {ccl.label && (
                          <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300 truncate">
                            {ccl.label}
                          </div>
                        )}
                      </div>
                    </div>
                    {onRemoveCrossCanvasLink && (
                      <button
                        type="button"
                        onClick={() => onRemoveCrossCanvasLink(ccl.id)}
                        className="p-1.5 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer shrink-0"
                        title="Прибрати посилання на інше полотно"
                      >
                        <Trash2 size={13.5} />
                      </button>
                    )}
                  </div>
                ))}
                {incomingCross.map((inc) => {
                  const sName =
                    [inc.sourcePerson.firstName, inc.sourcePerson.lastName]
                      .filter(Boolean)
                      .join(' ') || 'Без імені';
                  return (
                    <div
                      key={`inc-cross-${inc.treeId}-${inc.sourcePerson.id}`}
                      className="flex items-center justify-between gap-2.5 py-2 px-3 rounded-lg border border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-900/60"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: inc.color || '#047857' }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-stone-800 dark:text-zinc-200 truncate flex items-center gap-1.5">
                            <span className="px-1.5 py-0.2 rounded bg-stone-200/80 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300 text-[10px] font-bold shrink-0">
                              {inc.treeTitle}
                            </span>
                            <span className="font-mono text-[10px] text-stone-500 shrink-0">
                              {formatCardId(inc.sourcePerson)}
                            </span>
                            <span className="truncate">← {sName}</span>
                          </div>
                          {inc.label && (
                            <div className="text-[10.5px] text-stone-500 dark:text-zinc-400 truncate">
                              {inc.label}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] text-stone-400 shrink-0">З іншого полотна</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })()}

      {/* Same-Canvas Branch/Godparent Links */}
      {(() => {
        const incoming = Object.values(allPersons).filter(
          (other) =>
            other.id !== personId &&
            other.branchLinks?.some((bl) => bl.targetPersonId === personId)
        );
        return (
          <section className="pt-4 border-t border-stone-200 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-zinc-300">
                <ArrowUpRight size={14} className="text-indigo-600 dark:text-indigo-400" />
                <span>Стрілки на поточному полотні (хресні / посилання)</span>
                <span className="font-mono tabular-nums text-stone-400 dark:text-zinc-500">
                  · {draft.branchLinks.length + incoming.length}
                </span>
              </h4>
              {onUpdateField && (
                <button
                  type="button"
                  onClick={() => setShowAddBranchLink((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  {showAddBranchLink ? <X size={12} /> : <Plus size={12} />}
                  <span>{showAddBranchLink ? 'Згорнути' : 'Додати'}</span>
                </button>
              )}
            </div>

            {showAddBranchLink && onUpdateField && (
              <div className="p-3 rounded-xl bg-stone-50/90 dark:bg-zinc-900/70 border border-stone-200 dark:border-zinc-800 space-y-2.5 animate-in fade-in-50 duration-150">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectNewBranchKind('branch')}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                      newBranchKind === 'branch'
                        ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-950 dark:text-indigo-200'
                        : 'border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300'
                    }`}
                  >
                    ↗ Міжгілковий зв&apos;язок
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectNewBranchKind('godparent')}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                      newBranchKind === 'godparent'
                        ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200'
                        : 'border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300'
                    }`}
                  >
                    ✝️ Хресний / Хресна
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10.5px] font-semibold text-stone-600 dark:text-zinc-400">
                    1. Оберіть гілку (рід) або знайдіть картку
                  </label>
                  <select
                    value={effectiveTargetBranch}
                    onChange={(e) => {
                      const nextBranch = e.target.value;
                      setSelectedTargetBranch(nextBranch);
                      if (
                        nextBranch &&
                        nextBranch !== '__ALL__' &&
                        newBranchTargetId &&
                        allPersons[newBranchTargetId] &&
                        getClanName(allPersons[newBranchTargetId]) !== nextBranch
                      ) {
                        setNewBranchTargetId('');
                      }
                    }}
                    className={compactInputClass}
                  >
                    <option value="">— 1. Оберіть гілку —</option>
                    <option value="__ALL__">
                      Усі гілки ({Math.max(0, Object.keys(allPersons).length - 1)})
                    </option>
                    {branchOptions.map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.label} ({b.count})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="relative">
                  <Search
                    size={12.5}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={branchSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBranchSearch(val);
                      const trimmed = val.trim();
                      if (trimmed) {
                        const exactMatch = Object.values(allPersons).find(
                          (p) => p.id !== personId && getPersonIdMatchScore(p, trimmed) === 3
                        );
                        if (exactMatch) {
                          setSelectedTargetBranch(getClanName(exactMatch));
                          setNewBranchTargetId(exactMatch.id);
                        }
                      }
                    }}
                    placeholder={
                      effectiveTargetBranch
                        ? 'Пошук картки за ID (#12), іменем або прізвищем...'
                        : 'Швидкий пошук за ID (#12) чи ПІБ...'
                    }
                    className={`${compactInputClass} pl-7 ${branchSearch.trim() ? 'pr-20' : ''}`}
                  />
                  {branchSearch.trim() && (
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono font-semibold text-stone-500 dark:text-zinc-400 pointer-events-none">
                      {availableBranchTargets.length} збіг.
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={newBranchTargetId}
                    onChange={(e) => setNewBranchTargetId(e.target.value)}
                    disabled={!effectiveTargetBranch && !branchSearch.trim()}
                    className={`${compactInputClass} disabled:opacity-60`}
                  >
                    <option value="">
                      {!effectiveTargetBranch && !branchSearch.trim()
                        ? '— Спочатку оберіть гілку —'
                        : '— 2. Оберіть картку —'}
                    </option>
                    {availableBranchTargets.map((p) => {
                      const pName =
                        [p.firstName, p.lastName].filter(Boolean).join(' ') || 'Без імені';
                      return (
                        <option key={p.id} value={p.id}>
                          {formatCardId(p)} · {pName}
                          {p.yearsDisplay ? ` (${p.yearsDisplay})` : ''}
                        </option>
                      );
                    })}
                  </select>

                  <input
                    type="text"
                    value={newBranchLabel}
                    onChange={(e) => setNewBranchLabel(e.target.value)}
                    placeholder={
                      newBranchKind === 'godparent'
                        ? 'Хресний / Хресна / Кум'
                        : 'Підпис (напр. Куми, Гілка Івана)'
                    }
                    className={compactInputClass}
                  />
                </div>

                <BranchLinkStyleEditor
                  {...(draft.isGhost ||
                  draft.isBlankScreenshot ||
                  allPersons[newBranchTargetId]?.isGhost ||
                  allPersons[newBranchTargetId]?.isBlankScreenshot
                    ? {
                        probableRelation: newBranchProbableRelation,
                        onChangeProbableRelation: setNewBranchProbableRelation,
                      }
                    : {})}
                  color={newBranchColor}
                  onChangeColor={setNewBranchColor}
                  strokeWidth={newBranchStrokeWidth}
                  onChangeStrokeWidth={setNewBranchStrokeWidth}
                  lineShape={newBranchLineShape}
                  onChangeLineShape={setNewBranchLineShape}
                />

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={!newBranchTargetId}
                    onClick={handleAddBranchLinkItem}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-semibold transition-colors cursor-pointer ${
                      newBranchKind === 'godparent'
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    <Plus size={12.5} />
                    <span>
                      {newBranchKind === 'godparent'
                        ? 'Додати лінію «Хресний/хресна»'
                        : 'Додати стрілку'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {draft.branchLinks.length === 0 && incoming.length === 0 ? (
              !showAddBranchLink && (
                <p className="text-xs text-stone-400 dark:text-zinc-500 italic py-1">
                  Стрілок у межах цього полотна поки немає
                </p>
              )
            ) : (
              <div className="space-y-2">
                {draft.branchLinks.map((bl) => {
                  const target = allPersons[bl.targetPersonId];
                  const tName = target
                    ? `${target.firstName} ${target.lastName}`.trim() || 'Без імені'
                    : 'Невідома картка';
                  const isEditingThis = editingBranchLinkId === bl.id;
                  const shapeText = getBranchLineShapeLabel(bl.lineShape);
                  const widthVal = bl.strokeWidth ?? 2;
                  return (
                    <div
                      key={bl.id}
                      className="rounded-lg border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2.5 py-2 px-3">
                        <div className="flex items-center gap-2 min-w-0">
                          {bl.linkKind === 'godparent' ? (
                            <span
                              className="text-xs leading-none shrink-0 font-bold"
                              style={{ color: bl.color || '#d97706' }}
                            >
                              ✝
                            </span>
                          ) : (
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: bl.color || '#4f46e5' }}
                            />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
                              → {tName}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {bl.probableRelation && (
                                <span className="px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800 text-[10px] font-bold">
                                  {bl.probableRelation}
                                </span>
                              )}
                              {bl.label && (
                                <span className="text-[10.5px] text-indigo-700 dark:text-indigo-300 truncate">
                                  {bl.label}
                                </span>
                              )}
                              <span className="text-[9.5px] font-mono text-stone-500 dark:text-zinc-400">
                                {shapeText} · {widthVal}px
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onUpdateBranchLink && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingBranchLinkId((prev) => (prev === bl.id ? null : bl.id))
                              }
                              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                                isEditingThis
                                  ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300'
                                  : 'text-stone-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/40'
                              }`}
                              title="Налаштувати стиль (колір, товщина, форма лінії)"
                            >
                              <SlidersHorizontal size={13.5} />
                            </button>
                          )}
                          {onRemoveBranchLink && (
                            <button
                              type="button"
                              onClick={() => {
                                if (editingBranchLinkId === bl.id) setEditingBranchLinkId(null);
                                onRemoveBranchLink(bl.id);
                              }}
                              className="p-1.5 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                              title="Прибрати міжгілкове посилання"
                            >
                              <Trash2 size={13.5} />
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditingThis && onUpdateBranchLink && (
                        <div className="px-3 pb-3 border-t border-indigo-200/70 dark:border-indigo-900/50 bg-white/85 dark:bg-zinc-900/80">
                          <BranchLinkStyleEditor
                            label={bl.label || ''}
                            onChangeLabel={(val) =>
                              onUpdateBranchLink(bl.id, { label: val || undefined })
                            }
                            {...(draft.isGhost ||
                            draft.isBlankScreenshot ||
                            target?.isGhost ||
                            target?.isBlankScreenshot
                              ? {
                                  probableRelation: bl.probableRelation || '',
                                  onChangeProbableRelation: (val: string) =>
                                    onUpdateBranchLink(bl.id, {
                                      probableRelation: val.trim() || undefined,
                                    }),
                                }
                              : {})}
                            color={
                              bl.color || (bl.linkKind === 'godparent' ? '#d97706' : '#4f46e5')
                            }
                            onChangeColor={(c) => onUpdateBranchLink(bl.id, { color: c })}
                            strokeWidth={bl.strokeWidth ?? 2}
                            onChangeStrokeWidth={(w) =>
                              onUpdateBranchLink(bl.id, { strokeWidth: w })
                            }
                            lineShape={normalizeBranchLineShape(bl.lineShape)}
                            onChangeLineShape={(shape) =>
                              onUpdateBranchLink(bl.id, { lineShape: shape })
                            }
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
                {incoming.map((src) => {
                  const sLink = src.branchLinks?.find((bl) => bl.targetPersonId === personId);
                  const sName = `${src.firstName} ${src.lastName}`.trim() || 'Без імені';
                  return (
                    <div
                      key={`in-${src.id}`}
                      className="flex items-center justify-between gap-2.5 py-2 px-3 rounded-lg border border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-900/60"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: sLink?.color || '#4f46e5' }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-stone-800 dark:text-zinc-200 truncate">
                            ← Посилання від: {sName}
                          </div>
                          {(sLink?.probableRelation || sLink?.label) && (
                            <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                              {sLink?.probableRelation && (
                                <span className="px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800 text-[10px] font-bold">
                                  {sLink.probableRelation}
                                </span>
                              )}
                              {sLink?.label && (
                                <span className="text-[10.5px] text-stone-500 dark:text-zinc-400 truncate">
                                  {sLink.label}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] text-stone-400 shrink-0">Вхідне</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })()}
    </div>
  );
};
