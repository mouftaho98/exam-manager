/** Room availability helpers for exam setup and creation. */
import type { RoomSummary } from './types'

/**
 * Query string for `GET /rooms` with an exam time window, or null while the
 * exam details are incomplete.
 */
export function roomAvailabilityQuery(startsAt: string, durationMinutes: number | string, excludeExamId?: string) {
  const start = new Date(startsAt)
  const duration = Number(durationMinutes)
  if (!startsAt || Number.isNaN(start.getTime()) || !durationMinutes || !Number.isFinite(duration) || duration <= 0) return null

  const params = new URLSearchParams({
    startsAt: start.toISOString(),
    durationMinutes: String(duration),
  })
  if (excludeExamId) params.set('excludeExamId', excludeExamId)
  return params.toString()
}

/** A room as a MultiSelect option. Rooms booked for another exam can't be picked. */
export function roomOption(room: RoomSummary) {
  const details = `${room.name}${room.building ? ` (${room.building})` : ''} · ${room.capacity} seats`
  return {
    value: room.id,
    label: room.busy ? `${details} — already booked at this time` : details,
    disabled: !!room.busy,
  }
}
