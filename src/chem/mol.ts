// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import { atom, bond, Graph, elements, implicitH } from './graph';
import type { Atom, Bond, Fragment } from './graph';
import { wedge, anchor } from './stereo';

const chargeCodes=[0,3,2,1,0,-1,-2,-3];
const mass: Record<string,number>={H:1,B:11,C:12,N:14,O:16,F:19,Si:28,P:31,S:32,Cl:35,Br:79,I:127,Na:23,K:39,Li:7};
function integer(value:string, blank?:number):number {
  const s=value.trim();
  if (!s && blank!=null) return blank;
  if (!/^[+-]?\d+$/.test(s)||!Number.isSafeInteger(Number(s))) throw Error(tr('MOL 整数字段无效'));
  return Number(s);
}
function real(value:string):number {
  if (!value.trim() || !Number.isFinite(Number(value))) throw Error(tr('MOL 坐标无效'));
  return Number(value);
}
function checkSize(n:number,m:number){
  if(n<1||m<0||n>2000||m>4000)throw Error(tr('MOL 原子或键数量无效或过大'));
}
function readAtom(id:string,element:string,x:string,y:string,z:string):Atom {
  const a=atom(id,element);
  if(element==='D'||element==='T'){a.element='H';a.isotope=element==='D'?2:3;}
  if(!elements.has(a.element))throw Error(tr('不支持的 MOL 原子或查询类型 ')+element);
  a.x=real(x);a.y=-real(y);
  const depth=real(z);
  if(depth)a.z=depth;
  return a;
}
function readBond(id:string,u:string,v:string,type:number,stereo:number):Bond {
  if(type<1||type>4)throw Error(tr('不支持 MOL 查询键或配位键'));
  const b=bond(id,u,v,type===4?1.5:type);
  if(stereo===3&&type===2)b.doubleStereo='unknown';
  else if(stereo){
    if(type!==1 || ![1,4,6].includes(stereo)) throw Error(tr('不支持该 MOL 立体键型'));
    b.display=stereo===1?'WedgeBegin':stereo===6?'WedgedHashBegin':'Wavy';
  }
  return b;
}
function read2000(lines:string[],f:Fragment,valence:Map<string,number>){
  const counts=lines[0],n=integer(counts.slice(0,3)),m=integer(counts.slice(3,6));
  checkSize(n,m);
  if (lines.length<1+n+m)throw Error(tr('MOL 内容不完整'));
  f.molChiral=integer(counts.slice(12,15),0);
  if(![0,1].includes(f.molChiral))throw Error(tr('MOL 手性标志无效'));
  for(let i=0;i<n;i++){
    const s=lines[i+1];
    const a=readAtom('a'+(i+1),s.slice(31,34).trim(),s.slice(0,10),s.slice(10,20),s.slice(20,30));
    const delta=integer(s.slice(34,36),0),code=integer(s.slice(36,39),0);
    if(delta){
      if(!mass[a.element])throw Error(tr('无法解释该元素的相对同位素质量'));
      a.isotope=mass[a.element]+delta;
    }
    if(code<0||code>7)throw Error(tr('MOL 电荷码无效'));
    a.charge=chargeCodes[code];
    if(code===4)a.radical=2;
    if(integer(s.slice(39,42),0)) throw Error(tr('不支持原子奇偶标志，请使用二维楔形键'));
    const h=integer(s.slice(42,45),0);
    if(h<0||h>5)throw Error(tr('MOL 氢数字段无效'));
    if(h)a.hydrogenCount=h-1;
    const val=integer(s.slice(48,51),0);
    if(val)valence.set(a.id,val===15?0:val);
    const map=integer(s.slice(60,63),0);
    if(map)a.mapNumber=map;
    if(integer(s.slice(45,48),0)||integer(s.slice(63,66),0)||integer(s.slice(66,69),0))
      throw Error(tr('暂不支持 MOL 立体查询或反应中心状态'));
    f.atoms.push(a);
  }
  for(let i=0;i<m;i++){
    const s=lines[1+n+i];
    const field=(j:number)=>integer(s.slice(3*j,3*j+3),j>=3?0:undefined);
    if(field(5)||field(6))throw Error(tr('暂不支持环拓扑查询或反应中心状态'));
    f.bonds.push(readBond('b'+(i+1),'a'+field(0),'a'+field(1),field(2),field(3)));
  }
  for(const s of lines.slice(1+n+m)){
    if(!s.trim())continue;
    const [head,key,count,...pairs]=s.trim().split(/\s+/);
    if(head!=='M'||!['CHG','ISO','RAD'].includes(key))throw Error(tr('未支持的 MOL 属性 ')+s.slice(0,8));
    if(integer(count)!==pairs.length/2)throw Error(tr('MOL 属性未配对'));
    for(let j=0;j<pairs.length;j+=2){
      const a=f.atoms[integer(pairs[j])-1];
      if(!a)throw Error(tr('MOL 属性指向未知原子'));
      a[key==='CHG'?'charge':key==='ISO'?'isotope':'radical']=integer(pairs[j+1]);
    }
  }
}
function read3000(lines:string[],f:Fragment,valence:Map<string,number>){
  const rows=lines.slice(1).join('\n').replace(/-\nM {2}V30 /g,'')
    .split('\n').map(s=>{
      if(!s.startsWith('M  V30 '))throw Error(tr('V3000 行头无效'));
      return s.slice(7).trim();
    });
  if(rows.shift()!=='BEGIN CTAB'||rows.pop()!=='END CTAB')throw Error(tr('V3000 缺少 CTAB'));
  const counts=rows.shift()?.split(/\s+/);
  if(!counts||counts[0]!=='COUNTS'||counts.length<3)throw Error(tr('V3000 计数行缺失'));
  const n=integer(counts[1]),m=integer(counts[2]);checkSize(n,m);
  f.molChiral=integer(counts[5]??'0');
  if(integer(counts[3]??'0')||integer(counts[4]??'0'))throw Error(tr('不支持 V3000 组或约束'));
  if(rows.shift()!=='BEGIN ATOM')throw Error(tr('V3000 缺少原子段'));
  for(let i=0;i<n;i++){
    const [id,el,x,y,z,map,...attrs]=(rows.shift()||'').split(/\s+/);
    if(map==null)throw Error(tr('V3000 原子行不完整'));
    const a=readAtom('a'+integer(id),el,x,y,z);
    if(integer(map))a.mapNumber=integer(map);
    for(const t of attrs){
      const [k,v]=t.split('=');
      if(k==='CHG')a.charge=integer(v);
      else if(k==='MASS')a.isotope=integer(v);
      else if(k==='RAD')a.radical=integer(v);
      else if(k==='VAL'){const q=integer(v);if(q)valence.set(a.id,q===-1?0:q);}
      else if(k!=='CFG'||v!=='0')throw Error(tr('不支持 V3000 原子属性 ')+k);
    }
    f.atoms.push(a);
  }
  if(rows.shift()!=='END ATOM')throw Error(tr('V3000 原子数量不符'));
  if(m||rows[0]==='BEGIN BOND'){
    if(rows.shift()!=='BEGIN BOND')throw Error(tr('V3000 缺少键段'));
    for(let i=0;i<m;i++){
      const [id,type,u,v,...attrs]=(rows.shift()||'').split(/\s+/);
      if(!v)throw Error(tr('V3000 键行不完整'));
      let cfg=0;
      for(const t of attrs){
        if(!/^CFG=[0-3]$/.test(t))throw Error(tr('不支持 V3000 键属性 ')+t);
        cfg=Number(t.slice(4));
      }
      const stereo=cfg===2&&type==='2'?3:[0,1,4,6][cfg];
      f.bonds.push(readBond('b'+integer(id),'a'+integer(u),'a'+integer(v),integer(type),stereo));
    }
    if(rows.shift()!=='END BOND')throw Error(tr('V3000 键数量不符'));
  }
  if(rows.length)throw Error(tr('不支持 V3000 附加对象或增强立体集合'));
}

