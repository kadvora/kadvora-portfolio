import { useId, useState } from 'react';
import { ArrowDown, ArrowUp, ChartNoAxesColumn, Eye, ExternalLink } from 'lucide-react';
import type { AdminProject } from './types';
import type { interest } from './Interest';
import { formatInt } from './presentation';

type Stats = ReturnType<typeof interest>;
type Activity = ReturnType<Stats['project']>;
type Props = {
  projects: AdminProject[];
  stats: Stats;
  hidden: string[];
  savedHidden: string[];
  onMove: (slug: string, direction: -1 | 1) => void;
  onToggle: (slug: string) => void;
};

function totals(p: Activity) {
  return [p.es + p.en, p.questions, p.open + p.demo + p.code + p.packagist];
}

function Split({ title, values }: { title: string; values: Record<string, number> }) {
  const total = Object.values(values).reduce((a, b) => a + b, 0);
  return (
    <section>
      <h4>{title}</h4>
      <dl>
        {Object.entries(values).map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <span className="adm-project-track" aria-hidden="true">
                <span style={{ width: (total ? (100 * count) / total : 0) + '%' }} />
              </span>
              {formatInt(count)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ProjectRow({
  project,
  position,
  last,
  activity,
  measured,
  visible,
  published,
  onMove,
  onToggle,
}: {
  project: AdminProject;
  position: number;
  last: boolean;
  activity: Activity;
  measured: boolean;
  visible: boolean;
  published: boolean;
  onMove: Props['onMove'];
  onToggle: Props['onToggle'];
}) {
  const [panel, setPanel] = useState<'stats' | 'preview' | null>(null);
  const id = useId();
  const { slug, title } = project;
  const p = activity;
  const counts = totals(p);
  return (
    <article className="adm-project" aria-labelledby={id + '-title'}>
      <div className="adm-project-row">
        <div className="adm-project-name">
          <h3 id={id + '-title'}>{title}</h3>
          {project.stage === 'development' && <span className="adm-pill">En desarrollo</span>}
          <div className="adm-project-tools">
            <button
              type="button"
              aria-expanded={panel === 'stats'}
              aria-controls={id + '-stats'}
              onClick={() => setPanel(panel === 'stats' ? null : 'stats')}
            >
              <ChartNoAxesColumn size={15} aria-hidden="true" />
              Desglose
            </button>
            <button
              type="button"
              aria-expanded={panel === 'preview'}
              aria-controls={id + '-preview'}
              onClick={() => setPanel(panel === 'preview' ? null : 'preview')}
            >
              <Eye size={15} aria-hidden="true" />
              Vista previa
            </button>
          </div>
        </div>
        <dl className="adm-project-counts">
          {['Vistas de ficha', 'Preguntas', 'Clics'].map((label, i) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {i === 2 && !measured ? (
                  <span aria-label="Sin desglose">—</span>
                ) : (
                  formatInt(counts[i])
                )}
              </dd>
            </div>
          ))}
        </dl>
        <div className="adm-project-controls">
          <div className="adm-order-btns" role="group" aria-label={'Orden de ' + title}>
            <button
              type="button"
              className="adm-btn adm-btn--sm adm-btn--icon"
              onClick={() => onMove(slug, -1)}
              disabled={position === 1}
              aria-label={'Subir ' + title}
            >
              <ArrowUp size={15} />
            </button>
            <span className="adm-project-position" aria-label={'Posición ' + position}>
              {position}
            </span>
            <button
              type="button"
              className="adm-btn adm-btn--sm adm-btn--icon"
              onClick={() => onMove(slug, 1)}
              disabled={last}
              aria-label={'Bajar ' + title}
            >
              <ArrowDown size={15} />
            </button>
          </div>
          <label className="adm-row">
            <span className="adm-text-sm">{visible ? 'Visible' : 'Oculto'}</span>
            <button
              type="button"
              role="switch"
              aria-checked={visible}
              aria-label={'Mostrar ' + title + ' en el sitio público'}
              className="adm-switch"
              onClick={() => onToggle(slug)}
            >
              <span className="adm-switch-thumb" />
            </button>
          </label>
        </div>
      </div>
      <div id={id + '-stats'} hidden={panel !== 'stats'}>
        <div className="adm-project-detail">
          <Split title="Vistas de ficha" values={{ Español: p.es, Inglés: p.en }} />
          {measured ? (
            <>
              <Split
                title="Destino del clic"
                values={{ Ficha: p.open, Demo: p.demo, Código: p.code, Packagist: p.packagist }}
              />
              <Split
                title="Origen del clic"
                values={{
                  Portada: p.home,
                  Catálogo: p.catalog,
                  Ficha: p.detail,
                  Asistente: p.chat,
                }}
              />
              <Split title="Idioma del clic" values={{ Español: p.esClicks, Inglés: p.enClicks }} />
            </>
          ) : (
            <p className="adm-panel-desc">Sin desglose de clics en este periodo.</p>
          )}
        </div>
      </div>
      <div id={id + '-preview'} hidden={panel !== 'preview'}>
        <div className="adm-project-detail adm-project-preview">
          {(['es', 'en'] as const).map((lang) => (
            <section key={lang}>
              <h4>{lang === 'es' ? 'Español' : 'Inglés'}</h4>
              <p lang={lang}>{project.summary[lang]}</p>
              {published && (
                <a
                  href={project.url + '/' + lang + '/projects/' + slug + '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {lang === 'es' ? 'Abrir ficha en español' : 'Abrir ficha en inglés'}{' '}
                  <ExternalLink size={13} aria-hidden="true" />
                  <span className="adm-sr-only"> (nueva pestaña)</span>
                </a>
              )}
            </section>
          ))}
        </div>
      </div>
    </article>
  );
}

export function ProjectList({ projects, stats, hidden, savedHidden, onMove, onToggle }: Props) {
  return (
    <>
      {projects.map((project, index) => (
        <ProjectRow
          key={project.slug}
          project={project}
          position={index + 1}
          last={index === projects.length - 1}
          visible={!hidden.includes(project.slug)}
          published={!savedHidden.includes(project.slug)}
          activity={stats.project(project.slug)}
          measured={!!stats.since}
          onMove={onMove}
          onToggle={onToggle}
        />
      ))}
      <p className="adm-project-footnote">
        Las vistas cuentan aperturas de la página del proyecto. Las preguntas se atribuyen al tema
        que identificó el asistente. Los clics incluyen ficha, demo, código y paquete.
        {!stats.since && ' El guion indica que aún no hay desglose de clics.'}
      </p>
    </>
  );
}
