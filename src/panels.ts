// SPDX-License-Identifier: MPL-2.0
import {tr,graphCounts} from './i18n';
import { App, Modal, Notice, Platform, setIcon } from 'obsidian';
import { ChemFragment } from './models/ChemDocument';
import {parseSmiles,writeSmiles,formula,Fragment} from './chem';
import {Sketchpad} from './draw';
import {listHalogens,renderCdxml,replaceHalogen} from './cdxml';
import type {Mode} from './notation';
import {ElementPicker} from './lab/picker';
import {groups,Op} from './lab/operations';
import {SpatialPanel} from './three/panel';
import type {StoredShape} from './three/session';
import {NamePanel} from './text/name-panel';
import {label as bilingual} from './text/formula';

export type Draft={graph:ChemFragment; smiles:string; mode:Mode; keepLayout:boolean;caption?:string};
export interface EditSpec{
  graph?:ChemFragment; smiles?:string; mode:Mode; newEntry?:boolean;
  linked?:string; initialError?:string; preserveSource?:boolean; component?:boolean;
  save:(draft:Draft)=>Promise<void>;
}
const message=(err:unknown)=>err instanceof Error?err.message:String(err);
function btn(parent:HTMLElement,label:string,cls:string,action:()=>void,icon?:string){
  const b=parent.createEl('button',{cls,attr:{type:'button','aria-label':label,title:label}});
  if(icon)setIcon(b,icon);else b.setText(label);
  b.onclick=action;return b;
}
function hint(e:HTMLElement,txt:string){e.setText(txt);e.title=txt;}
abstract class Panel extends Modal{
  protected busy=false;
  protected changed=false;
  protected saveBtn!:HTMLButtonElement;
  protected note!:HTMLElement;
  private exitPrompt?:HTMLElement;
  protected abstract save():Promise<void>;
  protected init(title:string,sub:string){
    this.modalEl.addClass('cv-modal');
    this.setTitle(title);
    const body=this.contentEl;
    body.addClass('cv-panel');
    const help=body.createDiv({cls:'cv-context'});
    help.createSpan({text:sub});
    help.createSpan({cls:'cv-key',text:Platform.isMacOS?'⌘ Enter':'Ctrl Enter'});
    this.scope.register(['Mod'],'Enter',()=>{void this.commit();return false});
    return body;
  }
  protected actions(label:string){
    this.note=this.contentEl.createDiv({cls:'cv-feedback',attr:{role:'status','aria-live':'polite'}});
    const footer=this.contentEl.createDiv({cls:'cv-footer'});
    const left=footer.createDiv({cls:'cv-options'});
    const actions=footer.createDiv({cls:'cv-actions'});
    btn(actions,tr('取消'),'cv-cancel',()=>this.close());
    this.saveBtn=btn(actions,label,'mod-cta cv-commit',()=>void this.commit());
    return left;
  }
  protected async commit(){
    if(this.busy||this.exitPrompt||this.saveBtn.disabled)return;
    this.busy=true;this.saveBtn.disabled=true;this.contentEl.inert=true;
    try{this.note.empty();await this.save();this.changed=false;this.busy=false;super.close();}
    catch(e){hint(this.note,message(e));this.busy=false;this.saveBtn.disabled=false;this.contentEl.inert=false;}
  }
  close(){
    if(this.busy)return;
    if(!this.changed){super.close();return;}
    if(this.exitPrompt)return;
    const row=this.exitPrompt=this.contentEl.createDiv({cls:'cv-question',attr:{role:'alertdialog'}});
    row.createSpan({text:tr('放弃这次未保存的修改？')});
    btn(row,tr('放弃修改'),'mod-warning',()=>{if(!this.busy){this.changed=false;super.close()}});
    btn(row,tr('继续编辑'),'mod-cta',()=>{row.remove();this.exitPrompt=undefined}).focus();
    row.scrollIntoView({block:'nearest'});
  }
}

