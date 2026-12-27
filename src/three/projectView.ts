// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemFragment } from '../models/ChemDocument';
import type { XYZ } from './conformer';

type Point = Pick<XYZ, 'x' | 'y'>;
type Edge = { i: number; j: number; length: number; aromatic: boolean };
type Scene = { edges: Edge[]; unit: number; chair: boolean };

export function median(values: number[], fallback: number): number {
  if (!values.length) return fallback;
  values.sort((a, b) => a - b);
  const half = Math.floor(values.length / 2);
  return (values[half] + values[Math.floor((values.length - 1) / 2)]) / 2;
}

export function center(points: readonly Point[]): Point {
  const n = points.length;
  return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n };
}

export function scene(f: ChemFragment, points: readonly XYZ[]): Scene {
  if (!f.atoms.length || points.length !== f.atoms.length || points.length > 128 ||
      points.some(p => !p || ![p.x, p.y, p.z].every(Number.isFinite)) ||
      f.atoms.some(a => !Number.isFinite(a.x) || !Number.isFinite(a.y))) {
    throw Error(tr('预览坐标无效，或与原子数量不符。'));
  }
  const index = new Map(f.atoms.map((a, i) => [a.id, i]));
  const degree = points.map(() => 0);
  const edges = f.bonds.map(b => {
    const i = index.get(b.from)!, j = index.get(b.to)!;
    const p = points[i], q = points[j];
    const length = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    if (!Number.isFinite(length) || length < 1e-6) throw Error(tr('三维键长无效。'));
    degree[i]++; degree[j]++;
    return { i, j, length, aromatic: b.order === 1.5 || b.order === 2 };
  });
  const chair = points.length === 6 && degree.every(n => n === 2) &&
    f.atoms.every(a => a.element === 'C') && f.bonds.every(b => b.order === 1);
  return { edges, unit: median(edges.map(e => e.length), 1.5), chair };
}

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const cross = (a: Point, b: Point, p: Point) =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

// Infinite means an unsafe projection, not a request to perturb any atom.
// Other terms rank overlap, foreshortening, edge crossings and collapse
// of the two principal screen axes, following projection_3d.dart.
export function penalty(s: Scene, points: readonly XYZ[]): number {
  let score = 0;
  const { unit, edges } = s;
  const mean = center(points);
  let xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], x = (a.x - mean.x) / unit, y = (a.y - mean.y) / unit;
    xx += x * x; yy += y * y; xy += x * y;
    for (let j = 0; j < i; j++) {
      const gap = distance(a, points[j]) / unit;
      if (gap < 0.10) return Infinity;
      if (gap < 0.48) score += 5 * (1 - gap / 0.48) ** 2;
    }
  }
  for (let k = 0; k < edges.length; k++) {
    const edge = edges[k], a = points[edge.i], b = points[edge.j];
    const len = distance(a, b);
    const ratio = len / edge.length;
    if (ratio < 0.14) return Infinity;
    if (ratio < 0.60) score += 3 * (0.60 - ratio) ** 2;
    if (edge.aromatic) score += 0.45 * (1 - ratio);
    for (let j = 0; j < points.length; j++) {
      if (j === edge.i || j === edge.j) continue;
      const p = points[j];
      const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
      if (t <= 0 || t >= 1) continue;
      const gap = Math.abs(cross(a, b, p)) / (len * unit);
      if (gap < 0.045) return Infinity;
      if (gap < 0.25) score += 1.5 * (1 - gap / 0.25) ** 2;
    }
    for (let j = 0; j < k; j++) {
      const c = points[edges[j].i], d = points[edges[j].j];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) score += 1.6;
    }
  }
  const trace = xx + yy, gap = Math.hypot(xx - yy, 2 * xy);
  if (trace > 1e-9 && points.length > 2) {
    const spread = Math.max(0, (trace - gap) / (trace + gap));
    if (s.chair) {
      // A face-on chair resembles a flat hexagon. Tilt, but keep all six
      // vertices separated, and prefer a horizontal long axis.
      const aspect = yy / trace;
      score += 3 * (spread - 0.19) ** 2 + 5 * (aspect - 0.16) ** 2;
      // Both notches should be visible instead of two almost straight
      // runs of edges. The ring itself is never reshaped to obtain this.
      for (let i = 0; i < points.length; i++) {
        const incident = edges.filter(e => e.i === i || e.j === i);
        const [a, b] = incident.map(e => points[e.i === i ? e.j : e.i]);
        const p = points[i];
        const turn = Math.abs(cross(p, a, b)) / (distance(p, a) * distance(p, b));
        if (turn < 0.35) score += (0.35 - turn) ** 2;
      }
    } else {
      score += 0.024 / (spread + 0.025) + 0.06 * points.length / trace;
    }
  }
  return score;
}

function turn(points: readonly XYZ[], yaw: number, pitch: number): XYZ[] {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return points.map(({ x, y, z }) => {
    const d = cy * z - sy * x;
    return { x: cy * x + sy * z, y: cp * y - sp * d, z: sp * y + cp * d };
  });
}

export function views(s: Scene, points: readonly XYZ[]): XYZ[][] {
  const candidates: { score: number; view: XYZ[] }[] = [];
  const add = (yaw: number, pitch: number) => {
    const view = turn(points, yaw, pitch);
    candidates.push({ score: penalty(s, view), view });
  };
  // Include the original frame and the Dart viewer's orthogonal/diagonal
  // views, followed by a deterministic low-discrepancy sample of directions.
  for (const p of [0, -1, 1]) {
    for (let y = 0; y < 8; y++) add(y * Math.PI / 4, p * Math.PI / 4);
  }
  add(0, Math.PI / 2); add(0, -Math.PI / 2);
  if (s.chair) {
    for (const pitch of [50, 56, 62, 68, 72]) {
      add(0, pitch * Math.PI / 180);
      add(0, -pitch * Math.PI / 180);
    }
  }
  const n = points.length > 64 ? 48 : 96;
  for (let i = 0; i < n; i++) add(i * Math.PI * (3 - Math.sqrt(5)), Math.asin((2 * i + 1) / n - 1));
  return candidates.sort((a, b) => a.score - b.score).map(c => c.view);
}
