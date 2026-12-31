import { z } from 'zod';
import raw from '../../data/engineering-workflow.json';

export const WORKFLOW_ICONS = [
  'Compass', 'Monitor', 'GitPullRequest', 'ShieldCheck', 'Cloud', 'UserRound',
  'ClipboardList', 'Files', 'Terminal', 'MonitorSmartphone', 'ScanSearch',
  'GitMerge', 'Gauge', 'FileClock', 'CirclePlay', 'ChartNoAxesCombined', 'PackageCheck',
] as const;

const icon = z.enum(WORKFLOW_ICONS);
const text = z.string().trim().min(1);
const localized = z.strictObject({ es: text, en: text });
const fact = z.strictObject({ label: localized, value: localized });
const id = z.string().regex(/^[a-z][a-z0-9-]*$/);
const order = z.number().int().positive();
const ids = z.array(id).refine(items => new Set(items).size === items.length, 'Duplicate reference');
const zone = z.strictObject({
  id, order, icon,
  colorToken: z.enum(['--fg', '--accent-text', '--fg-muted', '--accent', '--accent-hover']),
  label: localized,
  meta: localized,
});
const node = z.strictObject({
  id, icon,
  zoneId: id,
  kind: z.enum([
    'human', 'decision', 'document', 'boundary', 'agent', 'test',
    'check', 'review', 'observer', 'runtime', 'artifact',
  ]),
  badge: localized,
  title: localized,
  subtitle: localized,
  summary: localized,
  facts: z.array(fact).length(3),
  securityGuarantee: localized,
});
const edge = z.strictObject({
  id,
  from: id,
  to: id,
  kind: z.enum(['automated', 'human-gate', 'isolation-boundary']),
  label: localized,
  title: localized,
  detail: localized,
  facts: z.array(fact).length(2),
});
const scenario = z.strictObject({
  id,
  label: localized,
  summary: localized,
  visibleNodeIds: ids.min(1),
  visibleEdgeIds: ids,
  highlightEdgeIds: ids,
  tourStepIds: ids.min(1),
});
const tourStep = z.strictObject({
  id, order,
  scenarioId: id,
  title: localized,
  actor: z.enum(['human', 'agent', 'system']),
  summary: localized,
  whyItMatters: localized,
  activeNodeIds: ids.min(1),
  activeEdgeIds: ids,
  focusNodeId: id,
});

function indexById<T extends { id: string }>(items: T[]) {
  return new Map(items.map(item => [item.id, item]));
}