function readRecord(text:string,withData:boolean,allowSpatial=false):Fragment {
  const lines=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n');
  const ix=lines.findIndex((s,i)=>i<=3&&/V[23]000\s*$/.test(s)&&/^[ 0-9]{6}/.test(s));
  const end=lines.findIndex(s=>/^M\s+END\s*$/.test(s));
  if(ix<0||end<ix)throw Error(tr('MOL 缺少版本计数行或 M  END'));
  const data=lines.slice(end+1).join('\n');
  if(data.trim()&&!withData)throw Error(tr('含额外记录或属性，请使用 SDF 读取'));
  const f:Fragment={atoms:[],bonds:[],showPerspective:false,molTitle:ix===3?lines[0]:'',molComment:ix?lines[ix-1]:''};
  if(data.trim())f.sdfData=data;
  const valence=new Map<string,number>();
  (/V3000/.test(lines[ix])?read3000:read2000)(lines.slice(ix,end),f,valence);
  // Spatial files have a separate, read-only path. Never treat their
  // arbitrary XY projection as stereo annotations in the drawing editor.
  const marked3D=ix>=2 && /3D(?:\s|$)/i.test(lines[ix-2]);
  if(marked3D||f.atoms.some(a=>a.z)){
    if(!allowSpatial)throw Error(tr('三维 MOL 仅支持原坐标预览，不将原件压平为二维图。'));
    f.showPerspective=true;
  }
  const g=new Graph(f);
  for(const [id,v] of valence){
    const a=g.at(id),h=v-g.sum(id);
    if(!Number.isInteger(h)||h<0||v>14||(a.hydrogenCount!=null&&a.hydrogenCount!==h))
      throw Error(tr('MOL 价态与氢数不符'));
    a.hydrogenCount=h;
  }
  g.checkElements();
  const lengths=f.bonds.map(b=>{
    const a=g.at(b.from),c=g.at(b.to);
    return Math.hypot(a.x-c.x,a.y-c.y);
  }).filter(v=>v>1e-7).sort((a,b)=>a-b);
  f.molScale=f.showPerspective?1:40/(lengths[Math.floor(lengths.length/2)]||1.5);
  for(const a of f.atoms){a.x*=f.molScale;a.y*=f.molScale;}
  return f;
}
export const parseMol=(text:string):Fragment=>readRecord(text,false);
export const readMolForDisplay=(text:string):Fragment=>readRecord(text,false,true);
export function parseSdf(text:string,allowSpatial=false):Fragment[] {
  const records=text.replace(/\r\n?/g,'\n').split(/^\$\$\$\$[ \t]*$/m)
    .map((s,i)=>i?s.replace(/^\n/,''):s).filter(s=>s.trim());
  if(!records.length)throw Error(tr('SDF 没有分子记录'));
  return records.map((s,i)=>{
    try{return readRecord(s,true,allowSpatial);}
    catch(e){throw Error(tr('SDF 记录 ')+(i+1)+'，'+String(e));}
  });
}
export function parseRxn(text:string):{reactants:Fragment[];products:Fragment[]} {
  const blocks=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split(/^\$MOL[ \t]*\n/m);
  const header=blocks.shift()!.trimEnd().split('\n'),counts=header[header.length-1];
  if(header[0].trim()!=='$RXN')throw Error(tr('仅支持传统 RXN 记录'));
  const r=integer(counts.slice(0,3)),p=integer(counts.slice(3,6));
  if(integer(counts.slice(6),0))throw Error(tr('暂不支持额外的反应试剂段'));
  if(r<0||p<0||r+p!==blocks.length||!blocks.length)throw Error(tr('RXN 分子数与声明不符'));
  const records=blocks.map(parseMol);
  return {reactants:records.slice(0,r),products:records.slice(r)};
}

