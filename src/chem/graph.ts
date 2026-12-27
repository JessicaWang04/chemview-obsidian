// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemAtom, ChemBond, ChemFragment } from '../models/ChemDocument';
import { elementSymbol } from '../models/ElementData';

export type Atom = ChemAtom;
export type Bond = ChemBond & { doubleStereo?: 'defined' | 'unknown' | 'none' };
export type Fragment = ChemFragment & {
  molScale?: number;
  molTitle?: string;
  molComment?: string;
  sdfData?: string;
  molChiral?: number;
};

export const elements = new Set(Array.from({length: 118}, (_, i) => elementSymbol(i + 1)));
export const organic = new Set('B C N O P S F Cl Br I'.split(' '));
export const aromaticElements = new Set('B C N O P S As Se'.split(' '));
export const atom = (id: string, element: string): Atom => ({
  id, element, x: 0, y: 0, charge: 0, isotope: 0, radical: 0, nodeType: 'Element',
});
export const bond = (id: string, from: string, to: string, order: number): Bond => ({
  id, from, to, order, bondOrder: String(order), display: '', display2: '', zOrder: 0,
});
export const other = (b: Bond, id: string) => b.from === id ? b.to : b.from;
export const copy = (f: Fragment): Fragment => ({
  ...f, atoms: f.atoms.map(a => ({...a})), bonds: f.bonds.map(b => ({...b})),
});

export function implicitH(a: Atom, used: number): number {
  if (a.hydrogenCount != null) return a.hydrogenCount;
  if (!['Element', 'Unspecified'].includes(a.nodeType)) return 0;
  const n = a.charge || 0;
  const usedValence = Math.ceil(used) + (a.radical === 2 ? 1 : a.radical ? 2 : 0);
  // Fused aromatic junctions have three 1.5-order bonds and carry no H.
  if (used % 1 && used >= 4.5) return 0;
  const states: Record<string, number[]> = {
    C: [4 - Math.abs(n)], Si: [4 - Math.abs(n)], B: [3 - n],
    N: [3 + n], O: [2 + n], P: [3 + n, 5 + n],
    S: [2 + n, 4 + n, 6 + n], Se: [2 + n, 4 + n, 6 + n],
    F: [1 + n], Cl: [1 + n], Br: [1 + n], I: [1 + n],
  };
  // Aromatic S/Se with two aromatic edges are divalent, not thiols.
  if (used === 3 && (a.element === 'S' || a.element === 'Se') && !n) return 0;
  const target = (states[a.element] || []).find(v => v >= usedValence);
  return target == null ? 0 : target - usedValence;
}

export class Graph {
  readonly atoms = new Map<string, Atom>();
  readonly edges = new Map<string, Bond[]>();
  private readonly pairs = new Map<string, Set<string>>();
  constructor(public readonly f: Fragment) {
    if (!f.atoms.length) throw Error(tr('结构为空'));
    if (f.atoms.length > 2000 || f.bonds.length > 4000) throw Error(tr('单个结构过大，最多支持 2000 个原子、4000 条键'));
    for (const a of f.atoms) {
      if (!a.id || this.atoms.has(a.id)) throw Error(tr('原子编号重复或缺失'));
      this.atoms.set(a.id, a);
      this.edges.set(a.id, []);
      this.pairs.set(a.id, new Set());
    }
    const ids = new Set<string>();
    for (const b of f.bonds) {
      if (!this.atoms.has(b.from) || !this.atoms.has(b.to) || b.from === b.to)
        throw Error(tr('化学键端点无效'));
      if (ids.has(b.id) || this.pairs.get(b.from)!.has(b.to)) throw Error(tr('重复化学键或键编号'));
      if (![1, 1.5, 2, 3].includes(b.order)) throw Error(tr('不支持该键级 ') + b.order);
      ids.add(b.id);
      this.pairs.get(b.from)!.add(b.to);
      this.pairs.get(b.to)!.add(b.from);
      this.adj(b.from).push(b);
      this.adj(b.to).push(b);
    }
  }
  at(id: string): Atom { return this.atoms.get(id)!; }
  adj(id: string): Bond[] { return this.edges.get(id)!; }
  neighbors(id: string): string[] { return this.adj(id).map(b => other(b, id)); }
  sum(id: string): number { return this.adj(id).reduce((s, b) => s + b.order, 0); }
  aromatic(id: string): boolean { return this.adj(id).some(b => b.order === 1.5); }

  // A breadth-first traversal with a blocked edge is also the test for a
  // rotatable flank. Returning early avoids scanning the whole molecule.
  walk(start: string, skip?: Bond, stop?: string): Map<string, string> {
    const seen = new Map([[start, '']]);
    for (const id of seen.keys()) {
      for (const b of this.adj(id)) {
        if (b === skip) continue;
        const next = other(b, id);
        if (seen.has(next)) continue;
        seen.set(next, id);
        if (next === stop) return seen;
      }
    }
    return seen;
  }
  inRing(b: Bond): boolean { return this.walk(b.from, b, b.to).has(b.to); }
  checkElements(): void {
    for (const a of this.f.atoms) {
      if (!elements.has(a.element) || !['Element','Unspecified'].includes(a.nodeType) || a.queryLabel)
        throw Error(tr('无法安全转换缩写、查询或未知元素 ') + a.element);
      if (![a.charge,a.isotope,a.radical,a.hydrogenCount ?? 0,a.mapNumber ?? 0].every(Number.isInteger)
        || a.isotope < 0 || (a.hydrogenCount ?? 0) < 0 || (a.mapNumber ?? 0) < 0)
        throw Error(tr('原子属性无效 ') + a.id);
    }
    for (const b of this.f.bonds) if (b.queryLabel || b.queryLabelInfo)
      throw Error(tr('无法安全转换查询键'));
  }
}

export function formula(f: ChemFragment): string {
  const g = new Graph(f);
  g.checkElements();
  const counts = new Map<string, number>();
  let charge = 0;
  function add(symbol: string, n: number) {
    if (n) counts.set(symbol, (counts.get(symbol) ?? 0) + n);
  }
  for (const a of f.atoms) {
    add(a.element, 1);
    add('H', implicitH(a, g.sum(a.id)));
    charge += a.charge;
  }
  const keys = [...counts.keys()].sort();
  const order = counts.has('C') ? ['C','H', ...keys.filter(s => s !== 'C' && s !== 'H')] : keys;
  let result = '';
  for (const s of order) {
    const count = counts.get(s) || 0;
    if (count) result += s + (count > 1 ? String(count) : '');
  }
  return result + (Math.abs(charge) > 1 ? '^' + Math.abs(charge) : '') + (charge > 0 ? '+' : charge < 0 ? '-' : '');
}
