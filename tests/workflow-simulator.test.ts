import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkflowSimulator } from '../src/components/workflow/WorkflowSimulator';
import { WorkflowWalkthrough } from '../src/components/workflow/WorkflowWalkthrough';
import es from '../src/i18n/es.json';
import { describe, expect, it } from 'vitest';
import raw from '../src/data/engineering-workflow.json';
import { WORKFLOW_ICONS, WorkflowDataSchema, getTour, getWorkflowData } from '../src/lib/workflow/schema';
import {
  buildWalkthroughGroups, clampPan, computeFitCamera, computeScenarioLayout, computeStepFocusCamera,
  createInitialWorkflowState, initialMapCamera, resizeCamera, restoreWorkflowState, segmentIntersectsRect,
  serializeWorkflowState, validateLayoutNoCrossings, workflowReducer, zoomCameraAtPoint,
  type WorkflowAction, type WorkflowState,
} from '../src/lib/workflow/engine';

const data = getWorkflowData();
const scenarios = [
  { id: 'e2e', nodes: 15, edges: 23, zones: [1, 2, 3, 4, 5], steps: [
    'define', 'isolate', 'test', 'inspect', 'merge', 'compare', 'propose', 'authorize', 'deliver', 'observe',
  ] },
  { id: 'security', nodes: 9, edges: 11, zones: [1, 2, 3, 4], steps: ['isolate', 'test', 'inspect', 'compare'] },
  { id: 'release', nodes: 8, edges: 11, zones: [1, 3, 4, 5], steps: ['compare', 'propose', 'authorize', 'deliver', 'observe'] },
];

