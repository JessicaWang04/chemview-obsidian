// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemFragment } from '../models/ChemDocument';
import { Graph, implicitH, other } from './graph';
import type { Bond, Fragment } from './graph';
import { anchor, tetraSign, wedge } from './stereo';
import { parseMol, writeMol } from './mol';

function reject(detail:string):never {
  throw Error(tr('MOL 未保存。')+detail);
}

// V2000 numbers atoms in file order. Draw IDs may be arbitrary or have gaps.
// A wedge anchored at the second endpoint is written in reverse atom order.
function ends(g:Graph,b:Bond,indices:Map<string,number>) {
  const first=wedge(b)?anchor(b):b.from;
  const last=other(b,first);
  const a=g.at(first),c=g.at(last);
  if(a.x===c.x && a.y===c.y) reject(tr('化学键两端重叠，请调整布局。'));
  return [indices.get(first),indices.get(last)] as const;
}

function compatibleDouble(g:Graph,b:Bond,read:Bond):boolean {
  if(!b.doubleStereo)return !read.doubleStereo;
  if(b.order!==2)return false;
  if(b.doubleStereo==='unknown')return read.doubleStereo==='unknown';
  const hasFlanks=g.adj(b.from).length>1&&g.adj(b.to).length>1&&!g.inRing(b);
  // Stereo code 3 explicitly preserves "unspecified" for a potential alkene.
  if(b.doubleStereo==='none')return hasFlanks?read.doubleStereo==='unknown':!read.doubleStereo;
  return b.doubleStereo==='defined'&&hasFlanks&&!read.doubleStereo;
}

// Coordinates define the double-bond sides in V2000. Four decimal places can
// collapse a small signed area even if each coordinate passes a tolerance test.
function alkeneSides(g:Graph,b:Bond):number[] {
  const p=g.at(b.from),q=g.at(b.to),out:number[]=[];
  for(const id of [b.from,b.to]){
    const flank=g.adj(id).filter(e=>e!==b&&e.order===1);
    if(!flank.length&&b.doubleStereo==='defined')reject(tr('双键缺少可识别的侧键，请检查立体方向。'));
    for(const e of flank){
      const r=g.at(other(e,id));
      const area=(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
      const side=Math.abs(area)<1e-7?0:Math.sign(area);
      if(!side&&b.doubleStereo==='defined') reject(tr('双键侧链共线，请调整立体方向。'));
      out.push(side);
    }
  }
  return out;
}

function parity(g:Graph,id:string):number {
  if(!g.adj(id).some(b=>wedge(b)&&anchor(b)===id))return 0;
  const h=implicitH(g.at(id),g.sum(id));
  const neighbors=g.neighbors(id);
  // A single standalone wedge is also a valid drawing primitive. Its anchored
  // direction is checked independently, even without a tetrahedral centre.
  if(h>1||neighbors.length+h!==4||g.adj(id).some(b=>b.order!==1))return 0;
  return tetraSign(g,id,[...neighbors,...(h?[null]:[])]);
}

/** Serialize one 2D graph and verify the candidate before any vault write.
 * The caller still owns the original file's format and stale-source checks.
 */
export function checkedMol(graph:ChemFragment):string {
  const source:Fragment=graph;
  if(source.sdfData?.trim())reject(tr('结构带有 SDF 数据字段，请保留完整记录。'));
  const text=writeMol(source);
  const saved=parseMol(text);
  if((source.molTitle??'')!==saved.molTitle || (source.molComment??'')!==saved.molComment ||
      (source.molChiral??0)!==saved.molChiral)reject(tr('标题、注释或手性标志发生变化。'));
  if(source.atoms.length!==saved.atoms.length||source.bonds.length!==saved.bonds.length)
    reject(tr('复读时原子或键数量发生变化。'));

  const before=new Graph(source), after=new Graph(saved);
  const beforeIndex=new Map(source.atoms.map((a,i)=>[a.id,i]));
  const afterIndex=new Map(saved.atoms.map((a,i)=>[a.id,i]));
  const scale=source.molScale??40/1.5;
  source.atoms.forEach((a,i)=>{
    const b=saved.atoms[i],name=tr('个原子序号 ')+(i+1);
    if(a.element!==b.element||a.charge!==b.charge||a.isotope!==b.isotope||a.radical!==b.radical||
       (a.mapNumber??0)!==(b.mapNumber??0)||implicitH(a,before.sum(a.id))!==implicitH(b,after.sum(b.id)))
      reject(name+tr('的元素、电荷、同位素、自由基、映射或氢数发生变化。'));
    if(a.geometry||a.queryLabel||a.atomNumber!=null||a.labelAlignment||a.colorIndex)
      reject(name+tr('有 MOL 无法表达的标记或样式。'));
    if(![0,1,2,3].includes(a.radical))reject(name+tr('的自由基标记无效。'));
    if(a.z!=null&&a.z!==0)reject(name+tr('不是有效的二维坐标。'));
    for(const axis of ['x','y'] as const){
      const x=a[axis]/scale, y=b[axis]/saved.molScale!;
      if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x-y)>0.000050001)
        reject(name+tr('的坐标偏差超过 MOL 四位小数的舍入误差。'));
    }
  });
  (source.bonds as Bond[]).forEach((b,i)=>{
    const read:Bond=saved.bonds[i],name=tr('键序号 ')+(i+1);
    const [u,v]=ends(before,b,beforeIndex),[x,y]=ends(after,read,afterIndex);
    if(u!==x||v!==y||b.order!==read.order)reject(name+tr('的端点或键级发生变化。'));
    if(b.display2||b.crossingBonds||b.colorIndex||b.topology||b.rxnParticipation||
       (b.doublePosition&&b.doublePosition!=='Auto')||
       (!wedge(b)&&!['','Solid','Wavy'].includes(b.display)))
      reject(name+tr('有 MOL 无法保留的属性或样式。'));
    if(wedge(b)!==wedge(read)||(b.display==='Wavy')!==(read.display==='Wavy')||
      !compatibleDouble(before,b,read))reject(name+tr('的立体方向发生变化。'));
    // A terminal carbonyl or sulfonyl oxygen has no second substituent.
    // Rounding a collinear flank on the opposite side cannot change E/Z.
    if(b.order===2&&read.doubleStereo!=='unknown'&&before.adj(b.from).length>1&&before.adj(b.to).length>1){
      const l=alkeneSides(before,b),r=alkeneSides(after,read);
      if(l.length!==r.length||l.some((s,j)=>s!==r[j]))reject(name+tr('的侧链方向因舍入发生变化。'));
    }
  });
  source.atoms.forEach((a,i)=>{
    if(parity(before,a.id)!==parity(after,saved.atoms[i].id))
      reject(tr('第 ')+(i+1)+tr(' 个原子的四面体构型发生变化。'));
  });
  return text;
}
