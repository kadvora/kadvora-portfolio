import { useMemo, useState } from 'react';
import { Activity, Bot, Server } from 'lucide-react';
import type { MetricDay, HealthItem } from './types';
import {
  formatDateTime,
  formatDayShort,
  formatUsd,
  formatInt,
  classifyHealth,
} from './presentation';

export function ActivityChart({ days }: { days: MetricDay[] }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const activeIdx =
    selectedIndex !== null && selectedIndex < days.length
      ? selectedIndex
      : days.length > 0
        ? days.length - 1
        : null;
  const activeDay = activeIdx !== null ? days[activeIdx] : null;

  if (days.length === 0) {
    return (
      <div className="adm-empty">
        <Activity size={22} />
        <p className="adm-empty-title">Sin actividad registrada en este periodo</p>
        <p className="adm-empty-desc">
          Las vistas, clics y sesiones del asistente aparecerán aquí conforme lleguen eventos.
        </p>
      </div>
    );
  }

  const width = 640;
  const height = 216;
  const padL = 42;
  const padR = 12;
  const padT = 14;
  const padB = 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxVal = Math.max(1, ...days.map((d) => Math.max(d.views, d.clicks, d.chats, d.questions)));
  const ticks = [0, Math.round(maxVal / 2), maxVal];
  const slotW = innerW / days.length;
  const barGroupW = Math.min(28, Math.max(6, slotW * 0.72));
  const barW = Math.max(2, barGroupW / 3 - 1);
  const labelEvery = days.length > 14 ? 5 : days.length > 8 ? 2 : 1;

  return (
    <div className="adm-chart-box">
      <div className="adm-chart-readout">
        <div className="adm-row">
          <strong className="adm-mono">{activeDay ? activeDay.date : '—'}</strong>
          {activeDay ? (
            <>
              <span className="adm-muted">·</span>
              <span>
                Vistas: <strong className="adm-mono">{formatInt(activeDay.views)}</strong>
              </span>
              <span>
                Clics: <strong className="adm-mono">{formatInt(activeDay.clicks)}</strong>
              </span>
              <span>
                Chats: <strong className="adm-mono">{formatInt(activeDay.chats)}</strong>
              </span>
              <span>
                Preguntas: <strong className="adm-mono">{formatInt(activeDay.questions)}</strong>
              </span>
            </>
          ) : null}
        </div>
        <div className="adm-chart-legend" aria-hidden="true">
          <span className="adm-legend-item">
            <span className="adm-legend-swatch" style={{ backgroundColor: '#f5f3ef' }} />
            Vistas
          </span>
          <span className="adm-legend-item">
            <span className="adm-legend-swatch" style={{ backgroundColor: '#d97706' }} />
            Clics
          </span>
          <span className="adm-legend-item">
            <span className="adm-legend-swatch" style={{ backgroundColor: '#4ade80' }} />
            Chats
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="adm-chart-svg"
        role="img"
        aria-label={`Actividad diaria de los últimos ${days.length} días`}
      >
        {ticks.map((tick, idx) => {
          const y = padT + innerH - (tick / maxVal) * innerH;
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#26262e"
                strokeDasharray={tick === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="#9e9ca6"
                fontSize="10"
                fontFamily="var(--adm-font-mono)"
              >
                {formatInt(tick)}
              </text>
            </g>
          );
        })}

        {days.map((day, idx) => {
          const slotX = padL + idx * slotW;
          const groupX = slotX + (slotW - barGroupW) / 2;
          const hViews = (day.views / maxVal) * innerH;
          const hClicks = (day.clicks / maxVal) * innerH;
          const hChats = (day.chats / maxVal) * innerH;
          const isSelected = idx === activeIdx;
          const showLabel = idx % labelEvery === 0 || idx === days.length - 1;

          return (
            <g
              key={day.date}
              className={`adm-chart-col${isSelected ? ' adm-chart-col--active' : ''}`}
              tabIndex={0}
              role="button"
              aria-label={`${day.date}: ${day.views} vistas, ${day.clicks} clics, ${day.chats} chats`}
              onMouseEnter={() => setSelectedIndex(idx)}
              onFocus={() => setSelectedIndex(idx)}
              onClick={() => setSelectedIndex(idx)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedIndex(idx);
                }
              }}
            >
              <rect
                className="adm-chart-hit"
                x={slotX}
                y={padT}
                width={slotW}
                height={innerH}
                fill="transparent"
                rx="4"
              />
              <rect
                x={groupX}
                y={padT + innerH - hViews}
                width={barW}
                height={Math.max(day.views > 0 ? 2 : 0, hViews)}
                fill="#f5f3ef"
                rx="2"
              />
              <rect
                x={groupX + barW + 1}
                y={padT + innerH - hClicks}
                width={barW}
                height={Math.max(day.clicks > 0 ? 2 : 0, hClicks)}
                fill="#d97706"
                rx="2"
              />
              <rect
                x={groupX + (barW + 1) * 2}
                y={padT + innerH - hChats}
                width={barW}
                height={Math.max(day.chats > 0 ? 2 : 0, hChats)}
                fill="#4ade80"
                rx="2"
              />
              {showLabel ? (
                <text
                  x={slotX + slotW / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isSelected ? '#f5f3ef' : '#9e9ca6'}
                  fontSize="10"
                  fontFamily="var(--adm-font-mono)"
                >
                  {formatDayShort(day.date)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function AssistantChart({ days }: { days: MetricDay[] }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const activeIdx =
    selectedIndex !== null && selectedIndex < days.length
      ? selectedIndex
      : days.length > 0
        ? days.length - 1
        : null;
  const activeDay = activeIdx !== null ? days[activeIdx] : null;

  if (days.length === 0) {
    return (
      <div className="adm-empty">
        <Bot size={22} />
        <p className="adm-empty-title">Sin respuestas del asistente en este periodo</p>
        <p className="adm-empty-desc">
          El reparto entre respuestas locales, IA, sin resolver, errores y coste diario aparecerá
          aquí.
        </p>
      </div>
    );
  }

  const width = 640;
  const height = 216;
  const padL = 42;
  const padR = 12;
  const padT = 14;
  const padB = 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const totals = days.map((d) => d.local + d.ai + d.unknown + d.errors);
  const maxVal = Math.max(1, ...totals);
  const ticks = [0, Math.round(maxVal / 2), maxVal];
  const slotW = innerW / days.length;
  const barW = Math.min(26, Math.max(6, slotW * 0.6));
  const labelEvery = days.length > 14 ? 5 : days.length > 8 ? 2 : 1;

  return (
    <div className="adm-chart-box">
      <div className="adm-chart-readout">
        <div className="adm-row">
          <strong className="adm-mono">{activeDay ? activeDay.date : '—'}</strong>
          {activeDay ? (
            <>
              <span className="adm-muted">·</span>
              <span>
                Local: <strong className="adm-mono">{formatInt(activeDay.local)}</strong>
              </span>
              <span>
                IA: <strong className="adm-mono">{formatInt(activeDay.ai)}</strong>
              </span>
              <span>
                Sin resolver: <strong className="adm-mono">{formatInt(activeDay.unknown)}</strong>
              </span>
              <span>
                Errores: <strong className="adm-mono">{formatInt(activeDay.errors)}</strong>
              </span>
              <span>
                Coste: <strong className="adm-mono">{formatUsd(activeDay.cost)}</strong>
              </span>
              <span>
                Tokens: <strong className="adm-mono">{formatInt(activeDay.tokens)}</strong>
              </span>
              <span>
                Latencia: <strong className="adm-mono">{formatInt(activeDay.latencyMs)} ms</strong>
              </span>
            </>
          ) : null}
        </div>
        <div className="adm-chart-legend" aria-hidden="true">
          <span className="adm-legend-item">
            <span className="adm-legend-swatch" style={{ backgroundColor: '#4ade80' }} />
            Local
          </span>
          <span className="adm-legend-item">
            <span className="adm-legend-swatch" style={{ backgroundColor: '#d97706' }} />
            IA
          </span>
          <span className="adm-legend-item">
            <span className="adm-legend-swatch" style={{ backgroundColor: '#94a3b8' }} />
            Sin resolver
          </span>
          <span className="adm-legend-item">
            <span className="adm-legend-swatch" style={{ backgroundColor: '#f87171' }} />
            Errores
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="adm-chart-svg"
        role="img"
        aria-label={`Respuestas del asistente en los últimos ${days.length} días`}
      >
        {ticks.map((tick, idx) => {
          const y = padT + innerH - (tick / maxVal) * innerH;
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#26262e"
                strokeDasharray={tick === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="#9e9ca6"
                fontSize="10"
                fontFamily="var(--adm-font-mono)"
              >
                {formatInt(tick)}
              </text>
            </g>
          );
        })}

        {days.map((day, idx) => {
          const slotX = padL + idx * slotW;
          const x = slotX + (slotW - barW) / 2;
          const hLocal = (day.local / maxVal) * innerH;
          const hAi = (day.ai / maxVal) * innerH;
          const hUnknown = (day.unknown / maxVal) * innerH;
          const hErrors = (day.errors / maxVal) * innerH;

          let currentY = padT + innerH;
          const yLocal = currentY - hLocal;
          currentY = yLocal;
          const yAi = currentY - hAi;
          currentY = yAi;
          const yUnknown = currentY - hUnknown;
          currentY = yUnknown;
          const yErrors = currentY - hErrors;

          const isSelected = idx === activeIdx;
          const showLabel = idx % labelEvery === 0 || idx === days.length - 1;

          return (
            <g
              key={day.date}
              className={`adm-chart-col${isSelected ? ' adm-chart-col--active' : ''}`}
              tabIndex={0}
              role="button"
              aria-label={`${day.date}: ${day.local} locales, ${day.ai} IA, ${day.unknown} sin resolver, ${day.errors} errores, coste ${formatUsd(day.cost)}`}
              onMouseEnter={() => setSelectedIndex(idx)}
              onFocus={() => setSelectedIndex(idx)}
              onClick={() => setSelectedIndex(idx)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedIndex(idx);
                }
              }}
            >
              <rect
                className="adm-chart-hit"
                x={slotX}
                y={padT}
                width={slotW}
                height={innerH}
                fill="transparent"
                rx="4"
              />
              {hLocal > 0 ? (
                <rect x={x} y={yLocal} width={barW} height={hLocal} fill="#4ade80" rx="1" />
              ) : null}
              {hAi > 0 ? (
                <rect x={x} y={yAi} width={barW} height={hAi} fill="#d97706" rx="1" />
              ) : null}
              {hUnknown > 0 ? (
                <rect x={x} y={yUnknown} width={barW} height={hUnknown} fill="#94a3b8" rx="1" />
              ) : null}
              {hErrors > 0 ? (
                <rect x={x} y={yErrors} width={barW} height={hErrors} fill="#f87171" rx="1" />
              ) : null}
              {showLabel ? (
                <text
                  x={slotX + slotW / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isSelected ? '#f5f3ef' : '#9e9ca6'}
                  fontSize="10"
                  fontFamily="var(--adm-font-mono)"
                >
                  {formatDayShort(day.date)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function BreakdownCard({
  title,
  emptyText,
  record,
  monoLabels = false,
}: {
  title: string;
  emptyText: string;
  record: Record<string, number>;
  monoLabels?: boolean;
}) {
  const entries = useMemo(
    () =>
      Object.entries(record)
        .filter(([, count]) => Number.isFinite(count) && count > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8),
    [record],
  );
  const max = entries.length > 0 ? entries[0][1] : 1;

  return (
    <section className="adm-panel">
      <div className="adm-panel-head">
        <h3 className="adm-panel-title">{title}</h3>
      </div>
      <div className="adm-panel-body">
        {entries.length === 0 ? (
          <p className="adm-muted adm-text-sm" style={{ margin: 0 }}>
            {emptyText}
          </p>
        ) : (
          <div className="adm-breakdown">
            {entries.map(([key, value]) => (
              <div key={key} className="adm-breakdown-row">
                <div className="adm-breakdown-head">
                  <span
                    className={`adm-breakdown-label${monoLabels ? ' adm-mono' : ''}`}
                    title={key}
                  >
                    {key}
                  </span>
                  <span className="adm-breakdown-val">{formatInt(value)}</span>
                </div>
                <div className="adm-breakdown-track" aria-hidden="true">
                  <div
                    className="adm-breakdown-bar"
                    style={{ width: `${Math.max(4, Math.round((value / max) * 100))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function HealthList({ items }: { items: HealthItem[] }) {
  if (items.length === 0) {
    return (
      <div className="adm-empty">
        <Server size={20} />
        <p className="adm-empty-title">Sin comprobaciones de servicios todavía</p>
        <p className="adm-empty-desc">
          El estado de Firestore, el clasificador de IA y la capa web aparecerá cuando el servidor
          registre lecturas.
        </p>
      </div>
    );
  }

  return (
    <div className="adm-list">
      {items.map((item, idx) => {
        const info = classifyHealth(item.status);
        const pillClass =
          info.tone === 'ok'
            ? 'adm-pill adm-pill--ok'
            : info.tone === 'warn'
              ? 'adm-pill adm-pill--warn'
              : info.tone === 'danger'
                ? 'adm-pill adm-pill--danger'
                : 'adm-pill';

        return (
          <div key={`${item.name}-${idx}`} className="adm-list-row">
            <div style={{ flex: '1 1 16rem', minWidth: 0 }}>
              <div className="adm-row">
                <strong>{item.name}</strong>
                <span className={pillClass}>
                  <span className="adm-dot" aria-hidden="true" />
                  {info.label}
                </span>
              </div>
              {item.detail ? (
                <p
                  className="adm-muted adm-text-sm"
                  style={{ margin: '0.25rem 0 0', wordBreak: 'break-word' }}
                >
                  {item.detail}
                </p>
              ) : null}
            </div>
            <div className="adm-text-sm adm-muted adm-mono" title="Última comprobación">
              {formatDateTime(item.at)}
            </div>
          </div>
        );
      })}
    </div>
  );
}
