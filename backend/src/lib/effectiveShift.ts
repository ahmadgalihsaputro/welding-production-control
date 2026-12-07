import { shiftForJakartaClock, type ShiftNumber } from './collectShift.js'
import { currentUserShift } from './userShift.js'

/**
 * The shift a user is currently allowed to print. The backend decides this:
 * rotating accounts use their stored rotation, non_shift accounts use the
 * server's Jakarta clock. Browser time and login time never override it.
 */
export function effectiveShiftForUser(
  user: { shiftMode: string; shiftBase: number; shiftAnchorDate: Date | null },
  now = new Date(),
): ShiftNumber | null {
  if (user.shiftMode === 'rotating') return currentUserShift(user, now)
  if (user.shiftMode === 'non_shift') return shiftForJakartaClock(now)
  return null
}
