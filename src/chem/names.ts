// SPDX-License-Identifier: MPL-2.0
// Local, bounded substitutive nomenclature. Never infer connectivity from a formula.
import {Graph,implicitH,other,formula} from './graph';
import {captureAlkenes,captureTetra,tetraSign,wedge} from './stereo';
import type {ChemFragment} from '../models/ChemDocument';
import {label,subscripts} from '../text/formula';

export interface Names {en:string;zh:string;formula:string;stereo:boolean}
type Pair=[string,string];
type Part={at:number;term:Pair};
type Choice={rank:number[];name:Pair;path:string[];singleRing?:boolean};
const en=['','meth','eth','prop','but','pent','hex','hept','oct','non','dec','undec','dodec','tridec','tetradec','pentadec','hexadec','heptadec','octadec','nonadec','icos'];
const zh=['','甲','乙','丙','丁','戊','己','庚','辛','壬','癸','十一','十二','十三','十四','十五','十六','十七','十八','十九','二十'];
const multiples=['','','di','tri','tetra','penta','hexa','hepta','octa','nona','deca'];
const times=['','','二','三','四','五','六','七','八','九','十'];
const halogen:Record<string,Pair>={F:['fluoro','氟'],Cl:['chloro','氯'],Br:['bromo','溴'],I:['iodo','碘']};
const atomic:Record<string,number>={C:6,N:7,O:8,F:9,Cl:17,Br:35,I:53};
const valences:Record<string,number>={C:4,N:3,O:2,F:1,Cl:1,Br:1,I:1};
const unsupported=():never=>{throw Error(label('This structure is outside the local naming rules. No name was inferred.',
 '此结构超出本地命名规则范围，未推测名称。'))};
const uncertain=():never=>{throw Error(label('Cannot assign all stereodescriptors reliably. Check the stereochemistry.',
 '无法可靠地标明全部立体构型，请检查结构。'))};
