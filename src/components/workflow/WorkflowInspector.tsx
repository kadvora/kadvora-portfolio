import { useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Cpu,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import type { ActiveLocale } from '@/lib/schemas/content';
import {
  getWorkflowData,
  type WorkflowActor,
  type WorkflowEdge,
  type WorkflowEdgeKind,
  type WorkflowNode,
  type WorkflowScenario,
  type WorkflowTourStep,
} from '@/lib/workflow/schema';
import type { WorkflowSelection } from '@/lib/workflow/engine';
import { WORKFLOW_ICON_MAP } from './icons';
import type { WorkflowUiCopy } from './types';

interface Props {
  locale: ActiveLocale;
  copy: WorkflowUiCopy;
  scenario: WorkflowScenario;
  tour: WorkflowTourStep[];
  step: WorkflowTourStep;
  stepIndex: number;
  selection: WorkflowSelection;
  modal: boolean;
  open: boolean;
  onClose: () => void;
  onBackToStep: () => void;
  onSelect: (selection: WorkflowSelection) => void;
  onGoToStep: (stepId: string) => void;
  returnFocusTo?: React.RefObject<HTMLElement | null>;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const data = getWorkflowData();

function ActorBadge({ actor, label }: { actor: WorkflowActor; label: string }) {
  const Icon = actor === 'human' ? UserRound : actor === 'agent' ? Sparkles : Cpu;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-0.5 font-mono text-xs font-medium text-[var(--fg)]">
      <Icon size={13} aria-hidden={true} className="text-[var(--accent-text)]" />
      {label}
    </span>
  );
}

function EdgeKindBadge({ kind, label }: { kind: WorkflowEdgeKind; label: string }) {
  const Icon =
    kind === 'human-gate' ? UserRound : kind === 'isolation-boundary' ? ShieldCheck : ArrowRight;
  const palette =
    kind === 'human-gate'
      ? { color: 'var(--wf-human-text)', bg: 'var(--wf-human-tint)', border: 'var(--wf-human)' }
      : kind === 'isolation-boundary'
        ? { color: 'var(--wf-boundary-text)', bg: 'var(--wf-boundary-tint)', border: 'var(--wf-boundary)' }
        : { color: 'var(--wf-auto-text)', bg: 'var(--wf-auto-tint)', border: 'var(--wf-auto)' };
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold"
      style={{ color: palette.color, backgroundColor: palette.bg, borderColor: palette.border }}
    >
      <Icon size={13} aria-hidden={true} />
      {label}
    </span>
  );
}

