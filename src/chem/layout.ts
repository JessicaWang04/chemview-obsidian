// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import { copy, Graph } from './graph';
import type { Fragment } from './graph';
import { applyAlkenes, applyTetra, captureAlkenes, captureTetra, wedge } from './stereo';

const length=40;
const turn=2*Math.PI;
type XY={x:number;y:number};
const point=(a:XY,angle:number) => ({x:a.x+length*Math.cos(angle),y:a.y+length*Math.sin(angle)});
const angle=(a:XY,b:XY) => Math.atan2(b.y-a.y,b.x-a.x);
const dist=(a:XY,b:XY) => Math.hypot(a.x-b.x,a.y-b.y);

// For each edge, find its shortest alternative path. Small polygons are
// placed first. This is a depiction heuristic, not an SSSR descriptor.
function cycles(g:Graph) {
  const unique=new Map<string,string[]>();
  for(const b of g.f.bonds){
    const parent=g.walk(b.from,b,b.to);
    if(!parent.has(b.to)) continue;
    const path:string[]=[];
    for(let x=b.to;x;x=parent.get(x)!) path.push(x);
    unique.set(JSON.stringify(path.slice().sort()),path);
  }
  return [...unique.values()].sort((a,b)=>a.length-b.length);
}

// A regular polygon cannot satisfy all closures in a bridged cage. Only
// adjust badly stretched or coincident layouts, before placing any wedges.
function relaxCage(g:Graph,ids:string[]) {
  if(ids.length<4||ids.length>200)return;
  const atoms=ids.map(id=>g.at(id));
  const edges=g.f.bonds.filter(b=>ids.includes(b.from));
  const deformed=edges.some(b=>Math.abs(dist(g.at(b.from),g.at(b.to))-length)>8);
  if(!deformed&&!atoms.some((a,i)=>atoms.slice(i+1).some(b=>dist(a,b)<16)))return;
  function separate(a:XY,b:XY,goal:number,weight:number){
    const d=dist(a,b),k=weight*(d-goal);
    const dx=d<1e-6?k*0.8:k*(a.x-b.x)/d, dy=d<1e-6?k*0.6:k*(a.y-b.y)/d;
    a.x-=dx;a.y-=dy;b.x+=dx;b.y+=dy;
  }
  for(let step=0;step<72;step++){
    for(const edge of edges)separate(g.at(edge.from),g.at(edge.to),length,0.23);
    for(let i=0;i<atoms.length;i++)for(let j=i+1;j<atoms.length;j++){
      const a=atoms[i],b=atoms[j];
      if(Math.abs(a.x-b.x)<30&&Math.abs(a.y-b.y)<30&&dist(a,b)<30)separate(a,b,30,0.35);
    }
  }
}

export function place(g: Graph): void {
  const all=cycles(g);
  let offset=0;
  const done=new Set<string>();
  for(const root of g.atoms.keys()){
    if(done.has(root)) continue;
    const ids=[...g.walk(root).keys()];
    const rings=all.filter(r=>ids.includes(r[0]));
    const placed=new Set<string>();
    const set=(id:string,p:XY)=>{
      const a=g.at(id);a.x=p.x;a.y=p.y;placed.add(id);
    };
    function penalty(p:XY,except:string){
      let score=0;
      for(const id of placed){
        if(id===except) continue;
        const a=g.at(id), x=Math.abs(a.x-p.x), y=Math.abs(a.y-p.y);
        if(x>80||y>80)continue;
        const d=(x*x+y*y)/1600;
        score+=d<0.65 ? (0.65-d)*1000 : 0.08/(d+0.01);
      }
      return score;
    }
    function grow(from:string){
      const a=g.at(from);
      const angles=g.neighbors(from).filter(n=>placed.has(n)).map(n=>angle(a,g.at(n)));
      if(!angles.length)return Math.PI/6;
      const linear=g.adj(from).some(b=>b.order===3) || g.adj(from).filter(b=>b.order===2).length===2;
      const target=linear ? Math.PI : g.adj(from).length>=4 ? Math.PI/2 : turn/3;
      let best=Infinity, result=0;
      const samples=Array.from({length:24},(_,i)=>i*Math.PI/12);
      for(const b of angles) samples.push(b-target,b+target);
      if(angles.length===2) samples.push(Math.atan2(-Math.sin(angles[0])-Math.sin(angles[1]),-Math.cos(angles[0])-Math.cos(angles[1])));
      for(const v of samples){
        const nearest=Math.min(...angles.map(u=>Math.acos(Math.cos(u-v))));
        const score=penalty(point(a,v),from)+10*Math.pow(nearest-target,2)-0.15*Math.cos(v);
        if(score<best){best=score;result=v;}
      }
      return result;
    }
    function polygon(r:string[]){
      const n=r.length, step=turn/n;
      const shared=r.findIndex((id,i)=>placed.has(id)&&placed.has(r[(i+1)%n]));
      const start=shared>=0?shared:Math.max(0,r.findIndex(id=>placed.has(id)));
      const path=r.slice(start).concat(r.slice(0,start));
      const first=path[0];
      if(!placed.has(first)) set(first,{x:0,y:0});
      const origin=g.at(first);
      const outward=shared<0 && placed.size>1 ? grow(first) : 0;
      let best=Infinity,choice:XY[]=[];
      for(const sign of [1,-1]){
        const pts:XY[]=[origin];
        let v=shared>=0 ? angle(origin,g.at(path[1])) : outward-sign*(Math.PI-step)/2;
        let score=0;
        for(let i=1;i<n;i++){
          const p=point(pts[i-1],v);
          pts.push(p);
          if(placed.has(path[i])) score+=10*dist(p,g.at(path[i]));
          else score+=penalty(p,first);
          v+=sign*step;
        }
        if(score<best){best=score;choice=pts;}
      }
      path.forEach((id,i)=>{if(!placed.has(id)) set(id,choice[i]);});
    }
    if(rings.length) polygon(rings.shift()!);
    else set(ids.find(id=>g.adj(id).length<=1)||root,{x:0,y:0});
    // Visit adjacent rings before growing branches so fused bonds stay shared.
    for(const id of placed){
      let ix:number;
      while((ix=rings.findIndex(r=>r.some(n=>placed.has(n))))>=0)
        polygon(rings.splice(ix,1)[0]);
      for(const next of g.neighbors(id)){
        if(placed.has(next)) continue;
        set(next,point(g.at(id),grow(id)));
        while((ix=rings.findIndex(r=>r.includes(next)))>=0) polygon(rings.splice(ix,1)[0]);
      }
    }
    relaxCage(g,ids);
    const xs=ids.map(id=>g.at(id).x), ys=ids.map(id=>g.at(id).y);
    const minX=Math.min(...xs),midY=(Math.max(...ys)+Math.min(...ys))/2;
    for(const id of ids){
      const a=g.at(id);
      a.x+=offset-minX;a.y-=midY;done.add(id);
    }
    offset+=Math.max(...xs)-minX+2*length;
  }
}

export function layout(f: Fragment): Fragment {
  const out=copy(f);
  if (f.showPerspective || f.atoms.some(a=>a.z)) throw Error(tr('二维清理会破坏三维信息'));
  const g=new Graph(out), tetra=captureTetra(g), alkenes=captureAlkenes(g);
  for(const b of out.bonds) if(wedge(b)) b.display='';
  place(g);
  applyAlkenes(g,alkenes);
  applyTetra(g,tetra);
  return out;
}
