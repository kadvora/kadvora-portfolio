import { useRef } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ChevronRight,
  Cpu,
  GitFork,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import type { ActiveLocale } from '@/lib/schemas/content';
import {
  getWorkflowData,
  type WorkflowEdgeKind,
  type WorkflowScenario,
  type WorkflowTourStep,
} from '@/lib/workflow/schema';
import { buildWalkthroughGroups, type WorkflowSelection } from '@/lib/workflow/engine';
import { WorkflowSheet } from './WorkflowSheet';
import { WORKFLOW_ICON_MAP } from './icons';
import type { WorkflowUiCopy } from './types';

interface Props {
  locale: ActiveLocale;
  copy: WorkflowUiCopy;
  scenario: WorkflowScenario;
  step: WorkflowTourStep;
  stepLabel: string;
  selection: WorkflowSelection;
  onSelect: (selection: WorkflowSelection) => void;
  onOpenStepDetails: () => void;
  onOpenCatalog: () => void;
}

const data = getWorkflowData();

const edgeStyles: Record<WorkflowEdgeKind, string> = {
  automated: 'border-[var(--wf-auto)] bg-[var(--wf-auto-tint)] text-[var(--wf-auto-text)]',
  'human-gate': 'border-dashed border-[var(--wf-human)] bg-[var(--wf-human-tint)] text-[var(--wf-human-text)]',
  'isolation-boundary': 'border-double border-[var(--wf-boundary)] bg-[var(--wf-boundary-tint)] text-[var(--wf-boundary-text)]',
};

