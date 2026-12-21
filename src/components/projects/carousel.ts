export function projectLayout(count: number) {
  if (count < 1) return 'empty';
  if (count === 1) return 'featured';
  return count === 2 ? 'pair' : 'carousel';
}

// Positions are measured in slides. Only the resting position is an integer.
export function wrap(index: number, count: number) {
  return ((index % count) + count) % count;
}

export function distance(index: number, position: number, count: number) {
  const offset = wrap(index - position, count);
  return offset > count / 2 ? offset - count : offset;
}

export function appearance(offset: number) {
  const d = Math.abs(offset);
  return {
    scale: 1 - 0.2 * Math.min(d, 1.5),
    opacity: d <= 1 ? 1 - 0.36 * d : Math.max(0, 0.64 * (3 - 2 * d)),
    details: Math.max(0, 1 - d * 1.6),
  };
}

export function snap(position: number, start: number, velocity: number, threshold = 0.24) {
  const delta = position - start;
  const nearest = Math.round(position);
  if (nearest !== Math.round(start)) {
    return Math.abs(velocity) > 0.7 ? Math.round(position + Math.sign(velocity) * 0.28) : nearest;
  }
  if (Math.abs(velocity) > 0.7) {
    return Math.sign(velocity) * delta >= -0.12 ? nearest + Math.sign(velocity) : nearest;
  }
  return Math.abs(delta) > threshold ? nearest + Math.sign(delta) : nearest;
}

// Cubic Hermite interpolation in slide units. Constrain the incoming slope to
// keep motion monotone even if a flick ends very close to the snap point.
export function createMotion(
  from: number,
  to: number,
  speed: number,
  { button = false, reduced = false }: { button?: boolean; reduced?: boolean } = {},
) {
  const delta = to - from;
  const normalDuration = button ? 540 : 420 + 560 * Math.min(Math.abs(delta), 0.75);
  // Keep the user's drag visually continuous even with reduced motion.
  // Drop the inertial push and cap the return instead of skipping its frames.
  const duration = reduced ? Math.min(560, normalDuration) : normalDuration;
  const slope = delta && !reduced ? Math.max(0, Math.min(2.4, (speed * duration) / (1000 * delta))) : 0;
  return { from, to, duration, slope };
}

export function sampleMotion(move: ReturnType<typeof createMotion>, elapsed: number) {
  const { from, to, duration, slope } = move;
  const t = Math.max(0, elapsed / duration);
  if (t >= 1 || from === to) return { position: to, velocity: 0 };
  const progress = t * t * (3 - 2 * t) + slope * t * (1 - t) ** 2;
  const derivative = (1 - t) * (6 * t + slope * (1 - 3 * t));
  return {
    position: from + (to - from) * progress,
    velocity: ((to - from) * derivative * 1000) / duration,
  };
}
