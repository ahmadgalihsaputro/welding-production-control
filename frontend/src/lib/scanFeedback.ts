export function describeScanError(error: unknown, fallback: string): string {
  if (
    error instanceof Error &&
    typeof (error as Error & { status?: unknown }).status === 'number' &&
    (error as Error & { status: number }).status === 403
  ) {
    return error.message
  }
  return fallback
}
