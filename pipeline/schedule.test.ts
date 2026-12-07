import { describe, expect, it } from 'vitest'
import { shouldPublish } from './schedule.js'

describe('shouldPublish (DST-stabil)', () => {
  it('2026-06-01T04:00Z = CEST 06:00 → morning', () => {
    expect(shouldPublish(new Date('2026-06-01T04:00:00Z'))).toEqual({ publish: true, type: 'morning', slot: '06' })
  })

  it('2026-12-07T05:00Z = CET 06:00 → morning', () => {
    expect(shouldPublish(new Date('2026-12-07T05:00:00Z'))).toEqual({ publish: true, type: 'morning', slot: '06' })
  })

  it('2026-12-07T21:00Z = CET 22:00 → main', () => {
    expect(shouldPublish(new Date('2026-12-07T21:00:00Z'))).toEqual({ publish: true, type: 'main', slot: '22' })
  })

  it('2026-12-07T20:00Z = CET 21:00 → publish false', () => {
    expect(shouldPublish(new Date('2026-12-07T20:00:00Z'))).toEqual({ publish: false, type: 'main', slot: '' })
  })

  it('Sonntag 2026-12-13T05:00Z = CET 06:00 → weekly', () => {
    expect(shouldPublish(new Date('2026-12-13T05:00:00Z'))).toEqual({ publish: true, type: 'weekly', slot: '06' })
  })

  it('Sommer: 10:00/14:00/18:00 CEST → main/evening', () => {
    expect(shouldPublish(new Date('2026-06-01T08:00:00Z'))).toEqual({ publish: true, type: 'main', slot: '10' })
    expect(shouldPublish(new Date('2026-06-01T12:00:00Z'))).toEqual({ publish: true, type: 'main', slot: '14' })
    expect(shouldPublish(new Date('2026-06-01T16:00:00Z'))).toEqual({ publish: true, type: 'evening', slot: '18' })
    expect(shouldPublish(new Date('2026-06-01T20:00:00Z'))).toEqual({ publish: true, type: 'main', slot: '22' })
  })

  it('Sonntag Sommer 06:00 CEST → weekly', () => {
    // 2026-06-07 ist ein Sonntag
    expect(shouldPublish(new Date('2026-06-07T04:00:00Z')).type).toBe('weekly')
  })
})
