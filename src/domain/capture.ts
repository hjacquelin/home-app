export function captureText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}
