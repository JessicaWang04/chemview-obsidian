// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemAtom, ChemBond, ChemFragment, Point } from '../models/ChemDocument';

export const LENGTH = 40;
const TAU = Math.PI * 2;
export type Hit = { atom?: string; bond?: string };
export type Tool =
  | 'select' | 'pan' | 'single' | 'double' | 'triple' | 'wedge' | 'hash'
  | 'benzene' | 'ring3' | 'ring4' | 'ring5' | 'ring6' | 'ring7' | 'ring8'
  | 'plus' | 'minus' | 'erase' | `atom-${string}`;

export const isBondTool = (t: Tool) => ['single', 'double', 'triple', 'wedge', 'hash'].includes(t);
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const angle = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
const along = (a: Point, theta: number, length: number): Point =>
  ({ x: a.x + length * Math.cos(theta), y: a.y + length * Math.sin(theta) });

/** Fragment model is plain data, including the optional nested query label. */
export function cloneGraph(f: ChemFragment): ChemFragment {
  return {
    ...f,
    atoms: f.atoms.map(a => ({ ...a })),
    bonds: f.bonds.map(b => b.queryLabelInfo ? { ...b, queryLabelInfo: { ...b.queryLabelInfo } } : { ...b }),
  };
}

/** One immutable snapshot per completed edit. Draft motions never enter either stack. */
export class EditHistory {
  private readonly keys = new WeakMap<ChemFragment,object>();
  private past: ChemFragment[] = [];
  private future: ChemFragment[] = [];
  private current: ChemFragment;

  constructor(initial: ChemFragment, private readonly limit = 100) {
    this.current = cloneGraph(initial);
  }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  // A stable non-mutable key for editor-only metadata. No coordinates are exposed.
  get checkpoint():object {
    let key=this.keys.get(this.current);
    if (!key) {key=Object.freeze({});this.keys.set(this.current,key);}
    return key;
  }
  snapshot() { return cloneGraph(this.current); }

  replace(next: ChemFragment): boolean {
    if (JSON.stringify(this.current) === JSON.stringify(next)) return false;
    this.past.push(this.current);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.current = cloneGraph(next);
    return true;
  }

  undo(): boolean { return this.restore(this.past, this.future); }
  redo(): boolean { return this.restore(this.future, this.past); }

  private restore(from: ChemFragment[], to: ChemFragment[]): boolean {
    const next = from.pop();
    if (!next) return false;
    to.push(this.current);
    this.current = next;
    return true;
  }
}

export function nearest(f: ChemFragment, p: Point, radius: number, except?: string) {
  let found: ChemAtom | undefined;
  for (const a of f.atoms) {
    if (a.id === except) continue;
    const d = distance(a, p);
    if (d <= radius) { radius = d; found = a; }
  }
  return found;
}

/** MolFolio ChemHitTester. Give an intentional touch on the bond body priority
 * over the neighbouring vertex while keeping the atom centre easy to target. */
export function hitTest(f: ChemFragment, p: Point, radius: number): Hit {
  const atom = nearest(f, p, radius);
  const byId = new Map(f.atoms.map(a => [a.id, a]));
  let best: ChemBond | undefined, dist = radius * 0.72, t = 0;
  for (const b of f.bonds) {
    const x = byId.get(b.from), y = byId.get(b.to);
    if (!x || !y) continue;
    const dx = y.x - x.x, dy = y.y - x.y;
    const u = ((p.x - x.x) * dx + (p.y - x.y) * dy) / (dx * dx + dy * dy);
    if (!(u > 0 && u < 1)) continue;
    const d = Math.hypot(p.x - x.x - u * dx, p.y - x.y - u * dy);
    if (d < dist) { best = b; dist = d; t = u; }
  }
  if (atom && best) {
    const core = Math.min(radius * 0.55, LENGTH * 0.32);
    const line = Math.min(radius * 0.38, LENGTH * 0.26);
    const d = distance(atom, p);
    if (t >= 0.28 && t <= 0.72 && dist <= line) return { bond: best.id };
    if (d > core && (dist < d * 0.70 || (dist <= line * 0.7 && d > core * 1.25))) return { bond: best.id };
  }
  return atom ? { atom: atom.id } : best ? { bond: best.id } : {};
}

export function snapEnd(start: Point, end: Point, length = LENGTH): Point {
  const step = Math.PI / 6;
  return along(start, Math.round(angle(start, end) / step) * step, length);
}

