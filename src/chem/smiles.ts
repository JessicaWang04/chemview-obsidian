// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import { atom, bond, elements, organic, aromaticElements, Graph, other, implicitH } from './graph';
import type { Atom, Bond, Fragment } from './graph';
import { place } from './layout';
import { applyAlkenes, applyTetra, readDirections, writeDirections, tetraSign, wedge } from './stereo';

interface Closure { id:string; token:string; slot:number }

export function parseSmiles(text:string): Fragment {
  const s=text.trim();
  if(!s || s.length>32000)throw Error(tr('SMILES 为空或过长'));
  const f:Fragment={atoms:[],bonds:[],showPerspective:false};
  const stack:string[]=[], closures=new Map<string,Closure>(), aromatic=new Set<string>();
  const slots=new Map<string,(string|null)[]>(), chiral=new Map<string,number>();
  const dirs=new Map<Bond,number>();
  const inferred=new Set<Bond>();
  let current='', pending='', i=0, branch=false;
  const fail=(reason:string):never=>{throw Error(tr('SMILES 第 ')+(i+1)+tr(' 位，')+reason);};
  function link(u:string,v:string,t:string){
    if(u===v)fail(tr('不能自连'));
    const arom=aromatic.has(u)&&aromatic.has(v);
    const order=t==='='?2:t==='#'?3:t===':'||(!t&&arom)?1.5:1;
    const b=bond('b'+(f.bonds.length+1),u,v,order);
    if(!t&&arom)inferred.add(b);
    f.bonds.push(b);
    if(t==='/'||t==='\\')dirs.set(b,t==='/'?1:-1);
  }
  while(i<s.length){
    const c=s[i];
    if(c==='('){
      if(!current||pending||branch)fail(tr('分支位置无效'));
      stack.push(current);branch=true;i++;continue;
    }
    if(c===')'){
      if(!stack.length||pending||branch||!current)fail(tr('缺少分支或右括号多余'));
      current=stack.pop()!;i++;continue;
    }
    if(c==='.'){
      if(!current||pending||stack.length||branch)fail(tr('分隔符位置无效'));
      current='';i++;continue;
    }
    if('-=#:/\\'.includes(c)){
      if(!current||pending)fail(tr('键符号位置无效'));
      pending=c;i++;continue;
    }
    if(/[0-9%]/.test(c)){
      if(!current||branch)fail(tr('环标号前缺少原子'));
      const match=/^(?:%\d{2}|\d)/.exec(s.slice(i));
      if(!match)fail(tr('双位环标号应写为 %nn'));
      const tag=match![0], open=closures.get(tag), order=slots.get(current)!;
      if(!open){
        closures.set(tag,{id:current,token:pending,slot:order.length});
        order.push(null);
      }else{
        const reversed=pending==='/'?'\\':pending==='\\'?'/':pending;
        if(open.token&&pending&&open.token!==reversed)fail(tr('环两端键型冲突'));
        link(open.id,current,open.token||reversed);
        slots.get(open.id)![open.slot]=current;
        order.push(open.id);
        closures.delete(tag);
      }
      pending='';i+=tag.length;continue;
    }
    const bracket=c==='[';
    const m=bracket
      ? /^\[(\d{0,3})([A-Z][a-z]?|se|as|[bcnops])(@@?)?(H\d?)?(\+{1,3}|-{1,3}|[+-]\d{1,2})?(?::(\d+))?\]/.exec(s.slice(i))
      : /^(Cl|Br|[BCNOPSFIbcnops])/.exec(s.slice(i));
    if(!m)fail(tr('不支持该符号、查询或立体类型'));
    const sym=m![bracket?2:1], element=sym[0].toUpperCase()+sym.slice(1);
    if(!elements.has(element))fail(tr('未知元素 ')+element);
    const id='a'+(f.atoms.length+1);
    if(f.atoms.length>=2000)fail(tr('单个结构过大'));
    const a=atom(id,element), order:(string|null)[]=[];
    if(element!==sym)aromatic.add(id);
    if(current){
      link(current,id,pending);
      slots.get(current)!.push(id);
      order.push(current);
    }
    if(bracket){
      const [,iso,,stereo,h,charge,map]=m!;
      a.isotope=Number(iso||0);
      a.hydrogenCount=h ? Number(h.slice(1)||1) : 0;
      if(charge) a.charge=(charge.startsWith('-')?-1:1)*(/[0-9]/.test(charge)?Number(charge.slice(1)):charge.length);
      if(map){
        a.mapNumber=Number(map);
        if(!Number.isSafeInteger(a.mapNumber)||!a.mapNumber)fail(tr('映射号必须为正整数'));
      }
      if(stereo){
        if(a.hydrogenCount>1 || aromatic.has(id))fail(tr('不支持该立体中心'));
        chiral.set(id,stereo==='@'?1:-1);
        if(a.hydrogenCount===1)order.push(null);
      }
    }
    slots.set(id,order);
    f.atoms.push(a);
    i+=m![0].length;current=id;pending='';branch=false;
  }
  if(!current||pending||stack.length||closures.size)fail(tr('存在未闭合的环、分支或未完成的键'));
  const g=new Graph(f);
  // Implicit links between two aromatic systems (e.g. biphenyl) are single
  // bonds. An explicit ':' outside a cycle has no unambiguous depiction.
  for(const b of f.bonds) if(b.order===1.5&&!g.inRing(b)){
    if(!inferred.has(b))fail(tr('不支持非环芳香键'));
    b.order=1;b.bondOrder='1';
  }
  for(const id of aromatic){
    if(!g.aromatic(id))fail(tr('芳香原子未成环'));
  }
  for(const a of f.atoms){
    if(g.aromatic(a.id))continue;
    const upper:Record<string,number>={C:4,N:3+Math.max(0,a.charge),O:2+Math.max(0,a.charge),F:1+Math.max(0,a.charge),H:1};
    if(g.sum(a.id)+(a.hydrogenCount??0)>upper[a.element])fail(tr('原子 ')+a.id+tr(' 超出常规价态'));
  }
  for(const b of f.bonds) if(b.order===1.5&&(!aromatic.has(b.from)||!aromatic.has(b.to)))fail(tr('芳香键两端应使用小写元素'));
  const alkenes=readDirections(g,dirs);
  place(g);
  applyAlkenes(g,alkenes);
  applyTetra(g,[...chiral].map(([id,sign])=>({id,sign,order:slots.get(id)!})));
  return f;
}

