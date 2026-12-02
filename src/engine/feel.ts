import type { AttackHeight, MoveCategory, MoveHitbox } from '../types/game';
import { FIGHTER_HURT_STAND_H } from './constants';

/**
 * Standing strikes were authored against the old chest-height poses. The painted
 * fist and boot land at the head, so boxes whose center still sits in the chest
 * band are lifted until they overlap the head of the standing hurtbox.
 * Lows, air, and crouching strikes stay where they were authored.
 */
export const HEAD_STRIKE_CENTER = -200;
export const HEAD_STRIKE_LIFT_MAX = 78;

export function alignStrikeHitbox(
  hb: MoveHitbox,
  opts: { height: AttackHeight; crouching: boolean; airborne: boolean }
): MoveHitbox {
  if (opts.crouching || opts.airborne) return hb;
  if (opts.height !== 'mid' && opts.height !== 'high' && opts.height !== 'overhead') return hb;
  const center = hb.oy + hb.h / 2;
  // Already at the head, or a deliberate low-body "mid" (string low kicks).
  if (center <= -188 || center > -100) return hb;
  // Positive distance from the chest center up to the head. oy grows more negative.
  const lift = Math.min(HEAD_STRIKE_LIFT_MAX, center - HEAD_STRIKE_CENTER);
  let oy = hb.oy - lift;
  // Keep at least a 16px overlap with the standing hurtbox so the strike still connects.
  const minBottom = -FIGHTER_HURT_STAND_H + 16;
  if (oy + hb.h < minBottom) oy = minBottom - hb.h;
  return { ...hb, oy };
}

/** Stronger freeze on launchers and throws; lights stay short so jabs don't hitch. */
export function hitstopFramesFor(move: {
  damage: number;
  launch?: boolean;
  hardKnockdown?: boolean;
  category?: MoveCategory | string;
}): number {
  if (move.category === 'throw') return 9;
  if (move.hardKnockdown || move.launch) return 8;
  if (move.damage >= 70) return 6;
  return 4;
}

export function hitstopForBlock(kind: 'blocked' | 'flawless_block' | 'up_block'): number {
  if (kind === 'flawless_block') return 8;
  if (kind === 'up_block') return 7;
  return 4;
}

export function shakeForHit(move: { damage: number; launch?: boolean; hardKnockdown?: boolean }): number {
  if (move.hardKnockdown || move.launch) return 11;
  if (move.damage >= 70) return 7.5;
  return 4.2;
}

export function shakeForBlock(kind: 'blocked' | 'flawless_block' | 'up_block'): number {
  if (kind === 'flawless_block') return 6.5;
  if (kind === 'up_block') return 5.5;
  return 3.4;
}

/** Smooth decay so a hit rumbles through the freeze instead of dying in a few harsh steps. */
export function decayShake(intensity: number): number {
  if (intensity <= 0) return 0;
  const next = intensity * 0.88;
  return next < 0.3 ? 0 : next;
}

/** Directional shake. `frame` advances even during hit-stop, so the hit vibrates while frozen. */
export function sampleShake(intensity: number, frame: number): { x: number; y: number } {
  if (intensity < 0.2) return { x: 0, y: 0 };
  return {
    x: Math.sin(frame * 1.37) * intensity,
    y: Math.cos(frame * 1.91) * intensity * 0.55,
  };
}

/**
 * Grounded knockback eases out: a fast shove, then a short glide.
 * Airborne knockback barely decays so juggles still travel.
 */
export function decayKnockback(vx: number, airborne: boolean): number {
  if (airborne) return vx * 0.988;
  const speed = Math.abs(vx);
  const friction = speed > 7 ? 0.74 : speed > 3.2 ? 0.84 : 0.91;
  return vx * friction;
}

/** Initial grounded hit slide, before friction. A little extra so the ease-out still covers ground. */
export const KNOCKBACK_POP = 1.18;

/** Red health-trail chase. Fast while the gap is wide, then eases so the drain reads. */
export function drainTrail(trail: number, health: number): number {
  if (trail <= health) return health;
  const gap = trail - health;
  const step = Math.max(0.9, gap * 0.02);
  return Math.max(health, trail - step);
}
