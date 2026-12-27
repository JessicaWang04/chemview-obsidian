// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemFragment } from '../models/ChemDocument';
import { copy, Graph } from '../chem/graph';
import { place } from '../chem/layout';
import { geometry, cross, dot, distance, move, norm, sub } from './geometry';
import type { Geometry, Pair, Quad, XYZ } from './geometry';
export type { XYZ } from './geometry';

type Spring=Pair & {weight:number};
type Volume={ids:Quad; target:number; sign:number};
const square=(n:number)=>n*n;
const clamp=(v:number,low:number,high:number)=>Math.max(low,Math.min(high,v));

// The determinant order matches chem/stereo.ts. A four-explicit-ligand
// centre must lie inside its tetrahedron, not merely next to a signed face.
function faces(ids:Quad,center:number):Quad[]{
  if(ids.includes(center))return [ids];
  return ids.map((_,i)=>ids.map((p,j)=>i===j?center:p) as Quad);
}
function signedFace(points:readonly XYZ[],ids:Quad,center:number){
  const [a,b,c,d]=ids.map(i=>points[i]);
  const product=ids.reduce((v,i)=>i===center?v:v*distance(points[i],points[center]),1);
  return dot(sub(a,b),cross(sub(c,b),sub(d,b)))/product;
}
function perpendicular(v:XYZ,axis:XYZ){
  const p={...v};
  move(p,axis,-dot(v,axis)/dot(axis,axis));
  return p;
}

// Independent of the solver: verify the final values, not its convergence flag.
function check(m:Geometry,p:readonly XYZ[]):void {
  if(p.length!==m.n)throw Error(tr('三维坐标和原子数量不一致。'));
  for(const a of p)if(!a||![a.x,a.y,a.z].every(Number.isFinite))throw Error(tr('三维坐标不完整。'));
  for(const {a,b,length} of m.pairs){
    const d=distance(p[a],p[b]);
    if(!Number.isFinite(d)||d<length*.78||d>length*1.22)throw Error(tr('三维键长异常或原子重合。'));
  }
  for(let i=0;i<m.n;i++)for(let j=0;j<i;j++)if(!m.order[i][j]&&distance(p[i],p[j])<.85)
    throw Error(tr('三维构象存在原子重叠。'));
  for(const {center,ids,sign} of m.chiral){
    for(const face of faces(ids,center)){
      const volume=sign*signedFace(p,face,center);
      if(!(volume>.14))throw Error(tr('三维构象的四面体手性发生翻转或退化。'));
    }
  }
  for(const {ids:[i,j,k,l],same} of m.alkenes){
    const axis=sub(p[k],p[j]);
    const u=perpendicular(sub(p[i],p[j]),axis),v=perpendicular(sub(p[l],p[k]),axis);
    if(norm(u)<.4*m.length[i][j]||norm(v)<.4*m.length[k][l])
      throw Error(tr('双键侧链共线，无法核对 E/Z 方向。'));
    const agreement=dot(u,v)/(norm(u)*norm(v))*(same?1:-1);
    if(!(agreement>.93))throw Error(tr('双键的 E/Z 方向发生翻转或扭曲。'));
  }
  for(const [j,neighbors] of m.adj.entries()){
    for(const i of neighbors)for(const k of neighbors)if(i<k){
      const u=sub(p[i],p[j]),v=sub(p[k],p[j]);
      const cos=dot(u,v)/(norm(u)*norm(v));
      const invalid=m.linear[j] ? cos>-.965 : cos<-.995||cos>.8;
      if(invalid)
        throw Error(tr('三维键角退化，请检查连接和立体标记。'));
    }
  }
}

export function verify3D(f:ChemFragment,points:readonly XYZ[]):void{
  check(geometry(f),points);
}

