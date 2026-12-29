/**
 * Two rows of numbers, and which places in the one belong to which in the other when the order stays.
 * It knows nothing of steps: `looks.ts` gives every step a number for its words.
 */
export type Pair = [old: number, now: number];

/** Where each number is; -1 instead of its place when it is there several times. */
export function placesOf(numbers: readonly number[], among: readonly number[]): Map<number, number> {
  const places = new Map<number, number>();
  for (const index of among) places.set(numbers[index], places.has(numbers[index]) ? -1 : index);
  return places;
}

/** The numbers that are there once on both sides, the longest row of them that kept its order. */
export function onlyOnce(a: readonly number[], b: readonly number[]): Pair[] {
  const inB = placesOf(b, [...b.keys()]);
  const pairs: Pair[] = [];
  for (const [number, i] of placesOf(a, [...a.keys()])) {
    const j = inB.get(number) ?? -1;
    if (i >= 0 && j >= 0) pairs.push([i, j]);
  }
  pairs.sort((p, q) => p[0] - q[0]);
  /** For each length the row that ends earliest, and for each pair the one before it. */
  const ends: number[] = [];
  const earlier: number[] = [];
  pairs.forEach(([, j], index) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairs[ends[middle]][1] < j) low = middle + 1;
      else high = middle;
    }
    earlier.push(low > 0 ? ends[low - 1] : -1);
    ends[low] = index;
  });
  const row: Pair[] = [];
  for (let index = ends.length > 0 ? ends[ends.length - 1] : -1; index >= 0; index = earlier[index]) row.push(pairs[index]);
  return row.reverse();
}

const TOUCHES = 20;

/**
 * Pairs two rows so that the scores of the pairs are worth the most and the order stays. Of several
 * equally good answers it takes the one whose pairs touch each other or the known ones around: when
 * `log 1` and something else are put in above another `log 1`, the old one is the lower one.
 */
export function best(n: number, m: number, score: (i: number, j: number) => number): Pair[] {
  const width = m + 1;
  const most = new Int32Array((n + 1) * width);
  /** The most with these two paired; -1 when they are no pair. */
  const here = new Int32Array((n + 1) * width).fill(-1);
  here[0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const at = i * width + j;
      const worth = score(i - 1, j - 1);
      if (worth > 0) {
        const up = at - width - 1;
        here[at] = worth + Math.max(most[up], here[up] >= 0 ? here[up] + TOUCHES : 0);
      }
      most[at] = Math.max(most[at - 1], most[at - width], here[at]);
    }
  }
  const pairs: Pair[] = [];
  let [i, j] = [n, m];
  let paired = here[n * width + m] >= 0 && here[n * width + m] + TOUCHES >= most[n * width + m];
  while (i > 0 && j > 0) {
    const at = i * width + j;
    if (paired) {
      pairs.push([i - 1, j - 1]);
      const up = at - width - 1;
      paired = here[up] >= 0 && here[up] + TOUCHES >= most[up];
      i--;
      j--;
    } else if (here[at] >= 0 && here[at] === most[at]) paired = true;
    else if (most[at - width] === most[at]) i--;
    else j--;
  }
  return pairs.reverse();
}

/** For stretches of thousands of steps: equal ones from the top, from the bottom, then the next equal one. */
export function roughly(a: readonly number[], b: readonly number[]): Pair[] {
  let [fromA, toA, fromB, toB] = [0, a.length, 0, b.length];
  const top: Pair[] = [];
  const bottom: Pair[] = [];
  while (fromA < toA && fromB < toB && a[fromA] === b[fromB]) top.push([fromA++, fromB++]);
  while (fromA < toA && fromB < toB && a[toA - 1] === b[toB - 1]) bottom.push([--toA, --toB]);
  const places = new Map<number, number[]>();
  for (let j = toB - 1; j >= fromB; j--) {
    const same = places.get(b[j]);
    if (same) same.push(j);
    else places.set(b[j], [j]);
  }
  for (let i = fromA; i < toA; i++) {
    const open = places.get(a[i]);
    while (open && open.length > 0 && open[open.length - 1] < fromB) open.pop();
    const j = open?.pop();
    if (j === undefined) continue;
    top.push([i, j]);
    fromB = j + 1;
  }
  return [...top, ...bottom.reverse()];
}