export function WorkflowInspector({
  locale,
  copy,
  scenario,
  tour,
  step,
  stepIndex,
  selection,
  modal,
  open,
  onClose,
  onBackToStep,
  onSelect,
  onGoToStep,
  returnFocusTo,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [selection?.kind, selection?.id, step.id]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!modal || !dialog) return;
    if (open) {
      const focusReturnTarget = returnFocusTo?.current ?? null;
      if (!dialog.open) {
        dialog.showModal();
      }
      document.documentElement.dataset.workflowModalOpen = '1';
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const focusTarget = closeBtnRef.current ?? headingRef.current;
      focusTarget?.focus();

      const onCancel = (event: Event) => {
        event.preventDefault();
        onClose();
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Tab') return;
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null,
        );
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
        if (!document.querySelector('[data-workflow-expanded-dialog][open]')) {
          delete document.documentElement.dataset.workflowModalOpen;
        }
        document.body.style.overflow = prevOverflow;
        if (focusReturnTarget && focusReturnTarget.isConnected) {
          focusReturnTarget.focus({ preventScroll: true });
        }
      };
    } else if (dialog.open) {
      dialog.close();
    }
  }, [modal, open, onClose, returnFocusTo]);

  if (!open) return null;

  const selectedNode: WorkflowNode | undefined =
    selection?.kind === 'node' ? data.nodeById.get(selection.id) : undefined;
  const selectedEdge: WorkflowEdge | undefined =
    selection?.kind === 'edge' ? data.edgeById.get(selection.id) : undefined;

  const visibleEdges = scenario.visibleEdgeIds
    .map((id) => data.edgeById.get(id)!)
    .filter(Boolean);

  const relatedSteps = selectedNode
    ? tour.filter((s) => s.activeNodeIds.includes(selectedNode.id))
    : selectedEdge
      ? tour.filter((s) => s.activeEdgeIds.includes(selectedEdge.id))
      : [];

  const stepLabel = copy.stepOf
    .replace('{current}', String(stepIndex + 1))
    .replace('{total}', String(tour.length));

  const content = (
    <div className="flex h-full min-h-0 flex-col bg-[var(--surface)] text-[var(--fg)]">
      {/* Sticky header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {selection ? (
            <button
              type="button"
              onClick={onBackToStep}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-tint)]"
            >
              <ArrowLeft size={14} aria-hidden={true} />
              {copy.backToStep}
            </button>
          ) : (
            <span className="font-mono text-xs font-semibold tracking-wide text-[var(--accent-text)] uppercase">
              {copy.inspectorTitle}
            </span>
          )}
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label={modal ? copy.closeInspector : copy.hideInspector}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--fg-muted)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--elevated)] hover:text-[var(--fg)]"
        >
          <X size={18} aria-hidden={true} />
        </button>
      </div>

      {/* Scrollable body */}
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 pb-16 sm:px-5">
        {selectedNode ? (
          (() => {
            const zone = data.zoneById.get(selectedNode.zoneId)!;
            const NodeIcon = WORKFLOW_ICON_MAP[selectedNode.icon];
            const incoming = visibleEdges.filter((e) => e.to === selectedNode.id);
            const outgoing = visibleEdges.filter((e) => e.from === selectedNode.id);
            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[var(--fg-muted)]">
                    {String(zone.order).padStart(2, '0')} · {zone.label[locale]}
                  </span>
                  <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-tint)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--accent-text)]">
                    {selectedNode.badge[locale]}
                  </span>
                </div>

                <div className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--elevated)] text-[var(--accent-text)]">
                    <NodeIcon size={20} aria-hidden={true} />
                  </span>
                  <div className="min-w-0">
                    <h3
                      ref={headingRef}
                      tabIndex={-1}
                      className="text-xl font-bold leading-snug text-[var(--fg)] outline-none"
                    >
                      {selectedNode.title[locale]}
                    </h3>
                    <p className="text-sm text-[var(--fg-muted)]">{selectedNode.subtitle[locale]}</p>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-[var(--fg)]">
                  {selectedNode.summary[locale]}
                </p>

                <dl className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  {selectedNode.facts.map((fact) => (
                    <div key={fact.label.en} className="border-b border-[var(--border)] pb-2.5 last:border-b-0 last:pb-0">
                      <dt className="font-mono text-xs font-semibold text-[var(--accent-text)]">
                        {fact.label[locale]}
                      </dt>
                      <dd className="mt-1 text-sm leading-relaxed text-[var(--fg-muted)]">
                        {fact.value[locale]}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-tint)] p-3.5">
                  <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[var(--accent-text)] uppercase">
                    <Lock size={14} aria-hidden={true} />
                    {copy.whatItProtects}
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--fg)]">
                    {selectedNode.securityGuarantee[locale]}
                  </p>
                </div>

                {incoming.length > 0 && (
                  <div>
                    <h4 className="mb-2 font-mono text-xs font-semibold tracking-wide text-[var(--fg-muted)] uppercase">
                      {copy.incomingHeading}
                    </h4>
                    <div className="flex flex-col gap-1.5">
                      {incoming.map((edge) => {
                        const source = data.nodeById.get(edge.from)!;
                        return (
                          <button
                            key={edge.id}
                            type="button"
                            onClick={() => onSelect({ kind: 'edge', id: edge.id })}
                            className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left text-sm transition-colors hover:border-[var(--accent)] hover:bg-[var(--elevated)]"
                          >
                            <span className="min-w-0">
                              <span className="block font-medium text-[var(--fg)]">
                                {edge.label[locale]} · {edge.title[locale]}
                              </span>
                              <span className="block text-xs text-[var(--fg-muted)]">
                                {source.title[locale]} → {selectedNode.title[locale]}
                              </span>
                            </span>
                            <ArrowRight size={15} aria-hidden={true} className="shrink-0 text-[var(--accent-text)]" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {outgoing.length > 0 && (
                  <div>
                    <h4 className="mb-2 font-mono text-xs font-semibold tracking-wide text-[var(--fg-muted)] uppercase">
                      {copy.outgoingHeading}
                    </h4>
                    <div className="flex flex-col gap-1.5">
                      {outgoing.map((edge) => {
                        const target = data.nodeById.get(edge.to)!;
                        return (
                          <button
                            key={edge.id}
                            type="button"
                            onClick={() => onSelect({ kind: 'edge', id: edge.id })}
                            className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left text-sm transition-colors hover:border-[var(--accent)] hover:bg-[var(--elevated)]"
                          >
                            <span className="min-w-0">
                              <span className="block font-medium text-[var(--fg)]">
                                {edge.label[locale]} · {edge.title[locale]}
                              </span>
                              <span className="block text-xs text-[var(--fg-muted)]">
                                {selectedNode.title[locale]} → {target.title[locale]}
                              </span>
                            </span>
                            <ArrowRight size={15} aria-hidden={true} className="shrink-0 text-[var(--accent-text)]" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {relatedSteps.length > 0 && (
                  <div>
                    <h4 className="mb-2 font-mono text-xs font-semibold tracking-wide text-[var(--fg-muted)] uppercase">
                      {copy.relatedStepsHeading}
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {relatedSteps.map((relStep) => {
                        const relIdx = tour.findIndex((t) => t.id === relStep.id);
                        return (
                          <button
                            key={relStep.id}
                            type="button"
                            onClick={() => onGoToStep(relStep.id)}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
                          >
                            <span className="font-mono text-[var(--accent-text)]">{relIdx + 1}.</span>
                            {relStep.title[locale]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ) : selectedEdge ? (
          (() => {
            const fromNode = data.nodeById.get(selectedEdge.from)!;
            const toNode = data.nodeById.get(selectedEdge.to)!;
            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <EdgeKindBadge
                    kind={selectedEdge.kind}
                    label={copy.edgeKinds[selectedEdge.kind]}
                  />
                  <span className="font-mono text-xs text-[var(--fg-muted)]">
                    {selectedEdge.label[locale]}
                  </span>
                </div>

                <div>
                  <h3
                    ref={headingRef}
                    tabIndex={-1}
                    className="text-xl font-bold leading-snug text-[var(--fg)] outline-none"
                  >
                    {selectedEdge.title[locale]}
                  </h3>
                  <p className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-xs text-[var(--fg-muted)]">
                    <span className="font-semibold text-[var(--fg)]">{fromNode.title[locale]}</span>
                    <ArrowRight size={13} aria-hidden={true} className="text-[var(--accent-text)]" />
                    <span className="font-semibold text-[var(--fg)]">{toNode.title[locale]}</span>
                  </p>
                </div>

                <p className="text-sm leading-relaxed text-[var(--fg)]">
                  {selectedEdge.detail[locale]}
                </p>

                <dl className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  {selectedEdge.facts.map((fact) => (
                    <div key={fact.label.en} className="border-b border-[var(--border)] pb-2.5 last:border-b-0 last:pb-0">
                      <dt className="font-mono text-xs font-semibold text-[var(--accent-text)]">
                        {fact.label[locale]}
                      </dt>
                      <dd className="mt-1 text-sm leading-relaxed text-[var(--fg-muted)]">
                        {fact.value[locale]}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--elevated)] p-3 text-xs leading-relaxed text-[var(--fg-muted)]">
                  {copy.edgeKindHints[selectedEdge.kind]}
                </div>

                <div>
                  <h4 className="mb-2 font-mono text-xs font-semibold tracking-wide text-[var(--fg-muted)] uppercase">
                    {copy.endpointsHeading}
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => onSelect({ kind: 'node', id: fromNode.id })}
                      className="flex min-h-11 flex-col items-start rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--elevated)]"
                    >
                      <span className="font-mono text-[11px] text-[var(--fg-muted)] uppercase">
                        {copy.fromLabel}
                      </span>
                      <span className="text-sm font-semibold text-[var(--fg)]">
                        {fromNode.title[locale]}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelect({ kind: 'node', id: toNode.id })}
                      className="flex min-h-11 flex-col items-start rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--elevated)]"
                    >
                      <span className="font-mono text-[11px] text-[var(--fg-muted)] uppercase">
                        {copy.toLabel}
                      </span>
                      <span className="text-sm font-semibold text-[var(--fg)]">
                        {toNode.title[locale]}
                      </span>
                    </button>
                  </div>
                </div>

                {relatedSteps.length > 0 && (
                  <div>
                    <h4 className="mb-2 font-mono text-xs font-semibold tracking-wide text-[var(--fg-muted)] uppercase">
                      {copy.relatedStepsHeading}
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {relatedSteps.map((relStep) => {
                        const relIdx = tour.findIndex((t) => t.id === relStep.id);
                        return (
                          <button
                            key={relStep.id}
                            type="button"
                            onClick={() => onGoToStep(relStep.id)}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
                          >
                            <span className="font-mono text-[var(--accent-text)]">{relIdx + 1}.</span>
                            {relStep.title[locale]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-[var(--accent-text)]">
                {stepLabel}
              </span>
              <ActorBadge actor={step.actor} label={copy.actors[step.actor]} />
            </div>

            <h3
              ref={headingRef}
              tabIndex={-1}
              className="text-xl font-bold leading-snug text-[var(--fg)] outline-none"
            >
              {step.title[locale]}
            </h3>

            <p className="text-sm leading-relaxed text-[var(--fg)]">{step.summary[locale]}</p>

            <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-tint)] p-3.5">
              <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--accent-text)] uppercase">
                <ShieldAlert size={14} aria-hidden={true} />
                {copy.whyItMatters}
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--fg)]">
                {step.whyItMatters[locale]}
              </p>
            </div>

            <div>
              <h4 className="mb-2 font-mono text-xs font-semibold tracking-wide text-[var(--fg-muted)] uppercase">
                {copy.activeNodesHeading}
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {step.activeNodeIds.map((nodeId) => {
                  const node = data.nodeById.get(nodeId)!;
                  const NodeIcon = WORKFLOW_ICON_MAP[node.icon];
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => onSelect({ kind: 'node', id: node.id })}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--elevated)] hover:text-[var(--accent-text)]"
                    >
                      <NodeIcon size={14} aria-hidden={true} className="text-[var(--accent-text)]" />
                      {node.title[locale]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h4 className="mb-2 font-mono text-xs font-semibold tracking-wide text-[var(--fg-muted)] uppercase">
                {copy.activeEdgesHeading}
              </h4>
              <div className="flex flex-col gap-1.5">
                {step.activeEdgeIds.map((edgeId) => {
                  const edge = data.edgeById.get(edgeId)!;
                  const fromNode = data.nodeById.get(edge.from)!;
                  const toNode = data.nodeById.get(edge.to)!;
                  return (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => onSelect({ kind: 'edge', id: edge.id })}
                      className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left text-xs transition-colors hover:border-[var(--accent)] hover:bg-[var(--elevated)]"
                    >
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5 font-semibold text-[var(--fg)]">
                          <span>{edge.label[locale]}</span>
                          <span className="font-mono text-[11px] font-normal text-[var(--accent-text)]">
                            · {copy.edgeKinds[edge.kind]}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[var(--fg-muted)]">
                          {fromNode.title[locale]} → {toNode.title[locale]}
                        </span>
                      </span>
                      <ArrowRight size={14} aria-hidden={true} className="shrink-0 text-[var(--accent-text)]" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (modal) {
    return (
      <dialog
        ref={dialogRef}
        data-workflow-inspector-dialog
        aria-label={copy.inspectorTitle}
        className="workflow-modal-dialog m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 text-[var(--fg)] backdrop:bg-[var(--backdrop-scrim)] open:flex open:items-end open:justify-center sm:p-4 sm:open:items-center"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div className="flex h-dvh w-screen max-w-none flex-col overflow-hidden rounded-none border-0 border-[var(--border-strong)] bg-[var(--surface)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-floating)] sm:h-[min(86dvh,680px)] sm:w-full sm:max-w-xl sm:rounded-2xl sm:border sm:py-0">
          {content}
        </div>
      </dialog>
    );
  }

  return (
    <aside
      aria-label={copy.inspectorTitle}
      className="flex h-full w-[clamp(320px,28vw,420px)] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--surface)]"
    >
      {content}
    </aside>
  );
}
