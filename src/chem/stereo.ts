// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import { Graph, implicitH, other } from './graph';
import type { Bond } from './graph';

export interface Tetra { id: string; order: (string | null)[]; sign: number }
export interface Alkene { bond: Bond; left: Bond; right: Bond; same: boolean }

export function wedge(b: Bond): number {
  if (/^Wedge(Begin|End)?$/.test(b.display)) return 1;
  if (/^WedgedHash(Begin|End)$/.test(b.display)) return -1;
  return 0;
}
export const anchor = (b: Bond) => b.display.endsWith('End') ? b.to : b.from;

function orientation(g: Graph, id: string, order: (string | null)[], edge: Bond): number {
  const center = g.at(id);
  const wide = other(edge, id);
  // Invert screen Y. A single wide end is above the page, and an implicit
  // fourth neighbour occupies the remaining side (same sign as the origin).
  const points = order.map(n => {
    if (n === null) return [0,0,0];
    const p = g.at(n), len = Math.hypot(p.x - center.x, p.y - center.y);
    if (len < 1e-7) throw Error(tr('立体键端点重叠'));
    return [(p.x - center.x)/len, (center.y - p.y)/len, n === wide ? 1 : 0];
  });
  const [a,b,c,d] = points;
  const sub = (q: number[]) => q.map((v,i) => v-b[i]);
  const [x,y,z] = sub(a), [u,v,w] = sub(c), [r,s,t] = sub(d);
  const o = x*(v*t-w*s) + y*(w*r-u*t) + z*(u*s-v*r);
  return Math.abs(o) < 1e-5 ? 0 : Math.sign(o);
}

export function tetraSign(g: Graph, id: string, order: (string | null)[]): number {
  const marked = g.adj(id).filter(b => wedge(b) && anchor(b) === id);
  if (!marked.length) return 0;
  if (order.length !== 4 || g.adj(id).some(b => b.order !== 1))
    throw Error(tr('仅支持四面体原子的单键立体方向'));
  const signs = marked.map(b => orientation(g,id,order,b) * wedge(b));
  if (!signs[0] || signs.some(n => n !== signs[0])) throw Error(tr('立体方向冲突或几何退化'));
  return signs[0];
}
export function captureTetra(g: Graph): Tetra[] {
  const out: Tetra[] = [];
  for (const a of g.f.atoms) {
    if (!g.adj(a.id).some(b => wedge(b) && anchor(b) === a.id)) continue;
    const h = implicitH(a,g.sum(a.id));
    if (h > 1) throw Error(tr('无法确定立体中心的氢数'));
    const order = [...g.neighbors(a.id), ...(h ? [null] : [])];
    out.push({id:a.id, order, sign:tetraSign(g,a.id,order)});
  }
  return out;
}
export function applyTetra(g: Graph, specs: Tetra[]) {
  const centers = new Set(specs.map(t => t.id));
  for (const {id, order, sign} of specs) {
    const edges = g.adj(id);
    if (order.length !== 4 || new Set(order).size !== 4 || edges.some(b => b.order !== 1))
      throw Error(tr('仅支持四个配位位置的四面体立体中心'));
    const cost = (b: Bond) => {
      const n = other(b,id);
      return (centers.has(n) ? 100 : 0) + (g.inRing(b) ? 10 : 0) + g.adj(n).length;
    };
    const candidates = edges.filter(b => !b.display).sort((a,b) => cost(a) - cost(b));
    let done = false;
    for (const b of candidates) {
      const o = orientation(g,id,order,b);
      if (!o) continue;
      if (b.from !== id) [b.from,b.to] = [b.to,b.from];
      b.display = o === sign ? 'WedgeBegin' : 'WedgedHashBegin';
      done = true;
      break;
    }
    if (!done) throw Error(tr('无法生成可靠的楔形键'));
  }
}

