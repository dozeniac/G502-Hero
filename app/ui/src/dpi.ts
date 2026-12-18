// DPI helpers. The list of valid values comes from the backend (protocol.rs), so the sensor's
// 2500-2900 gap is defined in one place only.

export function nearestValid(valid: readonly number[], dpi: number): number {
  return valid.reduce((best, v) => (Math.abs(v - dpi) < Math.abs(best - dpi) ? v : best), valid[0]);
}

export function indexOf(valid: readonly number[], dpi: number): number {
  return valid.indexOf(nearestValid(valid, dpi));
}

/** Percentage of the slider track to fill for a value. */
export function fillPercent(valid: readonly number[], dpi: number): number {
  return (indexOf(valid, dpi) / (valid.length - 1)) * 100;
}

export function stagesText(stages: readonly number[]): string {
  return stages.join(" · ");
}
