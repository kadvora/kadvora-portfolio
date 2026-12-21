import { describe, expect, it } from 'vitest';
import { currentSection } from '@/lib/section-index';

describe('Section index', () => {
  const desktop = [0, 620, 1430, 1900, 2370, 2370];

  it('picks the nearest section as the page scrolls in either direction', () => {
    expect(
      [0, 290, 330, 1430, 1630, 1900, 1400, 400, 0].map((y) => currentSection(desktop, y, -1)),
    ).toEqual([0, 0, 1, 2, 2, 3, 2, 1, 0]);
  });

  it('keeps education and contact reachable when they share the final viewport', () => {
    expect(currentSection(desktop, 2370, 4)).toBe(4);
    expect(currentSection(desktop, 2370, 5)).toBe(5);
    expect(currentSection(desktop, 2370, -1)).toBe(5);
  });

  it('handles the shorter published menu and expanded content', () => {
    expect(currentSection([0, 620, 1430, 2500, 2810], 2500, -1)).toBe(3);
    expect(currentSection([0, 620, 1430, 2500, 2810], 2810, 3)).toBe(4);
  });
});
