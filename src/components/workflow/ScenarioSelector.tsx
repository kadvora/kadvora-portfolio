import { useEffect, useLayoutEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { ActiveLocale } from '@/lib/schemas/content';
import type { WorkflowScenario } from '@/lib/workflow/schema';

interface Props {
  scenarios: WorkflowScenario[];
  activeId: string;
  locale: ActiveLocale;
  label: string;
  compact: boolean;
  onSelect: (scenarioId: string) => void;
}

export function ScenarioSelector({
  scenarios,
  activeId,
  locale,
  label,
  compact,
  onSelect,
}: Props) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, scenarios.findIndex((s) => s.id === activeId)),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const labelId = useId();

  const [placement, setPlacement] = useState({ above: false, height: 320 });

  useLayoutEffect(() => {
    if (!compact || !open) return;
    const position = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 16;
      const above = rect.top - 73 - 16;
      const flip = below < 220 && above > below;
      setPlacement({ above: flip, height: Math.max(0, Math.min(360, flip ? above : below)) });
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position);
    };
  }, [open, compact]);

  useEffect(() => {
    if (!open) return;
    const option = document.getElementById(`${listId}-${scenarios[activeIndex].id}`);
    const list = option?.parentElement;
    if (!option || !list) return;
    const bottom = option.offsetTop + option.offsetHeight;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [activeIndex, listId, open, scenarios]);

  const current = scenarios.find((s) => s.id === activeId) ?? scenarios[0];

  useEffect(() => {
    const idx = scenarios.findIndex((s) => s.id === activeId);
    if (idx >= 0) setActiveIndex(idx);
  }, [activeId, scenarios]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open]);

  if (!compact) {
    return (
      <div
        role="group"
        aria-label={label}
        className="inline-flex items-stretch gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1"
      >
        {scenarios.map((scenario) => {
          const selected = scenario.id === activeId;
          return (
            <button
              key={scenario.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(scenario.id)}
              className={[
                'min-h-11 rounded-lg px-2.5 py-2 text-center text-xs xl:text-sm font-medium leading-snug transition-colors',
                selected
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                  : 'text-[var(--fg-muted)] hover:bg-[var(--elevated)] hover:text-[var(--fg)]',
              ].join(' ')}
            >
              {scenario.label[locale]}
            </button>
          );
        })}
      </div>
    );
  }

  const activeOption = scenarios[activeIndex] ?? current;

  const commitSelection = (scenarioId: string) => {
    onSelect(scenarioId);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      if (!open) {
        setOpen(true);
      } else {
        setActiveIndex((prev) => (prev + 1) % scenarios.length);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!open) {
        setOpen(true);
      } else {
        setActiveIndex((prev) => (prev - 1 + scenarios.length) % scenarios.length);
      }
    } else if (event.key === 'Home' && open) {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(0);
    } else if (event.key === 'End' && open) {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(scenarios.length - 1);
    } else if ((event.key === 'Enter' || event.key === ' ') && open) {
      event.preventDefault();
      event.stopPropagation();
      commitSelection(activeOption.id);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === 'Tab' && open) {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className="relative w-full" data-themed-dropdown>
      <span id={labelId} className="sr-only">
        {label}
      </span>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${activeOption.id}` : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-left text-sm font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--elevated)]"
      >
        <span className="min-w-0 flex-1 truncate">{current.label[locale]}</span>
        <ChevronDown
          size={16}
          aria-hidden={true}
          className={[
            'shrink-0 text-[var(--accent-text)] transition-transform duration-150',
            open ? 'rotate-180' : '',
          ].join(' ')}
        />
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          style={{ maxHeight: placement.height }}
          className={`absolute inset-x-0 z-30 overflow-y-auto overscroll-contain rounded-xl border border-[var(--border-strong)] bg-[var(--elevated)] p-1.5 shadow-[var(--shadow-floating)] ${placement.above ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]'}`}
        >
          {scenarios.map((scenario, idx) => {
            const isSelected = scenario.id === activeId;
            const isActive = idx === activeIndex;
            return (
              <li
                key={scenario.id}
                id={`${listId}-${scenario.id}`}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => commitSelection(scenario.id)}
                className={[
                  'flex min-h-11 cursor-pointer items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
                  isActive
                    ? 'bg-[var(--accent-tint)] text-[var(--fg)] ring-2 ring-[var(--accent)]'
                    : 'text-[var(--fg)] hover:bg-[var(--surface)]',
                ].join(' ')}
              >
                <span className="min-w-0 flex-1">
                  <span className={['block leading-snug', isSelected ? 'font-semibold text-[var(--accent-text)]' : 'font-medium'].join(' ')}>
                    {scenario.label[locale]}
                  </span>
                  <span className="mt-0.5 hidden text-xs leading-snug sm:block text-[var(--fg-muted)]">
                    {scenario.summary[locale]}
                  </span>
                </span>
                {isSelected && (
                  <Check
                    size={16}
                    aria-hidden={true}
                    className="mt-0.5 shrink-0 text-[var(--accent-text)]"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
