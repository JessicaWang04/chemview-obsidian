// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemFragment } from '../models/ChemDocument';
import type { Bond } from '../chem/graph';
import { Graph, other } from '../chem/graph';
import { captureAlkenes, captureTetra, wedge } from '../chem/stereo';

export type XYZ = { x:number; y:number; z:number };
export type Quad = [number,number,number,number];
export type Pair = { a:number; b:number; length:number };
export type Torsion = { ids:Quad; same:boolean };
export type Chiral = { center:number; ids:Quad; sign:number };
export const sub=(u:XYZ,v:XYZ):XYZ=>({x:u.x-v.x,y:u.y-v.y,z:u.z-v.z});
export const dot=(u:XYZ,v:XYZ)=>u.x*v.x+u.y*v.y+u.z*v.z;
export const cross=(u:XYZ,v:XYZ):XYZ=>({x:u.y*v.z-u.z*v.y,y:u.z*v.x-u.x*v.z,z:u.x*v.y-u.y*v.x});
export const norm=(u:XYZ)=>Math.sqrt(dot(u,u));
export const distance=(u:XYZ,v:XYZ)=>norm(sub(u,v));
export function move(a:XYZ,v:XYZ,k:number){
  a.x+=k*v.x; a.y+=k*v.y; a.z+=k*v.z;
}

// Common bond lengths and radii from MolFolio's coord_gen_3d.dart (Å).
const lengths:Record<string,number[]>={
  'C-C':[1.54,1.34,1.20], 'C-N':[1.47,1.29,1.16], 'C-O':[1.43,1.23],
  'C-S':[1.82,1.60], 'C-F':[1.35], 'C-Cl':[1.77], 'Br-C':[1.94],
  'C-I':[2.14], 'C-H':[1.09], 'N-N':[1.45,1.25,1.10], 'N-O':[1.40,1.21],
  'H-N':[1.01], 'H-O':[0.96], 'O-O':[1.48], 'S-S':[2.05], 'H-S':[1.34],
  'O-P':[1.63,1.48], 'C-P':[1.84], 'C-Si':[1.87], 'O-Si':[1.63],
  'O-S':[1.58,1.45],
};
const radii:Record<string,number>={H:.31,B:.84,C:.76,N:.71,O:.66,F:.57,Si:1.11,
  P:1.07,S:1.05,Cl:1.02,Br:1.20,I:1.39,Se:1.20};
const vdw:Record<string,number>={H:1.20,C:1.70,N:1.55,O:1.52,F:1.47,P:1.80,S:1.80,
  Cl:1.75,Br:1.85,I:1.98,Se:1.90,Si:2.10,B:1.92};
function ideal(a:string,b:string,order:number):number {
  const key=[a,b].sort().join('-');
  if(order===1.5){
    if(key==='C-C')return 1.40;
    if(key==='C-N')return 1.34;
    return (radii[a]+radii[b])*.96;
  }
  return lengths[key]?.[order-1] ?? (radii[a]+radii[b])*(1-.1*(order-1));
}