export const WorkflowDataSchema = z.strictObject({
  schemaVersion: z.literal(1),
  meta: z.strictObject({ title: localized, subtitle: localized, notice: localized }),
  zones: z.array(zone).min(1),
  nodes: z.array(node).min(1),
  edges: z.array(edge),
  scenarios: z.array(scenario).min(1),
  tourSteps: z.array(tourStep).min(1),
}).superRefine((data, ctx) => {
  function issue(path: (string | number)[], message: string) {
    ctx.addIssue({ code: 'custom', path, message });
  }

  for (const key of ['zones', 'nodes', 'edges', 'scenarios', 'tourSteps'] as const) {
    const seen = new Set<string>();
    data[key].forEach((item, index) => {
      if (seen.has(item.id)) issue([key, index, 'id'], 'Duplicate ID');
      seen.add(item.id);
    });
  }
  for (const key of ['zones', 'tourSteps'] as const) {
    const orders = data[key].map(item => item.order).sort((a, b) => a - b);
    if (orders.some((value, i) => value !== i + 1)) issue([key], 'Expected consecutive order from 1');
  }

  const zones = indexById(data.zones);
  const nodes = indexById(data.nodes);
  const edges = indexById(data.edges);
  const scenarios = indexById(data.scenarios);
  const steps = indexById(data.tourSteps);
  data.nodes.forEach((item, i) => {
    if (!zones.has(item.zoneId)) issue(['nodes', i, 'zoneId'], 'Unknown zone');
  });
  data.edges.forEach(({ from, to, kind }, i) => {
    if (!nodes.has(from)) issue(['edges', i, 'from'], 'Unknown source');
    if (!nodes.has(to)) issue(['edges', i, 'to'], 'Unknown target');
    if (from === to) issue(['edges', i, 'to'], 'Self-loop');
    if (to === 'dispatch' && kind !== 'human-gate') {
      issue(['edges', i, 'kind'], 'Dispatch requires human approval');
    }
    if (from === 'forge' && (to === 'dispatch' || to === 'runtime')) {
      issue(['edges', i, 'to'], 'Forge cannot execute a release');
    }
  });

  function checkGraph(nodeIds: string[], edgeIds: string[], path: (string | number)[]) {
    const members = new Set(nodeIds);
    for (const key of members) {
      if (!nodes.has(key)) issue(path, `Unknown node: ${key}`);
    }
    for (const key of edgeIds) {
      const link = edges.get(key);
      if (!link) issue(path, `Unknown edge: ${key}`);
      else if (!members.has(link.from) || !members.has(link.to)) {
        issue(path, `Missing endpoint for edge: ${key}`);
      }
    }
  }

  data.tourSteps.forEach((step, i) => {
    checkGraph(step.activeNodeIds, step.activeEdgeIds, ['tourSteps', i]);
    if (!scenarios.get(step.scenarioId)?.tourStepIds.includes(step.id)) {
      issue(['tourSteps', i, 'scenarioId'], 'Step must belong to its primary scenario');
    }
    if (!step.activeNodeIds.includes(step.focusNodeId)) {
      issue(['tourSteps', i, 'focusNodeId'], 'Focus must be active');
    }
  });
  data.scenarios.forEach((item, i) => {
    checkGraph(item.visibleNodeIds, item.visibleEdgeIds, ['scenarios', i]);
    if (item.highlightEdgeIds.some(key => !item.visibleEdgeIds.includes(key))) {
      issue(['scenarios', i, 'highlightEdgeIds'], 'Highlight must be visible');
    }
    item.tourStepIds.forEach((key, j) => {
      const step = steps.get(key);
      const path = ['scenarios', i, 'tourStepIds', j];
      if (!step) issue(path, 'Unknown step');
      else if (step.activeNodeIds.some(id => !item.visibleNodeIds.includes(id)) ||
               step.activeEdgeIds.some(id => !item.visibleEdgeIds.includes(id))) {
        issue(path, 'Active graph is outside the scenario');
      }
    });
  });
});

export type WorkflowData = z.infer<typeof WorkflowDataSchema>;
export type WorkflowText = z.infer<typeof localized>;
export type WorkflowFact = z.infer<typeof fact>;
export type WorkflowIconName = z.infer<typeof icon>;
export type WorkflowZone = z.infer<typeof zone>;
export type WorkflowNode = z.infer<typeof node>;
export type WorkflowEdge = z.infer<typeof edge>;
export type WorkflowScenario = z.infer<typeof scenario>;
export type WorkflowTourStep = z.infer<typeof tourStep>;
export type WorkflowActor = WorkflowTourStep['actor'];
export type WorkflowEdgeKind = WorkflowEdge['kind'];
export type WorkflowNodeKind = WorkflowNode['kind'];
export type WorkflowColorToken = WorkflowZone['colorToken'];

const data = WorkflowDataSchema.parse(raw);
const indexed = {
  ...data,
  zones: [...data.zones].sort((a, b) => a.order - b.order),
  tourSteps: [...data.tourSteps].sort((a, b) => a.order - b.order),
  zoneById: indexById(data.zones),
  nodeById: indexById(data.nodes),
  edgeById: indexById(data.edges),
  scenarioById: indexById(data.scenarios),
  stepById: indexById(data.tourSteps),
};

export function getWorkflowData() {
  return indexed;
}

export function getTour(scenarioId: string) {
  const scenario = indexed.scenarioById.get(scenarioId);
  if (!scenario) throw new Error('Unknown workflow scenario');
  const tour = scenario.tourStepIds.map(id => indexed.stepById.get(id)!);
  return { scenario, tour };
}
