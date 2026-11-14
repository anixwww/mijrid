import React, { useMemo, useState, useRef, useEffect } from 'react';
import { ConnectionLine, CoupleBridgeInfo } from '../types/tree';

interface TreeConnectionsProps {
  connections: ConnectionLine[];
  onLineClick?: (connectionId: string, clickCoords: { x: number; y: number }) => void;
  activeLineageIds?: Set<string>;
  hoveredPersonId?: string | null;
  selectedPersonId?: string | null;
  visibleBounds?: { minX: number; maxX: number; minY: number; maxY: number };
  isDark?: boolean;
}

interface UniqueCoupleBridge {
  bridge: CoupleBridgeInfo;
  childConns: ConnectionLine[];
}

const UNIFIED_DASH_PATTERN = '6 5';

const TreeConnectionsComponent: React.FC<TreeConnectionsProps> = ({
  connections,
  onLineClick,
  activeLineageIds,
  hoveredPersonId,
  selectedPersonId,
  visibleBounds,
  isDark = false,
}) => {
  const [hoveredConnId, setHoveredConnId] = useState<string | null>(null);
  const [hoveredBridgeKey, setHoveredBridgeKey] = useState<string | null>(null);
  const [hoverMousePos, setHoverMousePos] = useState<{ x: number; y: number } | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    return () => {
      if (hoverRafRef.current !== null) {
        cancelAnimationFrame(hoverRafRef.current);
      }
    };
  }, []);

  const scheduleHoverMousePos = (coords: { x: number; y: number } | null) => {
    if (!coords) {
      if (hoverRafRef.current !== null) {
        cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
      pendingHoverPosRef.current = null;
      setHoverMousePos(null);
      return;
    }
    pendingHoverPosRef.current = coords;
    if (hoverRafRef.current === null) {
      hoverRafRef.current = requestAnimationFrame(() => {
        hoverRafRef.current = null;
        if (pendingHoverPosRef.current) {
          setHoverMousePos(pendingHoverPosRef.current);
        }
      });
    }
  };

  // Filter connections using exact geometric bounds (with safe margin for long curved paths)
  const visibleConnections = useMemo(() => {
    if (!visibleBounds) return connections;
    const MARGIN = 450;
    return connections.filter((conn) => {
      if (conn.bounds) {
        if (
          conn.bounds.maxX < visibleBounds.minX - MARGIN ||
          conn.bounds.minX > visibleBounds.maxX + MARGIN ||
          conn.bounds.maxY < visibleBounds.minY - MARGIN ||
          conn.bounds.minY > visibleBounds.maxY + MARGIN
        ) {
          return false;
        }
        return true;
      }
      if (typeof conn.midX === 'number' && typeof conn.midY === 'number') {
        const FALLBACK_MARGIN = 1200;
        if (
          conn.midX < visibleBounds.minX - FALLBACK_MARGIN ||
          conn.midX > visibleBounds.maxX + FALLBACK_MARGIN ||
          conn.midY < visibleBounds.minY - FALLBACK_MARGIN ||
          conn.midY > visibleBounds.maxY + FALLBACK_MARGIN
        ) {
          return false;
        }
      }
      return true;
    });
  }, [connections, visibleBounds]);

  // Deduplicate couple bridges so each couple fork renders cleanly once instead of N stacked paths
  const uniqueBridges = useMemo<UniqueCoupleBridge[]>(() => {
    const map = new Map<string, UniqueCoupleBridge>();
    visibleConnections.forEach((conn) => {
      if (!conn.coupleBridge) return;
      const existing = map.get(conn.coupleBridge.key);
      if (existing) {
        existing.childConns.push(conn);
      } else {
        map.set(conn.coupleBridge.key, {
          bridge: conn.coupleBridge,
          childConns: [conn],
        });
      }
    });
    return Array.from(map.values());
  }, [visibleConnections]);

  const hoveredConn = useMemo(() => {
    if (!hoveredConnId) return null;
    return visibleConnections.find((c) => c.id === hoveredConnId) || null;
  }, [hoveredConnId, visibleConnections]);

  const hoveredBridgeItem = useMemo(() => {
    if (!hoveredBridgeKey) return null;
    return uniqueBridges.find((b) => b.bridge.key === hoveredBridgeKey) || null;
  }, [hoveredBridgeKey, uniqueBridges]);

  const hasDirectLineHover = hoveredConnId !== null || hoveredBridgeKey !== null;
  const hasLineageFocus = Boolean(activeLineageIds && activeLineageIds.size > 0);
  const canvasBackdropColor = isDark ? '#111315' : '#f8faf8';

  const getSvgCoords = (e: React.MouseEvent<SVGElement>) => {
    const svgElement = e.currentTarget.ownerSVGElement;
    if (svgElement) {
      const ctm = svgElement.getScreenCTM();
      if (ctm) {
        const pt = svgElement.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const svgP = pt.matrixTransform(ctm.inverse());
        return { x: svgP.x, y: svgP.y };
      }
    }
    return null;
  };

  // Precompute visual state for every visible connection so we can layer active lines cleanly on top
  const preparedConnections = useMemo(() => {
    return visibleConnections.map((conn) => {
      const idsInConn = conn.personIds || ([conn.fromId, conn.toId].filter(Boolean) as string[]);
      const isDirectlyHovered = hoveredConnId === conn.id;
      const isBridgeSiblingActive = Boolean(
        hoveredBridgeKey && conn.coupleBridge?.key === hoveredBridgeKey
      );
      const isHovered = isDirectlyHovered || isBridgeSiblingActive;

      let isLineageLine = false;
      let isLineageDimmed = false;
      if (hasLineageFocus && activeLineageIds) {
        const matchesCount = idsInConn.filter((id) => activeLineageIds.has(id)).length;
        if (matchesCount > 0) {
          isLineageLine = true;
        } else {
          isLineageDimmed = true;
        }
      }

      const isConnectedToHoveredPerson = Boolean(
        hoveredPersonId && idsInConn.includes(hoveredPersonId)
      );
      const isConnectedToSelectedPerson = Boolean(
        selectedPersonId && !hoveredPersonId && idsInConn.includes(selectedPersonId)
      );

      const isDimmedByLineHover =
        hasDirectLineHover &&
        !isHovered &&
        !(hoveredConn?.coupleBridge && conn.coupleBridge?.key === hoveredConn.coupleBridge.key);

      const isHighlightActive =
        isHovered || isLineageLine || isConnectedToHoveredPerson || isConnectedToSelectedPerson;
      const isFocusedInteractive = isHovered || isLineageLine || isConnectedToHoveredPerson;

      const isUnverifiedLine =
        !conn.isVerified || conn.isDashed || conn.confidenceLevel === 'hypothetical';
      const isDivorcedMarriage = conn.type === 'marriage' && conn.eventType === 'divorce';

      const baseColor = isDivorcedMarriage
        ? '#e11d48'
        : isUnverifiedLine
        ? isDark
          ? '#64748b'
          : '#94a3b8'
        : conn.isMainBranch
        ? isDark
          ? '#f59e0b'
          : '#b45309'
        : conn.color || (isDark ? '#8b9bb0' : '#475569');

      const accentColor = isDivorcedMarriage
        ? '#f43f5e'
        : conn.isMainBranch
        ? isDark
          ? '#fbbf24'
          : '#d97706'
        : isDark
        ? '#34d399'
        : '#059669';

      const strokeColor = isLineageLine
        ? isDark
          ? '#34d399'
          : '#059669'
        : isHovered || isConnectedToHoveredPerson
        ? isDivorcedMarriage
          ? '#f43f5e'
          : isUnverifiedLine
          ? isDark
            ? '#94a3b8'
            : '#475569'
          : conn.color && conn.color !== '#475569' && conn.color !== '#64748b'
          ? conn.color
          : accentColor
        : isConnectedToSelectedPerson
        ? isUnverifiedLine
          ? isDark
            ? '#94a3b8'
            : '#475569'
          : baseColor
        : baseColor;

      const haloColor = isLineageLine
        ? isDark
          ? '#10b981'
          : '#059669'
        : isDivorcedMarriage
        ? '#f43f5e'
        : isHovered || isConnectedToHoveredPerson
        ? isDark
          ? '#34d399'
          : '#10b981'
        : strokeColor;

      const customWidth =
        typeof conn.strokeWidth === 'number' && conn.strokeWidth >= 1 && conn.strokeWidth <= 12
          ? conn.strokeWidth
          : undefined;
      const baseStrokeWidth =
        customWidth !== undefined
          ? customWidth
          : conn.isMainBranch
          ? 2.8
          : conn.isVerified
          ? 2.0
          : 1.75;
      const activeStrokeWidth =
        customWidth !== undefined
          ? Math.min(15, customWidth + 1.0)
          : conn.isMainBranch
          ? 3.5
          : isConnectedToSelectedPerson && !isFocusedInteractive
          ? 2.4
          : 2.75;
      const currentStrokeWidth = isHighlightActive ? activeStrokeWidth : baseStrokeWidth;

      const opacityClass = isLineageDimmed
        ? 'opacity-15'
        : isDimmedByLineHover
        ? 'opacity-25'
        : 'opacity-100';

      return {
        conn,
        isHovered,
        isLineageLine,
        isFocusedInteractive,
        isHighlightActive,
        isUnverifiedLine,
        isDivorcedMarriage,
        strokeColor,
        haloColor,
        currentStrokeWidth,
        opacityClass,
      };
    });
  }, [
    visibleConnections,
    hoveredConnId,
    hoveredBridgeKey,
    hoveredConn,
    hasDirectLineHover,
    hasLineageFocus,
    activeLineageIds,
    hoveredPersonId,
    selectedPersonId,
    isDark,
  ]);

  // Precompute visual state for deduplicated couple bridges
  const preparedBridges = useMemo(() => {
    return uniqueBridges.map(({ bridge, childConns }) => {
      const isDirectlyHovered = hoveredBridgeKey === bridge.key;
      const isChildHovered = Boolean(
        hoveredConnId && childConns.some((c) => c.id === hoveredConnId)
      );
      const isHovered = isDirectlyHovered || isChildHovered;

      const allPersonIds = new Set<string>(bridge.parentIds);
      childConns.forEach((c) => {
        c.personIds?.forEach((id) => allPersonIds.add(id));
      });

      const isLineageBridge = Boolean(
        hasLineageFocus &&
          activeLineageIds &&
          childConns.some((c) => c.personIds?.some((id) => activeLineageIds.has(id)))
      );
      const isLineageDimmed = hasLineageFocus && !isLineageBridge;

      const isConnectedToHoveredPerson = Boolean(
        hoveredPersonId && allPersonIds.has(hoveredPersonId)
      );
      const isConnectedToSelectedPerson = Boolean(
        selectedPersonId && !hoveredPersonId && allPersonIds.has(selectedPersonId)
      );

      const isDimmedByLineHover = hasDirectLineHover && !isHovered;
      const isHighlightActive =
        isHovered || isLineageBridge || isConnectedToHoveredPerson || isConnectedToSelectedPerson;
      const isFocusedInteractive = isHovered || isLineageBridge || isConnectedToHoveredPerson;

      const activeAccent = isDark ? '#34d399' : '#059669';
      const isMainBranch = Boolean(bridge.isMainBranch || childConns.some((c) => c.isMainBranch));

      const leftStroke = isLineageBridge
        ? activeAccent
        : isHovered || isConnectedToHoveredPerson
        ? bridge.leftDashed
          ? isDark
            ? '#cbd5e1'
            : '#475569'
          : activeAccent
        : bridge.leftDashed
        ? isDark
          ? '#64748b'
          : '#94a3b8'
        : (bridge.leftColor === '#475569' || bridge.leftColor === '#64748b')
        ? (isMainBranch ? (isDark ? '#f59e0b' : '#b45309') : (isDark ? '#8b9bb0' : '#475569'))
        : bridge.leftColor;

      const rightStroke = isLineageBridge
        ? activeAccent
        : isHovered || isConnectedToHoveredPerson
        ? bridge.rightDashed
          ? isDark
            ? '#cbd5e1'
            : '#475569'
          : activeAccent
        : bridge.rightDashed
        ? isDark
          ? '#64748b'
          : '#94a3b8'
        : (bridge.rightColor === '#475569' || bridge.rightColor === '#64748b')
        ? (isMainBranch ? (isDark ? '#f59e0b' : '#b45309') : (isDark ? '#8b9bb0' : '#475569'))
        : bridge.rightColor;

      const hubStroke = isFocusedInteractive
        ? activeAccent
        : bridge.isVerified
        ? bridge.leftColor === bridge.rightColor
          ? bridge.leftColor
          : isDark
          ? '#cbd5e1'
          : '#334155'
        : isDark
        ? '#94a3b8'
        : '#64748b';

      const strokeWidth = isHighlightActive
        ? isConnectedToSelectedPerson && !isFocusedInteractive
          ? 2.4
          : 2.75
        : isMainBranch
        ? 2.8
        : 2.0;

      const opacityClass = isLineageDimmed
        ? 'opacity-15'
        : isDimmedByLineHover
        ? 'opacity-25'
        : 'opacity-100';

      const marriageConnId = `marriage:${[...bridge.parentIds].sort().join('::')}`;

      return {
        bridge,
        isHovered,
        marriageConnId,
        isHighlightActive,
        isFocusedInteractive,
        leftStroke,
        rightStroke,
        hubStroke,
        strokeWidth,
        opacityClass,
      };
    });
  }, [
    uniqueBridges,
    hoveredBridgeKey,
    hoveredConnId,
    hasLineageFocus,
    activeLineageIds,
    hoveredPersonId,
    selectedPersonId,
    hasDirectLineHover,
    isDark,
  ]);

  const baseConnections = preparedConnections.filter((item) => !item.isHighlightActive);
  const activeConnections = preparedConnections.filter((item) => item.isHighlightActive);

  const baseBridges = preparedBridges.filter((item) => !item.isHighlightActive);
  const activeBridges = preparedBridges.filter((item) => item.isHighlightActive);

  const renderBridgeItem = (item: (typeof preparedBridges)[number]) => {
    const {
      bridge,
      marriageConnId,
      isHighlightActive,
      isFocusedInteractive,
      leftStroke,
      rightStroke,
      hubStroke,
      strokeWidth,
      opacityClass,
    } = item;

    const handleBridgeMove = (e: React.MouseEvent<SVGPathElement>) => {
      const coords = getSvgCoords(e);
      if (coords) scheduleHoverMousePos(coords);
    };

    const handleBridgeClick = (e: React.MouseEvent<SVGElement>) => {
      if (!onLineClick) return;
      e.stopPropagation();
      const coords = getSvgCoords(e) || { x: bridge.junctionX, y: bridge.junctionY };
      onLineClick(marriageConnId, coords);
    };

    return (
      <g
        key={`bridge-${bridge.key}`}
        className={`pointer-events-auto transition-opacity duration-150 ${opacityClass}`}
      >
        {/* Wide transparent hit area for both spouse bridge arms */}
        <path
          d={`${bridge.leftArmPath} ${bridge.rightArmPath}`}
          fill="none"
          stroke="transparent"
          strokeWidth="20"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={onLineClick ? 'cursor-pointer pointer-events-stroke' : 'pointer-events-stroke'}
          onMouseEnter={() => setHoveredBridgeKey(bridge.key)}
          onMouseMove={handleBridgeMove}
          onMouseLeave={() => {
            setHoveredBridgeKey(null);
            scheduleHoverMousePos(null);
          }}
          onClick={handleBridgeClick}
        />

        {/* Canvas-matched knockout casing so intersecting lines separate cleanly */}
        <path
          d={`${bridge.leftArmPath} ${bridge.rightArmPath}`}
          fill="none"
          stroke={canvasBackdropColor}
          strokeWidth={strokeWidth + 3}
          strokeOpacity={isHighlightActive ? 0.92 : 0.72}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="pointer-events-none"
        />

        {/* Soft ambient halo when highlighted */}
        {isHighlightActive && (
          <>
            <path
              d={bridge.leftArmPath}
              fill="none"
              stroke={isFocusedInteractive ? (isDark ? '#10b981' : '#059669') : leftStroke}
              strokeWidth={strokeWidth + 5.5}
              opacity={isDark ? 0.2 : 0.18}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-none"
            />
            <path
              d={bridge.rightArmPath}
              fill="none"
              stroke={isFocusedInteractive ? (isDark ? '#10b981' : '#059669') : rightStroke}
              strokeWidth={strokeWidth + 5.5}
              opacity={isDark ? 0.2 : 0.18}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-none"
            />
          </>
        )}

        {/* Left Spouse Arm */}
        <path
          d={bridge.leftArmPath}
          fill="none"
          stroke={leftStroke}
          strokeWidth={strokeWidth}
          strokeDasharray={bridge.leftDashed ? UNIFIED_DASH_PATTERN : undefined}
          strokeOpacity={bridge.leftDashed && !isHighlightActive ? 0.8 : isHighlightActive ? 1 : 0.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={
            bridge.leftDashed && isFocusedInteractive
              ? 'pointer-events-none animate-connection-flow'
              : 'pointer-events-none'
          }
        />

        {/* Right Spouse Arm */}
        <path
          d={bridge.rightArmPath}
          fill="none"
          stroke={rightStroke}
          strokeWidth={strokeWidth}
          strokeDasharray={bridge.rightDashed ? UNIFIED_DASH_PATTERN : undefined}
          strokeOpacity={bridge.rightDashed && !isHighlightActive ? 0.8 : isHighlightActive ? 1 : 0.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={
            bridge.rightDashed && isFocusedInteractive
              ? 'pointer-events-none animate-connection-flow'
              : 'pointer-events-none'
          }
        />

        {/* Crisp Card-Edge Origin Docking Pins */}
        {bridge.leftOrigin && (
          <circle
            cx={bridge.leftOrigin.x}
            cy={bridge.leftOrigin.y}
            r={isHighlightActive ? 2.8 : 1.9}
            fill={leftStroke}
            stroke={canvasBackdropColor}
            strokeWidth={1.4}
            className="pointer-events-none"
          />
        )}
        {bridge.rightOrigin && (
          <circle
            cx={bridge.rightOrigin.x}
            cy={bridge.rightOrigin.y}
            r={isHighlightActive ? 2.8 : 1.9}
            fill={rightStroke}
            stroke={canvasBackdropColor}
            strokeWidth={1.4}
            className="pointer-events-none"
          />
        )}

        {/* Couple Union Junction Node */}
        {isHighlightActive ? (
          <>
            <circle
              cx={bridge.junctionX}
              cy={bridge.junctionY}
              r={4.2}
              fill={canvasBackdropColor}
              stroke={hubStroke}
              strokeWidth={2.0}
              className="pointer-events-none"
            />
            <circle
              cx={bridge.junctionX}
              cy={bridge.junctionY}
              r={1.7}
              fill={hubStroke}
              className="pointer-events-none"
            />
          </>
        ) : (
          <circle
            cx={bridge.junctionX}
            cy={bridge.junctionY}
            r={3.2}
            fill={hubStroke}
            stroke={canvasBackdropColor}
            strokeWidth={1.6}
            className="pointer-events-none"
          />
        )}
      </g>
    );
  };

  const renderConnectionItem = (item: (typeof preparedConnections)[number]) => {
    const {
      conn,
      isFocusedInteractive,
      isHighlightActive,
      isUnverifiedLine,
      isDivorcedMarriage,
      strokeColor,
      haloColor,
      currentStrokeWidth,
      opacityClass,
    } = item;

    if (!conn.path) return null;

    const handlePathClick = (e: React.MouseEvent<SVGElement>) => {
      if (!onLineClick) return;
      e.stopPropagation();
      const coords = getSvgCoords(e) || { x: conn.midX || 0, y: conn.midY || 0 };
      onLineClick(conn.id, coords);
    };

    const handleMouseMoveOnPath = (e: React.MouseEvent<SVGPathElement>) => {
      const coords = getSvgCoords(e);
      if (coords) scheduleHoverMousePos(coords);
    };

    return (
      <g
        key={conn.id}
        className={`pointer-events-auto transition-opacity duration-150 ${opacityClass}`}
      >
        {/* Wide transparent hit area for effortless clicking and hover */}
        <path
          d={conn.path}
          fill="none"
          stroke="transparent"
          strokeWidth="22"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={onLineClick ? 'cursor-pointer pointer-events-stroke' : 'pointer-events-stroke'}
          onMouseEnter={() => setHoveredConnId(conn.id)}
          onMouseMove={handleMouseMoveOnPath}
          onMouseLeave={() => {
            setHoveredConnId(null);
            scheduleHoverMousePos(null);
          }}
          onClick={handlePathClick}
        />

        {/* Canvas-matched knockout casing for clean separation at line crossings */}
        <path
          d={conn.path}
          fill="none"
          stroke={canvasBackdropColor}
          strokeWidth={currentStrokeWidth + 3}
          strokeOpacity={isHighlightActive ? 0.92 : 0.72}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="pointer-events-none"
        />

        {/* Soft ambient halo underlay when hovered, selected, or lineage-focused */}
        {isHighlightActive && (
          <path
            d={conn.path}
            fill="none"
            stroke={haloColor}
            strokeWidth={currentStrokeWidth + 5.5}
            opacity={isDark ? 0.22 : 0.18}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="pointer-events-none"
          />
        )}

        {/* Core Visible Connection Line — unified dash rhythm with smooth flow on hover/lineage */}
        <path
          d={conn.path}
          fill="none"
          stroke={strokeColor}
          strokeWidth={currentStrokeWidth}
          strokeDasharray={isUnverifiedLine ? UNIFIED_DASH_PATTERN : undefined}
          strokeOpacity={isUnverifiedLine && !isHighlightActive ? 0.8 : isHighlightActive ? 1 : 0.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={
            isUnverifiedLine && isFocusedInteractive
              ? 'pointer-events-none animate-connection-flow'
              : 'pointer-events-none'
          }
        />

        {/* Precision Split Node — shown only when active/hovered to keep resting chart serene */}
        {isHighlightActive && conn.type === 'child-branch' && conn.junctionPt && (
          <circle
            cx={conn.junctionPt.x}
            cy={conn.junctionPt.y}
            r={3.0}
            fill={canvasBackdropColor}
            stroke={strokeColor}
            strokeWidth={1.8}
            className="pointer-events-none"
          />
        )}

        {/* Crisp Terminal Docking Pin at Child Card Edge */}
        {conn.type === 'child-branch' && conn.endPt && (
          <circle
            cx={conn.endPt.x}
            cy={conn.endPt.y}
            r={isHighlightActive ? 2.8 : 1.9}
            fill={strokeColor}
            stroke={canvasBackdropColor}
            strokeWidth={1.4}
            className="pointer-events-none"
          />
        )}

        {/* Divorce Break Marker on Marriage Line */}
        {isDivorcedMarriage && typeof conn.midX === 'number' && typeof conn.midY === 'number' && (
          <g transform={`translate(${conn.midX}, ${conn.midY})`} className="pointer-events-none">
            <circle
              cx="0"
              cy="0"
              r={isHighlightActive ? 10 : 8.5}
              fill={isDark ? '#271219' : '#fff1f2'}
              stroke={canvasBackdropColor}
              strokeWidth={2.5}
            />
            <circle
              cx="0"
              cy="0"
              r={isHighlightActive ? 9.5 : 8}
              fill={isDark ? '#271219' : '#fff1f2'}
              stroke="#e11d48"
              strokeWidth={isHighlightActive ? 1.8 : 1.4}
            />
            <line x1="-3" y1="3" x2="-0.2" y2="-3" stroke="#e11d48" strokeWidth="1.5" strokeLinecap="round" />
            <line x1="0.4" y1="3" x2="3.2" y2="-3" stroke="#e11d48" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        )}
      </g>
    );
  };

  // Compute tooltip display content & Cyrillic-aware width dynamically
  const tooltipInfo = useMemo(() => {
    if (!hoverMousePos) return null;

    let label = '';
    let dotColor = '#10b981';

    if (hoveredConn) {
      if (hoveredConn.type === 'marriage' && hoveredConn.eventType === 'divorce') {
        label = 'Розлучення';
        dotColor = '#f43f5e';
      } else if (hoveredConn.label) {
        label = hoveredConn.label;
        dotColor = hoveredConn.isVerified && !hoveredConn.isDashed ? '#10b981' : '#f59e0b';
      } else if (hoveredConn.isVerified && !hoveredConn.isDashed) {
        label = 'Перевірений звʼязок';
        dotColor = '#10b981';
      } else {
        label = 'Гіпотетичний звʼязок';
        dotColor = '#f59e0b';
      }

      if (hoveredConn.eventDate) {
        label = `${label} · ${hoveredConn.eventDate}`;
      }
    } else if (hoveredBridgeItem) {
      label = hoveredBridgeItem.bridge.isVerified
        ? 'Спільне походження (пара)'
        : 'Гіпотетичне походження';
      dotColor = hoveredBridgeItem.bridge.isVerified ? '#10b981' : '#f59e0b';
    } else {
      return null;
    }

    const canClick = Boolean(onLineClick);
    const subText = canClick ? 'змінити' : '';
    const estimatedWidth = Math.min(
      360,
      Math.max(156, Math.round(label.length * 6.3 + (canClick ? 78 : 36)))
    );

    return {
      label,
      subText,
      dotColor,
      width: estimatedWidth,
    };
  }, [hoveredConn, hoveredBridgeItem, hoverMousePos, onLineClick]);

  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none overflow-visible select-none"
      style={{ pointerEvents: 'none' }}
    >
      <defs>
        <filter id="conn-tooltip-shadow" x="-20%" y="-30%" width="140%" height="180%">
          <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#000000" floodOpacity={isDark ? '0.45' : '0.18'} />
        </filter>
      </defs>

      {/* 1. Base Layer: Non-active connection paths & couple bridges */}
      <g>{baseConnections.map(renderConnectionItem)}</g>
      <g>{baseBridges.map(renderBridgeItem)}</g>

      {/* 2. Top Layer: Active / Hovered / Selected / Lineage paths & couple bridges */}
      <g>{activeConnections.map(renderConnectionItem)}</g>
      <g>{activeBridges.map(renderBridgeItem)}</g>

      {/* 3. Interactive Cartographic Tooltip Overlay */}
      {tooltipInfo && hoverMousePos && (
        <g
          transform={`translate(${hoverMousePos.x}, ${hoverMousePos.y - 22})`}
          className="pointer-events-none z-50 animate-in fade-in zoom-in-95 duration-100"
          filter="url(#conn-tooltip-shadow)"
        >
          <rect
            x={-tooltipInfo.width / 2}
            y="-14"
            width={tooltipInfo.width}
            height="26"
            rx="7"
            fill={isDark ? '#18181b' : '#0f172a'}
            stroke={isDark ? '#3f3f46' : '#334155'}
            strokeWidth="1"
          />

          <rect
            x={-tooltipInfo.width / 2 + 10}
            y="-7"
            width="3"
            height="12"
            rx="1.5"
            fill={tooltipInfo.dotColor}
          />

          <text
            x={-tooltipInfo.width / 2 + 20}
            y="2.5"
            fontSize="10.5"
            fill="#f8fafc"
            fontWeight="600"
            letterSpacing="0.01em"
            className="font-sans select-none"
          >
            {tooltipInfo.label}
          </text>

          {tooltipInfo.subText && (
            <>
              <line
                x1={tooltipInfo.width / 2 - 54}
                y1="-7"
                x2={tooltipInfo.width / 2 - 54}
                y2="5"
                stroke="#3f3f46"
                strokeWidth="1"
              />
              <text
                x={tooltipInfo.width / 2 - 10}
                y="2.5"
                fontSize="9.5"
                fill="#94a3b8"
                fontWeight="500"
                textAnchor="end"
                className="font-sans select-none"
              >
                {tooltipInfo.subText}
              </text>
            </>
          )}
        </g>
      )}
    </svg>
  );
};

export const TreeConnections = React.memo(TreeConnectionsComponent);
