import { Partner } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { allocateBalance, combineDeltas, createBalanceDelta, reverseDelta } from '../src/services/balance.service.js';

describe('balance allocation', () => {
  it('allocates an individual credit to Lucas', () => {
    const delta = allocateBalance(100.25, Partner.LUCAS, 1);
    expect(delta.lucasDelta.toNumber()).toBe(100.25);
    expect(delta.stefaniDelta.toNumber()).toBe(0);
  });

  it('splits odd cents without losing money', () => {
    const delta = allocateBalance(10.01, Partner.CONJUNTO, -1);
    expect(delta.lucasDelta.toNumber()).toBe(-5.01);
    expect(delta.stefaniDelta.toNumber()).toBe(-5);
    expect(delta.lucasDelta.add(delta.stefaniDelta).toNumber()).toBe(-10.01);
  });

  it('combines and reverses deltas exactly', () => {
    const original = createBalanceDelta(25, 30, -1);
    const net = combineDeltas(original, reverseDelta(original));
    expect(net.lucasDelta.isZero()).toBe(true);
    expect(net.stefaniDelta.isZero()).toBe(true);
  });
});
