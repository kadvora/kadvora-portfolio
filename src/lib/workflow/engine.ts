import {
  getTour, getWorkflowData,
  type WorkflowEdge, type WorkflowNode, type WorkflowScenario, type WorkflowTourStep, type WorkflowZone,
} from './schema';

const data = getWorkflowData();

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface Rect extends Point, Size {}
export interface LayoutZone extends WorkflowZone, Rect { row: number }
export interface LayoutNode extends WorkflowNode, Rect { row: number; col: number }
export type EdgeLabelPlacement = 'above' | 'below' | 'right' | 'left';
export interface LayoutEdge extends WorkflowEdge {
  points: Point[];
  path: string;
  labelPoint: Point;
  labelAngle: number;
  labelPlacement: EdgeLabelPlacement;
  arrowTip: Point;
  /** Degrees in SVG coordinates, relative to a right-facing arrow. */
  arrowAngle: number;
}
export interface ScenarioLayout extends Size {
  scenarioId: string;
  zones: LayoutZone[];
  nodes: LayoutNode[];
  edges: LayoutEdge[];
}

const ROW_GAP = 46;
const CARD_WIDTH = 240;
const COLUMN_PITCH = CARD_WIDTH + 100;
const TIP_GAP = 6;
const centerX = (rect: Rect) => rect.x + rect.width / 2;
const centerY = (rect: Rect) => rect.y + rect.height / 2;

function roundedPath(points: Point[]) {
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const { x, y } = points[i];
    const before = points[i - 1];
    const after = points[i + 1];
    const radius = Math.min(9, Math.hypot(before.x - x, before.y - y) / 2,
      Math.hypot(after.x - x, after.y - y) / 2);
    const tangent = (p: Point) =>
      `${x + Math.sign(p.x - x) * radius} ${y + Math.sign(p.y - y) * radius}`;
    path += ` L ${tangent(before)} Q ${x} ${y} ${tangent(after)}`;
  }
  const last = points[points.length - 1];
  return `${path} L ${last.x} ${last.y}`;
}

function routeEdge(edge: WorkflowEdge, from: LayoutNode, to: LayoutNode): LayoutEdge {
  const x1 = centerX(from);
  const x2 = centerX(to);
  const y1 = centerY(from);
  const y2 = centerY(to);
  let points: Point[];
  let labelPoint: Point;
  let labelAngle: number;
  let labelPlacement: EdgeLabelPlacement;
  if (edge.id === 'private') {
    // The label sits in a row gap, clear of the header column even in the compact tour.
    const lane = 48;
    const upper = from.y + from.height + ROW_GAP / 2;
    const lower = to.y - ROW_GAP / 2;
    points = [{ x: x1 - 84, y: from.y + from.height }, { x: x1 - 84, y: upper },
      { x: lane, y: upper }, { x: lane, y: lower }, { x: x2 - 84, y: lower },
      { x: x2 - 84, y: to.y - TIP_GAP }];
    labelPoint = { x: (lane + x2 - 84) / 2, y: lower };
    labelAngle = 0;
    labelPlacement = 'above';
  } else if (edge.id === 'route') {
    const lane = from.y - 17;
    points = [{ x: x1 + 64, y: from.y }, { x: x1 + 64, y: lane },
      { x: x2 + 64, y: lane }, { x: x2 + 64, y: to.y - TIP_GAP }];
    labelPoint = { x: (x1 + x2) / 2 - 124, y: lane };
    labelAngle = 0;
    labelPlacement = 'above';
  } else if (from.row === to.row) {
    const direction = Math.sign(x2 - x1);
    const offset = edge.id === 'image' ? -19 : edge.id === 'site' ? 19 : 0;
    const y = y1 + offset;
    points = [{ x: x1 + direction * from.width / 2, y },
      { x: x2 - direction * (to.width / 2 + TIP_GAP), y }];
    labelPoint = { x: (x1 + x2) / 2, y };
    labelAngle = direction > 0 ? 0 : 180;
    labelPlacement = edge.id === 'site' ? 'below' : 'above';
  } else if (from.col === to.col) {
    const direction = Math.sign(y2 - y1);
    const x = x1;
    points = [{ x, y: y1 + direction * from.height / 2 },
      { x, y: y2 - direction * (to.height / 2 + TIP_GAP) }];
    labelPoint = { x, y: (y1 + y2) / 2 };
    labelAngle = direction > 0 ? 90 : -90;
    labelPlacement = 'right';
  } else {
    // Separate shared ports (submit/package, qa/package, source/select, history/build/read).
    const startX = x1 - (['submit', 'source', 'history'].includes(edge.id) ? 76 : 0);
    const endX = x2 + (['qa', 'history'].includes(edge.id) ? 76 : 0);
    const lane = to.y - (edge.id === 'rules' ? 33 : ROW_GAP / 2);
    points = [{ x: startX, y: from.y + from.height }, { x: startX, y: lane },
      { x: endX, y: lane }, { x: endX, y: to.y - TIP_GAP }];
    labelPoint = { x: (startX + endX) / 2, y: lane };
    labelAngle = endX >= startX ? 0 : 180;
    labelPlacement = edge.id === 'rules' ? 'below' : 'above';
  }
  const arrowTip = points[points.length - 1];
  const prev = points[points.length - 2];
  const arrowAngle = Math.atan2(arrowTip.y - prev.y, arrowTip.x - prev.x) * 180 / Math.PI;
  return {
    ...edge,
    points,
    path: roundedPath(points),
    labelPoint,
    labelAngle,
    labelPlacement,
    arrowTip,
    arrowAngle,
  };
}

