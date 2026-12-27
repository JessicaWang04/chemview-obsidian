// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import { Graph,copy,formula } from '../chem/graph';
import type { Fragment } from '../chem/graph';
import { captureAlkenes,captureTetra } from '../chem/stereo';
import { checkedMol } from '../chem/checked';
import { parseMol } from '../chem/mol';
import { generate3D,verify3D } from './conformer';
import type { XYZ } from './conformer';
import { project2D,bestView } from './projection';

export type Part = { fragment: Fragment; title:string; selected:boolean };
export type StoredShape = {component:string; points:XYZ[]};

// A picked atom or bond denotes the whole connected molecule, never a partial subgraph.
export function components(source:Fragment, selected:{atom?:string;bond?:string}={}):Part[]{
  const graph=new Graph(source), taken=new Set<string>(), result:Part[]=[];
  const root=selected.atom??source.bonds.find(b=>b.id===selected.bond)?.from;
  for (const atom of source.atoms){
    if(taken.has(atom.id))continue;
    const ids=graph.walk(atom.id);
    for(const id of ids.keys())taken.add(id);
    const fragment=copy({...source,atoms:source.atoms.filter(a=>ids.has(a.id)),bonds:source.bonds.filter(b=>ids.has(b.from))});
    result.push({fragment,selected:!!root&&ids.has(root),title:formula(fragment)});
  }
  return result;
}

// Compare the same atoms and neighbours in the same order after serialization.
// The V2000 reader renumbers ids and a wedge may be stored with reversed endpoints.
function stereoKey(f:Fragment):string{
  const g=new Graph(f),idx=new Map(f.atoms.map((a,i)=>[a.id,i]));
  const tetra=captureTetra(g).map(t=>[idx.get(t.id),t.order.map(id=>id===null?null:idx.get(id)),t.sign]);
  const ez=captureAlkenes(g).map(a=>[f.bonds.indexOf(a.bond),f.bonds.indexOf(a.left),f.bonds.indexOf(a.right),a.same]);
  return JSON.stringify({tetra,ez});
}

export function verifySave(before:Fragment,after:Fragment){
  const src=stereoKey(before);
  if(stereoKey(after)!==src)throw Error(tr('投影改变了立体信息，请调整视角。'));
  const mol=checkedMol(after);
  if(stereoKey(parseMol(mol))!==src)throw Error(tr('保存精度影响手性或双键方向，不能应用这个角度。'));
}

export class SpatialSession {
  readonly original:Fragment;
  readonly parts:Part[];
  readonly start:number;
  private readonly generated=new Map<number,XYZ[]>();
  readonly fromFile:boolean;
  constructor(source:Fragment,selection:{atom?:string;bond?:string}={},private readonly retained?:StoredShape){
    this.original=copy(source);
    this.fromFile=source.showPerspective;
    this.parts=this.fromFile?[{fragment:this.original,title:formula(this.original),selected:false}]:
      components(this.original,selection);
    const chosen=this.parts.findIndex(p=>p.selected);
    const last=this.parts.findIndex(p=>p.fragment.atoms[0]?.id===retained?.component);
    this.start=chosen>=0?chosen:last>=0?last:Math.max(0,this.parts.findIndex(p=>p.fragment.bonds.length>0));
  }
  getPoints(index:number):XYZ[]{
    const part=this.parts[index].fragment;
    if(this.fromFile){
      if(part.atoms.length>512)throw Error(tr('原始三维坐标预览最多支持 512 个原子。'));
      return part.atoms.map(a=>({x:a.x,y:-a.y,z:a.z??0}));
    }
    let pts=this.generated.get(index);
    if(!pts){
      pts=part.atoms[0].id===this.retained?.component?this.retained.points:generate3D(copy(part));
      verify3D(part,pts);
      this.generated.set(index,pts.map(p=>({...p})));
    }
    return pts.map(p=>({...p}));
  }
  recommended(index:number):XYZ[]{
    if(this.fromFile)return this.getPoints(index);
    const f=this.parts[index].fragment;
    const pts=bestView(copy(f),this.getPoints(index));
    verify3D(f,pts);
    return pts;
  }
  project(index:number,points:readonly XYZ[]):Fragment{
    if(this.fromFile)throw Error(tr('原始三维坐标为只读。'));
    const selected=this.parts[index].fragment;
    verify3D(selected,points);
    const out=project2D(copy(selected),points);
    verifySave(selected,out);
    return out;
  }
  // Recheck from live camera coordinates at commit. A stale preview cannot be applied.
  commit(index:number,points:readonly XYZ[],current:Fragment):{graph:Fragment,shape:StoredShape}{
    if(JSON.stringify(current)!==JSON.stringify(this.original))throw Error(tr('画布已变化，请关闭后重新打开三维视图。'));
    const part=this.project(index,points);
    const graph=copy(this.original);
    const atoms=new Map(part.atoms.map(a=>[a.id,a])),bonds=new Map(part.bonds.map(b=>[b.id,b]));
    graph.atoms=graph.atoms.map(a=>atoms.get(a.id)??a);
    graph.bonds=graph.bonds.map(b=>bonds.get(b.id)??b);
    if(this.parts.length>1){
      const fixed=graph.atoms.filter(a=>!atoms.has(a.id));
      if(part.atoms.some(a=>fixed.some(b=>Math.hypot(a.x-b.x,a.y-b.y)<12)))
        throw Error(tr('投影和其他分子重叠，请转动模型或先移开邻近的结构。'));
    }
    verifySave(this.original,graph);
    return {graph,shape:{component:part.atoms[0].id,points:points.map(p=>({...p}))}};
  }
}

