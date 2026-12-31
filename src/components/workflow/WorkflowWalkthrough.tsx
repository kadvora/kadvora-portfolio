import { useMemo } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ChevronDown,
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
import { WORKFLOW_ICON_MAP } from './icons';
import type { WorkflowUiCopy } from './types';

interface Props {
  locale: ActiveLocale;
  copy: WorkflowUiCopy;
  scenario: WorkflowScenario;
  step: WorkflowTourStep;
  stepIndex: number;
  totalSteps: number;
  selection: WorkflowSelection;
  onSelect: (selection: WorkflowSelection) => void;
  onOpenStepDetails: () => void;
}

const data = getWorkflowData();

function EdgeButton({
  edgeId,
  locale,
  copy,
  selected,
  onSelect,
}: {
  edgeId: string;
  locale: ActiveLocale;
  copy: WorkflowUiCopy;
  selected: boolean;
  onSelect: (selection: WorkflowSelection) => void;
}) {
  const edge = data.edgeById.get(edgeId)!;
  const fromNode = data.nodeById.get(edge.from)!;
  const toNode = data.nodeById.get(edge.to)!;
  const Icon =
    edge.kind === 'human-gate'
      ? UserRound
      : edge.kind === 'isolation-boundary'
        ? ShieldCheck
        : ArrowDown;

  const borderStyle: Record<WorkflowEdgeKind, string> = {
    automated: 'border-solid',
    'human-gate': 'border-dashed',
    'isolation-boundary': 'border-double border-2',
  };

  return (
    <button
      type="button"
      data-workflow-edge={edge.id}
      aria-pressed={selected}
      onClick={() => onSelect({ kind: 'edge', id: edge.id })}
      className={[
        'flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
        borderStyle[edge.kind],
        selected
          ? 'border-[var(--accent)] bg-[var(--accent-tint)] text-[var(--fg)]'
          : 'border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--accent)] hover:bg-[var(--elevated)]',
      ].join(' ')}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent-text)]">
          <Icon size={14} aria-hidden={true} />
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
            <span>{edge.label[locale]}</span>
            <span className="font-mono text-[11px] font-medium text-[var(--accent-text)]">
              {copy.edgeKinds[edge.kind]}
            </span>
          </span>
          <span className="mt-0.5 block text-xs text-[var(--fg-muted)]">
            {fromNode.title[locale]} → {toNode.title[locale]}
          </span>
        </span>
      </span>
      <ArrowRight size={16} aria-hidden={true} className="shrink-0 text-[var(--accent-text)]" />
    </button>
  );
}

function NodeCardButton({
  nodeId,
  locale,
  selected,
  focused,
  onSelect,
}: {
  nodeId: string;
  locale: ActiveLocale;
  selected: boolean;
  focused: boolean;
  onSelect: (selection: WorkflowSelection) => void;
}) {
  const node = data.nodeById.get(nodeId)!;
  const zone = data.zoneById.get(node.zoneId)!;
  const NodeIcon = WORKFLOW_ICON_MAP[node.icon];

  return (
    <button
      type="button"
      data-workflow-node={node.id}
      aria-pressed={selected}
      onClick={() => onSelect({ kind: 'node', id: node.id })}
      className={[
        'flex min-h-[60px] w-full items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors',
        selected
          ? 'border-[var(--accent)] bg-[var(--surface)] ring-2 ring-[var(--accent)]'
          : focused
            ? 'border-[var(--accent)] bg-[var(--surface)] ring-1 ring-[var(--accent-border)]'
            : 'border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)]',
      ].join(' ')}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--elevated)] text-[var(--accent-text)]">
          <NodeIcon size={18} aria-hidden={true} />
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--fg-muted)]">
            <span>
              {String(zone.order).padStart(2, '0')} · {zone.label[locale]}
            </span>
            <span className="text-[var(--accent-text)]">· {node.badge[locale]}</span>
          </span>
          <span className="mt-0.5 block font-display text-base font-bold leading-snug text-[var(--fg)]">
            {node.title[locale]}
          </span>
          <span className="block text-xs text-[var(--fg-muted)]">{node.subtitle[locale]}</span>
        </span>
      </span>
      <ArrowRight size={16} aria-hidden={true} className="shrink-0 text-[var(--accent-text)]" />
    </button>
  );
}

