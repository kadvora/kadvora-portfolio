import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Scan,
  ShieldCheck,
  UserRound,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ActiveLocale } from '@/lib/schemas/content';
import type { WorkflowScenario, WorkflowTourStep } from '@/lib/workflow/schema';
import {
  clampPan,
  computeFitCamera,
  computeStepFocusCamera,
  resizeCamera,
  zoomCameraAtPoint,
  type EdgeLabelPlacement,
  type LayoutEdge,
  type ScenarioLayout,
  type Size,
  type WorkflowCamera,
  type WorkflowSelection,
} from '@/lib/workflow/engine';
import { WORKFLOW_ICON_MAP } from './icons';
import type { WorkflowUiCopy } from './types';

interface Props {
  locale: ActiveLocale;
  copy: WorkflowUiCopy;
  scenario: WorkflowScenario;
  layout: ScenarioLayout;
  tour: WorkflowTourStep[];
  step: WorkflowTourStep;
  stepIndex: number;
  selection: WorkflowSelection;
  playing: boolean;
  reducedMotion: boolean;
  expanded: boolean;
  inspectorOpen: boolean;
  showInspectorToggle: boolean;
  cameraCommand: { seq: number; kind: 'fit' | 'zoom-in' | 'zoom-out' } | null;
  viewportRef?: React.RefObject<HTMLDivElement | null>;
  onSelect: (selection: WorkflowSelection) => void;
  onToggleExpanded: () => void;
  onToggleInspector: () => void;
}

const CAMERA_MARGIN = 20;

interface EdgeVisualPalette {
  stroke: string;
  text: string;
  glow: string;
}

function edgePalette(edge: LayoutEdge, activeOrder: number): EdgeVisualPalette {
  if (edge.kind === 'human-gate') {
    return activeOrder > 0
      ? { stroke: 'var(--wf-human-alt)', text: 'var(--wf-human-alt-text)', glow: 'var(--wf-human-alt-glow)' }
      : { stroke: 'var(--wf-human)', text: 'var(--wf-human-text)', glow: 'var(--wf-human-glow)' };
  }
  if (edge.kind === 'isolation-boundary') {
    return activeOrder > 0
      ? { stroke: 'var(--wf-boundary-alt)', text: 'var(--wf-boundary-alt-text)', glow: 'var(--wf-boundary-alt-glow)' }
      : { stroke: 'var(--wf-boundary)', text: 'var(--wf-boundary-text)', glow: 'var(--wf-boundary-glow)' };
  }
  return { stroke: 'var(--wf-auto)', text: 'var(--wf-auto-text)', glow: 'var(--wf-auto-glow)' };
}

function labelTransform(placement: EdgeLabelPlacement): string {
  switch (placement) {
    case 'above':
      return 'translate(-50%, calc(-100% - 7px))';
    case 'below':
      return 'translate(-50%, 7px)';
    case 'right':
      return 'translate(10px, -50%)';
    case 'left':
      return 'translate(calc(-100% - 10px), -50%)';
  }
}

