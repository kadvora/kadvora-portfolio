import { formatDateTime, formatInt, formatUsd, incidentTitle } from './presentation';
import type { AdminMetrics, MetricDay } from './types';

export function IncidentDetails({ days }: { days: MetricDay[] }) {
  const count = days.reduce((sum, day) => sum + day.errors, 0);
  if (!count) return null;
  return (
    <details className="adm-incidents">
      <summary>
        Ver {formatInt(count)} {count === 1 ? 'incidencia' : 'incidencias'} del periodo
      </summary>
      <p className="adm-panel-desc">
        Agrupadas por día y causa, con la última hora de Madrid. Una incidencia puede terminar con
        una respuesta local.
      </p>
      {days
        .filter((day) => day.errors)
        .reverse()
        .map((day) => {
          const entries = Object.entries(day.incidents ?? {}).sort(
            (a, b) => b[1].lastAt - a[1].lastAt,
          );
          const previous = day.errors - entries.reduce((sum, [, issue]) => sum + issue.count, 0);
          return (
            <div className="adm-issue-day" key={day.date}>
              <strong>{day.date}</strong>
              {entries.map(([code, issue]) => (
                <div key={code}>
                  <span>{incidentTitle(code)}</span>
                  <span className="adm-muted">
                    {formatInt(issue.count)} · {formatDateTime(issue.lastAt)}
                  </span>
                </div>
              ))}
              {previous > 0 && (
                <p>{formatInt(previous)} sin causa registrada en los datos anteriores.</p>
              )}
              {!!day.localFallbacks && (
                <p>Respuestas locales tras un fallo de IA: {formatInt(day.localFallbacks)}</p>
              )}
              {!!day.interrupted && <p>Preguntas interrumpidas: {formatInt(day.interrupted)}</p>}
            </div>
          );
        })}
    </details>
  );
}

