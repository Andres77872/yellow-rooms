import { describe, expect, it } from 'vitest'
import {
  STARE_LIMIT_BASE,
  STARE_SANITY_DRAIN,
} from '../../core/constants.js'
import { GameState } from '../GameState.js'
import {
  SANITY_RECOVER,
  SANITY_TENSE_DRAIN,
  waterSpeed,
  stareLimit,
  dangerGrain,
  updateSanity,
  updateStare,
} from '../survival.js'

const calm = 0

describe('stareLimit', () => {
  it('shrinks with level and never drops below one second', () => {
    expect(stareLimit(1)).toBeCloseTo(STARE_LIMIT_BASE - 0.12)
    expect(stareLimit(5)).toBeLessThan(stareLimit(1))
    expect(stareLimit(1000)).toBe(1)
  })
})

describe('updateSanity', () => {
  it('applies hazard damage once, replacing pressure from other roles', () => {
    const hazard = new GameState()
    const tense = new GameState()
    updateSanity(hazard, 1, 0.9, 0.3)
    updateSanity(tense, 1, 0.9)
    expect(hazard.sanity).toBeCloseTo(0.7)
    expect(tense.sanity).toBeCloseTo(1 - SANITY_TENSE_DRAIN)
  })

  it('recovers when calm, capped at full and floored at zero', () => {
    const s = new GameState()
    s.sanity = 0.5
    updateSanity(s, 1, calm)
    expect(s.sanity).toBeCloseTo(0.5 + SANITY_RECOVER)
    updateSanity(s, 100, calm)
    expect(s.sanity).toBe(1)
    updateSanity(s, 100, 1)
    expect(s.sanity).toBe(0)
  })
})

describe('updateStare', () => {
  it('charges exposure in the beam and only drains sanity past the limit', () => {
    const s = new GameState()
    updateStare(s, 1, true, 2)
    expect(s.exposure).toBe(1)
    expect(s.stareCharge).toBe(0.5)
    expect(s.sanity).toBe(1)
    updateStare(s, 1.5, true, 2)
    expect(s.stareCharge).toBe(1)
    expect(s.sanity).toBeCloseTo(1 - STARE_SANITY_DRAIN * 1.5)
  })

  it('decays exposure out of the beam without going negative', () => {
    const s = new GameState()
    s.exposure = 0.1
    updateStare(s, 10, false, 2)
    expect(s.exposure).toBe(0)
    expect(s.stareCharge).toBe(0)
  })
})

describe('waterSpeed', () => {
  it('keeps the dry walking pace', () => {
    expect(waterSpeed(0)).toBe(1)
    expect(waterSpeed(-1)).toBe(1)
  })

  it('caps the slowdown in deep pools', () => {
    expect(waterSpeed(0.5)).toBeCloseTo(0.585)
    expect(waterSpeed(20)).toBeCloseTo(0.45)
  })
})

describe('dangerGrain', () => {
  it('keeps calm frames clear', () => {
    expect(dangerGrain(0, 'danger', 'style')).toBe(0)
  })
  it('caps distress independently from the original style', () => {
    expect(dangerGrain(1, 'danger', 'style')).toBe(0.061)
    expect(dangerGrain(1, 'danger', 'light')).toBe(0.055)
  })
  it('silences all grain when off', () => {
    expect(dangerGrain(1, 'off', 'style')).toBe(0)
  })
  it('can hold a steady grain floor', () => {
    expect(dangerGrain(0, 'always', 'clean')).toBe(dangerGrain(1, 'always', 'clean'))
  })
})