/** Row and column indices are zero-based. Zone order retains its original one-based number. */
export function computeScenarioLayout(scenarioId: string, cardHeight = 92): ScenarioLayout {
  const { scenario } = getTour(scenarioId);
  const height = Number.isFinite(cardHeight) ? Math.max(cardHeight, 92) : 92;
  const zones: LayoutZone[] = [];
  const nodes: LayoutNode[] = [];
  for (const zone of data.zones) {
    const members = data.nodes.filter(node => node.zoneId === zone.id);
    const row = zones.length;
    const y = 18 + row * (height + ROW_GAP);
    members.forEach((node, col) => {
      if (!scenario.visibleNodeIds.includes(node.id)) return;
      nodes.push({ ...node, row, col, x: 184 + col * COLUMN_PITCH, y, width: CARD_WIDTH, height });
    });
    if (nodes.some(node => node.row === row)) {
      zones.push({ ...zone, row, x: 66, y, width: 108, height });
    }
  }
  const positions = new Map(nodes.map(node => [node.id, node]));
  const edges = scenario.visibleEdgeIds.map(id => {
    const edge = data.edgeById.get(id)!;
    return routeEdge(edge, positions.get(edge.from)!, positions.get(edge.to)!);
  });
  return { scenarioId, width: 1120, height: 36 + zones.length * (height + ROW_GAP) - ROW_GAP,
    zones, nodes, edges };
}

/** Clip the parameter interval [0, 1] against each axis, including contact with the border. */
export function segmentIntersectsRect(a: Point, b: Point, rect: Rect): boolean {
  let start = 0;
  let end = 1;
  for (const axis of ['x', 'y'] as const) {
    const low = rect[axis];
    const high = low + (axis === 'x' ? rect.width : rect.height);
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (a[axis] < low || a[axis] > high) return false;
    } else {
      const t1 = (low - a[axis]) / delta;
      const t2 = (high - a[axis]) / delta;
      start = Math.max(start, Math.min(t1, t2));
      end = Math.min(end, Math.max(t1, t2));
      if (start > end) return false;
    }
  }
  return true;
}

export function validateLayoutNoCrossings(layout: ScenarioLayout): boolean {
  return layout.edges.every(({ points, from, to }) => {
    const obstacles = [...layout.zones, ...layout.nodes.filter(n => n.id !== from && n.id !== to)];
    return points.slice(1).every((point, i) =>
      obstacles.every(rect => !segmentIntersectsRect(points[i], point, rect)));
  });
}