export function AssistantUsage({ metrics, budget }: { metrics: AdminMetrics; budget: number }) {
  const { days, spent, budget: cycle } = metrics;
  const pct = budget > 0 ? (spent * 100) / budget : 0;
  const exhausted = metrics.canReserve === false;
  const pctLabel =
    pct > 0 && pct < 0.01 ? '< 0,01' : pct.toLocaleString('es-ES', { maximumFractionDigits: 2 });
  const provider =
    metrics.provider === 'vertex'
      ? 'Vertex AI'
      : metrics.provider === 'openrouter'
        ? 'OpenRouter'
        : 'Modo local';
  const tokens = days.reduce((sum, d) => sum + d.tokens, 0);
  const local = days.reduce((sum, d) => sum + d.local, 0);
  const attempts = days.reduce((sum, d) => sum + d.ai, 0);
  const externalAnswers = days.reduce((sum, d) => sum + (d.externalAnswers ?? 0), 0);
  const fallback = days.reduce((sum, d) => sum + (d.localFallbacks ?? 0), 0);
  const interruptedAI = days.reduce((sum, d) => sum + (d.interruptedAI ?? 0), 0);
  const unclassified = attempts - externalAnswers - fallback - interruptedAI;
  const cost = days.reduce((sum, d) => sum + d.cost, 0);
  return (
    <section className="adm-panel adm-usage" style={{ alignSelf: 'start' }}>
      <div className="adm-panel-head">
        <div>
          <h2 className="adm-panel-title">Consumo del asistente</h2>
          <p className="adm-panel-desc">
            Estimación basada en el uso registrado. La factura se consulta en el proveedor.
          </p>
        </div>
      </div>
      <div className="adm-panel-body adm-stack">
        <div>
          <h3 className="adm-usage-title">Actividad de los últimos 30 días</h3>
          <dl>
            <div>
              <dt>Coste estimado con datos de uso</dt>
              <dd>{formatUsd(cost)}</dd>
            </div>
            <div>
              <dt>Tokens registrados</dt>
              <dd>{formatInt(tokens)}</dd>
            </div>
            <div>
              <dt>Solo local / intentos IA</dt>
              <dd>
                {formatInt(local)} / {formatInt(attempts)}
              </dd>
            </div>
            {externalAnswers + fallback > 0 && (
              <div>
                <dt>Respuestas con IA / respaldo local</dt>
                <dd>
                  {formatInt(externalAnswers)} / {formatInt(fallback)}
                </dd>
              </div>
            )}
            {interruptedAI > 0 && (
              <div>
                <dt>Intentos de IA interrumpidos</dt>
                <dd>{formatInt(interruptedAI)}</dd>
              </div>
            )}
            {unclassified > 0 && (
              <div>
                <dt>Intentos anteriores sin desglose</dt>
                <dd>{formatInt(unclassified)}</dd>
              </div>
            )}
            <div>
              <dt>Proveedor configurado</dt>
              <dd>{provider}</dd>
            </div>
            {metrics.configuredModel && (
              <div>
                <dt>Modelo configurado</dt>
                <dd>{metrics.configuredModel}</dd>
              </div>
            )}
            <div>
              <dt>Último modelo registrado</dt>
              <dd>{metrics.model || 'Sin datos'}</dd>
            </div>
          </dl>
          <IncidentDetails days={days} />
        </div>
        <div className="adm-stack adm-stack--sm">
          <h3 id="adm-cycle" tabIndex={-1} className="adm-usage-title">
            Presupuesto del ciclo de 30 días
          </h3>
          <p className="adm-panel-desc">
            {cycle?.expiresAt
              ? 'Se reinicia el ' + formatDateTime(cycle.expiresAt) + ' (Madrid).'
              : 'Empieza con el primer intento de IA.'}
          </p>
          <div className="adm-row adm-row--between">
            <strong>Comprometido</strong>
            <span className="adm-mono">
              {formatUsd(spent)} / {formatUsd(budget)}
            </span>
          </div>
          <div className="adm-meter" aria-hidden="true">
            <div
              className={`adm-meter-fill adm-meter-fill--${exhausted || pct >= 100 ? 'danger' : pct >= 50 ? 'warn' : 'ok'}`}
              style={{ width: Math.min(100, pct) + '%' }}
            />
          </div>
          <p className="adm-panel-desc">
            {budget > 0
              ? pctLabel + ' % del límite guardado.'
              : 'Presupuesto a cero. Solo respuestas locales.'}
            {budget > 0 &&
              exhausted &&
              ' Sin margen para otra llamada. Se usarán respuestas locales.'}
          </p>
          {cycle && (
            <>
              <dl>
                {(!cycle.legacy || cycle.accounted > 0) && (
                  <div>
                    <dt>Coste contabilizado con desglose</dt>
                    <dd>{formatUsd(cycle.accounted)}</dd>
                  </div>
                )}
                {(!cycle.legacy || cycle.pending > 0) && (
                  <div>
                    <dt>Reservas pendientes ({cycle.pending})</dt>
                    <dd>{formatUsd(cycle.reserved)}</dd>
                  </div>
                )}
                {cycle.legacy > 0 && (
                  <div>
                    <dt>Saldo anterior sin desglose</dt>
                    <dd>{formatUsd(cycle.legacy)}</dd>
                  </div>
                )}
                <div>
                  <dt>Intentos de IA</dt>
                  <dd>
                    {formatInt(cycle.attempts)} / {formatInt(cycle.limit)}
                  </dd>
                </div>
              </dl>
              <p className="adm-panel-desc">
                Se reservan {formatUsd(cycle.hold)} por intento. El coste se redondea al alza a la
                millonésima de dólar. Si falta la confirmación, la reserva cuenta para el límite
                hasta el reinicio. El importe final puede superar la reserva.
                {cycle.legacy > 0 &&
                  ' El saldo anterior ya incluye costes y posibles reservas. No lo sumes a la estimación.'}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
