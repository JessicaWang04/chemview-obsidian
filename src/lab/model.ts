// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import {parseSmiles,parseMol,parseRxn,formula} from '../chem';
import {Graph,implicitH,copy,Fragment} from '../chem/graph';
import {checkedMol} from '../chem/checked';
import {elements} from './elements';

export const roles=['反应物','试剂','催化剂','产物'] as const;
export type Role=typeof roles[number];
export const arrows=['→','↔','⇌','⇒'] as const;
export interface Row{
  id:number; role:Role; name:string; source:string; eq:number; purity:number;
  offsetX?:number;offsetY?:number;
  density?:number; concentration?:number; actual?:number; mw?:number; review?:boolean;
}
export interface NoteText{body:string;x:number;y:number}
export interface Reaction{
  version:1;arrow:typeof arrows[number];above:string;below:string;notes:NoteText[];
  rows:Row[];base:number;scale:number;table:boolean;frozen?:string;seal?:string;snapshot?:string
}
export function fresh():Reaction{return {version:1,arrow:'→',above:'',below:'',notes:[],rows:[],base:0,scale:1,table:true}}
export function graph(source:string){
  if(!source||source.length>150000)throw Error(tr('分子数据为空或过长'));
  if(/V[23]000/.test(source))return parseMol(source);
  if(source.length>2048)throw Error(tr('SMILES 过长'));
  return parseSmiles(source)
}
export function parts(f:Fragment){
  const g=new Graph(f), seen=new Set<string>(),result:Fragment[]=[];
  for(const a of f.atoms)if(!seen.has(a.id)){
    const ids=g.walk(a.id);
    ids.forEach((_,id)=>seen.add(id));
    result.push(copy({...f,atoms:f.atoms.filter(x=>ids.has(x.id)),bonds:f.bonds.filter(b=>ids.has(b.from))}))
  }
  return result;
}
const weights=new Map(elements.map(([el,,,w])=>[el,w]));
export function weight(f:Fragment):number|undefined{
  const g=new Graph(f);
  let sum=0;
  for(const a of f.atoms){
    const w=weights.get(a.element);
    if(a.isotope||!w||a.radical)return;
    sum+=w+implicitH(a,g.sum(a.id))*weights.get('H')!;
  }
  return sum
}
function mutable(r:Reaction){if(r.frozen)throw Error(tr('记录已冻结'))}
export function add(r:Reaction,source:string,role:Role){
  mutable(r);
  if(r.rows.length>=40)throw Error(tr('每个反应最多 40 个组分'));
  graph(source);
  const row:Row={id:Math.max(0,...r.rows.map(v=>v.id))+1,role,name:'',source,eq:role==='催化剂'?.1:1,purity:100};
  r.rows.push(row);
  if(!r.base&&role!=='产物')r.base=row.id;
  return row
}
export function fromText(text:string){
  const r=fresh();
  if(!text.trim())return r;
  if(/^\s*\$RXN/.test(text)){
    const rx=parseRxn(text.trimStart());
    for(const f of rx.reactants)add(r,checkedMol(f),'反应物');
    for(const f of rx.products)add(r,checkedMol(f),'产物');
  }else{
    const groups=/V[23]000/.test(text)?[text]:text.trim().split('>');
    if(groups.length!==3&&groups.length!==1)throw Error(tr('格式为 反应物>试剂>产物 或 反应物>>产物'));
    groups.forEach((src,i)=>{
      if(!src.trim())return;
      const f=graph(src),list=parts(f);
      for(const part of list)add(r,list.length===1?src:checkedMol(part),(['反应物','试剂','产物'] as Role[])[i])
    });
  }
  if(!r.rows.length)throw Error(tr('未读到结构'));
  return r
}
export function changeBase(r:Reaction,row:Row){
  mutable(r);
  if(row.role==='产物'||!r.rows.includes(row))throw Error(tr('请选择已有的非产物组分'));
  const factor=row.eq;
  if(!positive(r.scale*factor)||r.rows.some(x=>!positive(x.eq/factor)))throw Error(tr('当量超出范围'));
  r.scale*=factor;
  for(const x of r.rows)x.eq/=factor;
  r.base=row.id
}
export const num=(v:number|undefined)=>v==null?'—':String(+v.toPrecision(6));
function positive(x:number|undefined){return x!=null&&Number.isFinite(x)&&x>0}
function validateRow(row:Row){
  for(const k of ['eq','purity','density','concentration','mw'] as const){
    if((row[k]!==undefined||k==='eq'||k==='purity')&&!positive(row[k]))throw Error(tr('当量、纯度和物性须为正数'));
  }
  if(row.purity>100)throw Error(tr('纯度不可超过 100%'));
  if(row.actual!==undefined&&(!Number.isFinite(row.actual)||row.actual<0))throw Error(tr('实收质量应为非负数'));
  if(row.density&&row.concentration)throw Error(tr('溶液浓度与原液密度只能选一种'));
  if(row.concentration&&row.purity!==100)throw Error(tr('浓度按有效浓度计，请将纯度设为 100%'));
  if(row.role==='产物'&&(row.concentration||row.density))throw Error(tr('产物只按实收质量计算'));
}
export function calc(r:Reaction,row:Row){
  validateRow(row);
  if(!positive(r.scale))throw Error(tr('基准量须为正数'));
  const f=graph(row.source),mw=row.mw??weight(f);
  const mmol=r.scale*row.eq,product=row.role==='产物';
  const mg=mw==null?undefined:mmol*mw*(product?1:100/row.purity);
  const ml=row.concentration?mmol/row.concentration:row.density&&mg?mg/(1000*row.density):undefined;
  const yieldPct=product&&row.actual!=null&&mg?row.actual*row.purity/mg:undefined;
  if([mmol,mg,ml,yieldPct].some(x=>x!=null&&!Number.isFinite(x))||mmol<=0||mg===0||ml===0)throw Error(tr('数值超出范围'));
  return {formula:formula(f),mw,mmol,mg,ml,yieldPct}
}
export type Field='eq'|'mmol'|'mg'|'ml'|'purity'|'concentration'|'density'|'actual'|'mw';
export function adjust(r:Reaction,row:Row,k:Field,v:number|undefined){
  mutable(r);
  if(!r.rows.includes(row))throw Error(tr('找不到要调整的组分'));
  const prev={...row},scale=r.scale;
  try{
  if(k==='actual'&&row.role!=='产物')throw Error(tr('仅产物可记录实收量'));
  if(k==='mmol'||k==='mg'||k==='ml'){
    const unit=calc(r,row)[k];
    if(!positive(unit)||!positive(v))throw Error(tr('输入正数，体积换算需先填浓度或密度'));
    r.scale=r.scale*(v!/unit!);
  }else if(k==='eq'&&r.base===row.id)throw Error(tr('基准组分固定为 1 当量'));
  else if(k==='eq'||k==='purity'){
    if(v==null)throw Error(tr('当量与纯度不能为空'));
    row[k]=v;
  }else row[k]=v;
  validateRow(row);
  for(const p of r.rows)calc(r,p);
  }catch(error){
    r.scale=scale;
    for(const key of Object.keys(row))if(!(key in prev))Reflect.deleteProperty(row,key);
    Object.assign(row,prev);
    throw error
  }
}
export function revise(row:Row,source:string){
  graph(source);if(source===row.source)return;
  row.source=source;row.review=true;row.name='';
  delete row.mw;delete row.density;delete row.concentration;delete row.actual;
  row.purity=100;
}
function fingerprint(value:string){
  let x=2166136261;
  for(let i=0;i<value.length;i++)x=Math.imul(x^value.charCodeAt(i),16777619);
  return (x>>>0).toString(16)
}
function signature(r:Reaction){const {seal,...rest}=r;return fingerprint(JSON.stringify(rest))}
export function freeze(r:Reaction){
  if(r.frozen)throw Error(tr('记录已冻结'));
  if(!r.base||!r.rows.length||r.rows.some(x=>x.review||!calc(r,x).mw))throw Error(tr('请先确认基准、分子量和所有改动'));
  r.table=true;r.snapshot=report(r);r.frozen=new Date().toISOString();r.seal=signature(r)
}
export function readReaction(s:string):Reaction{
  if(s.length>1000000)throw Error(tr('反应过大'));
  // Treat this as a candidate until all fields below have been validated.
  const r=JSON.parse(s) as Reaction;
  const str=(s:string)=>typeof s==='string'&&s.length<=1000;
  const id=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=1e7;
  if(!r||r.version!==1||!arrows.includes(r.arrow)||!str(r.above)||!str(r.below)||typeof r.table!=='boolean'||
    !Array.isArray(r.notes)||r.notes.length>50||r.notes.some(t=>!str(t.body)||![t.x,t.y].every(n=>Number.isFinite(n)&&n>=0&&n<=100))||
    !Array.isArray(r.rows)||!r.rows.length||r.rows.length>40||new Set(r.rows.map(x=>x.id)).size!==r.rows.length||
    r.rows.some(x=>!id(x.id)||!roles.includes(x.role)||!str(x.name)||typeof x.source!=='string'||x.review||
      ![x.offsetX??0,x.offsetY??0].every(v=>Number.isFinite(v)&&Math.abs(v)<=120))||
    (r.base!==0&&!r.rows.some(x=>x.id===r.base&&x.role!=='产物'&&x.eq===1))||
    (r.table&&!r.base))throw Error(tr('请确认组分、基准和未复核的结构'));
  if((r.seal!==undefined||r.frozen!==undefined||r.snapshot!==undefined)&&(!r.frozen||!str(r.frozen)||typeof r.snapshot!=='string'||r.seal!==signature(r)))throw Error(tr('冻结记录与原快照不一致'));
  for(const row of r.rows)calc(r,row);
  return r
}
function safe(s:string){
  return s.replace(/[\r\n]+/g,' ').replace(/[\\|\x60*_<>[\]{}!$#~]/g,c=>'&#'+c.charCodeAt(0)+';')
}
export function report(r:Reaction){
  const lines=[tr('| 组分 | 角色 | 分子式 | MW (g/mol) | eq | mmol | 投料 / 理论 mg | mL | 纯度 % | M | g/mL | 实收 mg | 收率 % |'),
  '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for(const row of r.rows){
    const a=calc(r,row);
    lines.push('| '+[safe(row.name||'#'+row.id),tr(row.role)+(r.base===row.id?tr(' · 基准'):''),a.formula,num(a.mw)+(row.mw?tr(' 手填'):''),...[row.eq,a.mmol,a.mg,a.ml,row.purity,row.concentration,row.density,row.actual,a.yieldPct].map(num)].join(' | ')+' |')
  }
  return lines.join('\n')
}
export function encode(r:Reaction){
  const body=JSON.stringify(r,null,2);
  readReaction(body);
  const table=r.table?(r.frozen?r.snapshot!:report(r)):'';
  return '\x60\x60\x60chemview-reaction\n'+body+'\n\x60\x60\x60'+(table?'\n\n<!-- chemview-table '+fingerprint(table)+' -->\n'+table+'\n<!-- /chemview-table -->':'')
}
export function endWithTable(text:string,end:number){
  const tail=text.slice(end).replace(/^\r(?=\n)/,'');
  const m=/^\r?\n\r?\n<!-- chemview-table ([a-f0-9]+) -->\r?\n([\s\S]*?)\r?\n<!-- \/chemview-table -->(?=\r?\n|$)/.exec(tail);
  if(!m){
    if(/^\s*<!-- chemview-table/.test(tail))throw Error(tr('计量表标记不完整，未覆盖'));
    return end;
  }
  if(m[2].includes('<!--')||fingerprint(m[2].replace(/\r\n/g,'\n'))!==m[1])throw Error(tr('Markdown 表格已手动改动，请先保留副本或移走表格'));
  return end+(text.length-end-tail.length)+m[0].length
}