export function WorkflowWalkthrough({
  locale,
  copy,
  scenario,
  step,
  stepIndex,
  totalSteps,
  selection,
  onSelect,
  onOpenStepDetails,
}: Props) {
  const groups = useMemo(() => buildWalkthroughGroups(step), [step]);
  const ActorIcon =
    step.actor === 'human' ? UserRound : step.actor === 'agent' ? Sparkles : Cpu;

  const stepLabel = copy.stepOf
    .replace('{current}', String(stepIndex + 1))
    .replace('{total}', String(totalSteps));

  return (
    <div className="space-y-5 bg-[var(--bg)] p-4 sm:p-6">
      {/* Step header */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-semibold text-[var(--accent-text)]">
            {stepLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-0.5 font-mono text-xs font-medium text-[var(--fg)]">
            <ActorIcon size={13} aria-hidden={true} className="text-[var(--accent-text)]" />
            {copy.actors[step.actor]}
          </span>
        </div>
        <h3 className="font-display text-xl font-bold leading-snug text-[var(--fg)] sm:text-2xl">
          {step.title[locale]}
        </h3>
        <p className="text-sm leading-relaxed text-[var(--fg-muted)] sm:text-base">
          {step.summary[locale]}
        </p>
      </div>

      {/* Connected node/edge chains */}
      <div className="space-y-4">
        {groups.map((group, groupIdx) => (
          <div
            key={`${group.nodeIds.join('-')}-${group.edgeIds.join('-')}-${groupIdx}`}
            className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)]/65 p-3 sm:p-4"
          >
            {group.alternativeBranch ? (
              <>
                <NodeCardButton
                  nodeId={group.nodeIds[0]}
                  locale={locale}
                  selected={selection?.kind === 'node' && selection.id === group.nodeIds[0]}
                  focused={step.focusNodeId === group.nodeIds[0]}
                  onSelect={onSelect}
                />
                <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-tint)]/60 p-3">
                  <div className="mb-2 flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--accent-text)]">
                    <GitFork size={14} aria-hidden={true} />
                    {copy.alternativeBranchLabel}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {group.edgeIds.map((edgeId) => (
                      <EdgeButton
                        key={edgeId}
                        edgeId={edgeId}
                        locale={locale}
                        copy={copy}
                        selected={selection?.kind === 'edge' && selection.id === edgeId}
                        onSelect={onSelect}
                      />
                    ))}
                  </div>
                </div>
                <NodeCardButton
                  nodeId={group.nodeIds[1]}
                  locale={locale}
                  selected={selection?.kind === 'node' && selection.id === group.nodeIds[1]}
                  focused={step.focusNodeId === group.nodeIds[1]}
                  onSelect={onSelect}
                />
              </>
            ) : (
              group.nodeIds.map((nodeId, idx) => (
                <div key={`${nodeId}-${idx}`} className="space-y-2">
                  <NodeCardButton
                    nodeId={nodeId}
                    locale={locale}
                    selected={selection?.kind === 'node' && selection.id === nodeId}
                    focused={step.focusNodeId === nodeId}
                    onSelect={onSelect}
                  />
                  {group.edgeIds[idx] && (
                    <div className="pl-3 sm:pl-5">
                      <EdgeButton
                        edgeId={group.edgeIds[idx]}
                        locale={locale}
                        copy={copy}
                        selected={selection?.kind === 'edge' && selection.id === group.edgeIds[idx]}
                        onSelect={onSelect}
                      />
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        ))}
      </div>

      {/* Why it matters callout */}
      <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-tint)] p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--accent-text)] uppercase">
            <ShieldAlert size={14} aria-hidden={true} />
            {copy.whyItMatters}
          </span>
          <button
            type="button"
            onClick={onOpenStepDetails}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--accent)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--elevated)]"
          >
            {copy.viewDetails}
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[var(--fg)]">
          {step.whyItMatters[locale]}
        </p>
      </div>

      {/* Full visible graph explorer for elements outside current step */}
      <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-[var(--fg)] hover:text-[var(--accent-text)]">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>{copy.allElementsHeading}</span>
            <span className="whitespace-nowrap font-mono text-xs font-medium text-[var(--fg-muted)]">
              ({scenario.visibleNodeIds.length} · {scenario.visibleEdgeIds.length})
            </span>
          </span>
          <ChevronDown size={16} aria-hidden={true} className="shrink-0 text-[var(--accent-text)]" />
        </summary>
        <div className="space-y-4 border-t border-[var(--border)] px-4 py-4">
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
                    onClick={() => onSelect({ kind: 'node', id: node.id })}
                    className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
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
                    onClick={() => onSelect({ kind: 'edge', id: edge.id })}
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
      </details>
    </div>
  );
}
