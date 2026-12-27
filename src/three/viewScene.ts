// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { XYZ } from './conformer';
import type { ChemFragment } from '../models/ChemDocument';
import { implicitH } from '../chem/graph';

export interface Link { from: number; to: number; order: number; interior?: number[] }
export interface Scene {
  origin: XYZ;
  points: XYZ[];
  elements: string[];
  bonds: Link[];
  count: number; // original atoms only
  radius: number;
  radiusWithH: number;
}

const X = {x:1,y:0,z:0}, Y = {x:0,y:1,z:0}, Z = {x:0,y:0,z:1};
const add = (a: XYZ,b: XYZ): XYZ => ({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const mul = (a: XYZ,m: number): XYZ => ({x:a.x*m,y:a.y*m,z:a.z*m});
const sub = (a: XYZ,b: XYZ): XYZ => ({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const dot = (a: XYZ,b: XYZ) => a.x*b.x+a.y*b.y+a.z*b.z;
const length = (a: XYZ) => Math.hypot(a.x,a.y,a.z);
const unit = (a: XYZ, fallback: XYZ = X) => length(a)>1e-8 ? mul(a,1/length(a)) : fallback;
const cross = (a: XYZ,b: XYZ): XYZ => ({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const perpendicular = (a: XYZ) => unit(cross(a,Math.abs(a.z)<0.8 ? Z : Y));

/** Unit quaternion. Angles are in radians about the fixed camera axes. */
export class Orientation {
  private w = 1;
  private v: XYZ = {x:0,y:0,z:0};

  turn(pitch: number,yaw: number,roll = 0) {
    const angle = Math.hypot(pitch,yaw,roll);
    if (!Number.isFinite(angle) || angle<1e-10) return;
    const r = mul({x:pitch,y:yaw,z:roll},Math.sin(angle/2)/angle);
    const c = Math.cos(angle/2);
    const w = c*this.w-dot(r,this.v);
    const v = add(add(mul(this.v,c),mul(r,this.w)),cross(r,this.v));
    const inverse = 1/Math.sqrt(w*w+dot(v,v));
    this.w = w*inverse;
    this.v = mul(v,inverse);
  }

  apply(p: XYZ, center: XYZ): XYZ {
    const u = sub(p,center);
    const t = mul(cross(this.v,u),2);
    return add(p,add(mul(t,this.w),cross(this.v,t)));
  }
}

// Directions for visual hydrogens only. No inferred position is added to
// the authoritative point array, tetrahedral descriptors or exported graph.
function directions(v: XYZ[], count: number, trigonal: boolean, ref?: XYZ): XYZ[] {
  if (!v.length) {
    if (count===1) return [X];
    if (count===2) return [unit({x:1,y:-0.78,z:0}),unit({x:-1,y:-0.78,z:0})];
    if (trigonal) return [Y,{x:0.8660254,y:-0.5,z:0},{x:-0.8660254,y:-0.5,z:0}];
    return [{x:1,y:1,z:1},{x:1,y:-1,z:-1},{x:-1,y:1,z:-1},{x:-1,y:-1,z:1}].map(a=>unit(a));
  }
  const axis = unit(mul(v.reduce(add),-1),perpendicular(v[0]));
  if (v.length>=3 || (v.length===2 && count===1)) return [axis];
  if (v.length===2) {
    const n = unit(cross(v[0],v[1]),perpendicular(axis));
    return [1,-1].map(sign => add(mul(axis,Math.sqrt(1/3)),mul(n,sign*Math.sqrt(2/3))));
  }
  const base = ref ? unit(sub(ref,mul(axis,dot(ref,axis))),perpendicular(axis)) : perpendicular(axis);
  const ortho = cross(axis,base);
  const height = trigonal ? 0.5 : 1/3;
  const step = trigonal ? Math.PI : Math.PI*2/3;
  return Array.from({length:count},(_,i)=>{
    const a = i*step;
    const ring = add(mul(base,Math.cos(a)),mul(ortho,Math.sin(a)));
    return add(mul(axis,height),mul(ring,Math.sqrt(1-height*height)));
  });
}

export function atomRadius(element: string) {
  if (element==='H') return 0.205;
  if (element==='I' || element==='Br') return 0.43;
  if (element==='S' || element==='P' || element==='Cl') return 0.39;
  return element==='F' || element==='O' ? 0.31 : 0.345;
}

// Vertices on a shortest alternative aromatic path tell the renderer which
// side of the projected bond is inside the ring. Computed once per scene.
function ringInterior(link: Link, aromatic: number[][]) {
  const prev = new Map([[link.from,-1]]);
  for(const i of prev.keys()) {
    for(const j of aromatic[i]) {
      if((i===link.from && j===link.to) || prev.has(j)) continue;
      if(j===link.to) {
        const path: number[]=[];
        for(let k=i; k!==link.from; k=prev.get(k)!) path.push(k);
        return path;
      }
      prev.set(j,i);
    }
  }
  return undefined;
}

export function makeScene(f: ChemFragment, source: readonly XYZ[]): Scene {
  if (!source.length || source.length!==f.atoms.length) throw new Error(tr('三维坐标数量与原子不符'));
  const points = source.map(({x,y,z})=>{
    if (![x,y,z].every(Number.isFinite)) throw new Error(tr('三维坐标必须是有限数值'));
    return {x,y,z};
  });
  const count = source.length;
  const origin = mul(points.reduce(add),1/count);
  const ids = new Map(f.atoms.map((a,i)=>[a.id,i]));
  if (ids.size!==count) throw new Error(tr('原子编号重复'));
  const elements = f.atoms.map(a=>a.element);
  const adjacent = f.atoms.map(()=>[] as number[]);
  const carbonyl = new Set<number>();
  const sums = f.atoms.map(()=>0);
  const maxOrder = f.atoms.map(()=>0);
  const aromatic = f.atoms.map(()=>[] as number[]);
  const bonds: Link[] = f.bonds.map(b=>{
    const from = ids.get(b.from), to = ids.get(b.to);
    if (from==null || to==null || from===to) throw new Error(tr('无效的三维键端点'));
    adjacent[from].push(to);
    adjacent[to].push(from);
    if (b.order===2) {
      if (elements[from]==='C' && elements[to]==='O') carbonyl.add(from);
      if (elements[to]==='C' && elements[from]==='O') carbonyl.add(to);
    }
    if (b.order===1.5) { aromatic[from].push(to); aromatic[to].push(from); }
    for (const i of [from,to]) {
      sums[i]+=b.order;
      maxOrder[i]=Math.max(maxOrder[i],b.order);
    }
    return {from,to,order:b.order};
  });
  for (const e of bonds) if (e.order===1.5) e.interior=ringInterior(e,aromatic);
  let radius=0.85;
  points.forEach((p,i)=>{radius=Math.max(radius,length(sub(p,origin))+atomRadius(elements[i]));});
  let radiusWithH=radius;
  for (let i=0;i<count;i++) {
    const a=f.atoms[i], h=implicitH(a,sums[i]);
    if (a.element==='H' || h<1 || h>4 || !Number.isInteger(h)) continue;
    const neighbours=adjacent[i], j=neighbours[0];
    const vectors=neighbours.map(k=>unit(sub(points[k],points[i])));
    const next=neighbours.length===1 ? adjacent[j].find(k=>k!==i) : undefined;
    const ref=next==null ? undefined : sub(points[j],points[next]);
    const amide=a.element==='N' && !a.charge && neighbours.some(k=>carbonyl.has(k));
    const trigonal=amide || maxOrder[i]===2 || maxOrder[i]===1.5 || (a.element==='B' && !a.charge);
    const dirs=maxOrder[i]===3 && vectors.length===1 ? [mul(vectors[0],-1)] : directions(vectors,h,trigonal,ref);
    const len = a.element==='O' ? 0.96 : a.element==='N' ? 1.01 : a.element==='S' ? 1.34 : 1.09;
    for (const dir of dirs.slice(0,h)) {
      const p=add(points[i],mul(dir,len));
      radiusWithH=Math.max(radiusWithH,length(sub(p,origin))+atomRadius('H'));
      bonds.push({from:i,to:points.length,order:1});
      points.push(p);
      elements.push('H');
    }
  }
  return {points,elements,count,origin,bonds,radius,radiusWithH};
}