export function WorkflowWalkthrough({
  locale, copy, scenario, step, stepLabel, selection, onSelect, onOpenStepDetails, onOpenCatalog,
}: Props) {
  const catalogRef = useRef<HTMLDialogElement>(null);
  const groups = buildWalkthroughGroups(step);
  // Keep the first occurrence of each junction. List every outgoing route at its source.
  const nodeIds = [...new Set(groups.flatMap(group => group.nodeIds))];
  const routes = step.activeEdgeIds.map(id => data.edgeById.get(id)!);
  const ActorIcon = step.actor === 'human' ? UserRound : step.actor === 'agent' ? Sparkles : Cpu;

  function inspect(selection: WorkflowSelection) {
    catalogRef.current?.close();
    onSelect(selection);
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pt-3 sm:px-6 sm:pt-5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[var(--accent-text)]">
          <span className="text-[var(--fg-muted)] sm:hidden">{stepLabel} ·</span>
          <ActorIcon size={15} aria-hidden />
          {copy.actors[step.actor]}
        </span>
        <button
          type="button"
          onClick={onOpenStepDetails}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-tint)]"
        >
          {copy.viewDetails}
          <ChevronRight size={14} aria-hidden />
        </button>
      </div>
      <h3 tabIndex={-1} className="font-display text-xl font-bold leading-tight outline-none sm:text-2xl">{step.title[locale]}</h3>
      <p className="mt-1.5 text-sm leading-snug text-[var(--fg-muted)] sm:text-base">
        {step.summary[locale]}
      </p>

      <ol className="relative my-3 before:absolute before:inset-y-6 before:left-5 before:w-px before:bg-[var(--border-strong)]">
        {nodeIds.map((nodeId, index) => {
          const node = data.nodeById.get(nodeId)!;
          const NodeIcon = WORKFLOW_ICON_MAP[node.icon];
          const edges = routes.filter(edge => edge.from === nodeId);
          const alternative = groups.some(group => group.alternativeBranch && group.nodeIds[0] === nodeId);
          return (
            <li key={nodeId} className="relative">
              <button
                type="button"
                data-workflow-node={nodeId}
                aria-pressed={selection?.kind === 'node' && selection.id === nodeId}
                onClick={() => onSelect({ kind: 'node', id: nodeId })}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl py-1 text-left hover:bg-[var(--elevated)]"
              >
                <span className={`grid size-10 shrink-0 place-items-center rounded-xl border bg-[var(--bg)] text-[var(--accent-text)] ${nodeId === step.focusNodeId ? 'border-[var(--accent)]' : 'border-[var(--border-strong)]'}`}>
                  <NodeIcon size={18} aria-hidden />
                </span>
                <span className="flex-1">
                  <span className="block font-display text-base font-bold leading-tight">{node.title[locale]}</span>
                  <span className="block text-xs text-[var(--fg-muted)]">{node.subtitle[locale]}</span>
                </span>
                <ChevronRight size={16} aria-hidden className="mr-2 shrink-0 text-[var(--fg-muted)]" />
              </button>
              {alternative && (
                <div className="ml-12 flex items-center gap-1.5 py-1 text-xs font-semibold text-[var(--fg-muted)]">
                  <GitFork size={14} aria-hidden />
                  {copy.alternativeBranchLabel}
                </div>
              )}
              {edges.map(edge => {
                const Icon = edge.kind === 'human-gate' ? UserRound : edge.kind === 'isolation-boundary' ? ShieldCheck : ArrowDown;
                const target = data.nodeById.get(edge.to)!;
                return (
                  <button
                    key={edge.id}
                    type="button"
                    data-workflow-edge={edge.id}
                    aria-label={`${node.title[locale]} → ${target.title[locale]} · ${edge.label[locale]} · ${copy.edgeKinds[edge.kind]}`}
                    aria-pressed={selection?.kind === 'edge' && selection.id === edge.id}
                    onClick={() => onSelect({ kind: 'edge', id: edge.id })}
                    className="group flex min-h-11 w-full items-center gap-3 rounded-lg py-0.5 text-left text-xs"
                  >
                    <span className="grid w-10 shrink-0 place-items-center">
                      <span className="rounded-full bg-[var(--surface)]">
                        <span className={`grid size-7 place-items-center rounded-full border-2 ${edgeStyles[edge.kind]}`}>
                          <Icon size={14} aria-hidden />
                        </span>
                      </span>
                    </span>
                    <span className={`flex flex-1 flex-wrap items-center justify-between gap-x-3 rounded-lg px-2.5 py-1.5 group-hover:ring-1 ${edgeStyles[edge.kind]}`}>
                      <span className="font-semibold">{edge.label[locale]}{edge.to !== nodeIds[index + 1] && ` → ${target.title[locale]}`}</span>
                      <span className="text-[11px]">{copy.edgeKinds[edge.kind]}</span>
                    </span>
                  </button>
                );
              })}
            </li>
          );
        })}
      </ol>

      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          onOpenCatalog();
          catalogRef.current?.showModal();
        }}
        className="flex min-h-11 w-full items-center justify-between gap-2 border-t border-[var(--border)] text-left text-xs font-semibold text-[var(--accent-text)] hover:underline"
      >
        {copy.allElementsHeading}
        <ArrowRight size={15} aria-hidden />
      </button>
      <WorkflowSheet dialogRef={catalogRef} title={copy.allElementsHeading} closeLabel={copy.closeDialog}>
        <div className="space-y-4">
          <div>
            <h4 className="mb-2 font-mono text-xs font-semibold text-[var(--fg-muted)] uppercase">
              {copy.allNodesHeading}
            </h4>
            <div className="flex flex-wrap gap-1.5">
              {scenario.visibleNodeIds.map((nodeId) => {
                const node = data.nodeById.get(nodeId)!;
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => inspect({ kind: 'node', id: node.id })}
                    className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
                  >
                    {node.title[locale]}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <h4 className="mb-2 font-mono text-xs font-semibold text-[var(--fg-muted)] uppercase">
              {copy.allEdgesHeading}
            </h4>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {scenario.visibleEdgeIds.map((edgeId) => {
                const edge = data.edgeById.get(edgeId)!;
                const from = data.nodeById.get(edge.from)!;
                const to = data.nodeById.get(edge.to)!;
                return (
                  <button
                    key={edge.id}
                    type="button"
                    onClick={() => inspect({ kind: 'edge', id: edge.id })}
                    className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left text-xs transition-colors hover:border-[var(--accent)] hover:bg-[var(--elevated)]"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-[var(--fg)]">
                        {edge.label[locale]} · {copy.edgeKinds[edge.kind]}
                      </span>
                      <span className="block truncate text-[var(--fg-muted)]">
                        {from.title[locale]} → {to.title[locale]}
                      </span>
                    </span>
                    <ArrowRight size={14} aria-hidden={true} className="shrink-0 text-[var(--accent-text)]" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </WorkflowSheet>

      <div className="rounded-xl bg-[var(--accent-tint)] p-3 sm:p-4">
        <h4 className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--accent-text)] uppercase">
          <ShieldAlert size={14} aria-hidden />
          {copy.whyItMatters}
        </h4>
        <p className="mt-1 text-sm leading-snug">{step.whyItMatters[locale]}</p>
      </div>
    </div>
  );
}
