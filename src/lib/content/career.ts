import type { ActiveLocale, Profile } from '@/lib/schemas/content';

export function careerDate(value: string, locale: ActiveLocale) {
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value + '-01T00:00:00Z'));
}

export function careerSummary(profile: Profile, locale: ActiveLocale, present: string) {
  return profile.career
    .map((job) => {
      const end = job.end ? careerDate(job.end, locale) : present;
      const period = `${careerDate(job.start, locale)} – ${end}`;
      return `**${job.company}** · ${job.role[locale]} (${period}) · ${job.location[locale]}`;
    })
    .join('\n\n');
}
