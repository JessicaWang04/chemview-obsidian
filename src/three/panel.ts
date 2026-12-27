// SPDX-License-Identifier: MPL-2.0
import {tr,graphCounts} from '../i18n';
import {App,Modal,setIcon} from 'obsidian';
import type {Fragment} from '../chem/graph';
import {Graph} from '../chem/graph';
import {captureAlkenes,captureTetra} from '../chem/stereo';
import {renderMolecule} from '../draw';
import {SpatialSession} from './session';
import type {StoredShape} from './session';
import {MoleculeViewer} from './viewer';
import type {XYZ} from './conformer';

type EditBridge={
  current:()=>Fragment;
  apply:(graph:Fragment,shape:StoredShape)=>void;
};
type OpenOptions={
  cleanup?:boolean;
  retained?:StoredShape;
  selection?:{atom?:string;bond?:string};
  edit?:EditBridge;
};
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
function action(parent:HTMLElement,key:string,text:string,run:()=>void,icon?:string){
  const button=parent.createEl('button',{cls:'cv3-'+key,attr:{type:'button','aria-label':text,title:text}});
  if(icon)setIcon(button,icon);else button.setText(text);
  button.onclick=run;
  return button;
}

/** Independent camera. Changes enter the parent sketch only through accept(). */
export class SpatialPanel extends Modal {
  private session:SpatialSession;
  private index:number;
  private cleanup:boolean;
  private viewer?:MoleculeViewer;
  private stage!:HTMLElement;
  private info!:HTMLElement;
  private notice!:HTMLElement;
  private drawing!:HTMLElement;
  private board!:HTMLElement;
  private badge!:HTMLElement;
  private confirm!:HTMLButtonElement;
  private cancel!:HTMLButtonElement;
  private tools!:HTMLElement;
  private labelToggle!:HTMLButtonElement;
  private hydrogenToggle!:HTMLButtonElement;
  private hydrogens=false;
  private labels=false;
  private epoch=0;
  private start:XYZ[]=[];
  private timer?:number;
  private frame?:number;
  private closed=false;
  private locked=false;

