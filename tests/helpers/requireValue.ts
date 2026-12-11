export function requireValue<T>(value: T): NonNullable<T> {
  if (value === null || value === undefined) {
    throw new Error('Expected a value in the fixture or result');
  }
  return value;
}