// Continue a chain at 120°, or through the largest unoccupied angular sector.
export function nextAngle(f: ChemFragment, a: ChemAtom): number {
  const neighbours: number[] = [];
  let linear = false;
  for (const b of f.bonds) {
    if (b.from !== a.id && b.to !== a.id) continue;
    const n = f.atoms.find(q => q.id === (b.from === a.id ? b.to : b.from));
    if (n) neighbours.push(angle(a, n));
    if (b.order === 3) linear = true;
  }
  if (!neighbours.length) return -Math.PI / 6;
  if (neighbours.length === 1) {
    const x = neighbours[0];
    if (linear) return x + Math.PI;
    const opt = [x + TAU / 3, x - TAU / 3];
    const score = (theta: number) => {
      const p = along(a, theta, LENGTH);
      return Math.cos(theta) - f.atoms.filter(n => distance(n, p) < LENGTH * 0.7).length * 4;
    };
    return score(opt[1]) > score(opt[0]) ? opt[1] : opt[0];
  }
  neighbours.sort((u, v) => u - v);
  let span = -1, out = 0;
  neighbours.forEach((x, i) => {
    const delta = (neighbours[i + 1] ?? (neighbours[0] + TAU)) - x;
    if (delta > span) { out = x + delta / 2; span = delta; }
  });
  return out;
}

function newId(f: ChemFragment, prefix: 'a' | 'b') {
  const list = prefix === 'a' ? f.atoms : f.bonds;
  let i = list.length + 1;
  while (list.some(item => item.id === prefix + i)) i++;
  return prefix + i;
}

function addAtom(f: ChemFragment, p: Point, element = 'C'): ChemAtom {
  const a = { id: newId(f, 'a'), x: p.x, y: p.y, element, charge: 0, isotope: 0, radical: 0, nodeType: 'Element' };
  f.atoms.push(a);
  return a;
}

function connect(f: ChemFragment, a: ChemAtom, b: ChemAtom, order: number, display = '') {
  if (a.id === b.id) return;
  const prev = f.bonds.find(e => (e.from === a.id && e.to === b.id) || (e.from === b.id && e.to === a.id));
  const attrs = { from: a.id, to: b.id, order, bondOrder: String(order), display, display2: '' };
  if (!prev) f.bonds.push({ id: newId(f, 'b'), zOrder: 0, ...attrs });
  else if (prev.order !== order || prev.display !== display || (display && prev.from !== a.id)) {
    Object.assign(prev, attrs);
    delete (prev as ChemBond & { doubleStereo?: string }).doubleStereo;
  }
}

function valenceFree(f: ChemFragment, a: ChemAtom): number {
  const max: Record<string, number> = { C: 4, N: a.charge > 0 ? 4 : 3, O: a.charge > 0 ? 3 : 2, H: 1, F: 1, Cl: 1, Br: 1, I: 1 };
  const used = f.bonds.reduce((n, b) => n + (b.from === a.id || b.to === a.id ? b.order : 0), 0);
  return (max[a.element] ?? 6) - used - (a.hydrogenCount ?? 0);
}

// Local guard against common misclicks. More complex valence states remain
// the caller's responsibility, e.g. coordination compounds and radicals.
function checkRoom(f: ChemFragment, a: ChemAtom, needed: number) {
  if (a.charge || a.radical || !['H','C','O','F','Cl','Br','I'].includes(a.element)) return;
  if (valenceFree(f,a) < needed) throw new Error(a.element + tr(' 的可用价键不足'));
}

/** A ring tool on empty paper places a polygon, on an atom adds a substituent,
 * on a bond shares that edge on its less crowded side. */
