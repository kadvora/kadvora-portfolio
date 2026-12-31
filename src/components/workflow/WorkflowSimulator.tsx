import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ListOrdered,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import type { ActiveLocale } from '@/lib/schemas/content';
import { getTour, getWorkflowData } from '@/lib/workflow/schema';
import {
  computeScenarioLayout,
  createInitialWorkflowState,
  restoreWorkflowState,
  serializeWorkflowState,
  workflowReducer,
  type WorkflowSelection,
  type WorkflowView,
} from '@/lib/workflow/engine';
import { ScenarioSelector } from './ScenarioSelector';
import { WorkflowCanvas } from './WorkflowCanvas';
import { WorkflowInspector } from './WorkflowInspector';
import { WorkflowWalkthrough } from './WorkflowWalkthrough';
import type { WorkflowUiCopy } from './types';

interface Props {
  locale: ActiveLocale;
  copy: WorkflowUiCopy;
  initialScenarioId?: string | null;
  initialStepId?: string | null;
}

const data = getWorkflowData();
const STORAGE_KEY = 'kadvora-workflow-state';
const SPEED_OPTIONS = [
  { id: 'slow', label: '0.5×', ms: 8000 },
  { id: 'normal', label: '1×', ms: 4500 },
  { id: 'fast', label: '1.5×', ms: 2800 },
] as const;
type SpeedId = (typeof SPEED_OPTIONS)[number]['id'];
const NARROW_THRESHOLD_PX = 980;
const COMPACT_SELECTOR_PX = 760;

function initialDeterministicState(
  initialScenarioId?: string | null,
  initialStepId?: string | null,
) {
  return createInitialWorkflowState({ initialScenarioId, initialStepId });
}