function label(g:Graph,a:Atom,sign:number):string {
  const aromatic=g.aromatic(a.id);
  if(aromatic&&!aromaticElements.has(a.element)) throw Error(tr('该元素不支持芳香 SMILES'));
  const symbol=aromatic?a.element.toLowerCase():a.element;
  if(!sign&&!a.isotope&&!a.charge&&!a.mapNumber&&a.hydrogenCount==null&&organic.has(a.element))return symbol;
  const h=implicitH(a,g.sum(a.id));
  const chg=a.charge===0?'':(a.charge>0?'+':'-')+(Math.abs(a.charge)>1?Math.abs(a.charge):'');
  if(h>9 || a.isotope>999 || Math.abs(a.charge)>99) throw Error(tr('SMILES 数值超出支持范围'));
  return '['+(a.isotope||'')+symbol+(sign>0?'@':sign<0?'@@':'')+
    (h?'H'+(h>1?h:''):'')+chg+(a.mapNumber?':'+a.mapNumber:'')+']';
}

export function writeSmiles(f:Fragment):string {
  const g=new Graph(f);
  g.checkElements();
  if (f.showPerspective||f.atoms.some(a=>a.z||a.radical)) throw Error(tr('不支持将三维或标注自由基的结构直接转换为 SMILES'));
  for(const b of f.bonds as Bond[]){
    if (b.doubleStereo==='unknown'||(b.display&&!wedge(b)&&!['Bold','Dash','Solid'].includes(b.display)))
      throw Error(tr('不支持将不确定或特殊键转换为 SMILES'));
    if (b.order===1.5&&!g.inRing(b)) throw Error(tr('非环芳香键不能安全导出'));
  }
  const dirs=writeDirections(g);
  function symbol(b:Bond,from:string){
    if(dirs.has(b))return (dirs.get(b)===1)===(from===b.from)?'/':'\\';
    if(b.order===1&&g.aromatic(b.from)&&g.aromatic(b.to))return '-';
    return b.order===2?'=':b.order===3?'#':'';
  }
  // First build a spanning forest. Number each non-tree edge once, keeping
  // the local emission order to determine tetrahedral parity in the next pass.
  const seen=new Set<string>(), used=new Set<Bond>(),roots:string[]=[];
  const branches=new Map<string,Bond[]>(), closures=new Map<string,{b:Bond;token:string}[]>();
  let seq=0;
  function visit(id:string) {
    seen.add(id);branches.set(id,[]);closures.set(id,[]);
    for(const b of g.adj(id)){
      if(used.has(b))continue;
      used.add(b);
      const n=other(b,id);
      if(!seen.has(n)){branches.get(id)!.push(b);visit(n);}
      else{
        if(++seq>99)throw Error(tr('环闭合数超过 99'));
        const num=seq>=10?'%'+seq:String(seq);
        closures.get(n)!.push({b,token:symbol(b,n)+num});
        closures.get(id)!.push({b,token:num});
      }
    }
  }
  for(const a of f.atoms)if(!seen.has(a.id)){roots.push(a.id);visit(a.id);}
  function emit(id:string,prev?:string):string {
    const a=g.at(id),kids=branches.get(id)!,rings=closures.get(id)!;
    const h=implicitH(a,g.sum(id));
    const order:(string|null)[]=[];
    if(prev)order.push(prev);
    if(h===1)order.push(null);
    for(const {b} of rings)order.push(other(b,id));
    for(const b of kids)order.push(other(b,id));
    const sign=tetraSign(g,id,order);
    if(sign&&h>1)throw Error(tr('立体中心隐氢数无效'));
    let s=label(g,a,sign)+rings.map(r=>r.token).join('');
    kids.forEach((b,i)=>{
      const text=symbol(b,id)+emit(other(b,id),id);
      s+=i===kids.length-1?text:'('+text+')';
    });
    return s;
  }
  return roots.map(id=>emit(id)).join('.');
}
