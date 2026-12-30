// SPDX-License-Identifier: MPL-2.0
import {tr} from './i18n';
import { Platform, setIcon } from 'obsidian';
import {parseMol,parseSmiles,parseSdf,parseRxn} from './chem';
import {readMolForDisplay} from './chem/mol';
import {formula} from './chem/graph';
import {renderMolecule,renderInline} from './draw';
import {renderCdxml} from './cdxml';
import type {ChemFragment} from './models/ChemDocument';
import type {Format} from './notation';

const cache=new Map<string,SVGSVGElement>();
export function clearCache(){cache.clear()}
export function sizeGuard(s:string,format:Format){
  if(s.length>(format==='smiles'?2048:5*1024*1024))throw Error(tr('内容过长，请用独立文件打开。'));
}
export function graphFrom(s:string,format:Format):ChemFragment{
  sizeGuard(s,format);
  if(format==='mol')return parseMol(s);
  if(format==='smiles')return parseSmiles(s.trim());
  throw Error(tr('此格式仅供预览。'));
}
export function asText(e:unknown){return e instanceof Error?e.message:String(e)}
let floating:HTMLElement|undefined;
export function hideZoom(){floating?.remove();floating=undefined}
function zoom(el:HTMLElement,graph?:ChemFragment){
  const svg=graph?renderMolecule(graph):el.querySelector('svg.cv-molecule');
  if(!svg)return;
  hideZoom();
  const doc=el.ownerDocument, r=el.getBoundingClientRect();
  const panel=floating=doc.body.createDiv({cls:'cv-zoom',attr:{'aria-hidden':'true'}});
  panel.append(svg.cloneNode(true));
  const box=panel.getBoundingClientRect();
  panel.style.left=Math.max(4,Math.min(r.left+r.width/2-box.width/2,doc.documentElement.clientWidth-box.width-4))+'px';
  panel.style.top=(r.top>box.height+10?r.top-box.height-6:r.bottom+6)+'px';
}
export function failed(el:HTMLElement,source:string,error:unknown,inline:boolean){
  el.empty();el.addClass('cv-invalid');
  const msg=asText(error);
  el.createEl('code',{text:source.slice(0,inline?100:260)});
  el.createSpan({text:inline?' ⚠':msg});el.title=msg;
}
export function preview(el:HTMLElement,value:string,format:Format,inline:boolean,edit?:()=>void,spatial?:(f:ChemFragment)=>void){
  let full:ChemFragment|undefined;
  // A live attachment may switch between 2D and 3D or become unreadable.
  el.onclick=el.ondblclick=el.onmousedown=el.onkeydown=el.onmouseenter=el.onmouseleave=el.onblur=null;
  el.removeAttribute('role');el.removeAttribute('tabindex');
  function spatialButton(parent:HTMLElement,f:ChemFragment){
    const label=f.showPerspective?tr('查看原始 3D 坐标'):tr('3D 预览');
    const button=parent.createEl('button',{cls:'cv3-file',text:f.showPerspective?formula(f)+' · 3D':'3D',attr:{'aria-label':label,title:label,type:'button'}});
    button.onclick=e=>{e.preventDefault();e.stopPropagation();spatial?.(f)};
  }
  el.empty();el.removeClass('cv-invalid');el.addClass(inline?'cv-inline':'cv-block');
  const description=inline&&format==='smiles'?value:format.toUpperCase();
  el.setAttribute('aria-label',description+(edit?tr(Platform.isMobile?'，点按编辑':'，双击编辑'):tr('，只读')));
  el.title=edit?tr(Platform.isMobile?'点按编辑 · ':'双击编辑 · ')+description:description;
  try{
    sizeGuard(value,format);
    if(format==='cdxml'){
      const {pages,warnings}=renderCdxml(value);
      const paper=el.createDiv({cls:'cv-paper'});
      paper.append(...pages);
      if(warnings.length){
        const w=el.createEl('details',{cls:'cv-warnings'});
        w.createEl('summary',{text:tr('部分对象为近似显示')});
        for(const text of warnings)w.createDiv({text});
      }
    }else if(format==='sdf'){
      const records=parseSdf(value,true);
      const grid=el.createDiv({cls:'cv-gallery'});
      // Pagination keeps large record sets out of the reading view DOM.
      const bar=el.createDiv({cls:'cv-pages'});
      const prev=bar.createEl('button',{text:tr('上一页')}),label=bar.createSpan(),next=bar.createEl('button',{text:tr('下一页')});
      const show=(first:number)=>{
        grid.empty();
        for(const [i,frag] of records.slice(first,first+8).entries()){
          const entry=grid.createDiv({cls:'cv-entry'});
          if(!frag.showPerspective)entry.append(renderMolecule(frag));
          entry.createDiv({text:'#'+(first+i+1)});
          if(spatial)spatialButton(entry,frag);
        }
        prev.disabled=first===0;next.disabled=first+8>=records.length;
        label.setText(tr('共 ')+records.length+tr(' 条 · 只读'));prev.onclick=()=>show(first-8);next.onclick=()=>show(first+8);
      };
      show(0);if(records.length<=8){prev.hidden=true;next.hidden=true}
    }else if(format==='rxn'){
      const {reactants,products}=parseRxn(value);
      const line=el.createDiv({cls:'cv-reaction'});
      for(const side of [reactants,products]){
        if(side===products)line.createSpan({text:'→'});
        side.forEach((f,i)=>{if(i)line.createSpan({text:'+'});line.append(renderMolecule(f))});
      }
      el.createDiv({cls:'cv-pages',text:tr('反应组分预览 · 只读')});
    }else{
      let svg=!inline&&format==='smiles'?cache.get(value):undefined;
      if(!svg){
        const graph=format==='mol'?readMolForDisplay(value):graphFrom(value,format);
        if(graph.showPerspective&&spatial){
          el.title=tr('原始三维坐标 · 只读');
          spatialButton(el,graph);return;
        }
        if(!graph.atoms.length)throw Error(tr('未找到原子。'));
        if(inline)full=graph;
        svg=inline?renderInline(graph,format==='mol'):renderMolecule(graph);
        if(!inline&&format==='smiles'){
          if(cache.size>=120){
            const oldest=cache.keys().next();
            if(!oldest.done)cache.delete(oldest.value);
          }
          cache.set(value,svg);
        }
      }
      const shown=svg.cloneNode(true) as SVGSVGElement;
      if(inline){
        const box=shown.viewBox.baseVal;
        if(box.height>0)el.style.setProperty('--cv-width',Math.max(1.65,Math.min(7,2.15*box.width/box.height))+'em');
      }
      el.append(shown);
      if(!inline&&spatial){
        const show=el.createEl('button',{cls:'cv3-read',text:'3D',attr:{title:tr('3D 预览'),'aria-label':tr('3D 预览'),type:'button'}});
        show.onclick=e=>{e.preventDefault();e.stopPropagation();hideZoom();spatial(graphFrom(value,format))};
        show.ondblclick=e=>e.stopPropagation();
        show.onkeydown=e=>e.stopPropagation();
      }
    }
  }catch(e){failed(el,value,e,inline)}
  if(!edit)return;
  const launch=(e:Event)=>{
    if((e.target as HTMLElement)?.closest('summary,details'))return;
    e.preventDefault();e.stopPropagation();hideZoom();edit();
  };
  el.tabIndex=0;
  el.setAttribute('role','button');
  el.ondblclick=Platform.isMobile?null:launch;
  el.onmousedown=e=>{if(!(e.target as HTMLElement)?.closest('summary,details')){e.preventDefault();e.stopPropagation()}};
  el.onclick=e=>{if(Platform.isMobile)launch(e);else e.stopPropagation()};
  el.onkeydown=e=>{if(e.key==='Enter'||e.key===' ')launch(e)};
  if(inline){
    el.onmouseenter=()=>{if(!Platform.isMobile)zoom(el,full)};
    el.onmouseleave=hideZoom;
    el.onblur=hideZoom;
  }else if(!Platform.isMobile){
    const b=el.createEl('button',{cls:'cv-edit',attr:{'aria-label':tr('编辑结构'),title:tr('编辑结构'),type:'button'}});
    setIcon(b,'pencil');b.onclick=launch;
  }
}

