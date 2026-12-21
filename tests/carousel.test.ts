import { describe, expect, it } from 'vitest';
import {
  projectLayout,
  appearance,
  distance,
  snap,
  wrap,
  createMotion,
  sampleMotion,
} from '@/components/projects/carousel';

describe('Project carousel', () => {
  it('uses the carousel only when the two neighbours are distinct', () => {
    expect([0, 1, 2, 3, 6].map(projectLayout)).toEqual([
      'empty', 'featured', 'pair', 'carousel', 'carousel',
    ]);
  });

  it('keeps the previous and next neighbours next to the center across the seam', () => {
    expect(distance(5, 0, 6)).toBe(-1);
    expect(distance(0, 5, 6)).toBe(1);
    expect(distance(0, 5.75, 6)).toBe(0.25);
    expect(distance(5, -0.25, 6)).toBe(-0.75);
    expect(wrap(-13, 6)).toBe(5);
    expect(wrap(13, 6)).toBe(1);
  });

  it.each([2, 3, 6, 24])('interpolates scale continuously for %i projects', (count) => {
    for (let frame = 0; frame <= 20; frame++) {
      const t = frame / 20;
      const outgoing = appearance(distance(count - 1, count - 1 + t, count));
      const incoming = appearance(distance(0, count - 1 + t, count));
      expect(outgoing.scale).toBeCloseTo(1 - 0.2 * t);
      expect(incoming.scale).toBeCloseTo(0.8 + 0.2 * t);
      expect(incoming.opacity).toBeCloseTo(0.64 + 0.36 * t);
    }
    expect(appearance(1.5).opacity).toBe(0);
  });

  it('snaps short, slow drags back but advances on an intentional flick', () => {
    expect(snap(0.15, 0, 0)).toBe(0);
    expect(snap(0.3, 0, 0)).toBe(1);
    expect(snap(0.1, 0, 1)).toBe(1);
    expect(snap(-0.1, 0, -1)).toBe(-1);
    expect(snap(0.2, 0, -1)).toBe(0);
    expect(snap(2.2, 0, 0)).toBe(2);
  });
});

describe('Carousel release', () => {
  it('eases out of a held half-drag and arrives at rest without a final jump', () => {
    const move = createMotion(0.5, 1, 0);
    expect(move.duration).toBeCloseTo(700);
    expect(sampleMotion(move, 0)).toEqual({ position: 0.5, velocity: 0 });
    expect(sampleMotion(move, 100).position).toBeLessThan(0.55);
    expect(sampleMotion(move, 200).position).toBeLessThan(0.65);
    expect(sampleMotion(move, 350).position).toBeCloseTo(0.75);
    expect(sampleMotion(move, 699).position).toBeCloseTo(1, 4);
    expect(sampleMotion(move, 700)).toEqual({ position: 1, velocity: 0 });
  });

  it.each([0, 0.8, 3, 10, -2])(
    'settles in either direction without overshooting at speed %s',
    (speed) => {
      for (const direction of [-1, 1]) {
        const move = createMotion(0, direction * 0.4, speed * direction);
        let previous = 0;
        for (let ms = 0; ms < move.duration + 16; ms += 16) {
          const { position } = sampleMotion(move, ms);
          expect(position * direction).toBeGreaterThanOrEqual(previous);
          expect(position * direction).toBeLessThanOrEqual(0.4);
          previous = position * direction;
        }
      }
    },
  );

  it('keeps the speed of a moving release and handles an already centered project', () => {
    expect(sampleMotion(createMotion(1.3, 2, 1.2), 0).velocity).toBeCloseTo(1.2);
    expect(sampleMotion(createMotion(2, 2, 1), 0)).toEqual({ position: 2, velocity: 0 });
  });
});

describe('Release captured at 30 fps', () => {
  it.each([false, true])('animates the entire remaining distance (reduced motion: %s)', (reduced) => {
    // The recording jumps from 53% of a step to 100% in a single frame.
    for (const [from, to] of [
      [4.53, 5],
      [1.47, 1],
      [5.53, 6],
      [0.47, 0],
    ]) {
      const motion = createMotion(from, to, 0, { reduced });
      const frames = Array.from(
        { length: 31 },
        (_, i) => sampleMotion(motion, (i * 1000) / 30).position,
      );
      expect(frames[0]).toBe(from);
      expect(frames.at(-1)).toBe(to);
      const steps = frames.slice(1).map((value, i) => (value - frames[i]) / (to - from));
      expect(steps.filter((step) => step > 0).length).toBeGreaterThanOrEqual(15);
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...steps)).toBeLessThan(0.1);
    }
  });

  it('removes fling inertia in reduced mode while retaining the centering transition', () => {
    const move = createMotion(0.53, 1, 2.2, { reduced: true });
    expect(sampleMotion(move, 0).velocity).toBe(0);
    expect(move.duration).toBeGreaterThanOrEqual(500);
    expect(move.duration).toBeLessThan(createMotion(0.53, 1, 0).duration);
    expect(sampleMotion(move, move.duration / 2).position).toBeCloseTo(0.765);
  });
});