export function WorkflowCanvas({
  locale,
  copy,
  scenario,
  layout,
  tour,
  step,
  stepIndex,
  selection,
  playing,
  reducedMotion,
  expanded,
  inspectorOpen,
  showInspectorToggle,
  cameraCommand,
  viewportRef: externalViewportRef,
  onSelect,
  onToggleExpanded,
  onToggleInspector,
}: Props) {
  const glowFilterId = useId();
  const internalViewportRef = useRef<HTMLDivElement>(null);
  const viewportRef = externalViewportRef ?? internalViewportRef;
  const prevSizeRef = useRef<Size | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const [viewport, setViewport] = useState<Size>({ width: 960, height: 600 });
  const [camera, setCamera] = useState<WorkflowCamera>(() =>
    computeFitCamera({ width: 960, height: 600 }, layout, CAMERA_MARGIN),
  );
  const [dragging, setDragging] = useState(false);

  // ResizeObserver tracks container changes (window resize, inspector collapse, fullscreen)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = (width: number, height: number) => {
      if (width < 40 || height < 40) return;
      const nextSize = { width, height };
      setViewport(nextSize);
      setCamera((prev) => {
        const previous = prevSizeRef.current;
        prevSizeRef.current = nextSize;
        if (!previous) return computeFitCamera(nextSize, layout, CAMERA_MARGIN);
        return resizeCamera(prev, previous, nextSize, layout, CAMERA_MARGIN);
      });
    };
    const rect = el.getBoundingClientRect();
    updateSize(rect.width, rect.height);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) updateSize(box.width, box.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [layout, viewportRef]);

  // Refit cleanly when scenario layout dimensions change
  useEffect(() => {
    setCamera(computeFitCamera(viewport, layout, CAMERA_MARGIN));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.scenarioId, layout.height]);

  // Gently pan to keep active step nodes in view if user zoomed in
  useEffect(() => {
    setCamera((prev) => {
      if (prev.autoFit) return prev;
      return computeStepFocusCamera(prev, viewport, layout, step, CAMERA_MARGIN);
    });
  }, [step, layout, viewport]);

  // Respond to keyboard camera commands (+, -, 0)
  useEffect(() => {
    if (!cameraCommand) return;
    const center = { x: viewport.width / 2, y: viewport.height / 2 };
    if (cameraCommand.kind === 'fit') {
      setCamera(computeFitCamera(viewport, layout, CAMERA_MARGIN));
    } else if (cameraCommand.kind === 'zoom-in') {
      setCamera((prev) => zoomCameraAtPoint(prev, center, prev.scale * 1.2, viewport, layout, CAMERA_MARGIN));
    } else if (cameraCommand.kind === 'zoom-out') {
      setCamera((prev) => zoomCameraAtPoint(prev, center, prev.scale / 1.2, viewport, layout, CAMERA_MARGIN));
    }
  }, [cameraCommand, viewport, layout]);

  const activeNodeSet = useMemo(() => new Set(step.activeNodeIds), [step.activeNodeIds]);
  const activeEdgeSet = useMemo(() => new Set(step.activeEdgeIds), [step.activeEdgeIds]);
  const highlightEdgeSet = useMemo(() => new Set(scenario.highlightEdgeIds), [scenario.highlightEdgeIds]);

  // Assign distinct companion hues when 2+ active edges of the same kind converge in one step
  const activeSameKindOrder = useMemo(() => {
    const counts = new Map<string, number>();
    const order = new Map<string, number>();
    for (const edgeId of step.activeEdgeIds) {
      const e = layout.edges.find((item) => item.id === edgeId);
      if (!e) continue;
      const idx = counts.get(e.kind) ?? 0;
      order.set(edgeId, idx);
      counts.set(e.kind, idx + 1);
    }
    return order;
  }, [step.activeEdgeIds, layout.edges]);

  // Cumulative journey trail from previous steps in this scenario
  const { visitedNodeSet, visitedEdgeSet } = useMemo(() => {
    const nodes = new Set<string>();
    const edges = new Set<string>();
    for (let i = 0; i < stepIndex; i++) {
      const prevStep = tour[i];
      if (!prevStep) continue;
      for (const n of prevStep.activeNodeIds) nodes.add(n);
      for (const e of prevStep.activeEdgeIds) edges.add(e);
    }
    return { visitedNodeSet: nodes, visitedEdgeSet: edges };
  }, [tour, stepIndex]);

  const relatedToSelection = useMemo(() => {
    const nodes = new Set<string>();
    const edges = new Set<string>();
    if (!selection) return { nodes, edges };
    if (selection.kind === 'node') {
      nodes.add(selection.id);
      for (const edge of layout.edges) {
        if (edge.from === selection.id || edge.to === selection.id) {
          edges.add(edge.id);
          nodes.add(edge.from);
          nodes.add(edge.to);
        }
      }
    } else {
      edges.add(selection.id);
      const edge = layout.edges.find((e) => e.id === selection.id);
      if (edge) {
        nodes.add(edge.from);
        nodes.add(edge.to);
      }
    }
    return { nodes, edges };
  }, [selection, layout.edges]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: camera.x,
      originY: camera.y,
      moved: false,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) >= 5) {
      drag.moved = true;
      setDragging(true);
    }
    if (!drag.moved) return;
    setCamera((prev) =>
      clampPan(
        { ...prev, x: drag.originX + dx, y: drag.originY + dy, autoFit: false },
        viewport,
        layout,
        CAMERA_MARGIN,
      ),
    );
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
    dragRef.current = null;
    setDragging(false);
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!expanded || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    setCamera((prev) => zoomCameraAtPoint(prev, point, prev.scale * factor, viewport, layout, CAMERA_MARGIN));
  };

  const zoomPercent = Math.round(camera.scale * 100);
  const stepBadgeLabel = copy.stepOf
    .replace('{current}', String(stepIndex + 1))
    .replace('{total}', String(tour.length));

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg)]">
      {/* Canvas toolbar + legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 sm:px-4">
        <div
          aria-label={copy.legendLabel}
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--fg-muted)]"
        >
          <span className="inline-flex items-center gap-1.5">
            <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true" style={{ color: 'var(--wf-auto)' }}>
              <line x1="1" y1="5" x2="18" y2="5" stroke="currentColor" strokeWidth="2.2" />
              <polygon points="18,2 23,5 18,8" fill="currentColor" />
            </svg>
            <span className="font-medium" style={{ color: 'var(--wf-auto-text)' }}>{copy.edgeKinds.automated}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true" style={{ color: 'var(--wf-human)' }}>
              <line x1="1" y1="5" x2="18" y2="5" stroke="currentColor" strokeWidth="2.2" strokeDasharray="4 3" />
              <polygon points="18,2 23,5 18,8" fill="currentColor" />
            </svg>
            <UserRound size={12} aria-hidden={true} style={{ color: 'var(--wf-human-text)' }} />
            <span className="font-medium" style={{ color: 'var(--wf-human-text)' }}>{copy.edgeKinds['human-gate']}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true" style={{ color: 'var(--wf-boundary)' }}>
              <line x1="1" y1="5" x2="18" y2="5" stroke="currentColor" strokeWidth="2.2" strokeDasharray="6 2 2 2" />
              <polygon points="18,2 23,5 18,8" fill="currentColor" />
            </svg>
            <ShieldCheck size={12} aria-hidden={true} style={{ color: 'var(--wf-boundary-text)' }} />
            <span className="font-medium" style={{ color: 'var(--wf-boundary-text)' }}>{copy.edgeKinds['isolation-boundary']}</span>
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              setCamera((prev) =>
                zoomCameraAtPoint(
                  prev,
                  { x: viewport.width / 2, y: viewport.height / 2 },
                  prev.scale / 1.2,
                  viewport,
                  layout,
                  CAMERA_MARGIN,
                ),
              )
            }
            aria-label={copy.zoomOut}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
          >
            <ZoomOut size={15} aria-hidden={true} />
          </button>
          <button
            type="button"
            onClick={() => {
              const targetScale =
                Math.abs(camera.scale - 1) < 0.04 ? camera.fitScale : Math.max(1, camera.fitScale);
              setCamera((prev) =>
                zoomCameraAtPoint(
                  prev,
                  { x: viewport.width / 2, y: viewport.height / 2 },
                  targetScale,
                  viewport,
                  layout,
                  CAMERA_MARGIN,
                ),
              );
            }}
            aria-label={copy.resetZoom}
            className="inline-flex h-9 min-w-[3.4rem] items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 font-mono text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            onClick={() =>
              setCamera((prev) =>
                zoomCameraAtPoint(
                  prev,
                  { x: viewport.width / 2, y: viewport.height / 2 },
                  prev.scale * 1.2,
                  viewport,
                  layout,
                  CAMERA_MARGIN,
                ),
              )
            }
            aria-label={copy.zoomIn}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
          >
            <ZoomIn size={15} aria-hidden={true} />
          </button>
          <button
            type="button"
            onClick={() => setCamera(computeFitCamera(viewport, layout, CAMERA_MARGIN))}
            aria-label={copy.fitView}
            title={copy.fitView}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
          >
            <Scan size={15} aria-hidden={true} />
          </button>
          <button
            type="button"
            data-workflow-expand-toggle
            onClick={onToggleExpanded}
            aria-label={expanded ? copy.collapseMap : copy.expandMap}
            title={expanded ? copy.collapseMap : copy.expandMap}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
          >
            {expanded ? (
              <Minimize2 size={15} aria-hidden={true} />
            ) : (
              <Maximize2 size={15} aria-hidden={true} />
            )}
          </button>
          {showInspectorToggle && (
            <button
              type="button"
              onClick={onToggleInspector}
              aria-label={inspectorOpen ? copy.hideInspector : copy.showInspector}
              title={inspectorOpen ? copy.hideInspector : copy.showInspector}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
            >
              {inspectorOpen ? (
                <PanelRightClose size={15} aria-hidden={true} />
              ) : (
                <PanelRightOpen size={15} aria-hidden={true} />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Live step ticker strip (never overlaps canvas nodes at any zoom level) */}
      <div
        aria-hidden="true"
        className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 sm:px-4"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {playing && !reducedMotion && (
              <span className="workflow-beacon-ring absolute inset-0 rounded-full bg-[var(--accent)]" />
            )}
            <span
              className="relative inline-flex h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: playing ? 'var(--accent)' : 'var(--accent-text)' }}
            />
          </span>
          <span className="shrink-0 font-mono text-[11px] font-bold text-[var(--accent-text)]">
            {stepBadgeLabel}
          </span>
          <span className="truncate text-xs font-semibold text-[var(--fg)]">
            {step.title[locale]}
          </span>
        </div>
        {playing && (
          <span className="shrink-0 rounded-full border border-[var(--accent-border)] bg-[var(--accent-tint)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent-text)]">
            {copy.playingStatus}
          </span>
        )}
      </div>

      {/* Interactive camera stage */}
      <div
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={handleWheel}
        className={[
          'relative min-h-[500px] flex-1 overflow-hidden select-none',
          dragging ? 'cursor-grabbing' : 'cursor-grab',
        ].join(' ')}
        style={{ touchAction: expanded ? 'none' : 'pan-y pinch-zoom' }}
      >

        <div
          className="workflow-stage-plane absolute left-0 top-0 origin-top-left will-change-transform"
          style={{
            width: `${layout.width}px`,
            height: `${layout.height}px`,
            transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.scale})`,
            transition:
              dragging || reducedMotion ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {/* Zone bands */}
          {layout.zones.map((zone) => {
            const ZoneIcon = WORKFLOW_ICON_MAP[zone.icon];
            const zoneNodesActive = layout.nodes.some(
              (n) => n.zoneId === zone.id && activeNodeSet.has(n.id),
            );
            const zoneNodesVisited =
              !zoneNodesActive &&
              layout.nodes.some((n) => n.zoneId === zone.id && visitedNodeSet.has(n.id));
            return (
              <div key={zone.id}>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute rounded-2xl border transition-all duration-300"
                  style={{
                    left: `${zone.x - 6}px`,
                    top: `${zone.y - 8}px`,
                    width: `${layout.width - zone.x - 10}px`,
                    height: `${zone.height + 16}px`,
                    borderColor: zoneNodesActive
                      ? 'var(--accent-border)'
                      : zoneNodesVisited
                        ? 'var(--border-strong)'
                        : 'var(--border)',
                    backgroundColor: zoneNodesActive
                      ? 'color-mix(in srgb, var(--surface) 76%, var(--accent-tint))'
                      : zoneNodesVisited
                        ? 'color-mix(in srgb, var(--surface) 64%, transparent)'
                        : 'color-mix(in srgb, var(--surface) 42%, transparent)',
                  }}
                />
                <div
                  className="pointer-events-none absolute flex flex-col justify-center px-2.5"
                  style={{
                    left: `${zone.x}px`,
                    top: `${zone.y}px`,
                    width: `${zone.width}px`,
                    height: `${zone.height}px`,
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="font-mono text-[11px] font-bold"
                      style={{ color: zoneNodesActive ? 'var(--accent-text)' : 'var(--fg-muted)' }}
                    >
                      {String(zone.order).padStart(2, '0')}
                    </span>
                    <ZoneIcon
                      size={14}
                      aria-hidden={true}
                      className={zoneNodesActive ? 'shrink-0 text-[var(--accent-text)]' : 'shrink-0 text-[var(--fg-muted)]'}
                    />
                  </div>
                  <span
                    className={[
                      'mt-1 font-display text-xs leading-tight',
                      zoneNodesActive ? 'font-bold text-[var(--fg)]' : 'font-semibold text-[var(--fg)]',
                    ].join(' ')}
                  >
                    {zone.label[locale]}
                  </span>
                  <span className="mt-0.5 text-[10px] leading-snug text-[var(--fg-muted)]">
                    {zone.meta[locale]}
                  </span>
                </div>
              </div>
            );
          })}

          {/* SVG edges layer with cumulative trail, draw-in sweep & traveling signal packets */}
          <svg
            width={layout.width}
            height={layout.height}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="pointer-events-none absolute inset-0 overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <filter id={glowFilterId} x="-25%" y="-25%" width="150%" height="150%">
                <feGaussianBlur stdDeviation="1.4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {layout.edges.map((edge) => {
              const isSelected = selection?.kind === 'edge' && selection.id === edge.id;
              const isRelSelected = relatedToSelection.edges.has(edge.id);
              const isStepActive = activeEdgeSet.has(edge.id);
              const isVisited = !isStepActive && visitedEdgeSet.has(edge.id);
              const isScenarioHighlight = highlightEdgeSet.has(edge.id);
              const isEmphasized = selection
                ? isSelected || isRelSelected
                : isStepActive;
              const isAlternativePair =
                (edge.id === 'image' || edge.id === 'site') &&
                activeEdgeSet.has('image') &&
                activeEdgeSet.has('site') &&
                !selection;

              const palette = edgePalette(edge, activeSameKindOrder.get(edge.id) ?? 0);
              const strokeColor = isSelected || isEmphasized
                ? palette.stroke
                : isVisited
                  ? palette.stroke
                  : isScenarioHighlight
                    ? 'var(--fg-muted)'
                    : 'var(--border-strong)';

              const opacity = selection
                ? isSelected
                  ? 1
                  : isRelSelected
                    ? 0.94
                    : 0.34
                : isStepActive
                  ? 1
                  : isVisited
                    ? 0.82
                    : isScenarioHighlight
                      ? 0.56
                      : 0.42;

              const strokeWidth = isSelected ? 3.5 : isEmphasized ? 2.9 : isVisited ? 2.1 : 1.5;
              const dashArray =
                edge.kind === 'human-gate'
                  ? '8 5'
                  : edge.kind === 'isolation-boundary'
                    ? '10 4 2.5 4'
                    : undefined;

              const showFlowMotion =
                !reducedMotion &&
                ((!selection && isStepActive) || isSelected);

              const packetDuration = playing
                ? edge.kind === 'human-gate'
                  ? '1.9s'
                  : '1.35s'
                : edge.kind === 'human-gate'
                  ? '2.9s'
                  : '2.2s';

              const packetBegin =
                isAlternativePair && edge.id === 'site'
                  ? '1.1s'
                  : (activeSameKindOrder.get(edge.id) ?? 0) > 0
                    ? '0.6s'
                    : '0s';

              return (
                <g key={edge.id} style={{ opacity, transition: reducedMotion ? 'none' : 'opacity 240ms ease' }}>
                  {/* Soft luminous semantic glow under active or selected routes */}
                  {isEmphasized && (
                    <path
                      d={edge.path}
                      fill="none"
                      stroke={palette.glow}
                      strokeWidth={isSelected ? 8.5 : 7}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Double-line outer conduit for isolation boundaries */}
                  {edge.kind === 'isolation-boundary' && (
                    <path
                      d={edge.path}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeWidth + 4}
                      strokeOpacity={isEmphasized ? 0.14 : 0.08}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Base route path */}
                  <path
                    d={edge.path}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={strokeWidth}
                    strokeDasharray={dashArray}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Luminous draw-in sweep whenever this edge activates on a new step */}
                  {isStepActive && !reducedMotion && !selection && (
                    <path
                      key={`draw-${step.id}-${edge.id}`}
                      d={edge.path}
                      pathLength={100}
                      fill="none"
                      stroke={palette.stroke}
                      strokeOpacity={0.85}
                      strokeWidth={strokeWidth + 0.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="workflow-edge-draw"
                    />
                  )}

                  {/* Animated directional flow dashes along active paths */}
                  {showFlowMotion && (
                    <path
                      d={edge.path}
                      fill="none"
                      stroke="var(--workflow-packet-core)"
                      strokeOpacity={edge.kind === 'human-gate' ? 0.68 : 0.78}
                      strokeWidth={2}
                      strokeDasharray={edge.kind === 'human-gate' ? '6 16' : '10 14'}
                      strokeLinecap="round"
                      className={playing ? 'workflow-edge-pulse-playing' : 'workflow-edge-pulse'}
                    />
                  )}

                  {/* Traveling luminous comet packet (hidden until packetBegin so no orphan dot sits at 0,0) */}
                  {showFlowMotion && (
                    <g
                      filter={`url(#${glowFilterId})`}
                      visibility={packetBegin === '0s' ? 'visible' : 'hidden'}
                    >
                      {packetBegin !== '0s' && (
                        <set attributeName="visibility" to="visible" begin={packetBegin} />
                      )}
                      <circle r="7.5" fill={palette.stroke} fillOpacity="0.24">
                        <animateMotion
                          dur={packetDuration}
                          begin={packetBegin}
                          repeatCount="indefinite"
                          path={edge.path}
                          {...(edge.kind === 'human-gate'
                            ? { keyPoints: '0;0.5;0.5;1', keyTimes: '0;0.38;0.66;1', calcMode: 'linear' }
                            : {})}
                        />
                      </circle>
                      <circle
                        r="4.2"
                        fill="var(--workflow-packet-core)"
                        stroke={palette.stroke}
                        strokeWidth="2"
                      >
                        <animateMotion
                          dur={packetDuration}
                          begin={packetBegin}
                          repeatCount="indefinite"
                          path={edge.path}
                          {...(edge.kind === 'human-gate'
                            ? { keyPoints: '0;0.5;0.5;1', keyTimes: '0;0.38;0.66;1', calcMode: 'linear' }
                            : {})}
                        />
                      </circle>
                    </g>
                  )}

                  {/* Crisp directional arrowhead at arrowTip */}
                  <g transform={`translate(${edge.arrowTip.x}, ${edge.arrowTip.y}) rotate(${edge.arrowAngle})`}>
                    <polygon
                      points={isEmphasized ? '-11,-5.5 1.5,0 -11,5.5' : '-9,-4.5 1,0 -9,4.5'}
                      fill={strokeColor}
                    />
                  </g>

                  {/* Generous transparent click target for pointer selection */}
                  <path
                    d={edge.path}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={24}
                    className="pointer-events-auto cursor-pointer"
                    onClick={() => {
                      if (suppressClickRef.current) return;
                      onSelect({ kind: 'edge', id: edge.id });
                    }}
                  />
                </g>
              );
            })}
          </svg>

          {/* Accessible HTML edge label buttons offset cleanly BESIDE the path */}
          {layout.edges.map((edge) => {
            const fromNode = layout.nodes.find((n) => n.id === edge.from);
            const toNode = layout.nodes.find((n) => n.id === edge.to);
            const isSelected = selection?.kind === 'edge' && selection.id === edge.id;
            const isRelSelected = relatedToSelection.edges.has(edge.id);
            const isStepActive = activeEdgeSet.has(edge.id);
            const isVisited = !isStepActive && visitedEdgeSet.has(edge.id);
            const isEmphasized = selection ? isSelected || isRelSelected : isStepActive;
            const palette = edgePalette(edge, activeSameKindOrder.get(edge.id) ?? 0);

            return (
              <button
                key={edge.id}
                type="button"
                data-workflow-edge={edge.id}
                aria-pressed={isSelected}
                aria-label={`${edge.label[locale]} · ${edge.title[locale]} (${fromNode?.title[locale] ?? edge.from} → ${toNode?.title[locale] ?? edge.to}, ${copy.edgeKinds[edge.kind]})`}
                onClick={(event) => {
                  event.stopPropagation();
                  if (suppressClickRef.current) return;
                  onSelect({ kind: 'edge', id: edge.id });
                }}
                style={{
                  left: `${edge.labelPoint.x}px`,
                  top: `${edge.labelPoint.y}px`,
                  transform: labelTransform(edge.labelPlacement),
                  borderColor: isSelected || isEmphasized || isVisited ? palette.stroke : undefined,
                  backgroundColor: isSelected ? palette.stroke : undefined,
                  color: isSelected
                    ? 'var(--accent-fg)'
                    : isEmphasized
                      ? palette.text
                      : isVisited
                        ? 'var(--fg)'
                        : undefined,
                  boxShadow: isEmphasized ? `0 2px 8px -2px ${palette.glow}` : undefined,
                }}
                className={[
                  'absolute z-10 inline-flex min-h-5 items-center gap-0.5 rounded-full border px-1.5 py-0.5 font-mono text-[10px] leading-none whitespace-nowrap transition-colors duration-200',
                  isSelected
                    ? 'font-bold shadow-md'
                    : isEmphasized
                      ? 'bg-[var(--surface)] font-semibold'
                      : 'border-[var(--border-strong)] bg-[var(--elevated)] font-medium text-[var(--fg-muted)] hover:border-[var(--accent)] hover:bg-[var(--surface)] hover:text-[var(--fg)]',
                ].join(' ')}
              >
                {edge.kind === 'human-gate' && (
                  <UserRound size={10.5} aria-hidden={true} className="shrink-0" />
                )}
                {edge.kind === 'isolation-boundary' && (
                  <ShieldCheck size={10.5} aria-hidden={true} className="shrink-0" />
                )}
                <ArrowRight
                  size={10.5}
                  aria-hidden={true}
                  className="shrink-0"
                  style={{ transform: `rotate(${edge.labelAngle}deg)` }}
                />
                <span>{edge.label[locale]}</span>
              </button>
            );
          })}

          {/* HTML node cards with visited state + active ember beacon */}
          {layout.nodes.map((node) => {
            const NodeIcon = WORKFLOW_ICON_MAP[node.icon];
            const isSelected = selection?.kind === 'node' && selection.id === node.id;
            const isRelSelected = relatedToSelection.nodes.has(node.id);
            const isStepActive = activeNodeSet.has(node.id);
            const isVisited = !isStepActive && visitedNodeSet.has(node.id);
            const isFocusNode = !selection && step.focusNodeId === node.id;
            const dimmed = selection ? !isRelSelected : !isStepActive && !isVisited;

            return (
              <button
                key={node.id}
                type="button"
                data-workflow-node={node.id}
                aria-pressed={isSelected}
                onClick={(event) => {
                  event.stopPropagation();
                  if (suppressClickRef.current) return;
                  onSelect({ kind: 'node', id: node.id });
                }}
                style={{
                  left: `${node.x}px`,
                  top: `${node.y}px`,
                  width: `${node.width}px`,
                  height: `${node.height}px`,
                  boxShadow:
                    isSelected || isFocusNode
                      ? '0 0 0 1px var(--accent), 0 8px 22px -8px var(--workflow-glow)'
                      : undefined,
                }}
                className={[
                  'absolute z-20 flex flex-col justify-between rounded-xl border p-3 text-left transition-colors duration-200',
                  isSelected
                    ? 'border-[var(--accent)] bg-[var(--surface)] ring-2 ring-[var(--accent)]'
                    : isFocusNode
                      ? 'border-[var(--accent)] bg-[var(--surface)] ring-1 ring-[var(--accent)]'
                      : isStepActive
                        ? 'border-[var(--accent)] bg-[var(--surface)]'
                        : isVisited
                          ? 'border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)]'
                          : dimmed
                            ? 'border-[var(--border-strong)] bg-[var(--elevated)] hover:border-[var(--accent)] hover:bg-[var(--surface)]'
                            : 'border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)]',
                ].join(' ')}
              >
                {/* Pulsing ember beacon on active focus node */}
                {isFocusNode && !reducedMotion && (
                  <span aria-hidden="true" className="pointer-events-none absolute -right-1 -top-1 flex h-3 w-3">
                    <span className="workflow-beacon-ring absolute inset-0 rounded-full bg-[var(--accent)]" />
                    <span className="relative inline-flex h-3 w-3 rounded-full bg-[var(--accent)]" />
                  </span>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span
                    className={[
                      'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors',
                      isSelected || isFocusNode || isStepActive
                        ? 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent-text)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]',
                    ].join(' ')}
                  >
                    <NodeIcon size={15} aria-hidden={true} />
                  </span>
                  <div className="flex items-center gap-1.5">
                    {isVisited && !selection && (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full"
                        style={{
                          backgroundColor: 'color-mix(in srgb, var(--workflow-visited) 18%, transparent)',
                          color: 'var(--workflow-visited)',
                        }}
                      >
                        <Check size={10} />
                      </span>
                    )}
                    <span className="truncate rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent-text)]">
                      {node.badge[locale]}
                    </span>
                  </div>
                </div>
                <div className="min-w-0">
                  <span className="block truncate font-display text-[13.5px] font-bold leading-tight text-[var(--fg)]">
                    {node.title[locale]}
                  </span>
                  <span className="mt-0.5 block truncate text-[11.5px] leading-tight text-[var(--fg-muted)]">
                    {node.subtitle[locale]}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Subtle pan hint in bottom-left */}
        <span className="pointer-events-none absolute bottom-2.5 left-3 rounded-md border border-[var(--border)] bg-[var(--surface)]/90 px-2 py-0.5 font-mono text-[11px] text-[var(--fg-muted)]">
          {copy.panHint}
        </span>
      </div>
    </div>
  );
}
