import { formatDayShort, formatInt } from './presentation';
import type { MetricDay } from './types';

type ActivityDay = Omit<MetricDay, 'incidents'>;

export function interest(days: ActivityDay[]) {
  const aggregate = (key: 'actions' | 'sources' | 'languages') => {
    const totals: Record<string, number> = {};
    for (const day of days) {
      for (const [k, v] of Object.entries(day.detail?.[key] ?? {}))
        totals[k] = (totals[k] ?? 0) + v;
    }
    return totals;
  };
  const actions = aggregate('actions'),
    languages = aggregate('languages'),
    sources = aggregate('sources');
  const get = (key: string) => actions[key] ?? 0;
  const sum = (fn: (d: ActivityDay) => number) => days.reduce((n, d) => n + fn(d), 0);
  const clicks = sum((d) => d.clicks);
  const missing = clicks - Object.values(actions).reduce((a, b) => a + b, 0);
  const legal = sum((d) =>
    Object.entries(d.routes).reduce(
      (n, [route, v]) => n + (/\/(legal|privacy)$/.test(route) ? v : 0),
      0,
    ),
  );
  const views = sum((d) => d.views);
  const visits = views - legal;
  const questions = sum((d) => d.questions);
  const contact = get('profile:email') + get('profile:copy') + get('profile:linkedin');
  const projects = Object.entries(actions).reduce(
    (n, [key, v]) => n + (key.startsWith('project/') ? v : 0),
    0,
  );
  const since = days.find((d) => d.detail)?.date;
  const profile = get('profile:personal');
  const missingQuestions = sum(
    (d) =>
      d.questions - (d.detail?.questionLanguages?.es ?? 0) - (d.detail?.questionLanguages?.en ?? 0),
  );
  function project(slug: string) {
    const key = 'project/' + slug + ':';
    const views = (lang: string) => sum((d) => d.routes[lang + '/' + slug] ?? 0);
    return {
      es: views('es'),
      en: views('en'),
      questions: sum((d) => d.topics[slug] ?? 0),
      demo: get(key + 'demo'),
      code: get(key + 'code'),
      packagist: get(key + 'packagist'),
      open: get(key + 'case'),
      home: sources[key + 'home'] ?? 0,
      catalog: sources[key + 'catalog'] ?? 0,
      detail: sources[key + 'detail'] ?? 0,
      chat: sources[key + 'chat'] ?? 0,
      esClicks: languages[key + 'es'] ?? 0,
      enClicks: languages[key + 'en'] ?? 0,
    };
  }
  return {
    get,
    profile,
    languages,
    sources,
    project,
    contact,
    projects,
    since,
    missing,
    missingQuestions,
    visits,
    legal,
    questions,
    views,
    clicks,
    chats: sum((d) => d.chats),
    ai: sum((d) => d.ai),
    tokens: sum((d) => d.tokens),
    cost: sum((d) => d.cost),
    avgLatencyMs: questions ? Math.round(sum((d) => d.latencyMs * d.questions) / questions) : 0,
    unknown: sum((d) => d.unknown),
    errors: sum((d) => d.errors),
  };
}
type Interest = ReturnType<typeof interest>;