describe('contrato editorial del flujo', () => {
  it('conserva los datos bilingües, 91 hechos e índices sin pérdidas', () => {
    expect(WorkflowDataSchema.parse(raw)).toEqual(raw);
    expect([data.zoneById.size, data.nodeById.size, data.edgeById.size,
      data.scenarioById.size, data.stepById.size]).toEqual([5, 15, 23, 3, 10]);
    expect([...data.nodes, ...data.edges].flatMap(item => item.facts)).toHaveLength(91);
    expect(new Set([...data.zones, ...data.nodes].map(item => item.icon))).toEqual(new Set(WORKFLOW_ICONS));
  });

  const invalid: [string, (copy: typeof raw) => void][] = [
    ['versión desconocida', d => d.schemaVersion++],
    ['clave adicional', d => Object.assign(d, { other: true })],
    ['clave anidada', d => Object.assign(d.nodes[0].facts[0], { extra: 1 })],
    ['ES vacío', d => d.nodes[0].facts[1].value.es = '  '],
    ['EN vacío', d => d.tourSteps[1].summary.en = '\t'],
    ['hecho ausente', d => d.edges[0].facts.pop()],
    ['icono', d => d.zones[1].icon = 'Unknown'],
    ['icono de nodo', d => d.nodes[2].icon = 'Unknown'],
    ['token CSS', d => d.zones[0].colorToken = '--bg'],
    ['tipo de nodo', d => d.nodes[0].kind = 'other'],
    ['tipo de conexión', d => d.edges[1].kind = 'other'],
    ['actor', d => d.tourSteps[1].actor = 'other'],
    ['orden de zona duplicado', d => d.zones[1].order = 1],
    ['salto de orden', d => d.tourSteps[1].order = 11],
    ['zona desconocida', d => d.nodes[0].zoneId = 'unknown'],
    ['origen desconocido', d => d.edges[0].from = 'unknown'],
    ['destino desconocido', d => d.edges[0].to = 'unknown'],
    ['bucle', d => d.edges[0].to = d.edges[0].from],
    ['nodo visible desconocido', d => d.scenarios[0].visibleNodeIds.push('unknown')],
    ['flecha visible desconocida', d => d.scenarios[0].visibleEdgeIds.push('unknown')],
    ['extremo oculto', d => d.scenarios[1].visibleNodeIds.pop()],
    ['énfasis oculto', d => d.scenarios[1].highlightEdgeIds.push('agree')],
    ['paso desconocido', d => d.scenarios[1].tourStepIds.push('unknown')],
    ['paso repetido', d => d.scenarios[1].tourStepIds.push('isolate')],
    ['paso fuera del escenario', d => d.scenarios[1].tourStepIds.push('observe')],
    ['escenario principal desconocido', d => d.tourSteps[0].scenarioId = 'unknown'],
    ['escenario principal sin el paso', d => d.tourSteps[0].scenarioId = 'security'],
    ['foco inactivo', d => d.tourSteps[0].focusNodeId = 'access'],
    ['extremo inactivo', d => d.tourSteps[0].activeNodeIds.pop()],
    ['nodo activo desconocido', d => d.tourSteps[0].activeNodeIds.push('unknown')],
    ['flecha activa desconocida', d => d.tourSteps[0].activeEdgeIds.push('unknown')],
    ['nodo activo oculto', d => d.tourSteps[5].activeNodeIds.push('brief')],
    ['flecha activa oculta', d => d.scenarios[1].visibleEdgeIds.splice(2, 1)],
  ];
  it.each(invalid)('rechaza %s', (_, mutate) => {
    const copy = structuredClone(raw);
    mutate(copy);
    expect(WorkflowDataSchema.safeParse(copy).success).toBe(false);
  });

  it.each(['zones', 'nodes', 'edges', 'scenarios', 'tourSteps'] as const)('rechaza ID repetido en %s', key => {
    const copy = structuredClone(raw);
    copy[key][1].id = copy[key][0].id;
    const parsed = WorkflowDataSchema.safeParse(copy);
    expect(parsed.error?.issues).toContainEqual(expect.objectContaining({ path: [key, 1, 'id'] }));
  });

  it('la confirmación caduca y no inicia la publicación en ninguno de los idiomas', () => {
    const summary = data.stepById.get('propose')!.summary;
    const guarantee = data.nodeById.get('proposal')!.securityGuarantee;
    expect(summary.es).toContain('hasta 24 horas');
    expect(summary.en).toContain('up to 24 hours');
    expect(guarantee.es).toContain('ni inicia un flujo de publicación');
    expect(guarantee.en).toContain('starts no release workflow');
    const inputs = data.edges.filter(edge => edge.to === 'dispatch');
    expect(inputs.map(edge => edge.id)).toEqual(['handoff', 'select']);
    for (const edge of inputs) {
      expect(edge.kind).toBe('human-gate');
      const copy = structuredClone(raw);
      copy.edges.find(item => item.id === edge.id)!.kind = 'automated';
      expect(WorkflowDataSchema.safeParse(copy).success).toBe(false);
    }
  });

  it.each(['runtime', 'dispatch'])('prohíbe incluso una nueva flecha humana de Forge a %s', to => {
    const copy = structuredClone(raw);
    copy.edges.push({ ...copy.edges[0], id: 'direct', from: 'forge', to, kind: 'human-gate' });
    expect(WorkflowDataSchema.safeParse(copy).success).toBe(false);
  });

  it('resuelve compare por posición local aunque tenga otro escenario principal', () => {
    const { tour: security } = getTour('security');
    const { tour: release } = getTour('release');
    expect(security[3].id).toBe('compare');
    expect(release[0]).toBe(security[3]);
    expect(() => getTour('missing')).toThrow();
  });
});

const initial = createInitialWorkflowState();
function run(state: WorkflowState, ...actions: WorkflowAction[]) {
  return actions.reduce(workflowReducer, state);
}

