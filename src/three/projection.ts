// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemFragment } from '../models/ChemDocument';
import type { XYZ } from './conformer';
import { Graph, copy, other } from '../chem/graph';
import type { Bond } from '../chem/graph';
import { anchor, captureAlkenes, captureTetra, tetraSign, wedge } from '../chem/stereo';
import type { Tetra } from '../chem/stereo';
import { checkedMol } from '../chem/checked';
import { writeSmiles } from '../chem/smiles';
import { center, cross, distance, median, penalty, scene, views } from './projectView';

function unsafe(reason: string): never {
  throw Error(reason + tr('。请转动三维模型后重试。'));
}

function constraints(f: ChemFragment) {
  const source = new Graph(f);
  source.checkElements();
  const tetra = captureTetra(source);
  const alkenes = captureAlkenes(source);
  const canText = !f.showPerspective && !f.atoms.some(a => a.z || a.radical) &&
    !(f.bonds as Bond[]).some(b => b.doubleStereo === 'unknown' || b.display === 'Wavy');
  for (const b of f.bonds as Bond[]) {
    if (b.doubleStereo === 'defined' && !alkenes.some(a => a.bond === b))
      throw Error(tr('原稿中存在无法安全判读的双键方向。'));
  }
  const lengths = f.bonds.map(b => distance(source.at(b.from), source.at(b.to))).filter(x => x > 1e-7);
  return {
    tetra, alkenes, smiles: canText ? writeSmiles(f) : null,
    origin: center(f.atoms), unit: median(lengths, 40),
    index: new Map(f.atoms.map((a, i) => [a.id, i])),
  };
}
type Constraints = ReturnType<typeof constraints>;

function checkAlkenes(g: Graph, before: Constraints) {
  // Compare sides without reflecting or moving an arm, which would change
  // the exact camera projection that the user chose.
  for (const { bond, left, right, same } of before.alkenes) {
    const p = g.at(bond.from), q = g.at(bond.to);
    const read = (id: string, b: Bond) => {
      const r = g.at(other(b, id));
      const sin = cross(p, q, r) / (distance(p, q) * distance(g.at(id), r));
      if (!Number.isFinite(sin) || Math.abs(sin) < 0.09) unsafe(tr('双键与侧键投影接近共线'));
      return Math.sign(sin);
    };
    for (const id of [bond.from, bond.to]) {
      const sides = g.adj(id).filter(b => b.order === 1).map(b => read(id, b));
      if (sides.length > 1 && sides[0] === sides[1]) unsafe(tr('双键同一端的侧键挤在一侧'));
    }
    if ((read(bond.from, left) === read(bond.to, right)) !== same) unsafe(tr('此角度会改变双键构型'));
  }
}

function checkFan(g: Graph, t: Tetra) {
  const c = g.at(t.id);
  const angles = g.neighbors(t.id).map(id => {
    const a = g.at(id);
    return Math.atan2(a.y - c.y, a.x - c.x);
  }).sort((a, b) => a - b);
  const gaps = angles.map((a, i) => (angles[i + 1] ?? angles[0] + 2 * Math.PI) - a);
  // With three visible neighbours, readers disagree on implicit-H placement
  // if all three fall in the same half-plane. Never fix this by moving atoms.
  if (Math.min(...gaps) < 0.14 || Math.max(...gaps) >= Math.PI - 0.045)
    unsafe(tr('手性中心的投影过于拥挤或方向不明确'));
}