export class StructurePanel extends Panel{
  private caption?:string;
  private names?:NamePanel;
  private spatial?:SpatialPanel;
  private readonly cameras=new WeakMap<object,StoredShape>();
  private readonly presentation=new WeakMap<object,{smiles?:string,keep:boolean,chosen:boolean,changed:boolean}>();
  private spatialActions!:HTMLElement;
  private pad?:Sketchpad;
  private dirtyText=false;
  private field!:HTMLInputElement;
  private applyBtn!:HTMLButtonElement;
  private currentSmiles='';
  private stats!:HTMLElement;
  private keep!:HTMLInputElement;
  private layoutChosen=false;
  private textUpdate=false;
  private mode:Mode;
  private error='';
  private oldSmile?:string;
  constructor(app:App,private spec:EditSpec){
    super(app);this.mode=spec.mode;this.oldSmile=spec.smiles;
  }
  onOpen(){
    const s=this.spec;
    const el=this.init(s.newEntry?tr('插入化学结构'):tr('编辑化学结构'),s.linked?tr('修改共享附件 · ')+s.linked:tr('在画布上绘制，或输入 SMILES 生成结构'));
    this.modalEl.addClass('cv-with-3d');
    const header=el.querySelector<HTMLElement>('.cv-context')!;
    header.querySelector('.cv-key')?.remove();
    this.spatialActions=header.createDiv({cls:'cv3-launch'});
    btn(this.spatialActions,tr('3D 预览'),'cv3-preview',()=>this.open3D(false));
    btn(this.spatialActions,tr('3D 整理'),'cv3-clean',()=>this.open3D(true));
    btn(this.spatialActions,bilingual('Names','中英命名'),'cv6-names',()=>{
      if(this.dirtyText||!this.pad)return;
      const pad=this.pad,at=pad.checkpoint;
      const insert=(caption:string)=>{
        if(this.busy||this.pad!==pad||pad.checkpoint!==at||this.dirtyText){
          hint(this.note,tr('画布已变化，请重新选择分子。'));return;
        }
        this.caption=caption;
        void this.commit().finally(()=>{this.caption=undefined});
      };
      this.names=new NamePanel(this.app,pad.getGraph(),s.newEntry&&!s.linked&&!s.component?insert:undefined);
      this.names.open();
    });
    const controls=el.createDiv({cls:'cv-line'});
    this.field=controls.createEl('input',{cls:'cv-input',attr:{type:'text',placeholder:tr('输入 SMILES，例如 CC#N'),spellcheck:'false',autocomplete:'off','aria-label':'SMILES'}});
    this.field.setAttribute('autocapitalize','off');
    if(s.preserveSource){
      this.field.readOnly=true;
      this.field.title=tr('含原始属性的 MOL 仅允许在画布上修改。');
    }
    const updateInput=()=>{
      this.dirtyText=this.field.value.trim()!==this.currentSmiles;
      this.changed=true; this.note.empty();
      this.applyBtn.disabled=!this.dirtyText;
      host.toggleClass('cv-paused',this.dirtyText);
      host.inert=this.dirtyText;
      this.syncSpatial();
      if(this.dirtyText)hint(this.note,tr('按 Enter 生成结构，或按 Esc 还原输入。'));
    };
    this.field.setAttribute('autocorrect','off');
    this.field.oninput=updateInput;
    this.field.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='Enter'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();e.stopPropagation();this.apply();}
      if(e.key==='Escape'&&this.dirtyText){e.preventDefault();e.stopPropagation();this.refreshInput();}
    };
    this.applyBtn=btn(controls,tr('生成'),'cv-generate',()=>this.apply());
    btn(controls,tr('复制 SMILES'),'cv-copy',()=>{
      if(this.dirtyText||!this.currentSmiles){hint(this.note,tr('请先生成可导出的结构。'));return;}
      void navigator.clipboard.writeText(this.currentSmiles).then(()=>new Notice(tr('已复制 SMILES')),()=>hint(this.note,tr('未能访问剪贴板，请选中文本复制。')));
    },'copy');
    const host=el.createDiv({cls:'cv-padhost'});
    const meta=el.createDiv({cls:'cv-meta'});
    this.stats=meta.createSpan();
    const choice=meta.createEl('label',{cls:'cv-keep'});
    this.keep=choice.createEl('input',{attr:{type:'checkbox'}});
    this.keep.checked=!!s.graph&&!s.smiles || !s.graph;
    this.keep.onchange=()=>{this.layoutChosen=true;this.changed=true;this.displayMode()};
    choice.createSpan({text:tr('保留绘图布局')});
    if(s.linked)choice.hidden=true;
    const left=this.actions(s.newEntry?tr('插入'):tr('保存'));
    if(s.component)choice.hidden=true;
    if(!s.linked&&!s.component){
      for(const [m,label] of [['inline',tr('行内')],['block',tr('独立图块')]] as const){
        const b=btn(left,label,'cv-mode',()=>{this.mode=m;this.displayMode()});b.dataset.mode=m;
      }
    }
    this.pad=new Sketchpad(host,s.graph??{atoms:[],bonds:[],showPerspective:false},f=>{
      if(!this.pad)return;
      const previous=this.presentation.get(this.pad.checkpoint);
      this.changed=previous?.changed??true;
      this.oldSmile=previous?.smiles;
      if(previous){
        this.keep.checked=previous.keep;
        this.layoutChosen=previous.chosen;
      }else if(!this.textUpdate&&!this.layoutChosen)this.keep.checked=true;
      this.describe(f);this.displayMode();
    });
    const tools=el.ownerDocument.createElement('div');
    tools.className='cv4-aux';host.after(tools);
    const run=(action:()=>void)=>{
      if(this.dirtyText){hint(this.note,tr('请先生成结构或还原输入。'));return}
      try{action()}catch(e){hint(this.note,message(e))}
    };
    btn(tools,tr('周期表'),'cv4-elements',()=>run(()=>new ElementPicker(this.app,symbol=>this.pad?.element(symbol)).open()));
    const preset=tools.createEl('select',{attr:{title:tr('先选择连接原子，再选缩写，自动展开为完整基团'),'aria-label':tr('常用基团')}});
    preset.createEl('option',{text:tr('＋ 基团'),value:''});
    for(const key of Object.keys(groups))preset.createEl('option',{text:key,value:key});
    preset.onchange=()=>{const k=preset.value as keyof typeof groups;if(k)run(()=>this.pad!.group(k));preset.value=''};
    btn(tools,tr('框选'),'cv4-box',()=>run(()=>this.pad!.boxSelect()));
    for(const [id,title] of Object.entries({copy:tr('复制'),rotate:tr('旋转 30°'),mirror:tr('镜像'),align:tr('居中对齐'),distribute:tr('等距排列')})){
      const b=btn(tools,title,'cv4-'+id,()=>run(()=>this.pad!.modify(id as Op)));
      b.title=tr('操作选中的完整分子，未选择时作用于全部分子');
    }
    this.describe(this.pad.getGraph());
    this.displayMode();
    if(s.preserveSource)hint(this.note,tr('含外部属性的 MOL 仅支持画布编辑。'));
    // A touch user opening the editor to draw should not lose the canvas to the IME.
    if(!s.initialError){
      this.pad.focus();
      // Obsidian may auto-focus the first text input after onOpen on Android.
      if(Platform.isMobile){
        const doc=host.ownerDocument;
        let touched=false;
        const interacted=()=>{touched=true};
        el.addEventListener('pointerdown',interacted,{once:true,capture:true});
        this.field.addEventListener('focus',()=>{
          if(!touched)doc.defaultView?.requestAnimationFrame(()=>{
            if(this.pad&&host.isConnected&&!touched&&!this.dirtyText&&doc.activeElement===this.field)this.pad.focus();
          });
        },{once:true});
      }
    }
    if(s.initialError){
      this.currentSmiles='';this.dirtyText=true;this.applyBtn.disabled=false;
      this.field.value=s.smiles??'';hint(this.note,s.initialError);host.addClass('cv-paused');
      host.inert=true;
      this.syncSpatial();
    }
  }
  private syncSpatial(){
    const enabled=!!this.pad?.getGraph().bonds.length&&!this.dirtyText;
    for(const b of this.spatialActions.querySelectorAll('button')){
      if(b.classList.contains('cv6-names')){
        b.disabled=this.dirtyText||!this.pad?.getGraph().atoms.length;
        b.title=bilingual('Name the structure on the canvas','从画布结构生成中英文名称');
        continue;
      }
      b.disabled=!enabled;
      b.title=enabled?(b.classList.contains('cv3-preview')?tr('在副本上旋转和缩放'):tr('计算构象，选择角度投影回二维画布')):
        (this.dirtyText?tr('请先生成输入的结构'):tr('请先绘制一个分子'));
    }
  }
  private remember(){
    if(!this.pad)return;
    this.presentation.set(this.pad.checkpoint,{smiles:this.oldSmile,keep:this.keep.checked,chosen:this.layoutChosen,changed:this.changed});
  }
  private open3D(cleanup:boolean){
    const pad=this.pad;
    if(!pad||this.dirtyText||this.busy)return;
    const base=pad.checkpoint;
    try{
      this.spatial=new SpatialPanel(this.app,pad.getGraph(),{
        selection:pad.selection(),cleanup,retained:this.cameras.get(base),
        edit:{
          current:()=>{
            if(this.pad!==pad||pad.checkpoint!==base||this.busy||this.dirtyText)
              throw Error(tr('画布已变化，请重新选择分子。'));
            return pad.getGraph();
          },
          apply:(graph,shape)=>{
            this.remember();
            pad.setGraph(graph);
            if(base===pad.checkpoint)return;
            this.cameras.set(pad.checkpoint,shape);
            this.keep.checked=true;this.layoutChosen=true;
            this.remember();this.displayMode();
            window.setTimeout(()=>{if(this.pad===pad)pad.focus()},0);
          },
        },
      });
      this.spatial.open();
    }catch(e){hint(this.note,message(e))}
  }
  private displayMode(){
    this.contentEl.querySelectorAll<HTMLElement>('.cv-mode').forEach(b=>b.setAttribute('aria-pressed',String(this.mode===b.dataset.mode)));
    const placement=this.mode==='inline'?tr('MOL 附件'):tr('笔记内的 MOL');
    const label=this.spec.linked?tr('共享原件'):(this.keep.checked?placement:tr('SMILES 文本'));
    this.saveBtn.title=tr('保存为')+label;
    this.saveBtn.setText(this.spec.component?tr('应用到反应'):this.spec.newEntry?(this.keep.checked&&this.mode==='inline'?tr('插入附件'):tr('插入')):tr('保存'));
    this.contentEl.querySelector('.cv-keep span')?.setText(this.keep.checked?tr('保留布局 · ')+placement:tr('仅 SMILES · 自动排版'));
  }
  private describe(f:ChemFragment){
    this.error='';
    let info=tr('选择键或环，在画布上点按开始');
    this.currentSmiles='';
    if(f.atoms.length){
      try{this.currentSmiles=this.oldSmile??writeSmiles(f)}catch(e){this.error=message(e)}
      let formulaText='';try{formulaText=formula(f)}catch{ /* Formula is optional for incomplete drawings. */ }
      info=[formulaText,graphCounts(f.atoms.length,f.bonds.length,'　')].filter(Boolean).join('　');
    }
    hint(this.stats,info);
    this.refreshInput();
    if(this.error)hint(this.note,tr('SMILES 无法表示本图。')+this.error);
  }
  private refreshInput(){
    this.dirtyText=false;this.field.value=this.currentSmiles;this.applyBtn.disabled=true;
    const host=this.contentEl.querySelector<HTMLElement>('.cv-padhost');
    if(host){host.removeClass('cv-paused');host.inert=false}this.note.empty();
    this.syncSpatial();
  }
  private apply(){
    if(!this.dirtyText||!this.pad)return;
    try{
      const input=this.field.value.trim();
      if(!input)throw Error(tr('请输入 SMILES，或按 Esc 还原。'));
      if(input.length>2048)throw Error(tr('SMILES 超过 2048 字符。'));
      if(this.spec.preserveSource)throw Error(tr('含原始属性的 MOL 请在画布上编辑。'));
      const next:Fragment=parseSmiles(input);
      if(this.spec.graph){
        const {molTitle,molComment}=this.spec.graph as Fragment;
        next.molTitle=molTitle;next.molComment=molComment;
      }
      if(!next.atoms.length)throw Error(tr('SMILES 不包含可绘制的原子。'));
      this.textUpdate=true;
      this.pad.setGraph(next);this.changed=true;
      this.oldSmile=input;
      if(this.spec.newEntry&&!this.layoutChosen)this.keep.checked=false;
      this.describe(next);this.displayMode();
    }catch(e){hint(this.note,tr('未改变原结构。')+message(e));}
    finally{this.textUpdate=false}
  }
  protected async save(){
    if(this.dirtyText){this.apply();if(this.dirtyText)throw Error(this.note.textContent||tr('请先检查输入。'))}
    const graph=this.pad!.getGraph();
    if(!graph.atoms.length)throw Error(tr('请先绘制结构或输入 SMILES。'));
    if(!this.currentSmiles&&!this.keep.checked&&!this.spec.linked)throw Error(this.error||tr('请保留绘图布局。'));
    if(!this.spec.newEntry&&!this.changed&&this.mode===this.spec.mode)return;
    await this.spec.save({graph,smiles:this.currentSmiles,mode:this.mode,keepLayout:!!this.spec.linked||this.keep.checked,caption:this.caption});
  }
  onClose(){this.names?.close();this.names=undefined;this.spatial?.close();this.spatial=undefined;this.pad?.destroy();this.pad=undefined;this.contentEl.empty()}
}