export interface WorkflowCamera extends Point {
  scale: number;
  fitScale: number;
  autoFit: boolean;
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

export function computeFitCamera(viewport: Size, plane: Size, margin = 16): WorkflowCamera {
  // ResizeObserver may report a collapsed container before the first visible frame.
  const scale = Math.min(Math.max(1, viewport.width - 2 * margin) / plane.width,
    Math.max(1, viewport.height - 2 * margin) / plane.height);
  return {
    x: (viewport.width - plane.width * scale) / 2,
    y: (viewport.height - plane.height * scale) / 2,
    scale, fitScale: scale, autoFit: true,
  };
}

export function clampPan(camera: WorkflowCamera, viewport: Size, plane: Size, margin = 16): WorkflowCamera {
  function offset(value: number, available: number, extent: number) {
    const remaining = available - extent * camera.scale;
    return remaining >= 0 ? remaining / 2 : clamp(value, remaining - margin, margin);
  }
  return {
    ...camera,
    x: offset(camera.x, viewport.width, plane.width),
    y: offset(camera.y, viewport.height, plane.height),
  };
}

/** targetScale is absolute. The anchor is relative to the viewport in CSS pixels. */
export function zoomCameraAtPoint(
  camera: WorkflowCamera, point: Point, targetScale: number, viewport: Size, plane: Size, margin = 16,
): WorkflowCamera {
  const scale = clamp(targetScale, camera.fitScale, Math.max(3.4, camera.fitScale));
  const ratio = scale / camera.scale;
  return clampPan({
    ...camera, scale, autoFit: scale === camera.fitScale,
    x: point.x - (point.x - camera.x) * ratio,
    y: point.y - (point.y - camera.y) * ratio,
  }, viewport, plane, margin);
}

export function resizeCamera(
  camera: WorkflowCamera, previous: Size, viewport: Size, plane: Size, margin = 16,
): WorkflowCamera {
  const fit = computeFitCamera(viewport, plane, margin);
  if (camera.autoFit) return fit;
  const scale = Math.min(camera.scale / camera.fitScale * fit.scale, Math.max(3.4, fit.scale));
  return clampPan({
    ...fit, scale, autoFit: false,
    x: viewport.width / 2 - (previous.width / 2 - camera.x) * scale / camera.scale,
    y: viewport.height / 2 - (previous.height / 2 - camera.y) * scale / camera.scale,
  }, viewport, plane, margin);
}

export function computeStepFocusCamera(
  camera: WorkflowCamera, viewport: Size, layout: ScenarioLayout, step: WorkflowTourStep, margin = 16, center = false,
): WorkflowCamera {
  const active = layout.nodes.filter(node => step.activeNodeIds.includes(node.id));
  const focus = active.find(node => node.id === step.focusNodeId);
  if (!focus) return camera;
  const x = Math.min(...active.map(node => node.x));
  const y = Math.min(...active.map(node => node.y));
  const width = Math.max(...active.map(node => node.x + node.width)) - x;
  const height = Math.max(...active.map(node => node.y + node.height)) - y;
  const fits = width * camera.scale <= viewport.width - 2 * margin &&
    height * camera.scale <= viewport.height - 2 * margin;
  const target = fits ? { x, y, width, height } : focus;
  const left = camera.x + target.x * camera.scale;
  const top = camera.y + target.y * camera.scale;
  if (!center && left >= 0 && top >= 0 && left + target.width * camera.scale <= viewport.width &&
    top + target.height * camera.scale <= viewport.height) return camera;
  return clampPan({
    ...camera,
    x: viewport.width / 2 - centerX(target) * camera.scale,
    y: viewport.height / 2 - centerY(target) * camera.scale,
  }, viewport, layout, margin);
}

export function initialMapCamera(
  viewport: Size, layout: ScenarioLayout, step: WorkflowTourStep, margin = 16,
): WorkflowCamera {
  const fit = computeFitCamera(viewport, layout, margin);
  if (viewport.width >= 680) return fit;
  const scale = Math.max(fit.scale, 0.85);
  const camera = { ...fit, scale, autoFit: false };
  return computeStepFocusCamera(camera, viewport, layout, step, margin, true);
}

export type WorkflowSelection = { kind: 'node' | 'edge'; id: string } | null;
export type WorkflowView = 'map' | 'walkthrough';
export interface WorkflowState {
  scenarioId: string;
  stepId: string;
  lastStepByScenario: Record<string, string>;
  selection: WorkflowSelection;
  playing: boolean;
  view: WorkflowView;
  inspectorOpen: boolean;
}

export interface WorkflowInitialOptions {
  initialScenarioId?: string | null;
  initialStepId?: string | null;
  view?: WorkflowView;
  inspectorOpen?: boolean;
}

export type WorkflowAction =
  | { type: 'set-scenario'; scenarioId: string; stepId?: string }
  | { type: 'go-to-step'; stepId: string }
  | { type: 'select'; selection: WorkflowSelection }
  | { type: 'set-view'; view: WorkflowView }
  | { type: 'set-inspector'; open: boolean }
  | { type: 'restore'; state: unknown }
  | { type: 'back-to-step' | 'play' | 'pause' | 'tick' | 'restart' | 'next' | 'previous' };

export function createInitialWorkflowState(options: WorkflowInitialOptions = {}): WorkflowState {
  const scenario = data.scenarioById.get(options.initialScenarioId ?? '') ?? data.scenarioById.get('e2e') ?? data.scenarios[0];
  const stepId = options.initialStepId && scenario.tourStepIds.includes(options.initialStepId)
    ? options.initialStepId : scenario.tourStepIds[0];
  return {
    scenarioId: scenario.id, stepId, lastStepByScenario: { [scenario.id]: stepId },
    selection: null, playing: false, view: options.view ?? 'map', inspectorOpen: options.inspectorOpen ?? true,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function visibleSelection(scenario: WorkflowScenario, selection: unknown): WorkflowSelection {
  if (!isRecord(selection)) return null;
  const { kind, id } = selection;
  if (typeof id !== 'string') return null;
  if (kind === 'node' && scenario.visibleNodeIds.includes(id)) return { kind, id };
  if (kind === 'edge' && scenario.visibleEdgeIds.includes(id)) return { kind, id };
  return null;
}

export function serializeWorkflowState(state: WorkflowState): string {
  return JSON.stringify({ ...state, playing: false });
}

export function restoreWorkflowState(saved: unknown, options: WorkflowInitialOptions = {}): WorkflowState {
  const fallback = createInitialWorkflowState(options);
  if (typeof saved === 'string') {
    try {
      saved = JSON.parse(saved);
    } catch {
      return fallback;
    }
  }
  if (!isRecord(saved)) return fallback;
  const lastStepByScenario: Record<string, string> = {};
  if (isRecord(saved.lastStepByScenario)) {
    for (const scenario of data.scenarios) {
      const id = saved.lastStepByScenario[scenario.id];
      if (typeof id === 'string' && scenario.tourStepIds.includes(id)) lastStepByScenario[scenario.id] = id;
    }
  }
  const validInitialStep =
    typeof options.initialStepId === 'string' && data.stepById.has(options.initialStepId)
      ? options.initialStepId
      : null;
  const savedScenario = data.scenarioById.get(typeof saved.scenarioId === 'string' ? saved.scenarioId : '');
  const stepInSaved = !validInitialStep || (savedScenario?.tourStepIds.includes(validInitialStep) ?? false);
  const scenario = data.scenarioById.get(options.initialScenarioId ?? '') ??
    (stepInSaved ? savedScenario : undefined) ??
    data.scenarioById.get(fallback.scenarioId)!;
  // A shared step in another scenario must not override this scenario's position.
  const sameScenario = saved.scenarioId === scenario.id;
  const stepId = [options.initialStepId, sameScenario ? saved.stepId : null, lastStepByScenario[scenario.id]]
    .find((id): id is string => typeof id === 'string' && scenario.tourStepIds.includes(id))
    ?? scenario.tourStepIds[0];
  return {
    scenarioId: scenario.id, stepId, playing: false,
    lastStepByScenario: { ...lastStepByScenario, [scenario.id]: stepId },
    selection: sameScenario && stepId === saved.stepId ? visibleSelection(scenario, saved.selection) : null,
    inspectorOpen: typeof saved.inspectorOpen === 'boolean' ? saved.inspectorOpen : fallback.inspectorOpen,
    view: saved.view === 'map' || saved.view === 'walkthrough' ? saved.view : fallback.view,
  };
}

export function workflowReducer(state: WorkflowState, action: WorkflowAction): WorkflowState {
  const scenario = data.scenarioById.get(state.scenarioId)!;
  const steps = scenario.tourStepIds;
  const index = steps.indexOf(state.stepId);
  const last = steps.length - 1;
  function visit(stepId: string, playing = false, target = scenario): WorkflowState {
    return {
      ...state, scenarioId: target.id, stepId, selection: null, playing,
      lastStepByScenario: { ...state.lastStepByScenario, [target.id]: stepId },
    };
  }
  switch (action.type) {
    case 'set-scenario': {
      const target = data.scenarioById.get(action.scenarioId);
      if (!target) return state;
      const requested = action.stepId && target.tourStepIds.includes(action.stepId) ? action.stepId : null;
      return visit(requested ?? state.lastStepByScenario[target.id] ?? target.tourStepIds[0], false, target);
    }
    case 'go-to-step':
      return steps.includes(action.stepId) ? visit(action.stepId) : state;
    case 'select': {
      const selection = visibleSelection(scenario, action.selection);
      if (action.selection && !selection) return state;
      return { ...state, selection, playing: false, inspectorOpen: true };
    }
    case 'back-to-step':
      return { ...state, selection: null, playing: false, inspectorOpen: true };
    case 'play':
      return visit(steps[index === last ? 0 : index], last > 0);
    case 'pause':
      return state.playing ? { ...state, playing: false } : state;
    case 'tick':
      if (!state.playing) return state;
      return visit(steps[Math.min(index + 1, last)], index + 1 < last);
    case 'restart':
      return visit(steps[0]);
    case 'next':
      return visit(steps[Math.min(index + 1, last)]);
    case 'previous':
      return visit(steps[Math.max(0, index - 1)]);
    case 'set-view':
      return state.view === action.view ? state : { ...state, view: action.view, playing: false };
    case 'set-inspector':
      return state.inspectorOpen === action.open
        ? state
        : { ...state, inspectorOpen: action.open, playing: false };
    case 'restore':
      return restoreWorkflowState(action.state);
  }
}

export interface WalkthroughGroup {
  nodeIds: string[];
  edgeIds: string[];
  alternativeBranch: boolean;
}

export function buildWalkthroughGroups(step: WorkflowTourStep): WalkthroughGroup[] {
  const groups: WalkthroughGroup[] = [];
  const edges = step.activeEdgeIds.map(id => data.edgeById.get(id)!);
  const covered = new Set(edges.flatMap(edge => [edge.from, edge.to]));
  for (let i = 0; i < edges.length; i++) {
    const { id, from, to } = edges[i];
    const next = edges[i + 1];
    const previous = groups.at(-1);
    if (next && from === next.from && to === next.to) {
      groups.push({ nodeIds: [from, to], edgeIds: [id, next.id], alternativeBranch: true });
      i++;
    } else if (previous && !previous.alternativeBranch && previous.nodeIds.at(-1) === from) {
      previous.nodeIds.push(to);
      previous.edgeIds.push(id);
    } else {
      groups.push({ nodeIds: [from, to], edgeIds: [id], alternativeBranch: false });
    }
  }
  for (const id of step.activeNodeIds) {
    if (!covered.has(id)) groups.push({ nodeIds: [id], edgeIds: [], alternativeBranch: false });
  }
  return groups;
}