function ring(f: ChemFragment, point: Point, anchor: ChemAtom | undefined, edge: ChemBond | undefined, tool: Tool) {
  const aromatic = tool === 'benzene';
  const n = aromatic ? 6 : Number(tool.slice(4));
  let center = point, phase = -Math.PI / 2, step = TAU / n;
  let radius = LENGTH / (2 * Math.sin(Math.PI / n));
  const vertices: ChemAtom[] = [];
  if (edge) {
    const a = f.atoms.find(t => t.id === edge.from), b = f.atoms.find(t => t.id === edge.to);
    if (!a || !b || distance(a,b) < 1e-6) return;
    const need = aromatic && edge.order === 1 ? 2 : 1;
    if (edge.order > 2 || valenceFree(f, a) < need || valenceFree(f, b) < need)
      throw new Error(tr('稠合处没有足够的空余价键'));
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const length = distance(a,b);
    const normal = angle(a,b) + Math.PI / 2;
    const crowd = f.atoms.filter(q => q !== a && q !== b && Math.min(distance(q,a), distance(q,b)) < length * 1.5)
      .reduce((s,q) => s + (q.x - middle.x) * Math.cos(normal) + (q.y - middle.y) * Math.sin(normal), 0);
    const side = crowd > 0 ? -1 : 1;
    radius = length / (2 * Math.sin(Math.PI / n));
    center = along(middle, normal, side * radius * Math.cos(Math.PI / n));
    phase = angle(center, a);
    step *= side;
    vertices.push(a,b);
  } else if (anchor) {
    if (valenceFree(f, anchor) < 1) throw new Error(tr('此原子没有空余价键'));
    const dir = nextAngle(f, anchor);
    center = along(anchor, dir, LENGTH + radius);
    phase = dir + Math.PI;
  }
  const pts: Point[] = [];
  for (let i = vertices.length; i < n; i++) {
    const p = along(center, phase + i * step, radius);
    if (nearest(f, p, Math.min(LENGTH * 0.32, radius * 0.35))) throw new Error(tr('环与已有原子重叠，请选择其他位置'));
    pts.push(p);
  }
  vertices.push(...pts.map(p => addAtom(f,p)));
  if (anchor) connect(f,anchor,vertices[0],1);
  for (let i = edge ? 1 : 0; i < n; i++) {
    let order = 1;
    if (aromatic) {
      order = !edge || edge.order === 1.5 ? 1.5 : (i % 2 === (edge.order === 2 ? 0 : 1) ? 2 : 1);
    }
    connect(f, vertices[i], vertices[(i + 1) % n], order);
  }
}

/** Apply exactly one intent to a detached draft. The caller commits at pointerup. */
export function applyTool(f: ChemFragment, tool: Tool, hit: Hit, start: Point, end?: Point, radius = 12): void {
  const a = f.atoms.find(x => x.id === hit.atom);
  const b = f.bonds.find(x => x.id === hit.bond);
  if (tool === 'erase') {
    if (a) f.atoms = f.atoms.filter(x => x !== a);
    f.bonds = f.bonds.filter(x => x !== b && (!a || (x.from !== a.id && x.to !== a.id)));
  } else if (tool === 'select') {
    if (!end) return;
    if (a && nearest(f, end, 3, a.id)) throw new Error(tr('不能将两个原子移到同一位置'));
    for (const atom of f.atoms) {
      if (atom === a || atom.id === b?.from || atom.id === b?.to) {
        atom.x += end.x - start.x;
        atom.y += end.y - start.y;
      }
    }
  } else if (tool.startsWith('atom-')) {
    const element = tool.slice(5);
    if (a) {
      if (element === a.element) return;
      checkRoom(f, {...a, element, hydrogenCount:undefined, radical:0}, 0);
      Object.assign(a, { element, nodeType: 'Element', isotope: 0, radical: 0 });
      delete a.hydrogenCount;
      delete a.queryLabel;
    } else if (!b) addAtom(f, start, element);
  } else if (tool === 'plus' || tool === 'minus') {
    if (a) a.charge += tool === 'plus' ? 1 : -1;
  } else if (tool.startsWith('ring') || tool === 'benzene') {
    ring(f, start, a, b, tool);
  } else if (isBondTool(tool)) {
    const order = tool === 'double' ? 2 : tool === 'triple' ? 3 : 1;
    const display = tool === 'wedge' ? 'WedgeBegin' : tool === 'hash' ? 'WedgedHashBegin' : '';
    if (b) {
      if (!display && b.order === order && !b.display) return;
      if (order > b.order) {
        for (const v of f.atoms) if (v.id===b.from || v.id===b.to) checkRoom(f,v,order-b.order);
      }
      if (display && b.display === display) [b.from,b.to] = [b.to,b.from];
      delete (b as ChemBond & { doubleStereo?: string }).doubleStereo;
      Object.assign(b, { order, bondOrder: String(order), display, display2: '' });
      return;
    }
    const from = a ?? addAtom(f, start);
    const p = end ? snapEnd(from, end) : along(from, nextAngle(f, from), LENGTH);
    const to = (end && nearest(f,end,radius,from.id)) ?? nearest(f,p,Math.min(radius,10),from.id);
    const previous = to && f.bonds.find(e=>(e.from===from.id && e.to===to.id) || (e.from===to.id && e.to===from.id));
    const need = order - (previous?.order ?? 0);
    if (need > 0) {
      checkRoom(f,from,need);
      if (to) checkRoom(f,to,need);
    }
    connect(f, from, to ?? addAtom(f,p), order, display);
  }
}

