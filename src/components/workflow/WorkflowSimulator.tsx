import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Gauge,
  ListOrdered,
  Map as MapIcon,
  MoreHorizontal,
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
  type WorkflowAction,
} from '@/lib/workflow/engine';
import { WorkflowSheet } from './WorkflowSheet';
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
const NARROW_THRESHOLD_PX = 920;
const COMPACT_SELECTOR_PX = 1040;
const DOCK_THRESHOLD_PX = 1060;
const controlClass = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)] disabled:cursor-not-allowed disabled:opacity-40';
const arrowClass = `${controlClass} max-sm:border-0 max-sm:bg-transparent max-sm:hover:bg-[var(--elevated)]`;

function initialDeterministicState(
  initialScenarioId?: string | null,
  initialStepId?: string | null,
) {
  return createInitialWorkflowState({ initialScenarioId, initialStepId });
}

export function WorkflowSimulator({ locale, copy, initialScenarioId, initialStepId }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef<HTMLDialogElement>(null);
  const scrollBeforeExpand = useRef(0);
  const dockClosed = useRef(false);
  const previousDock = useRef(true);
  const expandedDialogRef = useRef<HTMLDialogElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const wasExpandedRef = useRef(false);
  const userPickedViewRef = useRef(false);
  const hydratedRef = useRef(false);
  const lastInlineWidth = useRef<number | null>(null);

  const [state, dispatch] = useReducer(workflowReducer, undefined, () =>
    initialDeterministicState(initialScenarioId, initialStepId),
  );
  const [containerWidth, setContainerWidth] = useState(1280);
  const [expanded, setExpanded] = useState(false);
  const [touch, setTouch] = useState(false);
  const [speed, setSpeed] = useState<SpeedId>('normal');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<{
    kind: 'fit' | 'zoom-in' | 'zoom-out';
  } | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // Restore saved state after hydration to keep SSR and initial client markup identical
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        userPickedViewRef.current = true;
        const restored = restoreWorkflowState(saved, { initialScenarioId, initialStepId });
        dockClosed.current = restored.view === 'map' && !restored.inspectorOpen &&
          rootRef.current!.clientWidth >= DOCK_THRESHOLD_PX;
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
    const measure = () => {
      const width = expanded ? window.innerWidth : el.getBoundingClientRect().width;
      if (width <= 0) return;
      setContainerWidth(width);
      if (expanded) return;
      const narrow = width < NARROW_THRESHOLD_PX;
      const previous = lastInlineWidth.current;
      lastInlineWidth.current = width;
      const viewChanged = previous === null || (previous < NARROW_THRESHOLD_PX) !== narrow;
      if (!userPickedViewRef.current && viewChanged) {
        dispatch({ type: 'set-view', view: narrow ? 'walkthrough' : 'map' });
      }
      // Only real width transitions can uncover a toolbar hidden behind the navbar.
      if (previous !== null && (viewChanged || (previous < DOCK_THRESHOLD_PX) !== (width < DOCK_THRESHOLD_PX))) {
        window.requestAnimationFrame(() => {
          const rect = workspaceRef.current?.getBoundingClientRect();
          if (!rect || rect.top >= 73 || rect.bottom < 200) return;
          const bar = controlsRef.current;
          const sticky = bar && getComputedStyle(bar).position === 'sticky';
          window.scrollBy({ top: rect.top - 73 - (sticky ? bar.offsetHeight : 0), behavior: 'instant' });
        });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [expanded]);

  useEffect(() => {
    const media = window.matchMedia('(pointer: coarse)');
    const sync = () => setTouch(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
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

  const speedIndex = SPEED_OPTIONS.findIndex(option => option.id === speed);
  const { ms: stepIntervalMs, label: speedLabel } = SPEED_OPTIONS[speedIndex];
  const nextSpeed = SPEED_OPTIONS[(speedIndex + 1) % SPEED_OPTIONS.length];
  const speedHint = copy.speedLabel.replace('{current}', speedLabel).replace('{next}', nextSpeed.label);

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
          rootRef.current?.querySelector<HTMLElement>('[data-workflow-expand-toggle]')?.focus({ preventScroll: true });
          window.scrollTo({ top: scrollBeforeExpand.current, behavior: 'instant' });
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
      if (event.key !== 'Tab' || (event.target as Element).closest('dialog') !== dialog) return;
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
  const walkthrough = state.view === 'walkthrough';
  const isCompactSelector = containerWidth < COMPACT_SELECTOR_PX;
  const dock = !walkthrough && containerWidth >= DOCK_THRESHOLD_PX;
  const compactExpanded = expanded && isCompactSelector;

  // A docked panel must never turn into an unsolicited modal after rotation.
  const inspectorOpen = previousDock.current === dock ? state.inspectorOpen : dock && !dockClosed.current;
  useEffect(() => {
    if (previousDock.current === dock) return;
    previousDock.current = dock;
    dispatch({ type: 'set-inspector', open: dock && !dockClosed.current });
  }, [dock]);

  const navigate = (action: WorkflowAction, focusHeading = false) => {
    indexRef.current?.close();
    dispatch(action);
    if (!dock) dispatch({ type: 'set-inspector', open: false });
    if (!walkthrough) return;
    window.requestAnimationFrame(() => {
      const bar = controlsRef.current;
      const workspace = workspaceRef.current;
      if (!bar || !workspace) return;
      if (focusHeading) workspace.querySelector('h3')?.focus({ preventScroll: true });
      const stickyBottom = parseFloat(getComputedStyle(bar).top) + bar.getBoundingClientRect().height;
      const { top } = workspace.getBoundingClientRect();
      if (top >= stickyBottom - 8 && top <= window.innerHeight - 140) return;
      window.scrollBy({
        top: top - stickyBottom,
        behavior: reducedMotion ? 'instant' : 'smooth',
      });
    });
  };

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
    if (dock) dockClosed.current = false;
    dispatch({ type: 'select', selection });
  }, [dock]);

  const handleCloseInspector = useCallback(() => {
    if (dock) dockClosed.current = true;
    else dispatch({ type: 'select', selection: null });
    dispatch({ type: 'set-inspector', open: false });
  }, [dock]);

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

    // Dialogs handle their own keyboard navigation and Escape.
    if (target.closest('[data-workflow-inspector-dialog], [data-workflow-sheet]')) {
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      navigate({ type: 'next' });
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      navigate({ type: 'previous' });
    } else if (event.key === ' ') {
      if (tag === 'button' || tag === 'a' || tag === 'summary') return;
      event.preventDefault();
      dispatch({ type: state.playing ? 'pause' : 'play' });
    } else if (event.key === 'Escape') {
      if (expanded) {
        event.preventDefault();
        setExpanded(false);
      } else if (state.selection && dock) {
        event.preventDefault();
        dispatch({ type: 'back-to-step' });
      } else if (state.playing) {
        event.preventDefault();
        dispatch({ type: 'pause' });
      }
    } else if (state.view === 'map' && (event.key === '+' || event.key === '=')) {
      event.preventDefault();
      setCameraCommand({ kind: 'zoom-in' });
    } else if (state.view === 'map' && event.key === '-') {
      event.preventDefault();
      setCameraCommand({ kind: 'zoom-out' });
    } else if (state.view === 'map' && event.key === '0') {
      event.preventDefault();
      setCameraCommand({ kind: 'fit' });
    }
  };

  const nextScenario = data.scenarios[(data.scenarios.indexOf(scenario) + 1) % data.scenarios.length];
  const stepLabel = copy.stepOf
    .replace('{current}', String(stepIndex + 1))
    .replace('{total}', String(tour.length));

  const indexButton = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg font-mono text-sm font-semibold transition-colors';
  const inactiveIndex = 'text-[var(--fg-muted)] hover:bg-[var(--elevated)] hover:text-[var(--fg)]';
  const endpoint = (idx: number) => {
    const item = tour[idx];
    const label = `${idx + 1}. ${item.title[locale]}`;
    return (
      <button
        type="button"
        aria-current={idx === stepIndex ? 'step' : undefined}
        aria-label={label}
        title={label}
        onClick={() => navigate({ type: 'go-to-step', stepId: item.id })}
        className={`${indexButton} ${idx === stepIndex ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : inactiveIndex}`}
      >
        {idx + 1}
      </button>
    );
  };

  const controls = (
    <div
      ref={controlsRef}
      data-workflow-controls
      className={`shrink-0 bg-[var(--surface)] px-1 min-[380px]:px-2 sm:px-4 ${expanded ? 'py-1' : 'py-2'} ${walkthrough
        ? 'sticky top-[73px] z-20 border-b border-[var(--border)] shadow-sm'
        : 'relative z-10 rounded-b-2xl border-t border-[var(--border)]'}`}
    >
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[3px] overflow-hidden bg-[var(--border)]/45">
        {state.playing ? (
          <div
            key={`${state.scenarioId}-${state.stepId}-${speed}`}
            className="workflow-progress-bar h-full w-full bg-[var(--accent)]"
            style={{ '--workflow-step-ms': `${stepIntervalMs}ms` } as React.CSSProperties}
          />
        ) : (
          <div className="h-full origin-left bg-[var(--accent)] transition-transform" style={{ transform: `scaleX(${(stepIndex + 1) / tour.length})` }} />
        )}
      </div>
      <div className={`flex items-center min-[380px]:gap-1 sm:gap-2 ${walkthrough ? 'mx-auto max-w-3xl' : expanded ? '' : 'xl:pr-16'}`}>
        <button type="button" className={arrowClass} disabled={isFirst} aria-label={copy.previous} title={copy.previous} onClick={() => navigate({ type: 'previous' })}>
          <ChevronLeft size={19} aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => dispatch({ type: state.playing ? 'pause' : 'play' })}
          aria-label={state.playing ? copy.pause : copy.play}
          className="btn-accent inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold sm:min-w-36 sm:px-4"
        >
          {state.playing ? <Pause size={17} aria-hidden /> : <Play size={17} aria-hidden />}
          <span className="hidden sm:inline">{state.playing ? copy.pause : copy.play}</span>
        </button>
        <button type="button" className={arrowClass} disabled={isLast} aria-label={copy.next} title={copy.next} onClick={() => navigate({ type: 'next' })}>
          <ChevronRight size={19} aria-hidden />
        </button>
        <button
          type="button"
          className={`inline-flex min-h-11 w-13 min-w-11 items-center justify-center gap-1.5 rounded-full border font-mono text-xs font-semibold tabular-nums transition-colors sm:ml-1 sm:w-20 ${speed === 'normal'
            ? 'border-[var(--border)] bg-transparent text-[var(--fg-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--elevated)] hover:text-[var(--fg)]'
            : 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent-text)] hover:border-[var(--accent)]'}`}
          aria-label={speedHint}
          title={speedHint}
          onClick={() => setSpeed(nextSpeed.id)}
        >
          <Gauge size={14} aria-hidden className="hidden sm:block" />
          {speedLabel}
        </button>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden whitespace-nowrap text-xs font-semibold text-[var(--fg-muted)] sm:inline">{stepLabel}</span>
          <nav aria-label={copy.stepIndexLabel} className="inline-flex items-center rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5">
            {endpoint(0)}
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`${copy.stepIndexLabel} · ${stepLabel}`}
              title={copy.stepIndexLabel}
              onClick={() => {
                dispatch({ type: 'pause' });
                indexRef.current?.showModal();
              }}
              className={`${indexButton} ${isFirst || isLast ? inactiveIndex : 'bg-[var(--accent-tint)] text-[var(--accent-text)]'}`}
            >
              <MoreHorizontal size={18} aria-hidden />
            </button>
            {endpoint(tour.length - 1)}
          </nav>
        </div>
      </div>
    </div>
  );

  const simulatorContent = (
    <div className={`flex flex-col overflow-x-clip bg-[var(--surface)] ${expanded ? 'h-full w-full' : 'rounded-2xl border border-[var(--border-strong)] shadow-sm'}`}>
      {/* Top toolbar: scenarios + view switch */}
      <div className={`relative flex shrink-0 gap-2 border-b border-[var(--border)] bg-[var(--surface)] sm:items-start ${compactExpanded ? 'z-10 items-center p-2' : 'flex-col rounded-t-2xl p-2.5 sm:flex-row sm:p-3'}`}>
        <div className="min-w-0 flex-1">
          <ScenarioSelector
            scenarios={data.scenarios}
            activeId={scenario.id}
            locale={locale}
            label={copy.scenarioLabel}
            compact={isCompactSelector}
            onSelect={(scenarioId) => navigate({ type: 'set-scenario', scenarioId })}
          />
          {!expanded && (
            <p className="mt-1.5 hidden text-xs leading-snug text-[var(--fg-muted)] sm:block sm:text-sm">
              {scenario.summary[locale]}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!compactExpanded && <div
            role="group"
            aria-label={copy.viewLabel}
            className="inline-flex w-full rounded-xl border sm:w-auto border-[var(--border)] bg-[var(--bg)] p-1"
          >
            <button
              type="button"
              aria-pressed={state.view === 'map'}
              onClick={() => {
                userPickedViewRef.current = true;
                dispatch({ type: 'set-view', view: 'map' });
              }}
              className={[
                'inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1.5 sm:flex-auto rounded-lg px-3 text-xs font-semibold transition-colors',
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
              }}
              className={[
                'inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1.5 sm:flex-auto rounded-lg px-3 text-xs font-semibold transition-colors',
                state.view === 'walkthrough'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]',
              ].join(' ')}
            >
              <ListOrdered size={14} aria-hidden={true} />
              {copy.walkthroughView}
            </button>
          </div>}

          {expanded && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label={copy.collapseMap}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
            >
              <X size={18} aria-hidden={true} />
            </button>
          )}
        </div>
      </div>

      {walkthrough && controls}
      <div
        ref={workspaceRef}
        data-workflow-workspace
        className={`relative flex min-h-0 ${walkthrough
          ? 'flex-col'
          : expanded
            ? 'flex-1'
            : 'h-[clamp(380px,56dvh,480px)] sm:h-[clamp(440px,58dvh,560px)] lg:h-[clamp(500px,calc(100svh-240px),680px)]'}`}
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
            inspectorOpen={inspectorOpen}
            touch={touch}
            cameraCommand={cameraCommand}
            onSelect={handleSelect}
            onToggleExpanded={() => {
              if (!expanded) scrollBeforeExpand.current = window.scrollY;
              setExpanded(!expanded);
            }}
            onToggleInspector={() => {
              if (inspectorOpen) handleCloseInspector();
              else {
                lastTriggerRef.current = document.activeElement as HTMLElement;
                if (dock) dockClosed.current = false;
                dispatch({ type: 'set-inspector', open: true });
              }
            }}
          />
        ) : (
          <WorkflowWalkthrough
            locale={locale}
            copy={copy}
            scenario={scenario}
            step={step}
            stepLabel={stepLabel}
            selection={state.selection}
            onSelect={handleSelect}
            onOpenCatalog={() => dispatch({ type: 'pause' })}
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
          modal={!dock}
          open={inspectorOpen}
          onClose={handleCloseInspector}
          onBackToStep={() => dispatch({ type: 'back-to-step' })}
          onSelect={handleSelect}
          onGoToStep={(stepId) => navigate({ type: 'go-to-step', stepId })}
          returnFocusTo={lastTriggerRef}
        />
      </div>

      {walkthrough && !isLast && (
        <div className="mx-auto flex w-full max-w-3xl items-stretch gap-2 p-3 sm:px-6 sm:py-5">
          {!isFirst && (
            <button type="button" className={`${controlClass} gap-1 text-xs font-semibold sm:px-3`} aria-label={copy.previous} onClick={(event) => navigate({ type: 'previous' }, event.detail === 0)}>
              <ChevronLeft size={17} aria-hidden />
              <span className="hidden sm:inline">{copy.previous}</span>
            </button>
          )}
          <button type="button" className="btn-accent flex min-h-11 flex-1 items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold leading-snug" onClick={(event) => navigate({ type: 'next' }, event.detail === 0)}>
            <span>{copy.next}: {tour[stepIndex + 1].title[locale]}</span>
            <ArrowRight size={18} aria-hidden className="shrink-0" />
          </button>
        </div>
      )}
      {!walkthrough && !expanded && controls}
      {isLast && (
        <div className={`relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 bg-[var(--accent-tint)] px-3 sm:px-4 ${expanded ? 'py-1.5' : 'py-3 xl:pr-20'} ${walkthrough ? 'mt-3 rounded-b-2xl' : ''}`}>
          {!(expanded && containerWidth < 640) && <p className="text-sm font-medium">{copy.closingQuestion}</p>}
          <div className="flex flex-1 items-stretch justify-end gap-2 sm:flex-none">
            <button type="button" onClick={() => navigate({ type: 'restart' })} className={`${controlClass} gap-1.5 px-3 text-xs font-semibold`}>
              <RotateCcw size={14} aria-hidden />
              {copy.restart}
            </button>
            {nextScenario && (
              <button
                type="button"
                onClick={() => navigate({ type: 'set-scenario', scenarioId: nextScenario.id })}
                className="btn-accent inline-flex min-h-11 flex-1 items-center justify-center rounded-xl px-3 py-1.5 text-xs font-semibold"
              >
                {copy.exploreAnother}
              </button>
            )}
          </div>
        </div>
      )}
      {!walkthrough && expanded && controls}
      <WorkflowSheet dialogRef={indexRef} title={copy.stepIndexLabel} closeLabel={copy.closeDialog}>
        <ol className="space-y-1">
          {tour.map((item, idx) => (
            <li key={item.id}>
              <button
                type="button"
                aria-current={idx === stepIndex ? 'step' : undefined}
                onClick={() => navigate({ type: 'go-to-step', stepId: item.id })}
                className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold leading-snug transition-colors ${idx === stepIndex
                  ? 'bg-[var(--accent-tint)] text-[var(--accent-text)]'
                  : 'hover:bg-[var(--elevated)]'}`}
              >
                <span className="shrink-0 font-mono text-xs text-[var(--accent-text)]">{String(idx + 1).padStart(2, '0')} ·</span>
                {item.title[locale]}
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className={`${controlClass} mt-3 gap-2 px-3 text-xs font-semibold`} onClick={() => navigate({ type: 'restart' })}>
          <RotateCcw size={15} aria-hidden /> {copy.restart}
        </button>
      </WorkflowSheet>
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

      <p className="mb-2 px-1 text-xs leading-snug text-[var(--fg-muted)]">{copy.notice}</p>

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

      {!touch && <p className="mt-3 text-xs text-[var(--fg-muted)]">{copy.keyboardHelp}</p>}
    </div>
  );
}
