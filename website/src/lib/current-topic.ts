// Allow one CSS pixel for rounding when a section starts at a fractional position.
export function currentTopic(positions: readonly number[], target: number, y: number, bottom: number) {
  if (y >= bottom - 1) {
    // Multiple links can land at the end. Only prefer a fragment that lands here.
    if (target >= 0 && positions[target] >= bottom - 1) return target;
    if (bottom > 0) return positions.length - 1;
  }
  return Math.max(0, positions.findLastIndex(position => position <= y + 1));
}