describe('estado de lectura y reproducción', () => {
  it('empieza en pausa y comprueba los enlaces explícitos en su escenario', () => {
    expect(initial).toMatchObject({ scenarioId: 'e2e', stepId: 'define', playing: false, selection: null });
    expect(createInitialWorkflowState({ initialScenarioId: 'release', initialStepId: 'deliver' }).stepId).toBe('deliver');
    expect(createInitialWorkflowState({ initialScenarioId: 'release', initialStepId: 'test' }).stepId).toBe('compare');
    expect(createInitialWorkflowState({ initialScenarioId: 'invalid' })).toEqual(initial);
  });

  it.each(scenarios)('recorre $id en orden y en sentido inverso sin sobrepasar extremos', ({ id, steps }) => {
    expect(getTour(id).tour.map(step => step.id)).toEqual(steps);
    const start = createInitialWorkflowState({ initialScenarioId: id });
    let state = workflowReducer(start, { type: 'play' });
    for (const step of steps) {
      expect(state.stepId).toBe(step);
      expect(state.playing).toBe(step !== steps.at(-1));
      state = workflowReducer(state, { type: 'tick' });
    }
    expect(workflowReducer(state, { type: 'next' })).toEqual(state);
    expect(workflowReducer(state, { type: 'play' })).toEqual({ ...start, playing: true });
    for (const step of [...steps].reverse()) {
      expect(state.stepId).toBe(step);
      state = workflowReducer(state, { type: 'previous' });
    }
    expect(state).toEqual(start);
  });

  it('ignora ticks después de pausa y no acumula avances al alternar', () => {
    const paused = run(initial, { type: 'play' }, { type: 'pause' }, { type: 'play' }, { type: 'pause' });
    expect(workflowReducer(paused, { type: 'tick' })).toBe(paused);
    const playing = run(paused, { type: 'play' }, { type: 'play' }, { type: 'tick' });
    expect(playing.stepId).toBe('isolate');
    expect(workflowReducer(playing, { type: 'previous' })).toEqual(initial);
    expect(workflowReducer(playing, { type: 'next' })).toMatchObject({ stepId: 'test', playing: false });
    expect(workflowReducer(playing, { type: 'restart' })).toEqual(initial);
    expect(workflowReducer(playing, { type: 'go-to-step', stepId: 'merge' })).toMatchObject({ stepId: 'merge', playing: false });
  });

  it('abre y pliega los 15 nodos y las 23 flechas y vuelve al mismo paso', () => {
    const playing = run(initial, { type: 'next' }, { type: 'play' });
    for (const kind of ['node', 'edge'] as const) {
      for (const { id } of kind === 'node' ? data.nodes : data.edges) {
        const selection = { kind, id };
        const selected = workflowReducer(playing, { type: 'select', selection });
        expect(selected).toMatchObject({ selection, playing: false, inspectorOpen: true, stepId: 'isolate' });
        const closed = workflowReducer(selected, { type: 'set-inspector', open: false });
        expect(closed).toEqual({ ...selected, inspectorOpen: false });
        expect(workflowReducer(closed, { type: 'back-to-step' })).toEqual({ ...playing, playing: false });
        expect(workflowReducer(selected, { type: 'restart' })).toEqual(initial);
      }
    }
  });

  it('recuerda la última lectura por escenario y da prioridad al salto explícito', () => {
    const security = run(initial, { type: 'next' }, { type: 'play' }, { type: 'set-scenario', scenarioId: 'security' });
    expect(security).toMatchObject({ playing: false, stepId: 'isolate' });
    const release = run(security, { type: 'next' }, { type: 'select', selection: { kind: 'edge', id: 'route' } },
      { type: 'set-scenario', scenarioId: 'release' });
    expect(release).toMatchObject({ selection: null, stepId: 'compare' });
    expect(workflowReducer(release, { type: 'set-scenario', scenarioId: 'security' }).stepId).toBe('test');
    expect(workflowReducer(release, { type: 'set-scenario', scenarioId: 'security', stepId: 'inspect' }).stepId).toBe('inspect');
    expect(workflowReducer(release, { type: 'set-scenario', scenarioId: 'e2e' }).stepId).toBe('isolate');
    expect(workflowReducer(release, { type: 'select', selection: { kind: 'edge', id: 'route' } })).toBe(release);
    expect(workflowReducer(release, { type: 'go-to-step', stepId: 'test' })).toBe(release);
  });

  it('restaura ES/EN con selección, memoria e inspector y siempre en pausa', () => {
    const state = run(initial, { type: 'next' }, { type: 'set-scenario', scenarioId: 'release' },
      { type: 'go-to-step', stepId: 'deliver' }, { type: 'set-view', view: 'walkthrough' },
      { type: 'select', selection: { kind: 'edge', id: 'site' } }, { type: 'set-inspector', open: false });
    const saved = serializeWorkflowState(state);
    expect(workflowReducer(initial, { type: 'restore', state: saved })).toEqual(state);
    expect(restoreWorkflowState({ ...state, playing: true })).toEqual(state);
    expect(restoreWorkflowState(serializeWorkflowState({ ...state, playing: true }))).toEqual(state);
    expect(restoreWorkflowState('invalid')).toEqual(initial);
    expect(restoreWorkflowState({ ...state, stepId: 'test', selection: { kind: 'node', id: 'workspace' },
      lastStepByScenario: { release: 'merge', e2e: 'define', unknown: 'test' }, view: 'invalid' }))
      .toMatchObject({ selection: null, stepId: 'compare', lastStepByScenario: { release: 'compare', e2e: 'define' }, view: 'map' });
  });

  it('no traslada compare ni su ficha a otra secuencia al restaurar un enlace', () => {
    const saved = run(initial, { type: 'set-scenario', scenarioId: 'release', stepId: 'deliver' },
      { type: 'set-scenario', scenarioId: 'security', stepId: 'compare' },
      { type: 'select', selection: { kind: 'node', id: 'forge' } });
    expect(restoreWorkflowState(saved, { initialScenarioId: 'release' }))
      .toMatchObject({ scenarioId: 'release', stepId: 'deliver', selection: null });
    expect(restoreWorkflowState(saved, { initialScenarioId: 'release', initialStepId: 'observe' }))
      .toMatchObject({ scenarioId: 'release', stepId: 'observe', selection: null });
    expect(restoreWorkflowState({ ...saved, selection: { kind: 'edge', id: 'site' } }).selection).toBeNull();
  });

  it('respeta un paso de portada aunque la sesión previa estuviera en release', () => {
    const saved = run(initial, { type: 'set-scenario', scenarioId: 'release', stepId: 'compare' });
    expect(restoreWorkflowState(saved, { initialScenarioId: 'e2e', initialStepId: 'isolate' }))
      .toMatchObject({ scenarioId: 'e2e', stepId: 'isolate', selection: null });
    expect(restoreWorkflowState(saved, { initialStepId: 'isolate' }))
      .toMatchObject({ scenarioId: 'e2e', stepId: 'isolate', selection: null });
    expect(restoreWorkflowState(saved, { initialStepId: 'deliver' }))
      .toMatchObject({ scenarioId: 'release', stepId: 'deliver', selection: null });
    expect(restoreWorkflowState(saved, { initialStepId: 'invalid' }))
      .toMatchObject({ scenarioId: 'release', stepId: 'compare' });
  });
});

