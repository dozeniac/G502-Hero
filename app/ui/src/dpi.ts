// DPI helpers. The list of valid values comes from the backend (mouse.rs), so each sensor's range
// and gaps are defined in one place only.

/** Above this many values a slider gets coarser towards the top, so low DPIs stay easy to hit. */
const FINE_SLIDER_VALUES = 100;
/** Up to this DPI such a slider has every value; the step doubles each time the DPI doubles. */
const FINE_SLIDER_DPI = 1600;

export function nearestValid(valid: readonly number[], dpi: number): number {
  return valid.reduce((best, v) => (Math.abs(v - dpi) < Math.abs(best - dpi) ? v : best), valid[0]);
}

/** The values a slider stops at. Every valid value can still be typed. */
export function sliderStops(valid: readonly number[]): readonly number[] {
  if (valid.length <= FINE_SLIDER_VALUES) return valid;
  const base = valid[1] - valid[0];
  return valid.filter((dpi) => {
    let step = base;
    for (let limit = FINE_SLIDER_DPI; dpi > limit; limit *= 2) step *= 2;
    return dpi % step === 0;
  });
}

export function indexOf(stops: readonly number[], dpi: number): number {
  return stops.indexOf(nearestValid(stops, dpi));
}

/** Percentage of the slider track to fill for a value. */
export function fillPercent(stops: readonly number[], dpi: number): number {
  return (indexOf(stops, dpi) / (stops.length - 1)) * 100;
}

export function stagesText(stages: readonly number[]): string {
  return stages.join(" · ");
}