const numeric=(a:number,b:number)=>a-b;
function compare(a:number[],b:number[]){
  for(let i=0;i<Math.max(a.length,b.length);i++){
    const d=(a[i]??-1)-(b[i]??-1);
    if(d)return d;
  }
  return 0;
}
function alkyl(n:number):Pair{
  if(!en[n]||n>10)unsupported();
  return [en[n]+'yl',zh[n]+'基'];
}
function locants(parts:Part[]){
  const order=parts.slice().sort((a,b)=>(a.term[0]<b.term[0]?-1:a.term[0]>b.term[0]?1:0)||a.at-b.at);
  return [...parts.map(d=>d.at).sort(numeric),...order.map(d=>d.at)];
}
function combine(parent:Pair,parts:Part[],omit=false):Pair{
  const groups=new Map<string,Part[]>();
  for(const p of parts)groups.set(p.term[0],[...(groups.get(p.term[0])??[]),p]);
  const names=[...groups.keys()].sort().map(k=>{
    const list=groups.get(k)!,n=list.length;
    if(n>=multiples.length)unsupported();
    const prefix=omit?'':list.map(p=>p.at).sort(numeric).join(',')+'-';
    return [prefix+multiples[n]+k,prefix+times[n]+list[0].term[1]];
  });
  const make=(lang:number)=>names.map(p=>p[lang]).join('-')+(names.length&&/^\d/.test(parent[lang])?'-':'')+parent[lang];
  return [make(0),make(1)];
}
function best(choices:Choice[]):Choice{
  if(!choices.length)unsupported();
  choices.sort((a,b)=>compare(a.rank,b.rank));
  const first=choices[0];
  if(choices.some(c=>!compare(first.rank,c.rank)&&c.name[0]!==first.name[0]))unsupported();
  return first;
}
function edge(g:Graph,i:string,j:string){return g.adj(i).find(b=>other(b,i)===j)!}
function chainSize(g:Graph,first:string,prev:string){
  let count=0;
  while(first){
    if(g.at(first).element!=='C'||edge(g,first,prev).order!==1||++count>10)return 0;
    const rest=g.neighbors(first).filter(n=>n!==prev);
    if(rest.length>1)return 0;
    prev=first;first=rest[0];
  }
  return count;
}
function bridge(g:Graph,o:string):Pair{
  const [a,b]=g.neighbors(o);
  if(!a||!b||g.at(a).element!=='C'||g.at(b).element!=='C')unsupported();
  const acyl=(id:string)=>g.adj(id).find(e=>e.order===2&&g.at(other(e,id)).element==='O');
  if(acyl(a)||acyl(b)){
    const acid=acyl(a)?a:b,tail=g.neighbors(acid).filter(x=>x!==o&&x!==other(acyl(acid)!,acid));
    const n=chainSize(g,acid===a?b:a,o);
    const m=tail.length?chainSize(g,tail[0],acid):0;
    if(!n||tail.length>1||(tail.length&&!m))unsupported();
    return [alkyl(n)[0]+' '+en[m+1]+'anoate',zh[m+1]+'酸'+zh[n]+'酯'];
  }
  const [x,y]=[chainSize(g,a,o),chainSize(g,b,o)].sort(numeric);
  if(!x||!y)unsupported();
  const prefix=y>2?'1-':'';
  return [prefix+en[x]+'oxy'+en[y]+'ane',prefix+zh[x]+'氧基'+zh[y]+'烷'];
}
function paths(g:Graph,carbon:string[]){
  const adjacent=(v:string)=>g.neighbors(v).filter(n=>g.at(n).element==='C');
  const result:string[][]=[];
  function visit(path:string[]){
    const next=adjacent(path[path.length-1]).filter(n=>!path.includes(n));
    if(!next.length)result.push(path);
    for(const v of next)visit([...path,v]);
  }
  for(const id of carbon)if(adjacent(id).length<=1)visit([id]);
  return result;
}
function acyclic(g:Graph):Choice{
  const carbon=g.f.atoms.filter(a=>a.element==='C').map(a=>a.id);
  const bridgeO=g.f.atoms.find(a=>a.element==='O'&&g.adj(a.id).length===2);
  if(bridgeO)return {rank:[],name:bridge(g,bridgeO.id),path:[]};
  type Group='acid'|'amide'|'nitrile'|'al'|'one'|'ol'|'amine';
  const groups=new Map<string,Group>(),extras:{id:string;term:Pair}[]=[];
  const priority:Group[]=['acid','amide','nitrile','al','one','ol','amine'];
  for(const id of carbon){
    const attached=g.neighbors(id).filter(n=>g.at(n).element!=='C');
    if(attached.some(n=>g.adj(n).length!==1))unsupported();
    const keys=attached.map(n=>g.at(n).element+edge(g,id,n).order).sort().join(',');
    if(keys==='O1,O2'){groups.set(id,'acid');continue}
    if(keys==='N1,O2'){groups.set(id,'amide');continue}
    if(keys==='N3'){groups.set(id,'nitrile');continue}
    if(keys==='O2'){groups.set(id,g.sum(id)<4?'al':'one');continue}
    for(const n of attached){
      const atom=g.at(n);
      if(edge(g,id,n).order!==1)unsupported();
      if(halogen[atom.element])extras.push({id,term:halogen[atom.element]});
      else if(!groups.has(id)&&['N','O'].includes(atom.element))groups.set(id,atom.element==='O'?'ol':'amine');
      else unsupported();
    }
  }
  const main=priority.find(k=>[...groups.values()].includes(k));
  const principal=[...groups].filter(([,kind])=>kind===main).map(([id])=>id);
  if(principal.length>1&&main!=='ol')unsupported();
  for(const [id,kind] of groups)if(kind!==main){
    if(kind!=='ol'&&kind!=='amine')unsupported();
    extras.push({id,term:kind==='ol'?['hydroxy','羟基']:['amino','氨基']});
  }
  const unsat=g.f.bonds.filter(b=>b.order>1&&carbon.includes(b.from)&&carbon.includes(b.to));
  if(unsat.length>1||unsat.some(e=>![2,3].includes(e.order)))unsupported();
  const candidates:Choice[]=[];
  const allPaths=paths(g,carbon).filter(p=>principal.every(c=>p.includes(c)));
  const longest=Math.max(...allPaths.map(p=>p.length));
  for(const path of allPaths){
    const n=path.length;
    if(n!==longest||!en[n]||extras.some(x=>!path.includes(x.id)))continue;
    const at=(id:string)=>path.indexOf(id)+1;
    const pos=principal.map(at).sort(numeric);
    if(main&&['acid','amide','nitrile','al'].includes(main)&&pos[0]!==1)continue;
    if(main==='nitrile'&&n===1)continue;
    const parts:Part[]=extras.map(x=>({at:at(x.id),term:x.term}));
    let valid=true;
    for(const id of path)for(const branch of g.neighbors(id)){
      if(at(branch)||!carbon.includes(branch))continue;
      const len=chainSize(g,branch,id);
      if(!len){valid=false;continue}
      parts.push({at:at(id),term:alkyl(len)});
    }
    if(!valid)continue;
    const u=unsat[0];
    if(u&&(!at(u.from)||!at(u.to)))continue;
    const unsatAt=u?Math.min(at(u.from),at(u.to)):0;
    const loc=pos.join(',');
    const eRoot=en[n]+(u?((n===2||n===3&&!main&&!parts.length)?'':'-'+unsatAt+'-')+(u.order===2?'en':'yn'):'an');
    const zRoot=(u&&n>2&&!(n===3&&!main&&!parts.length)?unsatAt+'-':'')+zh[n]+(u?(u.order===2?'烯':'炔'):'');
    let parent:Pair=[eRoot+'e',zRoot+(u?'':'烷')];
    if(main){
      if(main==='ol'||main==='amine'||main==='one'){
        if(pos.length>4)continue;
        const multi=pos.length>1;
        const enLoc=multi||n>2?'-'+loc+'-':'';
        const zhLoc=multi||(n>2&&!(main==='one'&&n===3))?loc+'-':'';
        const suffix=main==='ol'?'醇':main==='one'?'酮':'胺';
        if(multi&&u)continue;
        parent=[eRoot+(multi?'e':'')+enLoc+multiples[pos.length]+main,
          zhLoc+zRoot+(multi?'烷':'')+times[pos.length]+suffix];
        if(u)continue; // mixed suffix/unsaturation rules are deliberately not inferred
      }else if(main==='nitrile')parent=[eRoot+'enitrile',zRoot+'腈'];
      else parent=[eRoot+({acid:'oic acid',al:'al',amide:'amide'} as const)[main],
        zRoot+({acid:'酸',al:'醛',amide:'酰胺'} as const)[main]];
    }
    const omit=n===1||(!main&&n===2&&parts.length===1);
    candidates.push({path,rank:[...pos,unsatAt,-parts.length,...locants(parts)],name:combine(parent,parts,omit)});
  }
  return best(candidates);
}