function resetWedges(g: Graph, before: Constraints, xyz: readonly XYZ[]) {
  const centers = new Set(before.tetra.map(t => t.id));
  for (const b of g.f.bonds) if (wedge(b)) b.display = '';
  const z = (id: string) => xyz[before.index.get(id)!].z;
  const choices = before.tetra.map(t => {
    checkFan(g, t);
    const options: { bond: Bond; display: string; score: number }[] = [];
    for (const b of g.adj(t.id)) {
      if (b.display && b.display !== 'Solid') continue;
      const n = other(b, t.id), dz = z(n) - z(t.id);
      const suffix = b.from === t.id ? 'Begin' : 'End';
      const saved = b.display;
      b.display = 'Wedge' + suffix;
      try {
        const sign = tetraSign(g, t.id, t.order) === t.sign ? 1 : -1;
        // Prefer a terminal bond with a clearly separated depth. Avoid a
        // shared edge of two stereocentres whenever an alternative exists.
        const score = (centers.has(n) ? 100 : 0) + (g.inRing(b) ? 5 : 0) +
          g.adj(n).length - Math.min(2, Math.abs(dz)) + (sign * dz < 0 ? 12 : 0);
        options.push({ bond: b, display: (sign > 0 ? 'Wedge' : 'WedgedHash') + suffix, score });
      } catch {
        // This candidate's remaining ligands give a degenerate orientation.
      } finally { b.display = saved; }
    }
    return options.sort((a, b) => a.score - b.score);
  });
  // A bond may serve at most one centre. Reassign an earlier choice if
  // necessary instead of silently dropping a wedge in a crowded system.
  const owners = new Map<Bond, number>();
  function reserve(i: number, visited: Set<Bond>): boolean {
    for (const option of choices[i]) {
      if (visited.has(option.bond)) continue;
      visited.add(option.bond);
      const owner = owners.get(option.bond);
      if (owner !== undefined && !reserve(owner, visited)) continue;
      owners.set(option.bond, i);
      option.bond.display = option.display;
      return true;
    }
    return false;
  }
  for (let i = 0; i < choices.length; i++) {
    if (!reserve(i, new Set())) unsafe(tr('无法为所有手性中心分配可靠的楔键'));
  }
  for (const t of before.tetra) {
    if (tetraSign(g, t.id, t.order) !== t.sign || !g.adj(t.id).some(b => wedge(b) && anchor(b) === t.id))
      unsafe(tr('手性中心复核失败'));
  }
}

function project(f: ChemFragment, points: readonly XYZ[], before: Constraints, s: ReturnType<typeof scene>): ChemFragment {
  if (!Number.isFinite(penalty(s, points))) unsafe(tr('视角导致投影重叠或键长过短'));
  const origin = center(points);
  const scale = before.unit / median(s.edges.map(e => distance(points[e.i], points[e.j])), s.unit);
  const out = copy(f);
  out.showPerspective = false;
  out.atoms.forEach((atom, i) => {
    atom.x = before.origin.x + (points[i].x - origin.x) * scale;
    atom.y = before.origin.y - (points[i].y - origin.y) * scale;
    delete atom.z;
  });
  const g = new Graph(out);
  checkAlkenes(g, before);
  resetWedges(g, before, points);
  // Source and result have identical atom/bond traversal order. This check
  // is local to this edit and does not rely on SMILES canonicalization.
  if (before.smiles !== null && writeSmiles(out) !== before.smiles) unsafe(tr('投影的立体信息与原稿不一致'));
  checkedMol(out);
  return out;
}

/** Orthographic transfer of already verified, rotated XYZ coordinates.
 * Never rotates, optimizes, or modifies the caller's graph. */
export function project2D(f: ChemFragment, rotated: readonly XYZ[]): ChemFragment {
  const before = constraints(f);
  return project(f, rotated, before, scene(f, rotated));
}

/** Rotate a preview only. Even a non-exportable conformer can be viewed.
 * project2D must still be called on the final frame before committing. */
export function bestView(f: ChemFragment, points: readonly XYZ[]): XYZ[] {
  const before = constraints(f);
  const s = scene(f, points);
  const ranked = views(s, points);
  for (const view of ranked) {
    if (!Number.isFinite(penalty(s, view))) break;
    try {
      project(f, view, before, s);
      return view;
    } catch {
      // Try the next *rotation*, never a reflected or corrected drawing.
    }
  }
  return ranked[0];
}
