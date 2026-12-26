// Pushes overlapping circles apart, each staying as near to its own place as
// it can. Returns how far each one moved.
export function spread(circles: { x: number; y: number; r: number }[]): [number, number][] {
  const moved = circles.map((c) => ({ ...c }));
  for (let step = 0; step < 300; step++) {
    // The last steps only separate, so nothing overlaps at the end.
    if (step < 150) {
      moved.forEach((c, i) => {
        c.x += (circles[i].x - c.x) * 0.05;
        c.y += (circles[i].y - c.y) * 0.05;
      });
    }
    for (let i = 0; i < moved.length; i++) {
      for (let j = i + 1; j < moved.length; j++) {
        const [a, b] = [moved[i], moved[j]];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 0.01;
        const overlap = a.r + b.r - distance;
        if (overlap <= 0) continue;
        // The bigger circle moves less.
        const share = b.r ** 2 / (a.r ** 2 + b.r ** 2);
        a.x -= (dx / distance) * overlap * share;
        a.y -= (dy / distance) * overlap * share;
        b.x += (dx / distance) * overlap * (1 - share);
        b.y += (dy / distance) * overlap * (1 - share);
      }
    }
  }
  return moved.map((c, i) => [c.x - circles[i].x, c.y - circles[i].y]);
}
