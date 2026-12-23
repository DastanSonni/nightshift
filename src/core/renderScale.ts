const REFERENCE_PIXELS = 1280 * 720;

/**
 * Pixels drawn per CSS pixel. Small dense screens may go above a low tier's nominal ratio, as long as
 * the frame costs no more than that tier does at 720p; otherwise phones get a needlessly blurry picture.
 */
export function renderScale(tierRatio: number, width: number, height: number, deviceRatio: number): number {
  if (tierRatio > 1) return Math.min(deviceRatio, tierRatio);
  const affordable = tierRatio * Math.sqrt(REFERENCE_PIXELS / (width * height));
  return Math.max(tierRatio * Math.min(deviceRatio, 1), Math.min(deviceRatio, 1.5, affordable));
}