  constructor(app:App,source:Fragment,private opts:OpenOptions={}){
    super(app);
    this.session=new SpatialSession(source,opts.selection,opts.retained);
    this.index=this.session.start;
    this.cleanup=!this.session.fromFile&&!!opts.edit&&!!opts.cleanup;
  }
  onOpen(){
    this.modalEl.addClass('cv3-modal');
    const body=this.contentEl;
    body.addClass('cv3-panel');
    const line=body.createDiv({cls:'cv3-heading'});
    const {parts}=this.session;
    if(parts.length>1){
      const selector=line.createEl('select',{cls:'cv3-selector',attr:{'aria-label':tr('选择完整分子')}});
      for(const [i,p] of parts.entries())selector.createEl('option',{text:(i+1)+' · '+p.title,value:String(i)});
      selector.value=String(this.index);
      selector.onchange=()=>{this.index=Number(selector.value);this.load()};
    }else line.createEl('strong',{text:parts[0].title});
    this.info=line.createSpan({cls:'cv3-info'});
    this.board=body.createDiv({cls:'cv3-board'});
    const main=this.board.createDiv({cls:'cv3-model'});
    this.stage=main.createDiv({cls:'cv3-stage'});
    this.tools=main.createDiv({cls:'cv3-tools',attr:{role:'toolbar','aria-label':tr('3D 视图控制')}});
    action(this.tools,'minus',tr('缩小'),()=>this.viewer?.zoom(1/1.18),'minus');
    action(this.tools,'plus',tr('放大'),()=>this.viewer?.zoom(1.18),'plus');
    action(this.tools,'reset',tr('恢复初始视角'),()=>this.orient(false),'rotate-ccw');
    this.tools.createSpan({cls:'cv3-sep'});
    this.hydrogenToggle=action(this.tools,'hydrogen',tr('氢原子'),()=>{
      this.hydrogens=!this.hydrogens;this.viewer?.setHydrogens(this.hydrogens);this.toggles();
    });
    this.labelToggle=action(this.tools,'labels',tr('元素'),()=>{
      this.labels=!this.labels;this.viewer?.setLabels(this.labels);this.toggles();
    });
    if(!this.session.fromFile)action(this.tools,'best',tr('推荐角度'),()=>this.orient(true));
    this.toggles();
    const side=this.board.createDiv({cls:'cv3-side'});
    side.createDiv({cls:'cv3-subtitle',text:tr('二维投影')});
    this.drawing=side.createDiv({cls:'cv3-projection'});
    this.badge=side.createDiv({cls:'cv3-check'});
    this.notice=body.createDiv({cls:'cv3-note',attr:{role:'status','aria-live':'polite'}});
    const foot=body.createDiv({cls:'cv3-actions'});
    foot.createSpan({cls:'cv3-instruction',text:tr('拖动旋转 · 滚轮或双指缩放')});
    this.cancel=action(foot,'close',tr('关闭'),()=>this.close());
    this.confirm=action(foot,'apply',tr('应用到画布'),()=>this.accept());
    this.confirm.addClass('mod-cta');
    this.confirm.hidden=!this.opts.edit||this.session.fromFile;
    this.scope.register(['Mod'],'Enter',()=>{if(this.cleanup)this.accept();return false});
    this.load();
  }
  private toggles(){
    this.hydrogenToggle.setAttribute('aria-pressed',String(this.hydrogens));
    this.labelToggle.setAttribute('aria-pressed',String(this.labels));
  }
  private mode(){
    this.setTitle(this.cleanup?tr('3D 整理'):tr('3D 预览'));
    this.board.toggleClass('cv3-split',this.cleanup);
    this.cancel.setText(this.cleanup?tr('取消'):tr('关闭'));
    const text=this.cleanup?tr('应用到画布'):tr('选择投影角度');
    this.confirm.setText(text);this.confirm.title=text;this.confirm.setAttribute('aria-label',text);
  }
  private status(text:string,bad=false){
    this.notice.setText(text);this.notice.toggleClass('cv3-alert',bad);
  }
  private load(){
    const task=++this.epoch;
    this.viewer?.destroy();this.viewer=undefined;
    this.stage.empty();this.drawing.empty();this.info.empty();this.badge.empty();
    this.tools.inert=true;this.confirm.disabled=true;
    this.mode();this.status(tr('正在计算构象…'));
    const f=this.session.parts[this.index].fragment;
    this.info.setText(graphCounts(f.atoms.length,f.bonds.length,' · '));
    this.timer=window.setTimeout(()=>{
      if(this.closed||task!==this.epoch)return;
      try{
        const cached=f.atoms[0].id===this.opts.retained?.component;
        this.start=cached?this.session.getPoints(this.index):this.session.recommended(this.index);
        this.viewer=new MoleculeViewer(this.stage,f,this.start.map(p=>({...p})),()=>this.schedule());
        this.viewer.setLabels(this.labels);this.viewer.setHydrogens(this.hydrogens);
        this.tools.inert=false;
        this.update();
        this.stage.querySelector('canvas')?.focus({preventScroll:true});
      }catch(e){this.status(errorText(e),true);this.stage.createDiv({cls:'cv3-empty',text:tr('无法为此分子生成可靠的三维结构。')})}
    },24);
  }
  private orient(best:boolean){
    if(!this.viewer)return;
    try{
      const value=best?this.session.recommended(this.index):this.start;
      this.viewer.setPoints(value.map(p=>({...p})));
      this.update();
    }catch(e){this.status(errorText(e),true)}
  }
  private schedule(){
    if(!this.cleanup||this.closed)return;
    this.confirm.disabled=true;
    if(this.frame!==undefined)window.cancelAnimationFrame(this.frame);
    if(this.timer!==undefined)window.clearTimeout(this.timer);
    this.timer=window.setTimeout(()=>{
      this.frame=window.requestAnimationFrame(()=>this.update());
    },65);
  }
  private update(){
    if(this.closed||!this.viewer)return;
    this.confirm.disabled=true;
    if(!this.cleanup){
      this.status(this.session.fromFile?tr('文件原有的三维坐标 · 只读，不重新生成。'):
        this.opts.edit?tr('本地估算的构象仅供观察，未指定的立体构型不作判定。'):tr('本地估算的构象 · 若要投影到画布，请双击笔记中的结构，选择「3D 整理」。'));
      this.confirm.disabled=false;
      return;
    }
    this.drawing.empty();this.badge.empty();
    try{
      const projection=this.session.project(this.index,this.viewer.getPoints());
      this.drawing.append(renderMolecule(projection));
      const g=new Graph(projection),tetra=captureTetra(g).length,ez=captureAlkenes(g).length;
      const checks=[tetra?tetra+tr(' 处手性'):'',ez?ez+tr(' 处双键方向'):''].filter(Boolean);
      this.badge.setText(checks.length?checks.join(tr('、'))+tr('已核对'):tr('未指定手性或 E/Z'));
      this.status(tr('仅替换该分子的二维布局。可撤销，保存后才写入笔记。'));
      this.confirm.disabled=false;
    }catch(e){
      this.drawing.createSpan({text:tr('请转动模型或选择推荐角度')});
      this.status(errorText(e),true);
    }
  }
  private accept(){
    const edit=this.opts.edit;
    if(!edit||this.locked||this.closed||!this.viewer||this.confirm.disabled)return;
    if(!this.cleanup){this.cleanup=true;this.mode();this.update();return}
    this.locked=true;
    try{
      const {graph,shape}=this.session.commit(this.index,this.viewer.getPoints(),edit.current());
      edit.apply(graph,shape);
      this.close();
    }catch(e){this.status(errorText(e),true);this.locked=false;}
  }
  onClose(){
    this.closed=true;this.epoch++;
    if(this.timer!==undefined)window.clearTimeout(this.timer);
    if(this.frame!==undefined)window.cancelAnimationFrame(this.frame);
    this.viewer?.destroy();this.viewer=undefined;this.contentEl.empty();
  }
}