export function geometry(f:ChemFragment) {
  if(f.atoms.length>96||f.bonds.length>128)throw Error(tr('三维构象最多支持 96 个原子、128 条键，请选取较小的分子。'));
  const g=new Graph(f);
  g.checkElements();
  const n=f.atoms.length;
  const index=new Map(f.atoms.map((a,i)=>[a.id,i]));
  const at=(id:string)=>index.get(id)!;
  const adj=f.atoms.map(a=>g.neighbors(a.id).map(at));
  const order=Array.from({length:n},()=>new Float64Array(n));
  const length=Array.from({length:n},()=>new Float64Array(n));
  const pairs:Pair[]=[];
  for(const [i,a] of f.atoms.entries()){
    if(!Number.isFinite(a.x)||!Number.isFinite(a.y))throw Error(tr('二维结构坐标不完整。'));
    if(adj[i].length>4)throw Error(tr('三维预览暂不支持超过四个邻居的原子。'));
    if(adj[i].length&&!radii[a.element])throw Error(tr('三维预览暂不支持有配位键的元素 ')+a.element+tr('。'));
  }
  for(const b of f.bonds as Bond[]){
    const i=at(b.from),j=at(b.to);
    if(b.doubleStereo&&b.order!==2)throw Error(tr('双键方向与实际键型不一致。'));
    if(b.doubleStereo==='unknown'||b.display==='Wavy') throw Error(tr('请先确认波浪键或未知双键的立体方向。'));
    if((b.display&&!wedge(b)&&!['Solid','Bold','Dash'].includes(b.display))||b.display2)
      throw Error(tr('三维预览不支持该特殊键型。'));
    const d=ideal(f.atoms[i].element,f.atoms[j].element,b.order);
    order[i][j]=order[j][i]=b.order;
    length[i][j]=length[j][i]=d;
    pairs.push({a:i,b:j,length:d});
  }
  // Use the same ordered neighbours as SMILES emission. The centre is on
  // the same side of the three-ligand plane as its implicit hydrogen.
  const chiral:Chiral[]=captureTetra(g).map(spec=>({
    center:at(spec.id),ids:spec.order.map(id=>at(id??spec.id)) as Quad,sign:spec.sign,
  }));
  const alkenes:Torsion[]=[];
  const annotated=captureAlkenes(g);
  for(const b of f.bonds as Bond[]){
    if(b.doubleStereo==='defined'&&!annotated.some(s=>s.bond===b))
      throw Error(tr('此双键的立体标记无法安全映射到三维。'));
  }
  for(const {bond:b,left,right,same} of annotated){
    const j=at(b.from),k=at(b.to);
    const lhs=adj[j].filter(a=>a!==k), rhs=adj[k].filter(a=>a!==j);
    if(lhs.concat(rhs).length>4||lhs.some(i=>order[i][j]!==1)||rhs.some(l=>order[k][l]!==1))
      throw Error(tr('暂不支持累积双键的立体方向。'));
    for(const i of lhs)for(const l of rhs){
      const flipped=(i!==at(other(left,b.from)))!==(l!==at(other(right,b.to)));
      alkenes.push({ids:[i,j,k,l],same:same!==flipped});
    }
  }

  const rings:number[][]=[], seen=new Set<string>();
  const ringEdge=Array.from({length:n},()=>new Uint8Array(n));
  for(const b of f.bonds){
    const parent=g.walk(b.from,b,b.to);
    if(!parent.has(b.to))continue;
    ringEdge[at(b.from)][at(b.to)]=ringEdge[at(b.to)][at(b.from)]=1;
    const path:number[]=[];
    for(let id=b.to;id;id=parent.get(id)!)path.push(at(id));
    const key=path.slice().sort((a,b)=>a-b).join(',');
    if(!seen.has(key)){seen.add(key);rings.push(path);}
  }
  const components:number[][]=[], used=new Set<string>();
  for(const a of f.atoms)if(!used.has(a.id)){
    const ids=[...g.walk(a.id).keys()];
    ids.forEach(id=>used.add(id));components.push(ids.map(at));
  }
  const planar=adj.map((neighbors,i)=>{
    const el=f.atoms[i].element;
    if(el==='N' && neighbors.some(j=>f.atoms[j].element==='C'&&adj[j].some(k=>order[j][k]===2&&f.atoms[k].element==='O')))return true;
    if(['S','P','Se'].includes(el)&&neighbors.length>2)return false;
    return neighbors.some(j=>order[i][j]>1)||el==='B';
  });
  for(const ring of rings){
    if(ring.length!==5||ring.filter(i=>planar[i]).length!==4)continue;
    for(const i of ring)if(['N','O','S','Se'].includes(f.atoms[i].element))planar[i]=true;
  }
  const linear=adj.map((neighbors,i)=>neighbors.some(j=>order[i][j]===3)||
    (neighbors.length===2&&neighbors.every(j=>order[i][j]===2)));
  if(adj.some((neighbors,i)=>linear[i]&&neighbors.length>2))throw Error(tr('线性原子连接了过多的侧链。'));
  const radiiVDW=f.atoms.map(a=>vdw[a.element]??1.7);
  return {f,g,n,adj,length,order,pairs,chiral,alkenes,rings,ringEdge,components,planar,linear,radiiVDW};
}
export type Geometry=ReturnType<typeof geometry>;
