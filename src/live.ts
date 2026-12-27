// SPDX-License-Identifier: MPL-2.0
import {editorLivePreviewField,editorInfoField,MarkdownFileInfo} from 'obsidian';
import {Decoration,DecorationSet,EditorView,ViewPlugin,ViewUpdate,WidgetType} from '@codemirror/view';
import {Range} from '@codemirror/state';
import {tokens,Token} from './notation';
import {hideZoom,preview} from './preview';

export interface InlineHost {
  editInline(ctx:MarkdownFileInfo,t:Token):void;
  mountFile(el:HTMLElement,path:string,source:string,inline:boolean):()=>void;
  attachEmbed(link:HTMLElement,path:string,source:string):()=>void;
}
class InlineWidget extends WidgetType{
  private unmount?:()=>void;
  constructor(private host:InlineHost,private info:MarkdownFileInfo,private t:Token){super()}
  eq(other:InlineWidget){return this.info===other.info&&this.t.from===other.t.from&&this.t.value===other.t.value&&this.t.kind===other.t.kind}
  toDOM(view:EditorView){
    const span=view.dom.ownerDocument.createElement('span');
    if(this.t.kind==='link')this.unmount=this.host.mountFile(span,this.t.value,this.info.file?.path??'',true);
    else preview(span,this.t.value,'smiles',true,()=>this.host.editInline(this.info,this.t));
    return span;
  }
  destroy(){this.unmount?.();hideZoom()}
  ignoreEvent(){return true}
}
export function livePreview(host:InlineHost){
  return ViewPlugin.fromClass(class {
    decorations:DecorationSet;
    entries:Token[]=[];
    private embeds=new Map<HTMLElement,{key:string,release:()=>void}>();
    private watcher:MutationObserver;
    constructor(private view:EditorView){
      this.decorations=this.collect(view,true);
      this.watcher=new MutationObserver(changes=>{
        if(changes.some(m=>m.type==='attributes'||[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&
          ((n as Element).matches('.internal-embed')||(n as Element).querySelector('.internal-embed')))))this.refresh();
      });
      this.watcher.observe(view.contentDOM,{subtree:true,childList:true,attributes:true,attributeFilter:['src']});
      this.refresh();
    }
    private refresh(){
      const {state,contentDOM}=this.view;
      const source=state.field(editorInfoField,false)?.file?.path;
      const live=source&&state.field(editorLivePreviewField,false);
      for(const [el,item] of this.embeds){
        if(!live||!contentDOM.contains(el)||item.key!==source+'|'+el.getAttribute('src')){
          item.release();this.embeds.delete(el);
        }
      }
      if(!live||!source)return;
      for(const el of contentDOM.querySelectorAll<HTMLElement>('.internal-embed[src]')){
        const path=el.getAttribute('src')!;
        if(!el.dataset.cvMounted && /\.(mol|cdxml|sdf|rxn)$/i.test(path)){
          this.embeds.set(el,{key:source+'|'+path,release:host.attachEmbed(el,path,source)});
        }
      }
    }
    destroy(){
      this.watcher.disconnect();for(const item of this.embeds.values())item.release();
      this.embeds.clear();
    }
    update(u:ViewUpdate){
      if(u.startState.field(editorLivePreviewField,false)!==u.state.field(editorLivePreviewField,false))this.refresh();
      if(u.docChanged||u.selectionSet||u.viewportChanged||u.startState.field(editorLivePreviewField,false)!==u.state.field(editorLivePreviewField,false))
        this.decorations=this.collect(u.view,u.docChanged||u.startState.field(editorLivePreviewField,false)!==u.state.field(editorLivePreviewField,false));
    }
    collect(view:EditorView,scan:boolean):DecorationSet{
      const {state,viewport}=view;
      const info=state.field(editorInfoField,false);
      if(!info||!state.field(editorLivePreviewField,false))return Decoration.none;
      if(scan)this.entries=tokens(state.doc.toString()).filter(t=>t.kind!=='block');
      const visible:Range<Decoration>[]=[];
      for(const t of this.entries){
        if(t.from<viewport.from||t.to>viewport.to)continue;
        if(state.selection.ranges.some(r=>r.from<t.to&&r.to>t.from))continue;
        const widget=new InlineWidget(host,info,t);
        visible.push(Decoration.replace({widget,inclusive:false}).range(t.from,t.to));
      }
      return Decoration.set(visible);
    }
  },{decorations:v=>v.decorations});
}
