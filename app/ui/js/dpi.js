// DPI helpers. The list of valid values comes from the backend (protocol.rs), so the sensor's
// 2500-2900 gap is defined in one place only.

export function nearestValid(valid, dpi) {
  return valid.reduce((best, v) => (Math.abs(v - dpi) < Math.abs(best - dpi) ? v : best), valid[0]);
}

export function indexOf(valid, dpi) {
  return valid.indexOf(nearestValid(valid, dpi));
}

/** Percentage of the slider track to fill for a value. */
export function fillPercent(valid, dpi) {
  return (indexOf(valid, dpi) / (valid.length - 1)) * 100;
}

export function stagesText(stages) {
  return stages.join(" · ");
}
