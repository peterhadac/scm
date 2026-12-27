import { test, expect } from '@playwright/test';
import { gather, spread } from '@/lib/spread';

type Circle = Parameters<typeof spread>[0][number];
const place = (circles: Circle[]) => {
  const offsets = spread(circles);
  return circles.map((c, i) => ({ ...c, x: c.x + offsets[i][0], y: c.y + offsets[i][1] }));
};
const overlaps = (circles: Circle[]) =>
  circles.flatMap((a, i) => circles.slice(i + 1).filter((b) => !(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 0.1)));

test('no dot covers another, even in a crowd or in the same place', () => {
  // A big town among its suburbs, as around Bratislava on a phone.
  const crowd = [
    { x: 0, y: 0, r: 22 },
    { x: 6, y: 2, r: 13 },
    { x: -4, y: 5, r: 13 },
    { x: 3, y: -7, r: 13 },
    { x: 14, y: 9, r: 16 },
  ];
  expect(overlaps(crowd)).not.toEqual([]);
  expect(overlaps(place(crowd))).toEqual([]);
  // Each stays near its own town: 26 px at most here, 38 without the pull back.
  for (const [x, y] of spread(crowd)) expect(Math.hypot(x, y)).toBeLessThan(30);
  expect(overlaps(place([{ x: 5, y: 5, r: 10 }, { x: 5, y: 5, r: 14 }]))).toEqual([]);
});

test('a dot with room stays in its place, and the bigger of two moves less', () => {
  const [big, small, alone] = spread([{ x: 0, y: 0, r: 20 }, { x: 10, y: 0, r: 10 }, { x: 200, y: 0, r: 10 }]);
  expect(alone).toEqual([0, 0]);
  expect(Math.hypot(...big)).toBeLessThan(Math.hypot(...small));
  // Each to its own side.
  expect(big[0]).toBeLessThan(0);
  expect(small[0]).toBeGreaterThan(0);
});

test('a point joins the nearest bigger one within reach, else stands alone', () => {
  const at = (x: number, weight: number) => ({ x, y: 0, weight });
  expect(gather([at(0, 1), at(20, 9), at(45, 1), at(60, 5), at(200, 1)], 30)).toEqual([[1, 0], [3, 2], [4]]);
});