export function ContactInterest({ stats }: { stats: Interest }) {
  const { get, profile, sources, languages, contact } = stats;
  return (
    <section className="adm-panel adm-usage">
      <div className="adm-panel-head">
        <div>
          <h2 className="adm-panel-title">Contacto y perfiles</h2>
          <p className="adm-panel-desc">
            Las acciones de contacto incluyen correo y LinkedIn. Un clic no confirma un envío.
          </p>
        </div>
      </div>
      <div className="adm-panel-body">
        {stats.since ? (
          <>
            <dl>
              <div>
                <dt>Abrir el correo</dt>
                <dd>{get('profile:email')}</dd>
              </div>
              <div>
                <dt>Copias correctas del correo</dt>
                <dd>{get('profile:copy')}</dd>
              </div>
              <div>
                <dt>LinkedIn</dt>
                <dd>{get('profile:linkedin')}</dd>
              </div>
              <div>
                <dt>
                  <strong>Acciones de contacto</strong>
                </dt>
                <dd>{contact}</dd>
              </div>
              <div>
                <dt>GitHub personal</dt>
                <dd>{profile}</dd>
              </div>
            </dl>
            <p className="adm-panel-desc">
              Incluido GitHub · Perfil {sources['profile:hero'] ?? 0} · Contacto{' '}
              {sources['profile:contact'] ?? 0} · Asistente {sources['profile:chat'] ?? 0} · ES{' '}
              {languages['profile:es'] ?? 0} · EN {languages['profile:en'] ?? 0}
            </p>
            <p className="adm-panel-desc">
              Botones de portada · Hablemos {get('cta:talk')} · Ver proyectos {get('cta:projects')}
            </p>
          </>
        ) : (
          <p className="adm-panel-desc">Sin datos de contacto desglosados en este periodo.</p>
        )}
      </div>
    </section>
  );
}

export function ProjectInterest({ stats, slug }: { stats: Interest; slug: string }) {
  const p = stats.project(slug);
  return (
    <details className="adm-project-preview">
      <summary>
        {p.es + p.en} vistas de ficha · {p.questions} preguntas
        {stats.since ? ' · ' + (p.open + p.demo + p.code + p.packagist) + ' clics' : ''}
      </summary>
      <p>
        Vistas · ES {p.es} · EN {p.en}
      </p>
      {stats.since ? (
        <>
          <p>
            Abrir ficha {p.open} · Demo {p.demo} · Código {p.code} · Packagist {p.packagist}
          </p>
          <p>
            Clics · Portada {p.home} · Catálogo {p.catalog} · Ficha {p.detail} · Asistente {p.chat}
          </p>
          <p>
            Idioma de los clics · ES {p.esClicks} · EN {p.enClicks}
          </p>
        </>
      ) : (
        <p>Sin desglose de clics para este periodo.</p>
      )}
    </details>
  );
}

export function weeks(days: ActivityDay[]) {
  if (days.length < 16) return;
  const baseline = days.slice(0, -15);
  const prev = interest(days.slice(-15, -8)),
    last = interest(days.slice(-8, -1));
  // Require evidence of collection before the first full day. Never fill legacy dimensions with zero.
  if (!baseline.some((d) => d.recorded)) return;
  const detailed = baseline.some((d) => d.detail) && !prev.missing && !last.missing;
  return { prev, last, detailed };
}

export function WeeklyComparison({ days }: { days: MetricDay[] }) {
  const periods = weeks(days);
  const date = (i: number) => formatDayShort(days.at(i)!.date);
  return (
    <details className="adm-comparison">
      <summary>Comparar los últimos 7 días completos con los 7 anteriores</summary>
      {periods ? (
        <>
          <p className="adm-panel-desc">
            Del {date(-15)} al {date(-9)} frente al {date(-8)} – {date(-2)} · Hasta ayer, hora de
            Madrid.
          </p>
          <dl>
            {(
              [
                ['visits', 'Vistas de contenido'],
                ['questions', 'Preguntas'],
                ['contact', 'Acciones de contacto'],
                ['projects', 'Clics en proyectos'],
              ] as const
            ).map(([k, label]) => {
              const before = periods.prev[k],
                after = periods.last[k],
                delta = after - before;
              return (
                <div key={k}>
                  <dt>{label}</dt>
                  <dd>
                    {(k === 'contact' || k === 'projects') && !periods.detailed
                      ? 'Sin datos comparables'
                      : formatInt(before) +
                        ' → ' +
                        formatInt(after) +
                        ' (' +
                        (delta > 0 ? '+' : '') +
                        formatInt(delta) +
                        ')'}
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      ) : (
        <p className="adm-panel-desc">Aún faltan datos para comparar 14 días completos.</p>
      )}
    </details>
  );
}
