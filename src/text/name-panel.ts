// SPDX-License-Identifier: MPL-2.0
import {App,Modal} from 'obsidian';
import type {ChemFragment} from '../models/ChemDocument';
import {structureNames} from '../chem/names';
import {label} from './formula';

export class NamePanel extends Modal {
  constructor(app:App,private graph:ChemFragment,private insert?:(text:string)=>void){super(app)}
  onOpen(){
    this.setTitle(label('Compound names','化合物命名'));
    this.modalEl.addClass('cv6-tools');
    const area=this.contentEl;
    area.addClass('cv6-body');
    const help=(text:string)=>area.createDiv({text,cls:'cv6-help'});
    const button=(text:string,cls:string,fn:()=>void)=>{
      const b=area.createEl('button',{cls,text,attr:{type:'button'}});
      b.onclick=fn;
    };
    try{
      const n=structureNames(this.graph);
      area.createDiv({cls:'cv6-formula',text:n.formula});
      const copy=(text:string)=>{
        void navigator.clipboard.writeText(text).then(()=>notice.setText(label('Copied','已复制')),
          ()=>notice.setText(label('Select the name to copy it manually.','请选中名称手动复制。')));
      };
      for(const [lang,value] of [['中文',n.zh],['English',n.en]]){
        const box=area.createDiv({cls:'cv6-view'});
        box.createDiv({cls:'cv6-help',text:lang});
        box.createDiv({cls:'cv6-value cv6-name',text:value});
        const b=box.createEl('button',{text:label('Copy','复制')+' · '+lang,attr:{type:'button'}});
        b.onclick=()=>copy(value);
      }
      const both=n.zh+' ('+n.en+')';
      button(label('Copy both names','复制中英文名称'),'cv6-copy-names',()=>copy(both));
      const notice=area.createDiv({cls:'cv6-help',attr:{role:'status'}});
      help(n.stereo?label('Includes a stereodescriptor. Check it against the drawing.','已标注立体构型，请对照原图复核。'):
        label('Connectivity only. No stereochemistry assigned.','按连接关系命名，未指定立体构型。'));
      if(this.insert){
        help(label('Inserted names are plain text. Later edits will not update them.','插入的名称为普通文字，之后修改结构时不会自动更新。'));
        button(label('Insert structure with names','插入结构及中英文名称'),'mod-cta cv6-insert-names',()=>{
          this.close();this.insert?.(both);
        });
      }
    }catch(e){
      area.createDiv({cls:'cv6-alert',text:e instanceof Error?e.message:String(e)});
      help(label('Try a single simple organic chain, a benzene derivative or a cycloalkane. The drawing is unchanged.',
        '可尝试单个简单链状有机物、取代苯或环烷烃。原图未改动。'));
    }
    button(label('Back to drawing','返回画布'),'cv6-return',()=>this.close());
  }
  onClose(){this.contentEl.empty()}
}