function field(n:number,w=3):string {
  if(!Number.isInteger(n)||String(n).length>w)throw Error(tr('MOL V2000 数值范围超限'));
  return String(n).padStart(w);
}
function coord(n:number):string {
  const s=n.toFixed(4);
  if(!Number.isFinite(n)||s.length>10)throw Error(tr('MOL V2000 坐标范围超限'));
  return s.padStart(10);
}
export function writeMol(f:Fragment):string {
  const g=new Graph(f);g.checkElements();
  if(f.showPerspective||f.atoms.some(a=>a.z))throw Error(tr('不支持直接导出三维结构'));
  const scale=f.molScale??40/1.5;
  if(!(scale>0&&Number.isFinite(scale)))throw Error(tr('MOL 坐标比例无效'));
  const lines=[f.molTitle??'', '  ChemView          2D', f.molComment??''];
  if(lines.some(s=>/[\r\n]/.test(s)))throw Error(tr('MOL 标题或注释不能跨行'));
  lines.push(field(f.atoms.length)+field(f.bonds.length)+'  0  0'+field(f.molChiral??0)+'  0  0  0  0  0999 V2000');
  const ids=new Map<string,number>();
  f.atoms.forEach((a,i)=>{
    ids.set(a.id,i+1);
    const sum=g.sum(a.id);
    const needed=a.hydrogenCount!=null && a.hydrogenCount!==implicitH({...a,hydrogenCount:undefined},sum);
    const val=needed?sum+a.hydrogenCount!:0;
    if(!Number.isInteger(val)||val<0||val>14)throw Error(tr('无法将显式氢与键级安全转换为 V2000'));
    lines.push(coord(a.x/scale)+coord(-a.y/scale)+coord(0)+' '+a.element.padEnd(3)+' 0  0  0  0  0'+
      field(needed ? val||15 : 0)+'  0  0  0'+field(a.mapNumber||0)+'  0  0');
  });
  for (const b of f.bonds as Bond[]) {
    const w=wedge(b);
    const u=w ? anchor(b) : b.from, v=u===b.from?b.to:b.from;
    let stereo=0;
    if(w||b.display==='Wavy'){
      if(b.order!==1)throw Error(tr('立体楔键必须是单键'));
      stereo=w>0?1:w<0?6:4;
    } else if(b.display&&!['Solid','Bold','Dash'].includes(b.display))throw Error(tr('不支持 MOL 特殊键 ')+b.display);
    else if(b.order===2&&(b.doubleStereo==='unknown'||(b.doubleStereo==='none'&&
      g.adj(u).length>1&&g.adj(v).length>1&&!g.inRing(b))))stereo=3;
    lines.push(field(ids.get(u)!)+field(ids.get(v)!)+field(b.order===1.5?4:b.order)+field(stereo)+'  0  0  0');
  }
  for(const [key,prop] of [['CHG','charge'],['ISO','isotope'],['RAD','radical']] as const){
    const pairs=f.atoms.filter(a=>a[prop]).map(a=>field(ids.get(a.id)!,4)+field(a[prop],4));
    for(let i=0;i<pairs.length;i+=8){
      const batch=pairs.slice(i,i+8);
      lines.push('M  '+key+field(batch.length)+batch.join(''));
    }
  }
  lines.push('M  END');
  return lines.join('\n')+'\n';
}

export function writeSdf(records:Fragment[]):string {
  if(!records.length)throw Error(tr('没有 SDF 记录'));
  return records.map(f=>writeMol(f)+(f.sdfData?f.sdfData.replace(/\n*$/,'\n\n'):'')+'$$$$\n').join('');
}
