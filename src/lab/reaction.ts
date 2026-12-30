// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import {App,Modal,Notice,Platform} from 'obsidian';
import {StructurePanel} from '../panels';
import {renderMolecule} from '../draw';
import {checkedMol} from '../chem/checked';
import {formula} from '../chem';
import {transform} from './operations';
import {Reaction,Row,Role,roles,arrows,calc,num,graph,fromText,encode,report,revise,add,adjust,changeBase,Field,freeze,parts} from './model';

function button(host:HTMLElement,label:string,click:()=>void|Promise<void>,cls=''){
  const b=host.createEl('button',{text:label,cls,attr:{type:'button',title:label}});
  b.onclick=()=>{
    const pending=click();
    if(pending)void pending.catch(e=>new Notice(message(e)));
  };
  return b
}
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
function select(host:HTMLElement,options:readonly string[],current:string,onchange:(s:string)=>void){
  const box=host.createEl('select');
  options.forEach(s=>box.createEl('option',{value:s,text:tr(s)}));box.value=current;
  box.onchange=()=>onchange(box.value);return box
}
// Superscripts/subscripts are parsed only as plain text. Never insert authored HTML.
export function rich(host:HTMLElement,text:string){
  for(const s of text.split(/([_^]\{[^{}\n]+\})/g)){
    if(/^[_^]\{/.test(s)&&s.endsWith('}'))host.createEl(s[0]==='_'?'sub':'sup',{text:s.slice(2,-1)});
    else host.append(s)
  }
}
const labels=['正向 →','可逆 ↔','平衡 ⇌','逆合成 ⇒'];
function arrow(host:HTMLElement,r:Reaction){
  const icon=host.createDiv({cls:'cv4-arrow'});
  rich(icon.createDiv(),r.above);
  const paths=['M2 12H116 M104 6L116 12 104 18','M3 12H117 M15 6L3 12 15 18 M105 6L117 12 105 18','M2 8H117L106 2 M118 16H3L14 22','M2 8H102V2L117 12 102 22V16H2'];
  const svg=createSvg('svg'),path=createSvg('path');
  svg.setAttribute('viewBox','0 0 120 24');svg.setAttribute('aria-label',tr(labels[arrows.indexOf(r.arrow)]));
  path.setAttribute('d',paths[arrows.indexOf(r.arrow)]);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.9');
  svg.append(path);icon.append(svg);
  rich(icon.createDiv(),r.below);
}
export function scheme(el:HTMLElement,r:Reaction,edit?:(row:Row)=>void,selectRow?:(row:Row)=>void,current?:number){
  const sc=el.createDiv({cls:'cv4-scroll'});
  const area=sc.createDiv({cls:'cv4-diagram'});
  function side(items:Row[],name:string){
    if(!items.length&&edit)area.createSpan({cls:'cv4-empty',text:tr(name)});
    items.forEach((row,i)=>{
      if(i)area.createSpan({cls:'cv4-plus',text:'+'});
      const box=area.createDiv({cls:'cv4-item'});
      box.dataset.id=String(row.id);
      box.style.transform='translate('+(row.offsetX??0)+'px,'+(row.offsetY??0)+'px)';
      if(current===row.id)box.addClass('is-picked');
      const f=graph(row.source);
      box.append(renderMolecule(f));
      rich(box.createSpan(),row.name||formula(f));
      if(edit&&selectRow){
        box.tabIndex=0;box.setAttribute('role','button');box.title=tr(Platform.isMobile?'点按选择，再点「编辑」修改组分':'单击选择，双击编辑');
        box.onclick=()=>selectRow(row);box.ondblclick=()=>edit(row);
        box.onkeydown=e=>{if(e.key==='Enter')edit(row)};
      }
    })
  }
  side(r.rows.filter(x=>x.role!=='产物'),'反应物');arrow(area,r);side(r.rows.filter(x=>x.role==='产物'),'产物');
  r.notes.forEach(n=>{
    const t=area.createSpan({cls:'cv4-float'});rich(t,n.body);
    t.style.left=n.x+'%';t.style.top=n.y+'%';
  });
  return area
}
export class ReactionPanel extends Modal{
  private state:Reaction;
  private previous:string[]=[];
  private forward:string[]=[];
  private selected?:number;
  private original:string;
  private applying=false;
  private freezeOnSave=false;
  private pendingImport='';
  private cards=Platform.isMobile;
  private error!:HTMLElement;
  private preview!:HTMLElement;
  private textTarget?:HTMLInputElement;
  private tableArea!:HTMLElement;
  private dirtyPrompt?:HTMLElement;
  constructor(app:App,record:Reaction,private saveRecord:(md:string)=>Promise<void>,private creating=false){
    super(app);this.state=record;this.original=JSON.stringify(record);this.selected=record.rows[0]?.id;
  }
  onOpen(){
    this.modalEl.addClass('cv4-modal');
    this.render()
  }
  private remember(before:string){
    if(JSON.stringify(this.state)===before)return;
    this.previous.push(before);if(this.previous.length>60)this.previous.shift();this.forward=[]
  }
  private change(fn:()=>void){
    if(this.state.frozen||this.applying)return;
    const old=JSON.stringify(this.state);
    try{fn();this.remember(old);this.render()}
    catch(e){this.state=JSON.parse(old) as Reaction;this.render();this.error.setText(message(e))}
  }
  private history(redo:boolean){
    const stack=redo?this.forward:this.previous,next=stack.pop();
    if(!next)return;
    (redo?this.previous:this.forward).push(JSON.stringify(this.state));
    this.state=JSON.parse(next) as Reaction;this.render()
  }
  private row(){return this.state.rows.find(x=>x.id===this.selected)}
  private refresh(){
    this.preview.empty();
    const area=scheme(this.preview,this.state,row=>this.draw(row),row=>{
      this.selected=row.id;
      area.querySelectorAll<HTMLElement>('.cv4-item').forEach(x=>x.toggleClass('is-picked',Number(x.dataset.id)===row.id));
      this.tableArea.querySelectorAll<HTMLElement>('tr[data-id]').forEach(x=>x.toggleClass('is-picked',Number(x.dataset.id)===row.id));
    },this.selected);
  }
  private draw(row?:Row,role:Role='反应物'){
    if(this.state.frozen)return;
    const f=row?graph(row.source):undefined;
    new StructurePanel(this.app,{component:true,mode:'block',newEntry:!row,graph:f,
      smiles:row&&!row.source.includes('V2000')?row.source:undefined,
      save:async d=>{
        const list=parts(d.graph);
        if(row&&list.length!==1)throw Error(tr('编辑单个组分时请只保留一个相连分子'));
        const data=list.map(p=>checkedMol(p));
        if(this.state.rows.length+data.length>40&&!row)throw Error(tr('最多支持 40 个组分'));
        this.change(()=>{
          if(row){revise(row,data[0]);this.selected=row.id}
          else for(const src of data)this.selected=add(this.state,src,role).id
        });
      }}).open()
  }
  private runTool(op:string){
    const r=this.state,row=this.row();if(!row)throw Error(tr('请先点选一个分子'));
    const i=r.rows.indexOf(row);
    if(op==='编辑')return this.draw(row);
    if(op==='上移'||op==='下移'){
      row.offsetY=Math.min(24,Math.max(-24,(row.offsetY??0)+(op==='上移'?-8:8)));
    }else if(op==='对齐'){
      for(const x of r.rows){delete x.offsetX;delete x.offsetY}
    }else if(op==='复制'){
      const c=add(r,row.source,row.role);c.eq=row.eq;c.name=row.name;this.selected=c.id;
    }else if(op==='删除'){
      r.rows.splice(i,1);
      if(row.id===r.base){const alt=r.rows.find(x=>x.role!=='产物');if(alt)changeBase(r,alt);else r.base=0}
      this.selected=r.rows[0]?.id
    }else if(op==='左移'||op==='右移'){
      const step=op==='左移'?-1:1;let j=i+step;
      while(r.rows[j]&&(r.rows[j].role==='产物')!==(row.role==='产物'))j+=step;
      if(r.rows[j])[r.rows[i],r.rows[j]]=[r.rows[j],r.rows[i]];
    }else row.source=checkedMol(transform(graph(row.source),op==='镜像'?'mirror':'rotate'))
  }
  private text(host:HTMLElement,value:string,placeholder:string,set:(v:string)=>void){
    const f=host.createEl('input',{type:'text',value,placeholder,attr:{'aria-label':placeholder,maxlength:'1000'}});
    f.value=value;
    let old=JSON.stringify(this.state);
    f.onfocus=()=>{this.textTarget=f;old=JSON.stringify(this.state)};
    f.oninput=()=>{this.error.empty();set(f.value);this.refresh()};
    f.onblur=()=>{this.remember(old);this.updateHistoryButtons()};
    return f
  }
  private updateHistoryButtons(){
    const buttons=this.contentEl.querySelectorAll<HTMLButtonElement>('.cv4-history');
    if(buttons.length===2){buttons[0].disabled=!this.previous.length;buttons[1].disabled=!this.forward.length}
  }
  private recordTable(){
    const r=this.state;
    const panel=this.tableArea;
    const bar=panel.createDiv({cls:'cv4-line'});
    bar.createEl('strong',{text:tr('化学计量')});
    const toggle=bar.createEl('label');const check=toggle.createEl('input',{type:'checkbox'});check.checked=r.table;
    toggle.append(tr('附 Markdown 表格'));check.onchange=()=>this.change(()=>{r.table=check.checked});
    button(bar,tr('复制表格'),async()=>{
      try{if(!r.base||r.rows.some(x=>x.review))throw Error(tr('先复核计量数据'));
        await navigator.clipboard.writeText(report(r));new Notice(tr('已复制 Markdown 表格'))}
      catch(e){this.error.setText(message(e))}
    });
    if(!r.rows.length)return;
    const wrap=panel.createDiv({cls:'cv4-scroll'}),table=wrap.createEl('table',{cls:'cv4-table'});
    const head=table.createEl('thead').createEl('tr');
    const headers=[tr('基准'),tr('角色'),tr('名称 / 分子式'),'MW','eq','mmol',tr('投料/理论 mg'),'mL',tr('纯度 %'),tr('浓度 M'),tr('密度 g/mL'),tr('实收 mg'),tr('收率 %')];
    for(const label of headers)head.createEl('th',{text:label});
    if(Platform.isMobile){
      const switcher=button(bar,'',()=>{this.cards=!this.cards;sync()},'cv6-switch');
      const sync=()=>{
        switcher.setText(this.cards?tr('表格视图'):tr('卡片视图'));
        table.toggleClass('cv6-cards',this.cards);
        wrap.scrollLeft=0;
      };
      sync();
    }
    const body=table.createEl('tbody');
    const refreshNumbers:(()=>void)[]=[];
    for(const row of r.rows){
      const rowEl=body.createEl('tr'),a=calc(r,row),product=row.role==='产物',base=r.base===row.id;
      rowEl.dataset.id=String(row.id);rowEl.toggleClass('is-picked',row.id===this.selected);
      const radio=rowEl.createEl('td').createEl('input',{type:'radio',attr:{'aria-label':tr('选择基准 ')+row.id}});
      radio.checked=base;radio.disabled=product;
      radio.onchange=()=>this.change(()=>changeBase(r,row));
      select(rowEl.createEl('td'),roles,row.role,s=>this.change(()=>{
        if(base&&s==='产物')throw Error(tr('请先切换到其他基准'));
        row.role=s as Role;delete row.actual;delete row.density;delete row.concentration;
        if(!r.base&&s!=='产物')changeBase(r,row)
      }));
      const name=rowEl.createEl('td');
      this.text(name,row.name,tr('组分 ')+row.id,v=>{row.name=v});
      name.createDiv({text:'#'+row.id+' · '+a.formula,cls:'cv4-detail'});
      if(row.review)button(name,tr('确认更新'),()=>this.change(()=>{delete row.review}),'mod-cta');
      const field=(k:Field,value:number|undefined,locked=false)=>{
        const td=rowEl.createEl('td');
        if(locked&&k!=='ml'&&k!=='purity'){
          td.setText(num(value));refreshNumbers.push(()=>{
            const current=calc(r,row);
            td.setText(num(k==='mmol'||k==='mg'||k==='mw'?current[k]:row[k]));
          });return
        }
        const inp=td.createEl('input',{type:'number',attr:{step:'any','aria-label':k+' '+row.id}});
        inp.dataset.key=k;inp.placeholder='—';
        inp.value=value==null?'':num(value);
        if(locked)inp.disabled=true;
        refreshNumbers.push(()=>{
          const current=calc(r,row);
          const next=k==='mmol'||k==='mg'||k==='mw'||k==='ml'?current[k]:row[k];
          inp.value=next==null?'':num(next);
          if(k==='ml')inp.disabled=product||!current.ml;
          if(k==='mg')inp.disabled=product||!current.mw;
          if(k==='purity')inp.disabled=!!row.concentration;
          if(k==='mw')inp.toggleClass('cv4-manual',!!row.mw);
        });
        if(k==='mw'){
          inp.title=tr('默认平均摩尔质量，手动输入可覆盖。清空恢复自动计算');
          if(row.mw)inp.addClass('cv4-manual')
        }
        inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();inp.blur()}};
        inp.onchange=()=>{
          const old=JSON.stringify(r);
          try{
            if(inp.validity.badInput)throw Error(tr('请输入有效数字'));
            adjust(r,row,k,inp.value===''?undefined:Number(inp.value));
            this.error.empty();this.remember(old);this.updateHistoryButtons();
            // Keep the modal, buttons and next focused field alive across a blur.
            for(const update of refreshNumbers)update();
          }catch(e){
            this.error.setText(message(e));this.error.scrollIntoView({block:'nearest'});
            const x=calc(r,row);
            const oldValue=k==='mw'||k==='ml'||k==='mmol'||k==='mg'?x[k]:row[k];
            inp.value=oldValue==null?'':num(oldValue)
          }
        };
      };
      field('mw',a.mw);field('eq',row.eq,base);field('mmol',a.mmol,product);
      field('mg',a.mg,product);field('ml',a.ml,product||!a.ml);
      field('purity',row.purity,!!row.concentration);
      field('concentration',row.concentration,product);
      field('density',row.density,product);field('actual',row.actual,!product);
      const y=rowEl.createEl('td',{text:num(a.yieldPct)});if((a.yieldPct??0)>100)y.addClass('cv4-error')
      if(Platform.isMobile){
        rowEl.dataset.product=String(product);
        Array.from(rowEl.cells).forEach((cell,index)=>{cell.dataset.caption=headers[index]});
        rowEl.querySelector('select')?.setAttribute('aria-label',tr('角色')+' '+row.id);
        rowEl.querySelectorAll('input[type=number]').forEach(n=>n.setAttribute('inputmode','decimal'));
      }
      refreshNumbers.push(()=>{const actual=calc(r,row).yieldPct;y.setText(num(actual));y.toggleClass('cv4-error',(actual??0)>100)});
    }
    for(const update of refreshNumbers)update();
    panel.createDiv({cls:'cv4-detail',text:tr('改 mmol、mg 或 mL 等比例缩放整批，改 eq 只调整该行。浓度按有效 mol/L，溶液的 mg 指纯溶质。原液可填密度。产物 eq 填理论摩尔比，收率按实收纯度校正。')})
  }
  private render(){
    const el=this.contentEl,r=this.state,previousScroll=this.tableArea?.querySelector('.cv4-scroll')?.scrollLeft??0;
    el.empty();this.dirtyPrompt=undefined;this.textTarget=undefined;
    this.setTitle(r.frozen?tr('已冻结的实验记录'):tr('反应与化学计量'));
    this.error=el.createDiv({cls:'cv4-error',attr:{role:'alert'}});
    if(r.frozen){
      scheme(el,r);el.createDiv({text:tr('冻结于 ')+r.frozen+tr('，保留原结构、条件和投料记录。')});
      const table=el.createDiv({cls:'cv4-scroll'}).createEl('table',{cls:'cv4-table'});
      (r.snapshot??report(r)).split('\n').forEach((line,i)=>{
        if(i===1)return;
        const rowEl=table.createEl('tr');
        for(const cell of line.split('|').slice(1,-1)){
          rowEl.createEl(i===0?'th':'td',{text:cell.trim().replace(/&#(\d{1,5});/g,(_,n)=>String.fromCharCode(Number(n)))})
        }
      });
      button(el,tr('关闭'),()=>this.close());return
    }
    if(!r.rows.some(x=>x.id===this.selected))this.selected=r.rows[0]?.id;
    const top=el.createDiv({cls:'cv4-line'});
    button(top,tr('＋ 反应物'),()=>this.draw(), 'cv4-add');
    button(top,tr('＋ 试剂'),()=>this.draw(undefined,'试剂'));
    button(top,tr('＋ 催化剂'),()=>this.draw(undefined,'催化剂'));
    button(top,tr('＋ 产物'),()=>this.draw(undefined,'产物'),'cv4-product');
    select(top,labels,labels[arrows.indexOf(r.arrow)],s=>this.change(()=>{r.arrow=arrows[labels.indexOf(s)]}));
    button(top,tr('撤销'),()=>this.history(false),'cv4-history').disabled=!this.previous.length;
    button(top,tr('重做'),()=>this.history(true),'cv4-history').disabled=!this.forward.length;
    const importLine=el.createDiv({cls:'cv4-line'});
    const input=importLine.createEl('input',{type:'text',cls:'cv4-import',placeholder:tr('追加 SMILES 或反应式，如 CC(=O)O.CCO>>CCOC(C)=O')});
    input.value=this.pendingImport;
    input.oninput=()=>{this.pendingImport=input.value;this.error.empty()};
    const submit=()=>this.change(()=>{
      if(!input.value.trim())throw Error(tr('请输入 SMILES'));
      const result=fromText(input.value);
      result.rows.forEach(item=>{this.selected=add(r,item.source,item.role).id})
      this.pendingImport='';
    });
    button(importLine,tr('识别组分'),submit,'cv4-load');
    input.setAttribute('autocapitalize','off');
    input.setAttribute('autocorrect','off');
    input.spellcheck=false;
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit()};
    this.preview=el.createDiv({cls:'cv4-preview'});
    this.tableArea=el.ownerDocument.createElement('div');
    this.refresh();
    if(!r.rows.length)el.createDiv({cls:'cv4-detail',text:tr(Platform.isMobile?'先添加反应物或产物。点按组分选中，再点「编辑」修改。':'先添加反应物或产物。单击选中，双击修改分子。组分按角色自动排版并生成计量行。')});
    const line=el.createDiv({cls:'cv4-line cv4-actions'});
    for(const tool of ['编辑','复制','左移','右移','上移','下移','对齐','旋转 30°','镜像','删除']){
      button(line,tr(tool),()=>tool==='编辑'?this.runTool(tool):this.change(()=>this.runTool(tool))).disabled=!r.rows.length;
    }
    const inputs=el.createDiv({cls:'cv4-line'});
    this.text(inputs,r.above,tr('箭头上方 · 试剂'),s=>r.above=s);
    this.text(inputs,r.below,tr('箭头下方 · 条件'),s=>r.below=s);
    button(inputs,tr('＋ 文字'),()=>this.change(()=>{if(r.notes.length<50)r.notes.push({body:tr('注释'),x:16,y:10})}));
    for(const [token,label] of [['^{',tr('上标')],['_{',tr('下标')]]){
      const b=button(inputs,label,()=>{
        const t=this.textTarget;
        if(!t){this.error.setText(tr('请先在文字框内选择要标注的内容'));return}
        const sel=t.value.slice(t.selectionStart!,t.selectionEnd!)||'2';
        t.setRangeText(token+sel+'}',t.selectionStart!,t.selectionEnd!,'end');t.dispatchEvent(new Event('input'));t.focus()
      });
      b.onmousedown=e=>e.preventDefault()
    }
    for(const n of r.notes){
      const row=el.createDiv({cls:'cv4-line'});
      this.text(row,n.body,tr('自由文字'),s=>n.body=s);
      for(const axis of ['x','y'] as const){
        row.createSpan({text:axis.toUpperCase()});
        const slider=row.createEl('input',{type:'range',attr:{min:'0',max:'100'}});slider.value=String(n[axis]);
        slider.oninput=()=>{n[axis]=Number(slider.value);this.refresh()}
      }
      button(row,tr('移除'),()=>this.change(()=>r.notes.splice(r.notes.indexOf(n),1)))
    }
    el.append(this.tableArea);this.recordTable();
    const sc=this.tableArea.querySelector('.cv4-scroll');if(sc)sc.scrollLeft=previousScroll;
    const foot=el.createDiv({cls:'cv4-line cv4-foot'});
    if(r.rows.some(x=>x.review))foot.createSpan({cls:'cv4-error',text:tr('结构已更新。名称与物性已重置，请复核当量、纯度和实收量，再点「确认更新」。')});
    button(foot,tr('取消'),()=>this.close());
    const frozen=foot.createEl('label');const lock=frozen.createEl('input',{type:'checkbox'});frozen.append(tr('保存后冻结（只读）'));
    lock.checked=this.freezeOnSave;lock.onchange=()=>{this.freezeOnSave=lock.checked;this.error.empty()};
    const save=button(foot,tr('保存记录'),async()=>{
      if(this.applying)return;
      try{
        if(this.error.textContent){this.error.scrollIntoView({block:'nearest'});this.error.empty();new Notice(tr('请复核上次操作后再保存。'));return}
        if(input.value.trim())throw Error(tr('请先识别输入的组分，或清空输入框'));
        const draft:Reaction=JSON.parse(JSON.stringify(r)) as Reaction;
        if(lock.checked)freeze(draft);
        const encoded=encode(draft);
        this.applying=true;el.inert=true;await this.saveRecord(encoded);
        this.applying=false;this.original=JSON.stringify(r);super.close()
      }catch(e){this.applying=false;el.inert=false;this.error.setText(message(e));this.error.scrollIntoView({block:'nearest'})}
    },'mod-cta cv4-save');
    save.disabled=!r.rows.length;
  }
  close(){
    if(this.applying)return;
    if(this.original===JSON.stringify(this.state)&&!this.pendingImport){super.close();return}
    if(this.dirtyPrompt)return;
    const box=this.dirtyPrompt=this.contentEl.createDiv({cls:'cv4-line cv4-foot'});
    box.createSpan({text:tr('放弃未保存的反应记录？')});
    button(box,tr('放弃'),()=>super.close(),'mod-warning');
    button(box,tr('继续编辑'),()=>{box.remove();this.dirtyPrompt=undefined});box.scrollIntoView({block:'nearest'})
  }
  onClose(){this.contentEl.empty()}
}

