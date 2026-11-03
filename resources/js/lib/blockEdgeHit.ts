type ScreenPoint = { x: number; y: number };

// Use the same pixel tolerance for insertion and whole-block drag exclusion.
export function blockEdgeHit(point: ScreenPoint, vertices: ScreenPoint[]): { index: number; point: ScreenPoint } | null {
  let closestDistance = 10;
  let hit: { index: number; point: ScreenPoint } | null = null;
  vertices.forEach((a, index) => {
    const b = vertices[(index + 1) % vertices.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
      ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
    const projected = { x: a.x + t * dx, y: a.y + t * dy };
    const distance = Math.hypot(point.x - projected.x, point.y - projected.y);
    if (distance < closestDistance) {
      closestDistance = distance;
      hit = { index, point: projected };
    }
  });
  return hit;
}
