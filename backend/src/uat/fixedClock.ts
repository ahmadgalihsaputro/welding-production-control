export function createUatDateConstructor(value: string): DateConstructor {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new Error('WPC_UAT_NOW must be an ISO-8601 UTC timestamp with milliseconds.')
  }

  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) {
    throw new Error('WPC_UAT_NOW must be an ISO-8601 UTC timestamp with milliseconds.')
  }

  return new Proxy(Date, {
    apply(target) {
      return Reflect.construct(target, [timestamp]).toString()
    },
    construct(target, args, newTarget) {
      return Reflect.construct(target, args.length === 0 ? [timestamp] : args, newTarget)
    },
    get(target, property, receiver) {
      if (property === 'now') return () => timestamp
      return Reflect.get(target, property, receiver)
    },
  }) as DateConstructor
}
