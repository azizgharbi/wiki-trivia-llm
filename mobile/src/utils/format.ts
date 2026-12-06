/** 1400 -> "1,400" (locale-independent, so it reads the same on every device). */
export function formatCount(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
