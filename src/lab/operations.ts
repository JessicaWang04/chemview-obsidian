// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import {Graph,copy,Fragment,bond,implicitH} from '../chem/graph';
import {parseSmiles,writeSmiles} from '../chem';
import {checkedMol} from '../chem/checked';
import {wedge} from '../chem/stereo';
import {nextAngle} from '../draw/graph';
import {parts} from './model';

export const groups={Ph:'c1ccccc1',Me:'C',Et:'CC',Boc:'C(=O)OC(C)(C)C',Ts:'S(=O)(=O)c1ccc(C)cc1',TBS:'[Si](C)(C)C(C)(C)C',Ac:'C(=O)C',OMe:'OC',Bn:'Cc1ccccc1',CF3:'C(F)(F)F',CN:'C#N',COOH:'C(=O)O'};
export function selectedMolecules(f:Fragment,ids:Set<string>){
  return parts(f).filter(p=>!ids.size||p.atoms.some(a=>ids.has(a.id)))
}
function uniqueId(used:Set<string>){
  let i=used.size+1;
  while(used.has('cv'+i))i++;
  const k='cv'+i;used.add(k);return k
}
function append(f:Fragment,p:Fragment,dx:number,dy:number){
  const ids=new Set([...f.atoms,...f.bonds].map(a=>a.id)),map=new Map<string,string>();
  for(const a of p.atoms){
    const id=uniqueId(ids);map.set(a.id,id);
    f.atoms.push({...a,id,x:a.x+dx,y:a.y+dy});
  }
  for(const b of p.bonds)f.bonds.push({...b,id:uniqueId(ids),from:map.get(b.from)!,to:map.get(b.to)!});
  return {first:map.get(p.atoms[0].id)!,id:uniqueId(ids)}
}
export function graft(src:Fragment,label:keyof typeof groups,site?:string){
  const f=copy(src),p=parseSmiles(groups[label]);
  const tail=f.atoms.find(a=>a.id===site);
  if(label==='TBS')p.atoms[0].hydrogenCount=tail?0:1;
  if(!tail){
    append(f,p,Math.max(-80,...f.atoms.map(a=>a.x))+80,0);
    return f
  }
  const g=new Graph(f);
  if(implicitH(tail,g.sum(tail.id))<1||tail.hydrogenCount!=null||g.adj(tail.id).some(wedge))throw Error(tr('请选择带可替换隐氢、没有楔键的连接位点'));
  const theta=nextAngle(f,tail),x=tail.x+40*Math.cos(theta),y=tail.y+40*Math.sin(theta);
  const center=p.atoms[0],px=center.x,py=center.y;
  // Attach via the largest free angular sector at the new anchor.
  const angle=theta+Math.PI-nextAngle(p,center);
  for(const a of p.atoms){
    const u=a.x-px,v=a.y-py;
    a.x=u*Math.cos(angle)-v*Math.sin(angle);a.y=u*Math.sin(angle)+v*Math.cos(angle);
    if(f.atoms.some(b=>Math.hypot(b.x-x-a.x,b.y-y-a.y)<12))throw Error(tr('基团与已有结构重叠，请调整位置'));
  }
  const {id,first}=append(f,p,x,y);f.bonds.push(bond(id,tail.id,first,1));
  checkedMol(f);return f
}
export type Op='copy'|'rotate'|'mirror'|'align'|'distribute';
export function transform(src:Fragment,op:Op,selected=new Set<string>()){
  if(!src.atoms.length)throw Error(tr('请先绘制分子'));
  const out=copy(src),list=selectedMolecules(src,selected);
  if(!list.length)throw Error(tr('没有选中分子'));
  const center=(p:Fragment,k:'x'|'y')=>p.atoms.reduce((n,a)=>n+a[k],0)/p.atoms.length;
  const avg=list.reduce((s,p)=>s+center(p,'y'),0)/list.length;
  const delta=Math.max(...src.atoms.map(a=>a.x))-Math.min(...list.flatMap(p=>p.atoms.map(a=>a.x)))+80;
  let left=Math.min(...list.flatMap(p=>p.atoms.map(a=>a.x)));
  for(const part of list.sort((a,b)=>center(a,'x')-center(b,'x'))){
    if(op==='copy'){
      if(part.atoms.some(a=>a.mapNumber))throw Error(tr('不能复制带映射号的分子'));
      append(out,part,delta,0);continue;
    }
    const x=center(part,'x'),y=center(part,'y'),ids=new Set(part.atoms.map(a=>a.id));
    const shift=left-Math.min(...part.atoms.map(a=>a.x));
    left=Math.max(...part.atoms.map(a=>a.x))+shift+80;
    for(const a of out.atoms)if(ids.has(a.id)){
      if(op==='rotate'){
        const u=a.x-x,v=a.y-y;
        a.x=x+Math.sqrt(3)/2*u-v/2;a.y=y+u/2+Math.sqrt(3)/2*v;
      }else if(op==='mirror')a.x=2*x-a.x;
      else{a.y+=avg-y;if(op==='distribute')a.x+=shift}
    }
    if(op==='mirror')for(const b of out.bonds)if(ids.has(b.from)&&wedge(b)){
      b.display=(wedge(b)>0?'WedgedHash':'Wedge')+(b.display.endsWith('End')?'End':'Begin')
    }
  }
  if(op!=='copy'&&writeSmiles(out)!==writeSmiles(src))throw Error(tr('操作改变了构型，已取消'));
  checkedMol(out);return out
}