// Peel side chains to find a single unbranched ring. Try every start and direction.
function cyclic(g:Graph):Choice{
  const core=new Set(g.atoms.keys());
  for(let again=true;again;){
    again=false;
    for(const id of core)if(g.neighbors(id).filter(n=>core.has(n)).length<2){
      core.delete(id);again=true;
    }
  }
  const ring=[...core],size=ring.length;
  const around=(id:string)=>g.neighbors(id).filter(n=>core.has(n));
  if(size<3||size>10||ring.some(id=>around(id).length!==2))unsupported();
  const ringOrders=ring.map(id=>around(id).map(n=>edge(g,id,n).order).sort(numeric).join(','));
  const aromatic=size===6&&ringOrders.every(v=>v==='1,2'||v==='1.5,1.5');
  const saturated=ringOrders.every(v=>v==='1,1');
  const hetero=ring.filter(n=>g.at(n).element!=='C');
  if(hetero.length){
    if(hetero.length!==1||g.atoms.size!==size)unsupported();
    const heteroAtom=g.at(hetero[0]);
    const elem=heteroAtom.element;
    let name:Pair|undefined;
    if(aromatic&&elem==='N')name=['pyridine','吡啶'];
    if(size===5&&ringOrders.every((v,i)=>v==='1.5,1.5'||v===(ring[i]===hetero[0]?'1,1':'1,2'))){
      if(elem==='O')name=['furan','呋喃'];
      if(elem==='S')name=['thiophene','噻吩'];
      if(elem==='N'&&implicitH(heteroAtom,g.sum(hetero[0]))===1)name=['1H-pyrrole','吡咯'];
    }
    if(saturated&&size===5&&elem==='O')name=['oxolane','四氢呋喃'];
    if(saturated&&size===5&&elem==='N')name=['pyrrolidine','吡咯烷'];
    if(saturated&&size===6&&elem==='N')name=['piperidine','哌啶'];
    if(name?.[0]==='pyridine'&&implicitH(heteroAtom,g.sum(hetero[0])))unsupported();
    if(!name)return unsupported();
    return {path:ring,name,rank:[],singleRing:true};
  }
  if(!aromatic&&!saturated)unsupported();
  let parent:Pair=aromatic?['benzene','苯']:['cyclo'+en[size]+'ane','环'+zh[size]+'烷'];
  let principal='';
  const substituents:{id:string;term:Pair}[]=[];
  function setParent(id:string,name:Pair){
    if(principal)unsupported();
    principal=id;parent=name;
  }
  for(const id of ring)for(const n of g.neighbors(id).filter(n=>!core.has(n))){
    const a=g.at(n),order=edge(g,id,n).order;
    const ends=g.neighbors(n).filter(x=>x!==id);
    if(saturated&&a.element==='O'&&order===2&&!ends.length){
      setParent(id,['cyclo'+en[size]+'anone','环'+zh[size]+'酮']);continue;
    }
    if(order!==1)unsupported();
    if(halogen[a.element]&&!ends.length){substituents.push({id,term:halogen[a.element]});continue}
    if(a.element==='O'&&!ends.length){
      setParent(id,aromatic?['phenol','苯酚']:['cyclo'+en[size]+'anol','环'+zh[size]+'醇']);continue;
    }
    if(a.element==='N'&&!ends.length){
      setParent(id,aromatic?['aniline','苯胺']:['cyclo'+en[size]+'anamine','环'+zh[size]+'胺']);continue;
    }
    if(a.element==='O'&&ends.length===1){
      const len=chainSize(g,ends[0],n);
      if(!len)unsupported();
      substituents.push({id,term:[en[len]+'oxy',zh[len]+'氧基']});continue;
    }
    if(a.element!=='C')unsupported();
    const len=chainSize(g,n,id);
    if(len){
      if(len>size)unsupported();
      substituents.push({id,term:alkyl(len)});continue;
    }
    if(!aromatic||ends.some(z=>g.adj(z).length!==1))unsupported();
    const group=ends.map(z=>g.at(z).element+edge(g,n,z).order).sort().join(',');
    if(group==='O1,O2')setParent(id,['benzoic acid','苯甲酸']);
    else if(group==='O2')setParent(id,['benzaldehyde','苯甲醛']);
    else if(group==='N3')setParent(id,['benzonitrile','苯甲腈']);
    else if(group==='N1,O2')setParent(id,['benzamide','苯甲酰胺']);
    else unsupported();
  }
  const candidates:Choice[]=[];
  for(const start of ring){
    if(principal&&start!==principal)continue;
    for(const second of around(start)){
      const path=[start,second];
      while(path.length<size){
        const next=around(path[path.length-1]).find(x=>!path.includes(x));
        if(!next)return unsupported();
        path.push(next);
      }
      const parts=substituents.map(p=>({term:p.term,at:path.indexOf(p.id)+1}));
      const name=combine(parent,parts,!principal&&parts.length===1);
      if(aromatic&&!principal&&parts.length===1&&parts[0].term[0]==='methyl')name[1]='甲苯';
      candidates.push({path,name,rank:locants(parts),singleRing:true});
    }
  }
  return best(candidates);
}