export class OriginalPanel extends Panel{
  private history:string[]; private cursor=0; private selected='';
  private paper!:HTMLElement;private tools!:HTMLElement;
  constructor(app:App,private original:string,private path:string,private write:(s:string)=>Promise<void>){
    super(app);this.history=[original];
  }
  onOpen(){
    const el=this.init(tr('CDXML 局部编辑'),this.path?tr('共享原件 · ')+this.path:tr('保留原稿中的对象、反应关系与编号'));
    this.paper=el.createDiv({cls:'cv-original'});
    this.tools=el.createDiv({cls:'cv-replace'});
    this.actions(tr('保存'));
    this.scope.register(['Mod'],'z',()=>{this.step(-1);return false});
    this.scope.register(['Mod'],'y',()=>{this.step(1);return false});
    this.scope.register(['Mod','Shift'],'z',()=>{this.step(1);return false});
    this.render();
  }
  private step(n:number){if(!this.busy&&this.history[this.cursor+n]!==undefined){this.cursor+=n;this.render()}}
  private render(){
    this.paper.empty();this.tools.empty();this.note.empty();
    const xml=this.history[this.cursor],items=listHalogens(xml);
    const result=renderCdxml(xml);
    this.changed=xml!==this.original;
    this.saveBtn.disabled=!this.changed;
    for(const page of result.pages)this.paper.append(page);
    btn(this.tools,tr('撤销'),'cv-undo',()=>this.step(-1),'undo-2').disabled=this.cursor===0;
    btn(this.tools,tr('重做'),'cv-redo',()=>this.step(1),'redo-2').disabled=this.cursor+1===this.history.length;
    if(!items.length){hint(this.note,tr('此文档没有可安全替换的卤素位点，保留只读预览。'));return;}
    const sel=this.tools.createEl('select',{attr:{'aria-label':tr('卤素位点')}});
    for(const atom of items)sel.createEl('option',{text:atom.element+' · #'+atom.id,value:atom.id});
    const active=items.find(a=>a.id===this.selected)??items[0];
    this.selected=sel.value=active.id;
    sel.onchange=()=>{this.selected=sel.value;this.render()};
    this.paper.querySelectorAll<SVGElement>('[data-atom-id]').forEach(x=>{
      const id=x.dataset.atomId;if(!id||!items.some(a=>a.id===id))return;
      x.classList.add('cv-site');if(id===active.id)x.classList.add('cv-site-current');
      x.addEventListener('click',()=>{this.selected=id;this.render()});
    });
    for(const el of ['F','Cl','Br','I']){
      const b=btn(this.tools,el,'cv-halogen',()=>{
        try{
          const next=replaceHalogen(xml,active.id,el);
          this.history=this.history.slice(0,this.cursor+1);this.history.push(next);this.cursor++;
          this.render();
        }catch(e){hint(this.note,message(e))}
      });b.disabled=el===active.element;
    }
    hint(this.note,[tr('仅允许替换可验证的卤素。'),...result.warnings].join(' '));
  }
  protected async save(){if(this.changed)await this.write(this.history[this.cursor])}
  onClose(){this.contentEl.empty()}
}

