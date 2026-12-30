// SPDX-License-Identifier: MPL-2.0
import {App,Modal} from 'obsidian';
import {balance} from './balance';
import {label,molarMass,symbols} from './formula';

export type Page='mass'|'balance'|'symbols';
export type TextTarget={
  selected:string;
  line:string;
  live:()=>boolean;
  toggle:()=>Promise<void>;
  commit:(value:string,location:'selection'|'after'|'line')=>Promise<void>;
};
const display=(n:number)=>String(Number(n.toFixed(4)));
export class ChemistryTools extends Modal{
  private busy=false;
  private status!:HTMLElement;
  private current!:HTMLElement;
  private toggle!:HTMLButtonElement;
  private pages=new Map<Page,HTMLButtonElement>();
  private buffers:Partial<Record<Page,string>>={};
  constructor(app:App,private target:TextTarget,private page:Page){super(app)}
  private button(el:HTMLElement,text:string,kind:string,click:()=>void){
    const b=el.createEl('button',{text,cls:kind,attr:{type:'button'}});
    b.onclick=click;return b;
  }
  private async write(text:string,at:'selection'|'after'|'line'){
    if(this.busy)return;
    this.busy=true;
    try{await this.target.commit(text,at);this.close()}
    catch(e){this.status.setText(e instanceof Error?e.message:String(e))}
    finally{this.busy=false}
  }
  onOpen(){
    this.setTitle(label('Chemistry tools','化学工具'));
    this.modalEl.addClass('cv6-tools');
    const el=this.contentEl;el.addClass('cv6-body');
    const tabs=el.createDiv({cls:'cv6-tabs'});
    for(const [key,name] of [['mass',label('Molar mass','摩尔质量')],['balance',label('Balance','方程配平')],['symbols',label('Symbols','化学符号')]] as const){
      this.pages.set(key,this.button(tabs,name,'cv6-'+key,()=>{this.page=key;this.show()}));
    }
    this.current=el.createDiv({cls:'cv6-work'});
    this.status=el.createDiv({cls:'cv6-alert',attr:{role:'alert'}});
    const live=el.createDiv({cls:'cv6-live'});
    live.createSpan({text:label('Format as you type','输入时自动排版')});
    const sync=()=>{
      this.toggle.setText(this.target.live()?label('On','已开启'):label('Off','已关闭'));
      this.toggle.setAttribute('aria-pressed',String(this.target.live()));
    };
    this.toggle=this.button(live,'','cv6-toggle',()=>{
      this.toggle.disabled=true;
      void this.target.toggle().then(sync).catch((e:unknown)=>this.status.setText(String(e))).finally(()=>{this.toggle.disabled=false});
    });
    sync();
    el.createDiv({cls:'cv6-help',text:label('Type H2O for H₂O, Fe^3+ for Fe³⁺ or -> for →. Finish ;delta with a space.',
      '笔记中 H2O 变为 H₂O，Fe^3+ 变为 Fe³⁺，-> 变为 →。输入 ;delta 后加空格即可插入 Δ。')});
    this.show();
  }
  private show(){
    const page=this.page,area=this.current;
    area.empty();this.status.empty();
    this.pages.forEach((b,k)=>b.setAttribute('aria-pressed',String(k===page)));
    if(page==='symbols'){
      area.createDiv({cls:'cv6-help',text:label('Tap to insert at the cursor. Typing shortcuts work when live formatting is on.','点按即可插入。开启实时排版后也可在笔记中输入快捷码。')});
      const grid=area.createDiv({cls:'cv6-grid'});
      for(const [key,glyph] of Object.entries(symbols)){
        const b=this.button(grid,'','cv6-glyph',()=>void this.write(glyph,'after'));
        b.createSpan({text:glyph});b.createEl('small',{text:';'+key});
        b.setAttribute('aria-label',glyph+' ;'+key);
      }
      return;
    }
    const mass=page==='mass',selected=this.target.selected;
    const useLine=!selected&&!mass&&this.target.line.trim()!==''&&/(?:[=→↔⇌⇒←]|->|<-)/.test(this.target.line);
    const hint=mass?label('Formula','化学式'):label('Reaction equation','反应方程式');
    const field=area.createEl('label',{cls:'cv6-label',text:hint});
    const input=field.createEl('input',{type:'text',cls:'cv6-input',attr:{'aria-label':hint,autocomplete:'off',autocorrect:'off',autocapitalize:'off',spellcheck:'false'}});
    input.placeholder=mass?'CuSO4·5H2O':'Fe + O2 -> Fe2O3';
    input.value=this.buffers[page]??(selected||(useLine?this.target.line:'')).trim();
    const view=area.createDiv({cls:'cv6-view',attr:{'aria-live':'polite'}});
    const buttons=area.createDiv({cls:'cv6-actions'});
    const update=()=>{
      this.buffers[page]=input.value;
      view.empty();buttons.empty();this.status.empty();
      if(!input.value.trim()){
        view.createDiv({cls:'cv6-help',text:mass?label('Enter one formula. Use · for hydrates and ^ for charges.','输入一个化学式，结晶水用 ·，电荷用 ^。'):label('Enter both sides. Include every ion, electron and product.','输入完整的两侧，包含全部离子、电子与产物。')});
        return;
      }
      const replaceAt=useLine?'line':'selection';
      try{
        if(mass){
          const r=molarMass(input.value),value=display(r.total)+' g/mol';
          view.createDiv({cls:'cv6-formula',text:r.formula});
          view.createDiv({cls:'cv6-value',text:value});
          const table=view.createEl('table',{cls:'cv6-table'});
          const header=table.createEl('thead').createEl('tr');
          for(const text of [label('Element','元素'),label('Atoms','原子数'),label('g/mol','质量贡献'),'%'])header.createEl('th',{text});
          const body=table.createEl('tbody');
          for(const item of r.rows){
            const tr=body.createEl('tr');
            for(const text of [item.symbol,String(item.count),display(item.mass),(item.mass/r.total*100).toFixed(2)])tr.createEl('td',{text});
          }
          view.createDiv({cls:'cv6-help',text:label('Average atomic weights. Electron mass excluded.','按平均原子量计算，不计电子质量。')});
          const unchanged=selected.trim()===input.value.trim();
          if(unchanged)this.button(buttons,label('Format selection','排版选区'),'cv6-format',()=>void this.write(r.formula,'selection'));
          this.button(buttons,unchanged?label('Append mass','追加摩尔质量'):label('Insert formula and mass','插入化学式和摩尔质量'),'mod-cta cv6-apply',
            ()=>void this.write((unchanged?' ':r.formula+' ')+'(M = '+value+')','after'));
        }else{
          const result=balance(input.value);
          const original=useLine?this.target.line:selected;
          const prefix=original.match(/^\s*/)?.[0]??'';
          const suffix=original.match(/\s*$/)?.[0]??'';
          const replacement=original.trim()?prefix+result+suffix:result;
          view.createDiv({cls:'cv6-value',text:result});
          view.createDiv({cls:'cv6-help',text:label('Smallest whole numbers conserving atoms and charge. This does not predict a reaction.','以原子数和电荷守恒求最简正整数系数。配平不代表反应可行。')});
          this.button(buttons,useLine?label('Replace line','替换当前行'):selected?label('Replace selection','替换选区'):label('Insert equation','插入方程式'),
            'mod-cta cv6-apply',()=>void this.write(replacement,replaceAt));
        }
      }catch(e){view.createDiv({cls:'cv6-alert',text:e instanceof Error?e.message:String(e)})}
    };
    input.oninput=update;update();
    if(!input.value&&area.isConnected)input.focus();
  }
  onClose(){this.pages.clear();this.contentEl.empty()}
}
