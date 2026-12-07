import type { WireType } from '../shared/types.js'

export interface SlotDecision {
  publish: boolean
  type: WireType
  slot: '06' | '10' | '14' | '18' | '22' | ''
}

export function shouldPublish(dateUTC: Date): SlotDecision {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Berlin',
    weekday: 'short',
    hour: '2-digit',
    hour12: false
  }).formatToParts(dateUTC)
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  const hour = Number(get('hour') === '24' ? '00' : get('hour'))
  const weekday = get('weekday')

  if (hour === 6) {
    const type: WireType = weekday === 'Sun' ? 'weekly' : 'morning'
    return { publish: true, type, slot: '06' }
  }
  if (hour === 10 || hour === 14 || hour === 22) {
    return { publish: true, type: 'main', slot: String(hour).padStart(2, '0') as '10' | '14' | '22' }
  }
  if (hour === 18) {
    return { publish: true, type: 'evening', slot: '18' }
  }
  return { publish: false, type: 'main', slot: '' }
}

/** Letzter heute (Europe/Berlin) fälliger Slot — Basis für Force-Läufe, die
 *  einen verpassten Slot nachholen. Vor 06 Uhr Berlin: null (kein Slot des
 *  Tages war bisher fällig — Slug-Kollision mit dem heutigen 22er-Slot vermeiden). */
export function lastDueSlot(dateUTC: Date): { type: WireType; slot: '06' | '10' | '14' | '18' | '22' } | null {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Berlin',
    weekday: 'short',
    hour: '2-digit',
    hour12: false
  }).formatToParts(dateUTC)
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  const hour = Number(get('hour') === '24' ? '00' : get('hour'))
  const weekday = get('weekday')

  const due: Array<{ hour: number; type: WireType }> = [
    { hour: 6, type: weekday === 'Sun' ? 'weekly' : 'morning' },
    { hour: 10, type: 'main' },
    { hour: 14, type: 'main' },
    { hour: 18, type: 'evening' },
    { hour: 22, type: 'main' }
  ]
  let last: { type: WireType; slot: '06' | '10' | '14' | '18' | '22' } | null = null
  for (const d of due) {
    if (hour >= d.hour) last = { type: d.type, slot: String(d.hour).padStart(2, '0') as '06' | '10' | '14' | '18' | '22' }
  }
  return last
}