describe('geometría SVG', () => {
  const full = computeScenarioLayout('e2e');
  const edge = (id: string) => full.edges.find(edge => edge.id === id)!;

  it('detecta contacto, paso y ausencia de intersección sin muestrear píxeles', () => {
    const rect = { x: 10, y: 10, width: 10, height: 10 };
    expect(segmentIntersectsRect({ x: 12, y: 50 }, { x: 12, y: 0 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 0, y: 20 }, { x: 50, y: 20 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 0, y: 0 }, { x: 50, y: 50 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 0, y: 0 }, { x: 10, y: 30 }, rect)).toBe(false);
    expect(segmentIntersectsRect({ x: 2, y: 2 }, { x: 2, y: 2 }, rect)).toBe(false);
    const route = edge('route');
    const y = full.nodes.find(node => node.id === 'workspace')!.y + 40;
    const broken = { ...route, points: [{ x: 420, y }, { x: 864, y }] };
    expect(validateLayoutNoCrossings({ ...full, edges: [broken] })).toBe(false);
  });

  it.each(scenarios)('mantiene columnas, colapsa filas y evita tarjetas y cabeceras en $id', scenario => {
    const layout = computeScenarioLayout(scenario.id);
    expect(layout.width).toBe(1120);
    expect(layout.height).toBe(680 - 138 * (5 - scenario.zones.length));
    expect(layout.zones.map(zone => zone.order)).toEqual(scenario.zones);
    expect(layout.nodes).toHaveLength(scenario.nodes);
    expect(layout.edges).toHaveLength(scenario.edges);
    const grid = [['owner', 'brief', 'blueprint'], ['access', 'workspace', 'preview'],
      ['pr', 'review', 'main'], ['forge', 'proposal', 'dispatch'], ['evidence', 'runtime', 'artifact']];
    for (const node of layout.nodes) {
      expect(grid[layout.zones[node.row].order - 1][node.col]).toBe(node.id);
    }
    expect(validateLayoutNoCrossings(layout)).toBe(true);
    expect(validateLayoutNoCrossings(computeScenarioLayout(scenario.id, 126))).toBe(true);
    for (const { id, from, to, arrowAngle, arrowTip, points, path, labelPoint } of layout.edges) {
      expect(path).toMatch(/^M [\d. ]+(?:[LQ] [\d. ]+)+$/);
      expect(path.includes('Q')).toBe(points.length > 2);
      expect(arrowTip).toEqual(points.at(-1));
      const prev = points.at(-2)!;
      expect(arrowAngle).toBe(Math.atan2(arrowTip.y - prev.y, arrowTip.x - prev.x) * 180 / Math.PI);
      for (const p of [...points, labelPoint]) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(layout.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(layout.height);
      }
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        expect(a.x === b.x || a.y === b.y).toBe(true);
        for (const rect of [...layout.nodes, ...layout.zones]) {
          if (rect.id === from || rect.id === to) continue;
          expect(segmentIntersectsRect(a, b, rect), `${id} × ${rect.id}`).toBe(false);
        }
      }
    }
  });

  it('separa carriles y puntas, y mantiene el sentido del retorno', () => {
    const image = edge('image');
    const site = edge('site');
    expect(image.points[0].y).not.toBe(site.points[0].y);
    expect(image.arrowTip.y).not.toBe(site.arrowTip.y);
    expect(image.labelPoint.y).not.toBe(site.labelPoint.y);
    expect(image.detail).not.toEqual(site.detail);
    expect(edge('package').arrowTip.x).not.toBe(edge('qa').arrowTip.x);
    expect(edge('read').arrowAngle).toBe(-90);
    expect(edge('measure').arrowAngle).toBe(180);
    expect(edge('route').labelPoint.y).toBeLessThan(full.zones[1].y);
    expect(edge('private').points.some(p => p.x < full.zones[0].x)).toBe(true);
    for (const id of ['source', 'history']) {
      const { points } = edge(id);
      expect(points[1].x).toBeGreaterThan(points[2].x);
    }
  });
});

