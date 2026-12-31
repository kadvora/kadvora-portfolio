import { z } from 'zod';
import { baseProfile, catalog } from '../content/loader';
import { getKV } from './kv';

const github = z.string().regex(/^https:\/\/github\.com\/[a-z\d][a-z\d-]{0,38}\/?$/i);
const slugs = z
  .array(z.string().regex(/^[a-z0-9-]+$/))
  .max(500)
  .refine((a) => a.length === new Set(a).size);
export const settingsSchema = z
  .object({
    version: z.number().int().nonnegative(),
    email: z
      .email()
      .max(254)
      .regex(/^[a-z\d._%+-]+@[a-z\d.-]+$/i),
    personalGithub: github,
    github,
    linkedin: z
      .string()
      .max(256)
      .regex(/^https:\/\/(?:www\.)?linkedin\.com\/in\/[\w-]+\/?$/i),
    jobs: z.boolean(),
    freelance: z.boolean(),
    chat: z.boolean(),
    workflow: z.boolean(),
    budget: z.number().min(0).max(100),
    perMinute: z.number().int().min(1).max(60),
    perDay: z.number().int().min(1).max(1000),
    strikes: z.number().int().min(1).max(10),
    banHours: z.number().int().min(1).max(720),
    order: slugs,
    hidden: slugs,
  })
  .strict()
  .refine((s) => s.perMinute <= s.perDay && s.hidden.every((slug) => s.order.includes(slug)));
export type Settings = z.infer<typeof settingsSchema>;
const ids = catalog.map((p) => p.slug);
const releases = new Set(['locksonar', 'kadvora-portfolio']);
const { email, personalGithub, github: organization, linkedin } = baseProfile.links;
export function defaultSettings(): Settings {
  return {
    version: 0,
    email,
    personalGithub,
    github: organization,
    linkedin,
    jobs: true,
    freelance: true,
    chat: true,
    workflow: true,
    budget: 1,
    perMinute: 8,
    perDay: 40,
    strikes: 3,
    banHours: 24,
    order: [...ids],
    hidden: ids.filter((slug) => !releases.has(slug)),
  };
}
export function unavailableSettings(): Settings {
  return {
    ...defaultSettings(),
    jobs: false,
    freelance: false,
    chat: false,
    workflow: false,
    hidden: [...ids],
  };
}

export class Conflict extends Error {}
type Revision = { settings: Settings; at: number; actor: string; action: string; detail: string };
const key = 'settings';
function hasVisibleProject({ order, hidden }: Pick<Settings, 'order' | 'hidden'>) {
  return order.some((id) => !hidden.includes(id));
}
function mergeCatalog(saved?: unknown): Settings {
  if (saved === undefined) return defaultSettings();
  // Only stored revisions may omit this switch. Check visibility before appending releases.
  if (saved && typeof saved === 'object' && !('workflow' in saved)) {
    const selection = z.object({ order: slugs, hidden: slugs }).parse(saved);
    saved = { ...saved, workflow: hasVisibleProject(selection) };
  }
  const valid = settingsSchema.parse(saved);
  const added = ids.filter((id) => !valid.order.includes(id));
  // Keep a deliberately empty portfolio empty. Otherwise append only explicitly
  // released projects to the public list and retain every saved visibility choice.
  const showingProjects = hasVisibleProject(valid);
  return {
    ...valid,
    order: [...valid.order.filter((id) => ids.includes(id)), ...added],
    hidden: [
      ...valid.hidden.filter((id) => ids.includes(id)),
      ...added.filter((id) => !showingProjects || !releases.has(id)),
    ],
  };
}
export async function getSettings(): Promise<Settings> {
  const revisions = await getKV().get<Revision[]>(key);
  return mergeCatalog(revisions?.[0]?.settings);
}

export async function saveSettings(
  actor: string,
  incoming: unknown,
  restore?: number,
  expected?: number,
) {
  const result = await getKV().update<Revision[]>(key, (old) => {
    const history = old ?? [
      {
        settings: defaultSettings(),
        at: Date.now() - 1,
        actor: 'Sistema',
        action: 'Configuración inicial',
        detail: 'Valores del catálogo',
      },
    ];
    const current = mergeCatalog(history[0].settings);
    if (expected !== undefined && expected !== current.version) throw new Conflict();
    const previous = history.find((r) => r.settings.version === restore);
    if (restore !== undefined && !previous) throw new Conflict();
    const next = previous ? mergeCatalog(previous.settings) : settingsSchema.parse(incoming);
    if (
      !previous &&
      (next.version !== current.version ||
        next.order.length !== ids.length ||
        next.order.some((id) => !ids.includes(id)))
    )
      throw new Conflict();
    next.version = current.version + 1;
    const changes = (Object.keys(next) as (keyof Settings)[]).filter(
      (k) => k !== 'version' && JSON.stringify(next[k]) !== JSON.stringify(current[k]),
    );
    if (!changes.length) return history;
    const entry = {
      settings: next,
      at: Date.now(),
      actor,
      action: previous ? 'Restaurar versión ' + restore : 'Guardar configuración',
      detail: changes.join(', '),
    };
    return [entry, ...history].slice(0, 40);
  });
  // A no-op keeps the original history intact, including any pre-workflow revision.
  return mergeCatalog(result[0].settings);
}
export async function history() {
  const rows = (await getKV().get<Revision[]>(key)) ?? [];
  return rows.map(({ settings, ...row }) => ({ ...row, version: settings.version }));
}
