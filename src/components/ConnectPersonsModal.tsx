import React, { useState, useMemo, useEffect } from 'react';
import {
  Person,
  RelativeType,
  ConfidenceLevel,
  BRANCH_LINK_COLOR_PRESETS,
  BranchLinkCurveStyle,
  BranchLinkKind,
  NOTE_PROBABLE_RELATION_PRESETS,
} from '../types/tree';
import { formatCardId, getPersonIdMatchScore } from '../utils/cardIdUtils';
import { buildBranchOptions, getClanName } from '../utils/lineageUtils';
import { CrossCanvasSearchTree, fetchAllTreesSearchIndex } from '../utils/fileStorage';
import { isSameCanvasId } from '../utils/crossCanvasLinks';
import {
  X,
  Link2,
  Heart,
  Users,
  ArrowUp,
  ArrowDown,
  ShieldAlert,
  ArrowUpRight,
  Palette,
  StickyNote,
  ExternalLink,
  Search,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

export interface ConnectOptions {
  verified: boolean;
  confidenceLevel: ConfidenceLevel;
  archiveSource?: string;
  isMainBranch?: boolean;
  linkExistingSpouseChildren?: boolean;
  eventType?: 'marriage' | 'cohabitation' | 'divorce';
  graduateGhostCards?: boolean;
}

export interface BranchLinkConnectOptions {
  linkKind?: BranchLinkKind;
  label?: string;
  probableRelation?: string;
  color?: string;
  strokeWidth?: number;
  lineShape?: BranchLinkCurveStyle;
  bidirectional: boolean;
  reverseLabel?: string;
}

export interface CrossCanvasConnectPayload {
  targetCanvasId: string;
  targetCanvasTitle: string;
  targetPersonId: string;
  targetPersonName: string;
  targetCardId: string;
  label?: string;
  color?: string;
  bidirectional: boolean;
}

interface ConnectPersonsModalProps {
  sourcePerson: Person;
  allPersons: Record<string, Person>;
  currentTreeId?: string;
  currentTreeTitle?: string;
  isOpen: boolean;
  onClose: () => void;
  onConnect: (targetId: string, relationType: RelativeType, options: ConnectOptions) => void;
  onConnectBranchLink?: (targetId: string, options: BranchLinkConnectOptions) => void;
  onConnectCrossCanvasLink?: (payload: CrossCanvasConnectPayload) => void;
  initialTargetId?: string;
  initialMode?: 'relation' | 'branch-link' | 'godparent';
  crossCanvasTrees?: CrossCanvasSearchTree[];
}

function isAncestorOf(
  persons: Record<string, Person>,
  personId: string,
  targetId: string,
  visited = new Set<string>()
): boolean {
  if (visited.has(personId)) return false;
  visited.add(personId);
  const person = persons[personId];
  if (!person || !person.parents) return false;
  for (const parentId of person.parents) {
    if (parentId === targetId) return true;
    if (isAncestorOf(persons, parentId, targetId, visited)) return true;
  }
  return false;
}

function isDescendantOf(
  persons: Record<string, Person>,
  personId: string,
  targetId: string,
  visited = new Set<string>()
): boolean {
  if (visited.has(personId)) return false;
  visited.add(personId);
  const person = persons[personId];
  if (!person || !person.children) return false;
  for (const childId of person.children) {
    if (childId === targetId) return true;
    if (isDescendantOf(persons, childId, targetId, visited)) return true;
  }
  return false;
}

export const ConnectPersonsModal: React.FC<ConnectPersonsModalProps> = ({
  sourcePerson,
  allPersons,
  currentTreeId,
  currentTreeTitle,
  isOpen,
  onClose,
  onConnect,
  onConnectBranchLink,
  onConnectCrossCanvasLink,
  initialTargetId,
  initialMode = 'relation',
  crossCanvasTrees: initialCrossCanvasTrees,
}) => {
  const [selectedTargetId, setSelectedTargetId] = useState<string>(initialTargetId || '');
  const [isChangingTarget, setIsChangingTarget] = useState<boolean>(!initialTargetId);
  const [connectionKind, setConnectionKind] = useState<'relation' | 'branch-link' | 'godparent' | 'note-link'>(
    initialMode
  );
  const [relationType, setRelationType] = useState<RelativeType>('spouse');
  const [unionType, setUnionType] = useState<'marriage' | 'cohabitation' | 'divorce'>('marriage');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState<string>('__ALL__');
  const [showAdvancedRelation, setShowAdvancedRelation] = useState(false);
  const [showLineStyleOptions, setShowLineStyleOptions] = useState(false);

  // Cross-canvas state
  const [crossCanvasTrees, setCrossCanvasTrees] = useState<CrossCanvasSearchTree[]>(
    () => initialCrossCanvasTrees || []
  );
  const [selectedTargetCanvasId, setSelectedTargetCanvasId] = useState<string>('');
  const [crossCanvasColor, setCrossCanvasColor] = useState<string>('#047857');
  const [crossCanvasBidirectional, setCrossCanvasBidirectional] = useState<boolean>(true);

  // Credibility and Archival Evidence
  const [confidenceLevel, setConfidenceLevel] = useState<ConfidenceLevel>('verified');
  const [archiveSource, setArchiveSource] = useState('');
  const [isMainBranch, setIsMainBranch] = useState(false);
  const [linkExistingSpouseChildren, setLinkExistingSpouseChildren] = useState(true);
  const [graduateGhostCards, setGraduateGhostCards] = useState(false);

  // Cross-branch / Godparent / Note link options
  const [branchLabel, setBranchLabel] = useState('');
  const [probableRelation, setProbableRelation] = useState('');
  const [branchColor, setBranchColor] = useState<string>(BRANCH_LINK_COLOR_PRESETS[0].hex);
  const [branchStrokeWidth, setBranchStrokeWidth] = useState<number>(2);
  const [branchLineShape, setBranchLineShape] = useState<BranchLinkCurveStyle>('curved');
  const [branchBidirectional, setBranchBidirectional] = useState(false);

  const branchOptions = useMemo(
    () => buildBranchOptions(allPersons, sourcePerson.id),
    [allPersons, sourcePerson.id]
  );

  const otherCanvasTrees = useMemo(
    () => crossCanvasTrees.filter((t) => !isSameCanvasId(t.treeId, currentTreeId)),
    [crossCanvasTrees, currentTreeId]
  );

  const defaultGodparentLabel =
    sourcePerson.gender === 'male'
      ? 'Хресний'
      : sourcePerson.gender === 'female'
      ? 'Хресна'
      : 'Хресний / Хресна';

  const selectGodparentMode = () => {
    setConnectionKind('godparent');
    setBranchLabel(defaultGodparentLabel);
    setProbableRelation('');
    setBranchColor('#d97706');
    setBranchStrokeWidth(2);
    setBranchLineShape('wavy');
    setBranchBidirectional(false);
    if (selectedTargetId && !allPersons[selectedTargetId]) {
      setSelectedTargetId('');
      setIsChangingTarget(true);
    }
  };

  const selectBranchLinkMode = () => {
    setConnectionKind('branch-link');
    setBranchLabel('');
    setProbableRelation('');
    setBranchColor(BRANCH_LINK_COLOR_PRESETS[0].hex);
    setBranchStrokeWidth(2);
    setBranchLineShape('curved');
    setBranchBidirectional(false);
    setSearchQuery('');
    if (initialTargetId && allPersons[initialTargetId]) {
      setSelectedTargetCanvasId('__CURRENT__');
      setSelectedTargetId(initialTargetId);
      setIsChangingTarget(false);
    } else {
      setSelectedTargetId('');
      setIsChangingTarget(true);
      if (!onConnectCrossCanvasLink) {
        setSelectedTargetCanvasId('__CURRENT__');
      } else if (otherCanvasTrees.length === 1) {
        setSelectedTargetCanvasId(otherCanvasTrees[0].treeId);
      } else {
        setSelectedTargetCanvasId('');
      }
    }
  };

  const selectNoteLinkMode = () => {
    setConnectionKind('note-link');
    setSelectedTargetCanvasId('__CURRENT__');
    setBranchLabel('');
    setProbableRelation('');
    setBranchColor('#d97706');
    setBranchStrokeWidth(2);
    setBranchLineShape('curved');
    setBranchBidirectional(false);
    if (selectedTargetId && !allPersons[selectedTargetId]) {
      setSelectedTargetId('');
      setIsChangingTarget(true);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialCrossCanvasTrees && initialCrossCanvasTrees.length > 0) {
      setCrossCanvasTrees(initialCrossCanvasTrees);
      return;
    }
    let cancelled = false;
    fetchAllTreesSearchIndex({ includeCloud: true })
      .then((trees) => {
        if (!cancelled) {
          setCrossCanvasTrees(trees);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, initialCrossCanvasTrees]);

  useEffect(() => {
    if (!isOpen) return;
    const initialTarget = initialTargetId ? allPersons[initialTargetId] : null;
    const involvesNoteOnOpen = Boolean(
      sourcePerson.isGhost ||
        sourcePerson.isBlankScreenshot ||
        initialTarget?.isGhost ||
        initialTarget?.isBlankScreenshot
    );
    const nextKind =
      initialMode === 'relation' && involvesNoteOnOpen ? 'note-link' : initialMode;

    setConnectionKind(nextKind);
    setSelectedTargetId(initialTargetId || '');
    setIsChangingTarget(!initialTarget);
    setSearchQuery('');
    setSelectedBranch('__ALL__');
    setShowAdvancedRelation(false);
    setShowLineStyleOptions(false);
    setCrossCanvasColor('#047857');
    setCrossCanvasBidirectional(true);
    setProbableRelation('');
    setSelectedTargetCanvasId(initialTarget || nextKind === 'note-link' ? '__CURRENT__' : '');
    setGraduateGhostCards(false);

    if (nextKind === 'godparent') {
      setBranchLabel(defaultGodparentLabel);
      setBranchColor('#d97706');
      setBranchStrokeWidth(2);
      setBranchLineShape('wavy');
      setBranchBidirectional(false);
    } else if (nextKind === 'note-link') {
      setBranchLabel('');
      setBranchColor('#d97706');
      setBranchStrokeWidth(2);
      setBranchLineShape('curved');
      setBranchBidirectional(false);
    } else {
      setBranchLabel('');
      setBranchColor(BRANCH_LINK_COLOR_PRESETS[0].hex);
      setBranchStrokeWidth(2);
      setBranchLineShape('curved');
      setBranchBidirectional(false);
    }
  }, [
    isOpen,
    initialMode,
    initialTargetId,
    sourcePerson.id,
    sourcePerson.isGhost,
    sourcePerson.isBlankScreenshot,
    defaultGodparentLabel,
    allPersons,
  ]);

  const effectiveTargetCanvasId =
    selectedTargetCanvasId || (otherCanvasTrees.length === 1 && !initialTargetId ? otherCanvasTrees[0].treeId : '');

  const isCrossCanvasPickerActive =
    connectionKind === 'branch-link' &&
    Boolean(onConnectCrossCanvasLink) &&
    effectiveTargetCanvasId !== '__CURRENT__';

  const selectedCrossCanvasTree = useMemo(
    () => otherCanvasTrees.find((t) => t.treeId === effectiveTargetCanvasId) || null,
    [otherCanvasTrees, effectiveTargetCanvasId]
  );

  const crossCanvasEntries = useMemo(() => {
    if (!isCrossCanvasPickerActive) return [];
    const q = searchQuery.trim();
    if (!selectedCrossCanvasTree && !q) return [];

    const treesToScan = selectedCrossCanvasTree ? [selectedCrossCanvasTree] : otherCanvasTrees;
    const entries: Array<{ tree: CrossCanvasSearchTree; person: Person; score: number }> = [];

    treesToScan.forEach((ct) => {
      (ct.persons || []).forEach((p) => {
        if (!p) return;
        const score = q ? getPersonIdMatchScore(p, q) : 0;
        if (q && score === 0) {
          const full = `${p.firstName} ${p.lastName} ${p.patronymic || ''} ${p.maidenName || ''} ${p.nickname || ''} ${p.houseNumber || ''} ${p.yearsDisplay || ''} ${p.clanName || ''} ${ct.treeTitle}`.toLowerCase();
          if (!full.includes(q.toLowerCase())) return;
        }
        entries.push({ tree: ct, person: p, score });
      });
    });

    entries.sort((a, b) => {
      if (q && a.score !== b.score) return b.score - a.score;
      return `${a.person.lastName} ${a.person.firstName}`.localeCompare(
        `${b.person.lastName} ${b.person.firstName}`,
        'uk'
      );
    });

    return entries;
  }, [isCrossCanvasPickerActive, selectedCrossCanvasTree, otherCanvasTrees, searchQuery]);

  const selectedCrossCanvasEntry = useMemo(() => {
    if (!isCrossCanvasPickerActive || !selectedTargetId) return null;
    if (selectedCrossCanvasTree) {
      const p = selectedCrossCanvasTree.persons.find((item) => item.id === selectedTargetId);
      if (p) return { tree: selectedCrossCanvasTree, person: p };
    }
    for (const ct of otherCanvasTrees) {
      const p = ct.persons.find((item) => item.id === selectedTargetId);
      if (p) return { tree: ct, person: p };
    }
    return null;
  }, [isCrossCanvasPickerActive, selectedTargetId, selectedCrossCanvasTree, otherCanvasTrees]);

  const sourceFullName = [sourcePerson.firstName, sourcePerson.lastName].filter(Boolean).join(' ') || '?';
  const targetPerson = !isCrossCanvasPickerActive && selectedTargetId ? allPersons[selectedTargetId] : null;
  const targetFullName = isCrossCanvasPickerActive
    ? selectedCrossCanvasEntry
      ? [selectedCrossCanvasEntry.person.firstName, selectedCrossCanvasEntry.person.lastName]
          .filter(Boolean)
          .join(' ') || '?'
      : ''
    : targetPerson
    ? [targetPerson.firstName, targetPerson.lastName].filter(Boolean).join(' ') || '?'
    : '';

  const involvesNote = Boolean(
    sourcePerson.isGhost ||
      sourcePerson.isBlankScreenshot ||
      targetPerson?.isGhost ||
      targetPerson?.isBlankScreenshot ||
      selectedCrossCanvasEntry?.person.isGhost ||
      selectedCrossCanvasEntry?.person.isBlankScreenshot
  );

  const cycleWarning = useMemo(() => {
    if (isCrossCanvasPickerActive) return null;
    if (!selectedTargetId || !targetPerson) return null;
    if (selectedTargetId === sourcePerson.id) {
      return "Неможливо з'єднати особу із самою собою.";
    }
    if (connectionKind !== 'relation') {
      return null;
    }

    if (relationType === 'parent') {
      if (isDescendantOf(allPersons, sourcePerson.id, selectedTargetId)) {
        return `Генеалогічний конфлікт: ${targetFullName} вже є нащадком ${sourceFullName}.`;
      }
    } else if (relationType === 'child') {
      if (isAncestorOf(allPersons, sourcePerson.id, selectedTargetId)) {
        return `Генеалогічний конфлікт: ${targetFullName} вже є предком ${sourceFullName}.`;
      }
    } else if (relationType === 'spouse') {
      if ((sourcePerson.spouses || []).includes(selectedTargetId)) {
        return 'Ці особи вже зазначені як подружжя.';
      }
    }

    return null;
  }, [
    isCrossCanvasPickerActive,
    selectedTargetId,
    targetPerson,
    connectionKind,
    relationType,
    sourcePerson,
    allPersons,
    sourceFullName,
    targetFullName,
  ]);

  const availablePersons = useMemo(() => {
    if (isCrossCanvasPickerActive) return [];
    const q = searchQuery.trim();
    const list = Object.values(allPersons).filter((p) => {
      if (p.id === sourcePerson.id) return false;
      if (selectedBranch && selectedBranch !== '__ALL__' && getClanName(p) !== selectedBranch) {
        return false;
      }
      if (!q) return true;
      if (getPersonIdMatchScore(p, q) > 0) return true;
      const full = `${p.firstName} ${p.lastName} ${p.patronymic || ''} ${p.maidenName || ''} ${p.nickname || ''} ${p.houseNumber || ''} ${p.yearsDisplay || ''} ${getClanName(p)}`.toLowerCase();
      return full.includes(q.toLowerCase());
    });

    if (q) {
      list.sort((a, b) => {
        const sa = getPersonIdMatchScore(a, q);
        const sb = getPersonIdMatchScore(b, q);
        if (sa !== sb) return sb - sa;
        return `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'uk');
      });
    } else {
      list.sort((a, b) =>
        `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'uk')
      );
    }
    return list;
  }, [isCrossCanvasPickerActive, allPersons, sourcePerson.id, selectedBranch, searchQuery]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isCrossCanvasPickerActive) {
      if (!selectedCrossCanvasEntry || !onConnectCrossCanvasLink) return;
      const tPerson = selectedCrossCanvasEntry.person;
      const tTree = selectedCrossCanvasEntry.tree;
      const tName = [tPerson.firstName, tPerson.lastName].filter(Boolean).join(' ').trim() || 'Картка';
      onConnectCrossCanvasLink({
        targetCanvasId: tTree.treeId,
        targetCanvasTitle: tTree.treeTitle,
        targetPersonId: tPerson.id,
        targetPersonName: tName,
        targetCardId: formatCardId(tPerson),
        label: branchLabel.trim() || undefined,
        color: crossCanvasColor,
        bidirectional: crossCanvasBidirectional,
      });
      onClose();
      return;
    }

    if (!selectedTargetId || cycleWarning) return;

    if (connectionKind === 'branch-link' || connectionKind === 'godparent' || connectionKind === 'note-link') {
      const cleanLabel = branchLabel.trim() || (connectionKind === 'godparent' ? defaultGodparentLabel : undefined);
      const cleanProbableRelation =
        connectionKind === 'note-link' || (connectionKind === 'branch-link' && involvesNote)
          ? probableRelation.trim() || undefined
          : undefined;
      const reverseGodparentLabel =
        cleanLabel === 'Кум / Кума'
          ? 'Кум / Кума'
          : targetPerson?.gender === 'male'
          ? 'Хрещеник'
          : targetPerson?.gender === 'female'
          ? 'Хрещениця'
          : 'Хрещеник / Хрещениця';

      onConnectBranchLink?.(selectedTargetId, {
        linkKind: connectionKind === 'godparent' ? 'godparent' : 'branch',
        label: cleanLabel,
        probableRelation: cleanProbableRelation,
        color: branchColor,
        strokeWidth: branchStrokeWidth,
        lineShape:
          connectionKind === 'note-link' && branchLineShape === 'wavy'
            ? 'curved'
            : branchLineShape,
        bidirectional: branchBidirectional,
        reverseLabel: connectionKind === 'godparent' && branchBidirectional ? reverseGodparentLabel : undefined,
      });
      onClose();
      return;
    }

    onConnect(selectedTargetId, relationType, {
      verified: confidenceLevel === 'verified',
      confidenceLevel,
      archiveSource: archiveSource.trim() || undefined,
      isMainBranch,
      linkExistingSpouseChildren: relationType === 'spouse' ? linkExistingSpouseChildren : undefined,
      eventType: relationType === 'spouse' ? unionType : undefined,
      graduateGhostCards: sourcePerson.isGhost || targetPerson?.isGhost ? graduateGhostCards : undefined,
    });
    onClose();
  };

  const canSubmit = isCrossCanvasPickerActive
    ? Boolean(selectedCrossCanvasEntry)
    : Boolean(selectedTargetId && !cycleWarning);

  const primaryRelations: Array<{
    type: RelativeType;
    label: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }> = [
    { type: 'spouse', label: 'Подружжя', icon: Heart },
    { type: 'parent', label: 'Батько / Мати', icon: ArrowUp },
    { type: 'child', label: 'Дитина', icon: ArrowDown },
    { type: 'sibling', label: 'Брат / Сестра', icon: Users },
  ];

  const showSpecialLinksRow = Boolean(onConnectBranchLink || onConnectCrossCanvasLink);
  const specialButtonsCount =
    (onConnectBranchLink ? 2 : 0) + 1;

  return (
    <div
      className="fixed inset-0 bg-black/50 dark:bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-modal-title"
        className="bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-zinc-800 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/70 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
              <Link2 size={17} />
            </div>
            <div className="min-w-0">
              <h3
                id="connect-modal-title"
                className="text-sm font-semibold text-stone-900 dark:text-zinc-100 leading-tight"
              >
                Встановлення зв&apos;язку
              </h3>
              <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5 truncate">
                <span className="font-medium text-stone-800 dark:text-zinc-200">{sourceFullName}</span>
                <span aria-hidden="true" className="mx-1.5 text-stone-300 dark:text-zinc-600">·</span>
                <span className="font-mono tabular-nums">{formatCardId(sourcePerson)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити вікно"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-400 dark:text-zinc-400 hover:text-stone-700 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          >
            <X size={17} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {/* 1. Connection Type */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-stone-600 dark:text-zinc-400">
              Тип зв&apos;язку
            </span>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {primaryRelations.map((item) => {
                const isSelected = connectionKind === 'relation' && relationType === item.type;
                const Icon = item.icon;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => {
                      setConnectionKind('relation');
                      setRelationType(item.type);
                      if (selectedTargetId && !allPersons[selectedTargetId]) {
                        setSelectedTargetId('');
                        setIsChangingTarget(true);
                      }
                    }}
                    className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                      isSelected
                        ? 'border-emerald-700 dark:border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                        : 'border-stone-200 dark:border-zinc-700/80 bg-white dark:bg-zinc-800/60 text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <Icon size={14} className="shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {showSpecialLinksRow && (
              <div
                className={`grid gap-1.5 ${
                  specialButtonsCount === 3 ? 'grid-cols-3' : specialButtonsCount === 2 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {onConnectBranchLink && (
                  <button
                    type="button"
                    onClick={selectGodparentMode}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                      connectionKind === 'godparent'
                        ? 'border-amber-600 dark:border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200'
                        : 'border-stone-200 dark:border-zinc-700/80 bg-white dark:bg-zinc-800/60 text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <svg className="w-3.5 h-2.5 shrink-0 overflow-visible" viewBox="0 0 18 12" aria-hidden="true">
                      <path
                        d="M 1 6 Q 3.5 1 6 6 T 11 6 T 16 6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                    <span>Хресні</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={selectBranchLinkMode}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                    connectionKind === 'branch-link'
                      ? 'border-indigo-600 dark:border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-950 dark:text-indigo-200'
                      : 'border-stone-200 dark:border-zinc-700/80 bg-white dark:bg-zinc-800/60 text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  <ExternalLink size={13} className="shrink-0" />
                  <span>Міжгілковий</span>
                </button>

                {onConnectBranchLink && (
                  <button
                    type="button"
                    onClick={selectNoteLinkMode}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                      connectionKind === 'note-link'
                        ? 'border-amber-600 dark:border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200'
                        : 'border-stone-200 dark:border-zinc-700/80 bg-white dark:bg-zinc-800/60 text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <StickyNote size={13} className="shrink-0" />
                    <span>Нотатка</span>
                  </button>
                )}
              </div>
            )}

            {/* Spouse union segmented control */}
            {connectionKind === 'relation' && relationType === 'spouse' && (
              <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 dark:bg-zinc-800/80 rounded-xl">
                {(
                  [
                    { id: 'marriage', label: 'Шлюб', activeCls: 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' },
                    { id: 'divorce', label: 'Розлучення', activeCls: 'bg-white dark:bg-zinc-900 text-rose-700 dark:text-rose-300 shadow-xs' },
                    { id: 'cohabitation', label: 'Без шлюбу', activeCls: 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' },
                  ] as const
                ).map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setUnionType(u.id)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      unionType === u.id
                        ? u.activeCls
                        : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 2. Target Person Selector */}
          <div className="space-y-2 pt-3 border-t border-stone-100 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                {isCrossCanvasPickerActive ? 'Цільова картка (інше полотно)' : 'З’єднати з особою'}
              </span>
              {connectionKind === 'branch-link' && onConnectCrossCanvasLink && !isCrossCanvasPickerActive && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTargetCanvasId('');
                    setSelectedTargetId('');
                    setIsChangingTarget(true);
                    setSearchQuery('');
                  }}
                  className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Обрати інше полотно →
                </button>
              )}
            </div>

            {!isCrossCanvasPickerActive && targetPerson && !isChangingTarget ? (
              <div className="px-3.5 py-2.5 rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/30 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
                    {targetFullName}
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-zinc-400 flex items-center gap-1.5 truncate">
                    <span className="font-mono tabular-nums">{formatCardId(targetPerson)}</span>
                    {getClanName(targetPerson) !== 'Невідомий рід' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{getClanName(targetPerson)}</span>
                      </>
                    )}
                    {targetPerson.yearsDisplay && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{targetPerson.yearsDisplay}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsChangingTarget(true)}
                  className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 rounded-lg transition-colors cursor-pointer shrink-0"
                >
                  Змінити
                </button>
              </div>
            ) : isCrossCanvasPickerActive ? (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={effectiveTargetCanvasId}
                    onChange={(e) => {
                      setSelectedTargetCanvasId(e.target.value);
                      setSelectedTargetId('');
                      setSearchQuery('');
                    }}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-stone-300 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 bg-white dark:bg-zinc-800 text-stone-800 dark:text-zinc-100 cursor-pointer"
                  >
                    <option value="">Оберіть полотно...</option>
                    {otherCanvasTrees.map((t) => (
                      <option key={t.treeId} value={t.treeId}>
                        {t.treeTitle} ({t.persons.length})
                      </option>
                    ))}
                    {onConnectBranchLink && (
                      <option value="__CURRENT__">
                        Поточне полотно{currentTreeTitle ? ` «${currentTreeTitle}»` : ''}
                      </option>
                    )}
                  </select>

                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-zinc-500 pointer-events-none"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSearchQuery(val);
                        const trimmed = val.trim();
                        if (trimmed && selectedCrossCanvasTree) {
                          const exact = selectedCrossCanvasTree.persons.find(
                            (p) => getPersonIdMatchScore(p, trimmed) === 3
                          );
                          if (exact) setSelectedTargetId(exact.id);
                        }
                      }}
                      placeholder="Пошук за ID (#12), ПІБ..."
                      className="w-full text-xs pl-8 pr-3 py-2 rounded-xl border border-stone-300 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500"
                    />
                  </div>
                </div>

                <div className="max-h-40 overflow-y-auto rounded-xl border border-stone-200 dark:border-zinc-700 divide-y divide-stone-100 dark:divide-zinc-800 bg-white dark:bg-zinc-900">
                  {!selectedCrossCanvasTree && !searchQuery.trim() ? (
                    <div className="p-4 text-center text-xs text-stone-500 dark:text-zinc-400">
                      {otherCanvasTrees.length === 0
                        ? 'Інших полотен ще немає — оберіть «Поточне полотно» вище.'
                        : 'Оберіть полотно або введіть ID чи ім’я для пошуку.'}
                    </div>
                  ) : crossCanvasEntries.length === 0 ? (
                    <div className="p-4 text-center text-xs text-stone-500 dark:text-zinc-400">
                      Карток за запитом не знайдено
                    </div>
                  ) : (
                    crossCanvasEntries.map(({ tree: ct, person: p }) => {
                      const isSelected =
                        selectedTargetId === p.id &&
                        (!selectedCrossCanvasTree || ct.treeId === selectedCrossCanvasTree.treeId);
                      const pName = [p.firstName, p.lastName].filter(Boolean).join(' ') || '?';
                      const metaParts = [
                        formatCardId(p),
                        !selectedCrossCanvasTree ? ct.treeTitle : null,
                        p.yearsDisplay || null,
                        p.houseNumber ? `№${p.houseNumber}` : null,
                      ].filter(Boolean);

                      return (
                        <button
                          key={`${ct.treeId}:${p.id}`}
                          type="button"
                          onClick={() => {
                            setSelectedTargetCanvasId(ct.treeId);
                            setSelectedTargetId(p.id);
                          }}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-200'
                              : 'hover:bg-stone-50 dark:hover:bg-zinc-800/70 text-stone-800 dark:text-zinc-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{pName}</div>
                            <div className="text-[11px] text-stone-500 dark:text-zinc-400 font-mono tabular-nums truncate">
                              {metaParts.join(' · ')}
                            </div>
                          </div>
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'border-emerald-600 bg-emerald-600'
                                : 'border-stone-300 dark:border-zinc-600'
                            }`}
                          >
                            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_170px] gap-2">
                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-zinc-500 pointer-events-none"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Пошук за ID (#12), іменем..."
                      className="w-full text-xs pl-8 pr-3 py-2 rounded-xl border border-stone-300 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500"
                    />
                  </div>

                  <select
                    value={selectedBranch}
                    onChange={(e) => {
                      const nextBranch = e.target.value;
                      setSelectedBranch(nextBranch);
                      if (
                        nextBranch &&
                        nextBranch !== '__ALL__' &&
                        selectedTargetId &&
                        allPersons[selectedTargetId] &&
                        getClanName(allPersons[selectedTargetId]) !== nextBranch
                      ) {
                        setSelectedTargetId('');
                      }
                    }}
                    className="w-full text-xs px-2.5 py-2 rounded-xl border border-stone-300 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 bg-white dark:bg-zinc-800 text-stone-800 dark:text-zinc-100 cursor-pointer"
                  >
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

                <div className="max-h-40 overflow-y-auto rounded-xl border border-stone-200 dark:border-zinc-700 divide-y divide-stone-100 dark:divide-zinc-800 bg-white dark:bg-zinc-900">
                  {availablePersons.length === 0 ? (
                    <div className="p-4 text-center text-xs text-stone-500 dark:text-zinc-400">
                      Осіб за запитом не знайдено
                    </div>
                  ) : (
                    availablePersons.map((p) => {
                      const isSelected = selectedTargetId === p.id;
                      const pName = [p.firstName, p.lastName].filter(Boolean).join(' ') || '?';
                      const pBranch = getClanName(p);
                      const metaParts = [
                        formatCardId(p),
                        selectedBranch === '__ALL__' && pBranch !== 'Невідомий рід' ? pBranch : null,
                        p.isGhost ? 'Нотатка' : null,
                        p.yearsDisplay || null,
                        p.houseNumber ? `№${p.houseNumber}` : null,
                      ].filter(Boolean);

                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedTargetId(p.id)}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-200'
                              : 'hover:bg-stone-50 dark:hover:bg-zinc-800/70 text-stone-800 dark:text-zinc-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{pName}</div>
                            <div className="text-[11px] text-stone-500 dark:text-zinc-400 font-mono tabular-nums truncate">
                              {metaParts.join(' · ')}
                            </div>
                          </div>
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'border-emerald-600 bg-emerald-600'
                                : 'border-stone-300 dark:border-zinc-600'
                            }`}
                          >
                            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Conflict Warning */}
          {cycleWarning && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200">
              <ShieldAlert size={16} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="leading-snug">{cycleWarning}</div>
            </div>
          )}

          {/* 3. Contextual Options */}
          {isCrossCanvasPickerActive ? (
            <div className="space-y-3 pt-3 border-t border-stone-100 dark:border-zinc-800">
              <input
                type="text"
                value={branchLabel}
                onChange={(e) => setBranchLabel(e.target.value)}
                placeholder="Підпис переходу (необов'язково, напр. Гілка батька)"
                className="w-full text-xs px-3 py-2 rounded-xl border border-stone-300 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-stone-600 dark:text-zinc-400">Колір переходу</span>
                <div className="flex items-center gap-1.5">
                  {['#047857', ...BRANCH_LINK_COLOR_PRESETS.slice(0, 5).map((c) => c.hex)].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setCrossCanvasColor(hex)}
                      style={{ backgroundColor: hex }}
                      aria-label={`Колір ${hex}`}
                      className={`w-5.5 h-5.5 rounded-full transition-transform hover:scale-110 cursor-pointer ${
                        crossCanvasColor.toLowerCase() === hex.toLowerCase()
                          ? 'ring-2 ring-offset-1 ring-stone-800 dark:ring-zinc-200 dark:ring-offset-zinc-900'
                          : 'opacity-80'
                      }`}
                    />
                  ))}
                  <label
                    className="relative w-5.5 h-5.5 rounded-full border border-dashed border-stone-400 dark:border-zinc-600 bg-white dark:bg-zinc-900 flex items-center justify-center cursor-pointer overflow-hidden"
                    title="Власний колір"
                  >
                    <input
                      type="color"
                      value={crossCanvasColor}
                      onChange={(e) => setCrossCanvasColor(e.target.value)}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                    <Palette size={11} className="text-stone-600 dark:text-zinc-400 pointer-events-none" />
                  </label>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={crossCanvasBidirectional}
                  onChange={(e) => setCrossCanvasBidirectional(e.target.checked)}
                  className="rounded text-emerald-700 focus:ring-emerald-600 accent-emerald-700 w-3.5 h-3.5 cursor-pointer"
                />
                <span className="text-xs text-stone-700 dark:text-zinc-300">
                  Двосторонній перехід між полотнами
                </span>
              </label>
            </div>
          ) : connectionKind === 'branch-link' || connectionKind === 'godparent' || connectionKind === 'note-link' ? (
            <div className="space-y-3 pt-3 border-t border-stone-100 dark:border-zinc-800">
              {connectionKind === 'godparent' && (
                <div className="flex flex-wrap gap-1.5">
                  {['Хресний', 'Хресна', 'Хресний / Хресна', 'Кум / Кума'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBranchLabel(preset)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        branchLabel === preset
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-stone-700 dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-zinc-700'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              )}

              {(connectionKind === 'note-link' || (connectionKind === 'branch-link' && involvesNote)) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                      Ймовірний зв&apos;язок
                    </span>
                    {probableRelation && (
                      <button
                        type="button"
                        onClick={() => setProbableRelation('')}
                        className="text-[11px] font-medium text-stone-500 hover:text-stone-800 dark:hover:text-zinc-200 cursor-pointer"
                      >
                        Очистити
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {NOTE_PROBABLE_RELATION_PRESETS.map((preset) => {
                      const active = probableRelation.trim().toLowerCase() === preset.label.toLowerCase();
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setProbableRelation(active ? '' : preset.label)}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'border-amber-600 bg-amber-600 text-white'
                              : 'border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-stone-700 dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-zinc-700'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <input
                type="text"
                value={branchLabel}
                onChange={(e) => setBranchLabel(e.target.value)}
                placeholder={
                  connectionKind === 'godparent'
                    ? 'Підпис на лінії (напр. Хресний)'
                    : connectionKind === 'note-link'
                    ? "Примітка на лінії (необов'язково)"
                    : "Підпис на лінії (необов'язково)"
                }
                className="w-full text-xs px-3 py-2 rounded-xl border border-stone-300 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-stone-600 dark:text-zinc-400">Колір лінії</span>
                <div className="flex items-center gap-1.5">
                  {BRANCH_LINK_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setBranchColor(preset.hex)}
                      style={{ backgroundColor: preset.hex }}
                      aria-label={preset.name}
                      title={preset.name}
                      className={`w-5.5 h-5.5 rounded-full transition-transform hover:scale-110 cursor-pointer ${
                        branchColor.toLowerCase() === preset.hex.toLowerCase()
                          ? 'ring-2 ring-offset-1 ring-stone-800 dark:ring-zinc-200 dark:ring-offset-zinc-900'
                          : 'opacity-80'
                      }`}
                    />
                  ))}
                  <label
                    className="relative w-5.5 h-5.5 rounded-full border border-dashed border-stone-400 dark:border-zinc-600 bg-white dark:bg-zinc-900 flex items-center justify-center cursor-pointer overflow-hidden"
                    title="Власний колір"
                  >
                    <input
                      type="color"
                      value={branchColor}
                      onChange={(e) => setBranchColor(e.target.value)}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                    <Palette size={11} className="text-stone-600 dark:text-zinc-400 pointer-events-none" />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={branchBidirectional}
                    onChange={(e) => setBranchBidirectional(e.target.checked)}
                    className="rounded text-emerald-700 focus:ring-emerald-600 accent-emerald-700 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span className="text-xs text-stone-700 dark:text-zinc-300">
                    Двосторонній зв&apos;язок
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => setShowLineStyleOptions((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200 cursor-pointer"
                >
                  <span>Стиль лінії</span>
                  {showLineStyleOptions ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              </div>

              {showLineStyleOptions && (
                <div className="pt-2 space-y-2.5 border-t border-stone-100 dark:border-zinc-800">
                  <div className={`grid ${connectionKind === 'note-link' ? 'grid-cols-2' : 'grid-cols-3'} gap-1 p-1 bg-stone-100 dark:bg-zinc-800/80 rounded-xl`}>
                    <button
                      type="button"
                      onClick={() => setBranchLineShape('curved')}
                      className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        branchLineShape === 'curved'
                          ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs'
                          : 'text-stone-600 dark:text-zinc-400'
                      }`}
                    >
                      Вигнута
                    </button>
                    <button
                      type="button"
                      onClick={() => setBranchLineShape('straight')}
                      className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        branchLineShape === 'straight'
                          ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs'
                          : 'text-stone-600 dark:text-zinc-400'
                      }`}
                    >
                      Пряма
                    </button>
                    {connectionKind !== 'note-link' && (
                      <button
                        type="button"
                        onClick={() => setBranchLineShape('wavy')}
                        className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          branchLineShape === 'wavy'
                            ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs'
                            : 'text-stone-600 dark:text-zinc-400'
                        }`}
                      >
                        Хвиляста
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs text-stone-600 dark:text-zinc-400 shrink-0">Товщина</span>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={1}
                      value={branchStrokeWidth}
                      onChange={(e) => setBranchStrokeWidth(Number(e.target.value))}
                      className="w-full accent-emerald-700 cursor-pointer h-1.5 bg-stone-200 dark:bg-zinc-700 rounded-lg"
                    />
                    <span className="text-xs font-mono tabular-nums text-stone-700 dark:text-zinc-300 w-9 text-right shrink-0">
                      {branchStrokeWidth}px
                    </span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 pt-3 border-t border-stone-100 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-stone-600 dark:text-zinc-400 shrink-0">
                  Достовірність
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-stone-100 dark:bg-zinc-800/80 rounded-xl flex-1 max-w-[270px]">
                  <button
                    type="button"
                    onClick={() => setConfidenceLevel('verified')}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      confidenceLevel === 'verified'
                        ? 'bg-white dark:bg-zinc-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                        : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    Перевірений
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfidenceLevel('hypothetical')}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      confidenceLevel === 'hypothetical'
                        ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs'
                        : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    Гіпотеза
                  </button>
                </div>
              </div>

              {relationType === 'spouse' && targetPerson && (targetPerson.children?.length ?? 0) > 0 && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkExistingSpouseChildren}
                    onChange={(e) => setLinkExistingSpouseChildren(e.target.checked)}
                    className="rounded text-emerald-700 focus:ring-emerald-600 accent-emerald-700 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span className="text-xs text-stone-700 dark:text-zinc-300">
                    Пов&apos;язати з дітьми подружжя ({targetPerson.children.length})
                  </span>
                </label>
              )}

              {(sourcePerson.isGhost || targetPerson?.isGhost) && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={graduateGhostCards}
                    onChange={(e) => setGraduateGhostCards(e.target.checked)}
                    className="rounded text-emerald-700 focus:ring-emerald-600 accent-emerald-700 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span className="text-xs text-stone-700 dark:text-zinc-300">
                    Перетворити нотатку на звичайну картку
                  </span>
                </label>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedRelation((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200 cursor-pointer"
                >
                  <span>Додаткові параметри (джерело, пряма лінія)</span>
                  {showAdvancedRelation ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>

                {showAdvancedRelation && (
                  <div className="mt-2.5 space-y-2.5">
                    <input
                      type="text"
                      value={archiveSource}
                      onChange={(e) => setArchiveSource(e.target.value)}
                      placeholder="Архівне джерело або метрика (напр. ЦДІАЛ, ф. 201)"
                      className="w-full text-xs px-3 py-2 rounded-xl border border-stone-300 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500"
                    />

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isMainBranch}
                        onChange={(e) => setIsMainBranch(e.target.checked)}
                        className="rounded text-emerald-700 focus:ring-emerald-600 accent-emerald-700 w-3.5 h-3.5 cursor-pointer"
                      />
                      <span className="text-xs text-stone-700 dark:text-zinc-300">
                        Пряма лінія роду (товстіше накреслення)
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-stone-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              Скасувати
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className={`px-5 py-2 text-xs font-semibold text-white rounded-xl transition-colors disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                isCrossCanvasPickerActive
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : connectionKind === 'godparent' || connectionKind === 'note-link'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : connectionKind === 'branch-link'
                  ? 'bg-indigo-600 hover:bg-indigo-700'
                  : 'bg-emerald-800 hover:bg-emerald-900'
              }`}
            >
              {isCrossCanvasPickerActive ? (
                <ExternalLink size={14} />
              ) : connectionKind === 'branch-link' || connectionKind === 'godparent' || connectionKind === 'note-link' ? (
                <ArrowUpRight size={14} />
              ) : (
                <Link2 size={14} />
              )}
              <span>
                {connectionKind === 'godparent'
                  ? 'Додати хресних'
                  : connectionKind === 'note-link'
                  ? "З'єднати нотатку"
                  : connectionKind === 'branch-link'
                  ? "Створити зв'язок"
                  : "З'єднати лінією"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