describe('cámara en coordenadas de pantalla', () => {
  const plane = computeScenarioLayout('e2e');
  const viewport = { width: 800, height: 500 };
  const fit = computeFitCamera(viewport, plane);
  const point = { x: 337, y: 194 };
  const zoom = zoomCameraAtPoint(fit, point, 1.5, viewport, plane);

  it.each(scenarios)('encuadra el foco legible de cada paso de $id y permite volver al plano completo', ({ id }) => {
    const layout = computeScenarioLayout(id);
    for (const step of getTour(id).tour) {
      for (const width of [334, 390, 679, 680, 768, 1024]) {
        const size = { width, height: 310 };
        const camera = initialMapCamera(size, layout, step, 20);
        const fit = computeFitCamera(size, layout, 20);
        if (width >= 680) {
          expect(camera).toEqual(fit);
          continue;
        }
        const node = layout.nodes.find(n => n.id === step.focusNodeId)!;
        expect(camera.scale).toBeGreaterThanOrEqual(0.72);
        expect(camera.autoFit).toBe(false);
        expect(camera.fitScale).toBe(fit.scale);
        expect(camera.x + node.x * camera.scale).toBeGreaterThanOrEqual(0);
        expect(camera.y + node.y * camera.scale).toBeGreaterThanOrEqual(0);
        expect(camera.x + (node.x + node.width) * camera.scale).toBeLessThanOrEqual(size.width);
        expect(camera.y + (node.y + node.height) * camera.scale).toBeLessThanOrEqual(size.height);
      }
    }
  });

  it('centra los dos ejes y mantiene el punto bajo el puntero al ampliar', () => {
    expect(fit.scale).toBe(Math.min(768 / 1120, 468 / 680));
    expect(fit.x + fit.scale * plane.width / 2).toBe(400);
    expect(fit.y + fit.scale * plane.height / 2).toBe(250);
    for (const axis of ['x', 'y'] as const) {
      expect((point[axis] - zoom[axis]) / zoom.scale).toBeCloseTo((point[axis] - fit[axis]) / fit.scale);
    }
    expect(zoom.autoFit).toBe(false);
    expect(zoomCameraAtPoint(zoom, point, 0.1, viewport, plane)).toEqual(fit);
    expect(zoomCameraAtPoint(zoom, point, 9, viewport, plane).scale).toBe(3.4);
    const huge = { width: 6000, height: 4000 };
    const largeFit = computeFitCamera(huge, plane);
    expect(largeFit.scale).toBeGreaterThan(3.4);
    expect(zoomCameraAtPoint(largeFit, point, 1, huge, plane)).toEqual(largeFit);
  });

  it('impide perder el mapa al arrastrar y centra cada eje que cabe', () => {
    expect(clampPan({ ...fit, x: -300, y: 500 }, viewport, plane)).toEqual(fit);
    expect(clampPan({ ...zoom, x: -9000, y: 500 }, viewport, plane)).toMatchObject({
      x: 800 - 1120 * zoom.scale - 16, y: 16,
    });
    const wide = clampPan({ ...zoom, scale: 0.72, x: 500, y: -300 }, viewport, plane);
    expect(wide.x).toBe(16);
    expect(wide.y).toBeCloseTo((500 - 680 * 0.72) / 2);
  });

  it('reajusta o conserva el centro y zoom relativo al cambiar de tamaño', () => {
    const next = { width: 880, height: 550 };
    expect(resizeCamera(fit, viewport, next, plane)).toEqual(computeFitCamera(next, plane));
    const resized = resizeCamera(zoom, viewport, next, plane);
    expect(resized.scale / resized.fitScale).toBeCloseTo(zoom.scale / zoom.fitScale);
    expect((next.width / 2 - resized.x) / resized.scale).toBeCloseTo((400 - zoom.x) / zoom.scale);
    expect((next.height / 2 - resized.y) / resized.scale).toBeCloseTo((250 - zoom.y) / zoom.scale);
  });

  it('solo mueve el encuadre si hace falta y prioriza el foco cuando el grupo no cabe', () => {
    const compare = data.stepById.get('compare')!;
    expect(computeStepFocusCamera(fit, viewport, plane, compare)).toBe(fit);
    const focused = computeStepFocusCamera(zoom, viewport, plane, compare);
    const forge = plane.nodes.find(node => node.id === 'forge')!;
    expect(focused.scale).toBe(zoom.scale);
    expect(focused.x + (forge.x + forge.width / 2) * focused.scale).toBeCloseTo(400);
    expect(focused.y + (forge.y + forge.height / 2) * focused.scale).toBeCloseTo(250);
    expect(computeStepFocusCamera(focused, viewport, plane, compare)).toBe(focused);
    const propose = data.stepById.get('propose')!;
    const adjusted = computeStepFocusCamera({ ...zoom, scale: 1, x: -300, y: 0 }, viewport, plane, propose);
    for (const node of plane.nodes.filter(node => propose.activeNodeIds.includes(node.id))) {
      expect(adjusted.x + node.x).toBeGreaterThanOrEqual(0);
      expect(adjusted.x + node.x + node.width).toBeLessThanOrEqual(viewport.width);
      expect(adjusted.y + node.y + node.height).toBeLessThanOrEqual(viewport.height);
    }
  });
});

