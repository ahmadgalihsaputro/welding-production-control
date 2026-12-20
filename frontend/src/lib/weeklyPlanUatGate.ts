export function isWeeklyPlanUatGateEnabled(mode: string, optIn: string | undefined): boolean {
  return mode === 'uat' && optIn === 'true'
}