// Limited CIP ranking: atomic number and the next shell including duplicate
// atoms for multiple bonds. Never break unresolved priority ties with atom IDs.
function priority(g:Graph,center:string,id:string|null){
  if(id===null)return [1];
  const atoms:number[]=[];
  for(const b of g.adj(id)){
    if(!Number.isInteger(b.order))uncertain();
    const next=other(b,id);
    for(let i=next===center?1:0;i<b.order;i++)atoms.push(atomic[g.at(next).element]);
  }
  for(let i=0;i<implicitH(g.at(id),g.sum(id));i++)atoms.push(1);
  return [atomic[g.at(id).element],...atoms.sort((a,b)=>b-a)];
}

function descriptors(g:Graph,c:Choice){
  const tetra=captureTetra(g);
  const doubles=captureAlkenes(g);
  if((tetra.length||doubles.length)&&(c.singleRing||!c.path.length))uncertain();
  const at=(id:string)=>c.path.indexOf(id)+1;
  const labels:{at:number;letter:string}[]=[];
  for(const t of tetra){
    if(!at(t.id)||g.at(t.id).element!=='C')uncertain();
    const ranks=t.order.map(id=>({id,p:priority(g,t.id,id)})).sort((a,b)=>compare(b.p,a.p));
    if(ranks.some((r,i)=>i>0&&!compare(r.p,ranks[i-1].p)))uncertain();
    const sign=tetraSign(g,t.id,ranks.map(r=>r.id));
    if(!sign)uncertain();
    labels.push({at:at(t.id),letter:sign>0?'S':'R'});
  }
  for(const {bond,left,right,same} of doubles){
    const side=(center:string,selected:string,partner:string)=>{
      const rivals=g.neighbors(center).filter(i=>i!==partner&&i!==selected);
      if(rivals.length>1)uncertain();
      const result=compare(priority(g,center,selected),priority(g,center,rivals[0]??null));
      if(!result)uncertain();
      return result>0;
    };
    const a=side(bond.from,other(left,bond.from),bond.to);
    const b=side(bond.to,other(right,bond.to),bond.from);
    const loc=Math.min(at(bond.from),at(bond.to));
    if(!loc)uncertain();
    labels.push({at:loc,letter:same===(a===b)?'Z':'E'});
  }
  if(!labels.length)return '';
  return '('+labels.sort((a,b)=>a.at-b.at).map(t=>(labels.length===1?'':t.at)+t.letter).join(',')+')-';
}