export function WorkflowSimulator({ locale, copy, initialScenarioId, initialStepId }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasViewportRef = useRef<HTMLDivElement>(null);
  const expandedDialogRef = useRef<HTMLDialogElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const wasExpandedRef = useRef(false);
  const userPickedViewRef = useRef(false);
  const hydratedRef = useRef(false);
  const restoredFromStorageRef = useRef(false);
  const lastNarrowBucketRef = useRef<boolean | null>(null);

  const [state, dispatch] = useReducer(workflowReducer, undefined, () =>
    initialDeterministicState(initialScenarioId, initialStepId),
  );
  const [containerWidth, setContainerWidth] = useState(1280);
  const [expanded, setExpanded] = useState(false);
  const [speed, setSpeed] = useState<SpeedId>('normal');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<{
    seq: number;
    kind: 'fit' | 'zoom-in' | 'zoom-out';
  } | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // Restore saved state after hydration to keep SSR and initial client markup identical
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        restoredFromStorageRef.current = true;
        userPickedViewRef.current = true;
        const restored = restoreWorkflowState(saved, { initialScenarioId, initialStepId });
        dispatch({ type: 'restore', state: restored });
      }
    } catch {
      // Ignore restricted storage
    } finally {
      hydratedRef.current = true;
    }
  }, [initialScenarioId, initialStepId]);

  // Hide static SSR fallback once React hydrates cleanly
  useEffect(() => {
    const fallback = document.querySelector<HTMLElement>('[data-workflow-static]');
    if (fallback) fallback.hidden = true;
    return () => {
      if (fallback) fallback.hidden = false;
    };
  }, []);

  // Measure actual container width for responsive map vs walkthrough and selector layout
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const applyWidth = (width: number) => {
      if (width <= 0) return;
      setContainerWidth(width);
      const nextNarrow = width < NARROW_THRESHOLD_PX;
      const previousNarrow = lastNarrowBucketRef.current;
      lastNarrowBucketRef.current = nextNarrow;
      // Ignore height-only ResizeObserver ticks and respect restored or explicit user views.
      const crossedThreshold = previousNarrow !== null && previousNarrow !== nextNarrow;
      const initialUnrestored = previousNarrow === null && !restoredFromStorageRef.current;
      if (!userPickedViewRef.current && (initialUnrestored || crossedThreshold)) {
        const preferred: WorkflowView = nextNarrow ? 'walkthrough' : 'map';
        dispatch({ type: 'set-view', view: preferred });
        if (nextNarrow) {
          dispatch({ type: 'set-inspector', open: false });
        }
      }
    };
    applyWidth(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) applyWidth(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Live prefers-reduced-motion tracking
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setReducedMotion(mq.matches);
      if (mq.matches) dispatch({ type: 'pause' });
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Persist stable state IDs for ES/EN language switch (always saved paused)
  useEffect(() => {
    if (!hydratedRef.current) return;
    const serialized = serializeWorkflowState(state);
    rootRef.current?.setAttribute('data-workflow-state', serialized);
    try {
      window.sessionStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // Ignore restricted storage
    }
  }, [state]);

  const stepIntervalMs = SPEED_OPTIONS.find((s) => s.id === speed)?.ms ?? 4500;

  // Single cancelable autoplay timer; stops on hidden tab or unmount
  useEffect(() => {
    if (!state.playing) return;
    const onVisibility = () => {
      if (document.hidden) dispatch({ type: 'pause' });
    };
    document.addEventListener('visibilitychange', onVisibility);
    const id = window.setTimeout(() => {
      dispatch({ type: 'tick' });
    }, stepIntervalMs);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [state.playing, state.scenarioId, state.stepId, stepIntervalMs]);

  // Manage native modal dialog for fullscreen expanded view (true inert background + focus trap)
  useEffect(() => {
    const dialog = expandedDialogRef.current;
    if (!expanded) {
      if (wasExpandedRef.current) {
        wasExpandedRef.current = false;
        window.requestAnimationFrame(() => {
          rootRef.current?.querySelector<HTMLElement>('[data-workflow-expand-toggle]')?.focus();
        });
      }
      return;
    }
    wasExpandedRef.current = true;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    document.documentElement.dataset.workflowModalOpen = '1';
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onCancel = (event: Event) => {
      event.preventDefault();
      setExpanded(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('keydown', onKeyDown);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('keydown', onKeyDown);
      if (dialog.open) dialog.close();
      delete document.documentElement.dataset.workflowModalOpen;
      document.body.style.overflow = prevOverflow;
    };
  }, [expanded]);

  const { scenario, tour } = useMemo(() => getTour(state.scenarioId), [state.scenarioId]);
  const layout = useMemo(() => computeScenarioLayout(state.scenarioId, 92), [state.scenarioId]);
  const stepIndex = Math.max(
    0,
    tour.findIndex((s) => s.id === state.stepId),
  );
  const step = tour[stepIndex] ?? tour[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === tour.length - 1;
  const isNarrow = containerWidth < NARROW_THRESHOLD_PX && !expanded;
  const isCompactSelector = containerWidth < COMPACT_SELECTOR_PX && !expanded;

  // Announce step transitions politely
  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const label = copy.stepOf
      .replace('{current}', String(stepIndex + 1))
      .replace('{total}', String(tour.length));
    setAnnouncement(`${label}: ${step.title[locale]}`);
  }, [step.id, step.title, stepIndex, tour.length, locale, copy.stepOf]);

  const handleSelect = useCallback((selection: WorkflowSelection) => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      !active.closest('[data-workflow-inspector-dialog]')
    ) {
      lastTriggerRef.current = active;
    }
    dispatch({ type: 'select', selection });
  }, []);

  const handleCloseInspector = useCallback(() => {
    if (isNarrow || state.view === 'walkthrough') {
      dispatch({ type: 'select', selection: null });
    }
    dispatch({ type: 'set-inspector', open: false });
  }, [isNarrow, state.view]);

  // Scoped keyboard shortcuts (never steal input/button/chat keys)
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName.toLowerCase();
    if (
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      target.isContentEditable ||
      target.closest('[role="combobox"], [role="listbox"], [role="menu"]')
    ) {
      return;
    }

    // Let the native inspector modal dialog handle Escape via its own cancel event.
    if (event.key === 'Escape' && target.closest('dialog[data-workflow-inspector-dialog]')) {
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      dispatch({ type: 'next' });
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      dispatch({ type: 'previous' });
    } else if (event.key === ' ') {
      if (tag === 'button' || tag === 'a' || tag === 'summary') return;
      event.preventDefault();
      dispatch({ type: state.playing ? 'pause' : 'play' });
    } else if (event.key === 'Escape') {
      if (expanded) {
        event.preventDefault();
        setExpanded(false);
      } else if (state.selection) {
        event.preventDefault();
        dispatch({ type: 'back-to-step' });
      } else if (state.playing) {
        event.preventDefault();
        dispatch({ type: 'pause' });
      }
    } else if (state.view === 'map' && (event.key === '+' || event.key === '=')) {
      event.preventDefault();
      setCameraCommand({ seq: Date.now(), kind: 'zoom-in' });
    } else if (state.view === 'map' && event.key === '-') {
      event.preventDefault();
      setCameraCommand({ seq: Date.now(), kind: 'zoom-out' });
    } else if (state.view === 'map' && event.key === '0') {
      event.preventDefault();
      setCameraCommand({ seq: Date.now(), kind: 'fit' });
    }
  };

  const otherScenarios = data.scenarios.filter((s) => s.id !== scenario.id);
  const stepLabel = copy.stepOf
    .replace('{current}', String(stepIndex + 1))
    .replace('{total}', String(tour.length));

  const simulatorContent = (
    <div
      className={[
        'flex flex-col overflow-hidden border border-[var(--border-strong)] bg-[var(--surface)]',
        expanded ? 'h-full w-full rounded-none border-0' : 'rounded-2xl shadow-sm',
      ].join(' ')}
    >
      {/* Top toolbar: scenarios + view switch */}
      <div className="flex flex-col gap-3 border-b border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <ScenarioSelector
            scenarios={data.scenarios}
            activeId={scenario.id}
            locale={locale}
            label={copy.scenarioLabel}
            compact={isCompactSelector}
            onSelect={(scenarioId) => dispatch({ type: 'set-scenario', scenarioId })}
          />
          <p className="mt-2 text-xs leading-relaxed text-[var(--fg-muted)] sm:text-sm">
            {scenario.summary[locale]}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={copy.viewLabel}
            className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1"
          >
            <button
              type="button"
              aria-pressed={state.view === 'map'}
              onClick={() => {
                userPickedViewRef.current = true;
                dispatch({ type: 'set-view', view: 'map' });
                if (!isNarrow) dispatch({ type: 'set-inspector', open: true });
              }}
              className={[
                'inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                state.view === 'map'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]',
              ].join(' ')}
            >
              <MapIcon size={14} aria-hidden={true} />
              {copy.mapView}
            </button>
            <button
              type="button"
              aria-pressed={state.view === 'walkthrough'}
              onClick={() => {
                userPickedViewRef.current = true;
                if (expanded) setExpanded(false);
                dispatch({ type: 'set-view', view: 'walkthrough' });
                dispatch({ type: 'set-inspector', open: false });
              }}
              className={[
                'inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                state.view === 'walkthrough'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]',
              ].join(' ')}
            >
              <ListOrdered size={14} aria-hidden={true} />
              {copy.walkthroughView}
            </button>
          </div>

          {expanded && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label={copy.collapseMap}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
            >
              <X size={18} aria-hidden={true} />
            </button>
          )}
        </div>
      </div>

      {/* Main workspace: Map + Inspector (desktop) or Walkthrough + Modal Inspector */}
      <div
        className={[
          'relative flex min-h-0 flex-1',
          state.view === 'map'
            ? expanded
              ? 'flex-row'
              : 'flex-row lg:h-[clamp(560px,calc(100svh-240px),680px)] lg:flex-none lg:overflow-hidden'
            : 'flex-col',
        ].join(' ')}
      >
        {state.view === 'map' ? (
          <WorkflowCanvas
            locale={locale}
            copy={copy}
            scenario={scenario}
            layout={layout}
            tour={tour}
            step={step}
            stepIndex={stepIndex}
            selection={state.selection}
            playing={state.playing}
            reducedMotion={reducedMotion}
            expanded={expanded}
            inspectorOpen={state.inspectorOpen}
            showInspectorToggle={!isNarrow}
            cameraCommand={cameraCommand}
            viewportRef={canvasViewportRef}
            onSelect={handleSelect}
            onToggleExpanded={() => setExpanded((prev) => !prev)}
            onToggleInspector={() =>
              dispatch({ type: 'set-inspector', open: !state.inspectorOpen })
            }
          />
        ) : (
          <WorkflowWalkthrough
            locale={locale}
            copy={copy}
            scenario={scenario}
            step={step}
            stepIndex={stepIndex}
            totalSteps={tour.length}
            selection={state.selection}
            onSelect={handleSelect}
            onOpenStepDetails={() => {
              const active = document.activeElement;
              if (
                active instanceof HTMLElement &&
                !active.closest('[data-workflow-inspector-dialog]')
              ) {
                lastTriggerRef.current = active;
              }
              dispatch({ type: 'back-to-step' });
            }}
          />
        )}

        <WorkflowInspector
          locale={locale}
          copy={copy}
          scenario={scenario}
          tour={tour}
          step={step}
          stepIndex={stepIndex}
          selection={state.selection}
          modal={isNarrow || state.view === 'walkthrough'}
          open={state.inspectorOpen}
          onClose={handleCloseInspector}
          onBackToStep={() => dispatch({ type: 'back-to-step' })}
          onSelect={handleSelect}
          onGoToStep={(stepId) => dispatch({ type: 'go-to-step', stepId })}
          returnFocusTo={lastTriggerRef}
        />
      </div>

      {/* Closing prompt banner on the last step */}
      {isLast && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--accent-border)] bg-[var(--accent-tint)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--fg)]">{copy.closingQuestion}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => dispatch({ type: 'restart' })}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
            >
              <RotateCcw size={14} aria-hidden={true} />
              {copy.restart}
            </button>
            {otherScenarios[0] && (
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'set-scenario', scenarioId: otherScenarios[0].id })
                }
                className="btn-accent inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                {copy.exploreAnother}: {otherScenarios[0].label[locale]}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Playback controls bar with live animated step progress bar */}
      <div className="relative flex flex-col gap-3 border-t border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 xl:pr-20">
        {/* Continuous step progress bar visible immediately when playing */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[3px] overflow-hidden bg-[var(--border)]/45"
        >
          {state.playing ? (
            <div
              key={`${state.scenarioId}-${state.stepId}-${speed}`}
              className="workflow-progress-bar h-full w-full bg-[var(--accent)]"
              style={{ '--workflow-step-ms': `${stepIntervalMs}ms` } as React.CSSProperties}
            />
          ) : (
            <div
              className="h-full bg-[var(--accent)]/60 transition-all duration-300"
              style={{ width: `${((stepIndex + 1) / tour.length) * 100}%` }}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              dispatch({ type: 'restart' });
              if (state.view === 'map') setCameraCommand({ seq: Date.now(), kind: 'fit' });
            }}
            aria-label={copy.restart}
            title={copy.restart}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
          >
            <RotateCcw size={16} aria-hidden={true} />
          </button>
          <button
            type="button"
            disabled={isFirst}
            onClick={() => dispatch({ type: 'previous' })}
            aria-label={copy.previous}
            title={copy.previous}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={18} aria-hidden={true} />
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: state.playing ? 'pause' : 'play' })}
            aria-label={state.playing ? copy.pause : copy.play}
            className="btn-accent inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
          >
            {state.playing ? (
              <>
                <Pause size={16} aria-hidden={true} />
                <span>{copy.pause}</span>
              </>
            ) : (
              <>
                <Play size={16} aria-hidden={true} />
                <span>{copy.play}</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={isLast}
            onClick={() => dispatch({ type: 'next' })}
            aria-label={copy.next}
            title={copy.next}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight size={18} aria-hidden={true} />
          </button>
          <div
            role="group"
            aria-label={copy.speedLabel}
            className="ml-1 inline-flex items-center gap-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] p-0.5"
          >
            {SPEED_OPTIONS.map((opt) => {
              const active = opt.id === speed;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSpeed(opt.id)}
                  className={[
                    'inline-flex min-h-10 items-center justify-center rounded-lg px-2.5 font-mono text-xs font-semibold transition-colors',
                    active
                      ? 'bg-[var(--accent-tint)] text-[var(--accent-text)] ring-1 ring-[var(--accent)]'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg)]',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <span className="ml-1 font-mono text-xs font-semibold text-[var(--accent-text)]">
            {stepLabel}
          </span>
        </div>

        {/* Selectable step index (clean 5x2 grid on narrow mobile, inline row on desktop) */}
        <nav
          aria-label={copy.stepIndexLabel}
          className="grid grid-cols-5 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-1"
        >
          {tour.map((item, idx) => {
            const active = item.id === step.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'step' : undefined}
                aria-label={`${idx + 1}. ${item.title[locale]}`}
                title={`${idx + 1}. ${item.title[locale]}`}
                onClick={() => dispatch({ type: 'go-to-step', stepId: item.id })}
                className={[
                  'inline-flex min-h-11 min-w-10 items-center justify-center rounded-lg border px-2 font-mono text-xs font-semibold transition-colors sm:min-h-9 sm:min-w-9',
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg-muted)] hover:border-[var(--accent)] hover:text-[var(--fg)]',
                ].join(' ')}
              >
                {idx + 1}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      data-workflow-simulator
      onKeyDown={handleKeyDown}
      className="outline-none"
    >
      {/* Polite screen reader announcements for step changes */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Quick entry bar above simulator */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-workflow-start-btn
            onClick={(event) => {
              lastTriggerRef.current = event.currentTarget;
              dispatch({ type: 'back-to-step' });
              window.setTimeout(() => {
                rootRef.current
                  ?.querySelector<HTMLElement>(
                    'dialog[data-workflow-inspector-dialog] button, aside h3, [data-workflow-node]',
                  )
                  ?.focus();
              }, 0);
            }}
            className="btn-accent inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
          >
            {copy.startWalkthrough}
          </button>
          <button
            type="button"
            onClick={() => {
              dispatch({ type: 'pause' });
              userPickedViewRef.current = true;
              dispatch({ type: 'set-view', view: 'map' });
              window.setTimeout(() => {
                rootRef.current?.querySelector<HTMLElement>('[data-workflow-node]')?.focus();
              }, 0);
            }}
            className="btn-secondary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
          >
            {copy.exploreMap}
          </button>
        </div>
        <p className="font-mono text-xs text-[var(--fg-muted)]">{copy.notice}</p>
      </div>

      {expanded ? (
        <dialog
          ref={expandedDialogRef}
          data-workflow-expanded-dialog
          aria-label={data.meta.title[locale]}
          className="m-0 h-dvh max-h-none w-screen max-w-none bg-[var(--bg)] p-0 text-[var(--fg)] backdrop:bg-[var(--backdrop-scrim)]"
        >
          {simulatorContent}
        </dialog>
      ) : (
        simulatorContent
      )}

      <p className="mt-3 text-xs text-[var(--fg-muted)]">{copy.keyboardHelp}</p>
    </div>
  );
}