// MolFolio distance geometry, expressed as sparse constraints: 1–2 and
// 1–3 targets, selected 1–4 distances, planar and signed-volume restraints.
function restraints(m:Geometry){
  const {n,adj,pairs,length,order,planar,linear,rings,ringEdge}=m;
  const angles:Spring[]=[],torsion:Spring[]=[],volumes:Volume[]=[],contacts:Pair[]=[];
  const close=Array.from({length:n},()=>new Uint8Array(n));
  const cosTheta=(i:number)=>linear[i]?-1:planar[i]?-.5:-1/3;
  const polygon=(r:number[])=>r.length<=7&&r.every(i=>planar[i]);
  const plane=(a:number,b:number,c:number,d:number)=>{
    volumes.push({ids:[a,b,c,d],target:0,sign:0});
  };
  for(let j=0;j<n;j++){
    const neighbors=adj[j];
    if(planar[j]&&neighbors.length===3)plane(j,neighbors[0],neighbors[1],neighbors[2]);
    for(const i of neighbors)for(const k of neighbors)if(i<k&&!order[i][k]){
      const a=length[i][j],b=length[j][k];
      let cos=cosTheta(j);
      const ring=rings.find(r=>r.length<=5&&r.includes(i)&&r.includes(j)&&r.includes(k));
      if(ring)cos=-Math.cos(2*Math.PI/ring.length);
      angles.push({a:i,b:k,length:Math.sqrt(a*a+b*b-2*a*b*cos),weight:linear[j] ? .68 : .27});
      close[i][k]=close[k][i]=1;
    }
  }
  for(const r of rings){
    if(polygon(r)&&r.length>=4){
      for(let i=0;i<r.length;i++)plane(r[i],r[(i+1)%r.length],r[(i+2)%r.length],r[(i+3)%r.length]);
    }
    if(r.length===6){
      const avg=r.reduce((sum,i,j)=>sum+length[i][r[(j+1)%6]],0)/6;
      for(let j=0;j<3;j++)torsion.push({a:r[j],b:r[j+3],length:avg*(polygon(r)?2:Math.sqrt(11/3)),weight:.16});
    }
  }
  for(const {center,ids,sign} of m.chiral){
    for(const face of faces(ids,center)){
      const unit=face.reduce((p,i)=>i===center?p:p*length[center][i],1);
      volumes.push({ids:face,target:.60*unit,sign});
    }
  }
  function prefer(i:number,j:number,k:number,l:number,cos:number,weight:number){
    const a=length[i][j],b=length[j][k],c=length[k][l];
    const h=cosTheta(j),t=cosTheta(k);
    const x=a*Math.sqrt(1-h*h),y=c*Math.sqrt(1-t*t);
    const d=Math.sqrt(square(b-a*h-c*t)+x*x+y*y-2*x*y*cos);
    torsion.push({a:i,b:l,length:d,weight});
  }
  for(const {ids:[i,j,k,l],same} of m.alkenes){
    prefer(i,j,k,l,same?1:-1,.36);
  }
  for(const {a:j,b:k} of pairs){
    if(order[j][k]===2||order[j][k]===1.5){
      for(const i of adj[j])for(const l of adj[k])if(i!==k&&l!==j&&i!==l)
        plane(i,j,k,l);
    }else if(order[j][k]===1&&!ringEdge[j][k]&&!linear[j]&&!linear[k]){
      const i=adj[j].find(v=>v!==k),l=adj[k].find(v=>v!==j);
      if(i==null||l==null)continue;
      const amide=(m.f.atoms[j].element==='N'||m.f.atoms[k].element==='N')&&planar[j]&&planar[k];
      if(amide)plane(i,j,k,l);
      if(adj[j].length===2&&adj[k].length===2&&!planar[j]&&!planar[k])
        prefer(i,j,k,l,-1,.055);
    }
  }
  for(let i=0;i<n;i++)for(let j=0;j<i;j++)if(!order[i][j]&&!close[i][j])
    contacts.push({a:i,b:j,length:.78*(m.radiiVDW[i]+m.radiiVDW[j])});
  return {angles,torsion,volumes,contacts};
}
type Restraints=ReturnType<typeof restraints>;

// A bounded distance projection, with a deterministic fallback for coincident atoms.
function adjust(p:XYZ[],s:Pair,w:number,repel=false){
  const a=p[s.a],b=p[s.b],x=a.x-b.x,y=a.y-b.y,z=a.z-b.z;
  const d2=x*x+y*y+z*z;
  if(repel&&d2>=s.length*s.length)return;
  if(d2<1e-14){a.z+=.01;b.z-=.01;return;}
  const d=Math.sqrt(d2),k=.5*w*(s.length/d-1);
  a.x+=x*k;a.y+=y*k;a.z+=z*k;
  b.x-=x*k;b.y-=y*k;b.z-=z*k;
}

// Gradient of (a-b) · ((c-b) × (d-b)). A zero-sign restraint means
// coplanarity, otherwise only the deficient signed half-space is corrected.
function projectVolume(p:XYZ[],r:Volume){
  const [a,b,c,d]=r.ids.map(i=>p[i]);
  const u=sub(a,b),v=sub(c,b),w=sub(d,b);
  const ga=cross(v,w),vol=dot(ga,u);
  if(r.sign&&vol*r.sign>=r.target)return;
  const gc=cross(w,u),gd=cross(u,v);
  const gb={x:-ga.x-gc.x-gd.x,y:-ga.y-gc.y-gd.y,z:-ga.z-gc.z-gd.z};
  const den=dot(ga,ga)+dot(gb,gb)+dot(gc,gc)+dot(gd,gd);
  if(den<1e-10)return;
  const delta=clamp((r.target*r.sign-vol)/den,-.15,.15)*(r.sign ? .85 : .52);
  move(a,ga,delta);move(b,gb,delta);move(c,gc,delta);move(d,gd,delta);
}

