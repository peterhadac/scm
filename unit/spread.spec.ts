import { test, expect } from '@playwright/test';
import { gather } from '@/lib/spread';

test('a point joins the nearest bigger one within reach, else stands alone', () => {
  const at = (x: number, weight: number) => ({ x, y: 0, weight });
  expect(gather([at(0, 1), at(20, 9), at(45, 1), at(60, 5), at(200, 1)], 30)).toEqual([[1, 0], [3, 2], [4]]);
});