function flanks(g: Graph, b: Bond, id: string) {
  return g.adj(id).filter(f => f !== b && f.order === 1);
}
function side(g: Graph,b: Bond,id: string,f: Bond) {
  const p=g.at(b.from), q=g.at(b.to), r=g.at(other(f,id));
  const v=(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  if (Math.abs(v)<1e-6) throw Error(tr('共线坐标不能确定双键方向'));
  return Math.sign(v);
}
export function readDirections(g: Graph, dirs: Map<Bond,number>): Alkene[] {
  const specs: Alkene[] = [];
  const used = new Set<Bond>();
  for (const b of g.f.bonds as Bond[]) {
    if (b.order !== 2) continue;
    b.doubleStereo = 'none';
    const marked = (id: string) => flanks(g,b,id).filter(f => dirs.has(f));
    const l=marked(b.from), r=marked(b.to);
    if (!l.length || !r.length) continue;
    if (g.inRing(b)) throw Error(tr('暂不支持环内双键的方向标记'));
    const dir = (f: Bond,id: string) => dirs.get(f)! * (f.from === id ? 1 : -1);
    for (const [id, bonds] of [[b.from,l],[b.to,r]] as [string,Bond[]][]) {
      if (bonds.length>2 || (bonds.length===2 && dir(bonds[0],id)===dir(bonds[1],id)))
        throw Error(tr('双键方向冲突'));
      bonds.forEach(f => used.add(f));
    }
    b.doubleStereo='defined';
    specs.push({bond:b,left:l[0],right:r[0],same:dir(l[0],b.from)===dir(r[0],b.to)});
  }
  if (used.size !== dirs.size) throw Error(tr('方向标记必须成对描述同一双键'));
  return specs;
}
export function captureAlkenes(g: Graph): Alkene[] {
  const result: Alkene[]=[];
  for (const b of g.f.bonds as Bond[]) {
    if (b.order!==2 || b.doubleStereo==='none' || b.doubleStereo==='unknown' || g.inRing(b)) continue;
    const l=flanks(g,b,b.from), r=flanks(g,b,b.to);
    if (!l.length || !r.length) {
      if (b.doubleStereo==='defined') throw Error(tr('双键侧链已变化，请复核立体方向'));
      continue;
    }
    for (const [id,bonds] of [[b.from,l],[b.to,r]] as [string,Bond[]][]) {
      if (bonds.length>2 || (bonds.length===2 && side(g,b,id,bonds[0])===side(g,b,id,bonds[1])))
        throw Error(tr('无法判定双键两侧的几何关系'));
    }
    result.push({bond:b,left:l[0],right:r[0],same:side(g,b,b.from,l[0])===side(g,b,b.to,r[0])});
  }
  return result;
}
export function applyAlkenes(g: Graph,specs: Alkene[]) {
  for (const {bond:b,left,right,same} of specs) {
    if ((side(g,b,b.from,left)===side(g,b,b.to,right))===same) continue;
    const p=g.at(b.from),q=g.at(b.to),dx=q.x-p.x,dy=q.y-p.y;
    for (const id of g.walk(b.to,b).keys()) {
      if (id===b.to) continue;
      const a=g.at(id),t=((a.x-p.x)*dx+(a.y-p.y)*dy)/(dx*dx+dy*dy);
      a.x=2*(p.x+t*dx)-a.x;
      a.y=2*(p.y+t*dy)-a.y;
    }
  }
}

// A shared flank in a conjugated system must receive one consistent direction.
export function writeDirections(g: Graph): Map<Bond,number> {
  const result=new Map<Bond,number>();
  const links=new Map<Bond,[Bond,number][]>();
  for (const {bond:b,left:l,right:r,same} of captureAlkenes(g)) {
    const factor=(same ? 1 : -1) * (l.from===b.from ? 1 : -1) * (r.from===b.to ? 1 : -1);
    for (const [a,c] of [[l,r],[r,l]]) {
      const edges=links.get(a) || [];
      edges.push([c,factor]);
      links.set(a,edges);
    }
  }
  for (const root of links.keys()) {
    if (result.has(root)) continue;
    const queue=[root];
    result.set(root,1);
    for (const a of queue) {
      for (const [b,k] of links.get(a)!) {
        const expected=result.get(a)!*k;
        if (result.has(b) && result.get(b)!==expected) throw Error(tr('共轭体系立体方向冲突'));
        if (!result.has(b)) { result.set(b,expected); queue.push(b); }
      }
    }
  }
  return result;
}