describe('barra de reproducción', () => {
  it.each(scenarios)('limita la barra a los extremos y conserva el índice completo de $id', ({ id, steps }) => {
    const markup = renderToStaticMarkup(createElement(WorkflowSimulator, {
      locale: 'es', copy: es.workflow, initialScenarioId: id,
    }));
    const controls = markup.split('data-workflow-controls')[1].split('</nav>')[0];
    const index = controls.split('<nav')[1];
    expect(controls.match(/<button /g)).toHaveLength(7);
    expect(controls).toContain('Velocidad de reproducción 1×. Cambiar a 1.5×');
    expect(controls).not.toContain(es.workflow.restart);
    expect(index.match(/<button /g)).toHaveLength(3);
    expect(index).toContain('>1</button>');
    expect(index).toContain('aria-haspopup="dialog"');
    expect(index).toContain(`>${steps.length}</button>`);
    const sheet = markup.split('data-workflow-sheet')[1].split('</dialog>')[0];
    for (const step of steps) expect(sheet).toContain(data.stepById.get(step)!.title.es);
    expect(sheet).toContain(es.workflow.restart);
  });
});

describe('recorrido vertical', () => {
  it.each(data.tourSteps)('muestra cada nodo y flecha de $id una sola vez en el rail', step => {
    const { scenario } = getTour('e2e');
    const noop = () => undefined;
    const markup = renderToStaticMarkup(createElement(WorkflowWalkthrough, {
      locale: 'es', copy: es.workflow, scenario, step, stepLabel: `Paso ${step.order} de 10`, selection: null,
      onSelect: noop, onOpenStepDetails: noop, onOpenCatalog: noop,
    }));
    const nodes = [...markup.matchAll(/data-workflow-node="([^"]+)"/g)].map(match => match[1]);
    const edges = [...markup.matchAll(/data-workflow-edge="([^"]+)"/g)].map(match => match[1]);
    expect(nodes.sort()).toEqual([...step.activeNodeIds].sort());
    expect(edges.sort()).toEqual([...step.activeEdgeIds].sort());
    expect(markup).toContain('data-workflow-sheet');
    expect(markup).toMatch(/<h3 [^>]*tabindex="-1"/i);
    expect(markup).not.toContain('<details');
  });

  it.each(data.tourSteps)('conserva nodos, dirección y orden exacto de las conexiones de $id', step => {
    const groups = buildWalkthroughGroups(step);
    expect(groups.flatMap(group => group.edgeIds)).toEqual(step.activeEdgeIds);
    expect(new Set(groups.flatMap(group => group.nodeIds))).toEqual(new Set(step.activeNodeIds));
    for (const group of groups) {
      group.edgeIds.forEach((id, i) => {
        const index = group.alternativeBranch ? 0 : i;
        expect(data.edgeById.get(id)).toMatchObject({ from: group.nodeIds[index], to: group.nodeIds[index + 1] });
      });
    }
  });

  it('separa tramos independientes y reúne las alternativas en un único destino', () => {
    expect(buildWalkthroughGroups(data.stepById.get('observe')!).map(g => g.edgeIds))
      .toEqual([['history'], ['measure', 'read']]);
    expect(buildWalkthroughGroups(data.stepById.get('deliver')!)).toEqual([
      { nodeIds: ['dispatch', 'artifact'], edgeIds: ['build'], alternativeBranch: false },
      { nodeIds: ['artifact', 'runtime'], edgeIds: ['image', 'site'], alternativeBranch: true },
    ]);
  });

  it('deja los nodos sin flecha al final, sin inventar conexiones', () => {
    const step = data.stepById.get('define')!;
    expect(buildWalkthroughGroups({ ...step, activeEdgeIds: ['scope'] })).toEqual([
      { nodeIds: ['owner', 'brief'], edgeIds: ['scope'], alternativeBranch: false },
      { nodeIds: ['blueprint'], edgeIds: [], alternativeBranch: false },
    ]);
  });

  it('calcula labelAngle y labelPlacement acordes al sentido real del tramo', () => {
    const e2e = computeScenarioLayout('e2e');
    const byId = (id: string) => e2e.edges.find((item) => item.id === id)!;
    expect(byId('scope').labelAngle).toBe(0);
    expect(byId('rules').labelAngle).toBe(180);
    expect(byId('source').labelAngle).toBe(180);
    expect(byId('entry').labelAngle).toBe(90);
    expect(byId('read').labelAngle).toBe(-90);
    expect(byId('image').labelPlacement).toBe('above');
    expect(byId('site').labelPlacement).toBe('below');
    expect(byId('entry').labelPlacement).toBe('right');
  });

  it('no detiene la reproducción cuando set-view o set-inspector no cambian el estado', () => {
    const playing = workflowReducer(
      createInitialWorkflowState({ view: 'walkthrough', inspectorOpen: false }),
      { type: 'play' },
    );
    expect(playing.playing).toBe(true);
    expect(workflowReducer(playing, { type: 'set-view', view: 'walkthrough' })).toBe(playing);
    expect(workflowReducer(playing, { type: 'set-inspector', open: false })).toBe(playing);
    expect(workflowReducer(playing, { type: 'set-view', view: 'map' }).playing).toBe(false);
  });
});