export function structureNames(f:ChemFragment):Names{
  if(!f.atoms.length||f.atoms.length>64)unsupported();
  const g=new Graph(f);
  g.checkElements();
  if(g.walk(f.atoms[0].id).size!==f.atoms.length)
    throw Error(label('Name one connected molecule at a time.','请一次只命名一个连通分子。'));
  if(f.bonds.some(b=>b.display&&!wedge(b)&&!['Bold','Solid'].includes(b.display)))uncertain();
  if(f.bonds.some(b=>b.order!==1&&wedge(b)))uncertain();
  for(const a of f.atoms){
    const sum=g.sum(a.id),h=implicitH(a,sum);
    const allowedAromatic=g.aromatic(a.id)&&g.adj(a.id).length===2&&sum===3&&
      ((a.element==='N'&&h===1)||(['O','S'].includes(a.element)&&h===0));
    if(a.charge||a.isotope||a.radical||a.mapNumber||(!allowedAromatic&&
      (!valences[a.element]||valences[a.element]!==sum+h)))unsupported();
  }
  if(!f.atoms.some(a=>a.element==='C'))unsupported();
  const ringCount=f.bonds.length-f.atoms.length+1;
  if(ringCount>1||(!ringCount&&f.bonds.some(b=>b.order===1.5)))unsupported();
  const choice=ringCount?cyclic(g):acyclic(g);
  const prefix=descriptors(g,choice);
  return {en:prefix+choice.name[0],zh:prefix+choice.name[1],formula:subscripts(formula(f)),stereo:!!prefix};
}
