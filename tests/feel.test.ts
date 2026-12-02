import { describe, expect, it } from 'vitest';
import { FIGHTER_HURT_STAND_H } from '../src/engine/constants';
import {
  alignStrikeHitbox,
  decayKnockback,
  decayShake,
  drainTrail,
  hitstopForBlock,
  hitstopFramesFor,
  sampleShake,
} from '../src/engine/feel';

describe('remaster game feel', () => {
  it('lifts standing mid and high strikes from the chest toward the head', () => {
    const jab = { ox: 56, oy: -155, w: 84, h: 42 };
    const lifted = alignStrikeHitbox(jab, { height: 'high', crouching: false, airborne: false });
    expect(lifted.oy).toBeLessThan(jab.oy);
    // Still overlaps the standing hurtbox, whose top is at -FIGHTER_HURT_STAND_H.
    expect(lifted.oy + lifted.h).toBeGreaterThan(-FIGHTER_HURT_STAND_H);
    expect(lifted.oy).toBeLessThan(-190);

    const body = alignStrikeHitbox(
      { ox: 64, oy: -148, w: 96, h: 50 },
      { height: 'mid', crouching: false, airborne: false }
    );
    expect(body.oy).toBeLessThan(-148);
  });

  it('leaves lows, crouching strikes, and air strikes where they were authored', () => {
    const low = { ox: 66, oy: -72, w: 104, h: 54 };
    expect(alignStrikeHitbox(low, { height: 'mid', crouching: false, airborne: false })).toEqual(low);
    const crouch = { ox: 56, oy: -84, w: 84, h: 42 };
    expect(alignStrikeHitbox(crouch, { height: 'mid', crouching: true, airborne: false })).toEqual(crouch);
    const air = { ox: 54, oy: -105, w: 88, h: 68 };
    expect(alignStrikeHitbox(air, { height: 'mid', crouching: false, airborne: true })).toEqual(air);
    const sweep = { ox: 74, oy: -44, w: 122, h: 42 };
    expect(alignStrikeHitbox(sweep, { height: 'low', crouching: false, airborne: false })).toEqual(sweep);
  });

  it('gives heavier hits a longer freeze than lights, and parries longer than blocks', () => {
    expect(hitstopFramesFor({ damage: 35 })).toBeLessThan(hitstopFramesFor({ damage: 80 }));
    expect(hitstopFramesFor({ damage: 40, launch: true })).toBeGreaterThan(hitstopFramesFor({ damage: 40 }));
    expect(hitstopFramesFor({ damage: 50, category: 'throw' })).toBeGreaterThanOrEqual(8);
    expect(hitstopForBlock('flawless_block')).toBeGreaterThan(hitstopForBlock('blocked'));
    expect(hitstopForBlock('up_block')).toBeGreaterThan(hitstopForBlock('blocked'));
  });

  it('eases grounded knockback faster than airborne knockback', () => {
    const grounded = decayKnockback(12, false);
    const air = decayKnockback(12, true);
    expect(Math.abs(grounded)).toBeLessThan(12);
    expect(Math.abs(air)).toBeLessThan(12);
    expect(Math.abs(grounded)).toBeLessThan(Math.abs(air));
    // A big grounded shove sheds more of its speed than a small one.
    const bigDrop = 16 - Math.abs(decayKnockback(16, false));
    const smallDrop = 4 - Math.abs(decayKnockback(4, false));
    expect(bigDrop).toBeGreaterThan(smallDrop);
  });

  it('decays shake smoothly and samples a deterministic offset', () => {
    expect(decayShake(10)).toBeLessThan(10);
    expect(decayShake(10)).toBeGreaterThan(8);
    expect(decayShake(0.2)).toBe(0);
    const a = sampleShake(6, 3);
    const b = sampleShake(6, 3);
    expect(a).toEqual(b);
    expect(Math.abs(a.x)).toBeLessThanOrEqual(6);
    expect(sampleShake(0, 3)).toEqual({ x: 0, y: 0 });
  });

  it('drains the health trail quickly at first, then eases toward the real health', () => {
    const first = drainTrail(1000, 800);
    expect(first).toBeLessThan(1000);
    expect(first).toBeGreaterThan(800);
    const early = 1000 - first;
    let trail = first;
    for (let i = 0; i < 8; i++) trail = drainTrail(trail, 800);
    const later = drainTrail(trail, 800);
    const lateStep = trail - later;
    expect(lateStep).toBeLessThan(early);
    let rest = 1000;
    for (let i = 0; i < 400; i++) rest = drainTrail(rest, 800);
    expect(rest).toBeCloseTo(800, 0);
  });
});