function seed(m:Geometry,trial:number):XYZ[]{
  const {f,n,components,planar,linear,rings}=m;
  let state=42+trial*17;
  function random(){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296-.5;
  }
  let flat=f;
  const spans=()=>m.pairs.map(({a,b})=>Math.hypot(flat.atoms[a].x-flat.atoms[b].x,flat.atoms[a].y-flat.atoms[b].y)).sort((a,b)=>a-b);
  let lengths=spans();
  if(lengths.length&&(lengths[0]<1e-5||lengths[lengths.length-1]>lengths[0]*4)){
    flat=copy(f);place(new Graph(flat));lengths=spans();
  }
  const scale=1.5/(lengths[Math.floor(lengths.length/2)]||1);
  const p=flat.atoms.map(a=>({x:a.x*scale,y:-a.y*scale,z:0}));
  const fixedPlane=new Set<number>();
  for(const r of rings)if(r.every(i=>planar[i]))for(const i of r)fixedPlane.add(i);
  for(let i=0;i<n;i++)if(!planar[i]&&!linear[i]&&!fixedPlane.has(i))p[i].z=random()*(trial ? .98 : .64);
  for(const r of rings){
    if(r.some(i=>planar[i]||linear[i]))continue;
    if(r.length===6){
      // A regular projected hexagon at alternating ±L/6 is an ideal chair.
      const flip=trial%2?-1:1;
      r.forEach((i,j)=>{p[i].z=flip*(j%2?-1:1)*.255;});
    }else if(r.length===5){
      r.forEach((i,j)=>{p[i].z=j===trial%5 ? .5 : 0;});
    }
  }
  // A disconnected salt has no meaningful inter-component conformation.
  // Separate components along X, preserving every internal orientation.
  let edge=0;
  for(const ids of components){
    const left=Math.min(...ids.map(i=>p[i].x));
    const meanY=ids.reduce((s,i)=>s+p[i].y,0)/ids.length;
    for(const i of ids){p[i].x+=edge-left;p[i].y-=meanY;}
    edge=Math.max(...ids.map(i=>p[i].x))+4;
  }
  return p;
}

function optimize(m:Geometry,r:Restraints,p:XYZ[]){
  const steps=m.n>48?135:210;
  const straight=m.adj.map((_,i)=>i).filter(j=>m.linear[j]&&m.adj[j].length===2);
  for(let k=0;k<steps;k++){
    const progress=k/steps;
    for(const s of r.contacts)adjust(p,s,.14,true);
    for(const s of r.torsion)adjust(p,s,s.weight);
    for(const s of r.angles)adjust(p,s,s.weight);
    for(const q of r.volumes)projectVolume(p,q);
    // A 1–3 distance approaches 180° with a vanishing derivative. Also
    // constrain sp centres to their bond-length-weighted line segment.
    for(const j of straight){
      const [i,l]=m.adj[j],a=m.length[i][j],b=m.length[j][l];
      const target=sub(p[i],p[j]);
      move(target,sub(p[l],p[i]),a/(a+b));
      move(p[j],target,.5);
      move(p[i],target,-.25);
      move(p[l],target,-.25);
    }
    for(const s of m.pairs)adjust(p,s,.72+.22*progress);
  }
  for(const axis of ['x','y','z'] as const){
    const mean=p.reduce((sum,a)=>sum+a[axis],0)/m.n;
    for(const q of p)q[axis]-=mean;
  }
  const error=(s:Pair)=>distance(p[s.a],p[s.b])-s.length;
  let score=0;
  for(const s of m.pairs)score+=40*square(error(s));
  for(const s of r.angles)score+=3*square(error(s));
  for(const s of r.torsion)score+=s.weight*square(error(s));
  for(const s of r.contacts)score+=5*square(Math.min(0,error(s)));
  return score;
}

/** Deterministic small-molecule preview. No atom additions or mutation of f. */
export function generate3D(f:ChemFragment):XYZ[]{
  const m=geometry(f),r=restraints(m);
  let best:XYZ[]|undefined, score=Infinity, reason='';
  const trials=m.n>48?2:4;
  for(let trial=0;trial<trials;trial++){
    const p=seed(m,trial);
    const value=optimize(m,r,p);
    try{check(m,p);}catch(e){reason=e instanceof Error?e.message:String(e);continue;}
    if(value<score){score=value;best=p;}
    if(score<1e-8)break;
  }
  if(!best)throw Error(reason||tr('未找到通过几何检查的三维构象，请核对结构和立体键。'));
  return best;
}
