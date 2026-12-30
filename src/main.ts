// SPDX-License-Identifier: MPL-2.0
import {tr,english,language} from './i18n';
import {getLanguage,Editor, MarkdownFileInfo, MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownView, Notice, Plugin, TFile} from 'obsidian';
import {alias,atLine,block,detect,focused,Format,guarded,inlineSmiles,matching,Mode,Token,tokens} from './notation';
import {livePreview} from './live';
import {typingExtension} from './text/typing';
import {ChemistryTools,Page} from './text/tools';
import {formatChemistry,label} from './text/formula';
import {asText,clearCache,failed,graphFrom,hideZoom,preview} from './preview';
import {Draft,EditSpec,OriginalPanel,StructurePanel} from './panels';
import {checkedMol as validateMol} from './chem/checked';
import {SpatialPanel} from './three/panel';
import type {ChemFragment} from './models/ChemDocument';
import {ReactionPanel,scheme} from './lab/reaction';
import {readReaction,endWithTable,fromText} from './lab/model';

type Target={path:string;source:string;from:number;to:number;editor?:Editor;token?:Token};
type Mount={file:TFile; refresh:()=>void};
const supported=['mol','cdxml','sdf','rxn'];
const writeable=(format:Format)=>format!=='sdf'&&format!=='rxn';
function explain(e:unknown){new Notice('ChemView · '+asText(e),6000)}
function safeMol(text:string){
  // MOL export here targets 2D small molecules. Never flatten S-groups,
  // custom extension lines, extra records or V3000 into an existing file.
  if(/V3000|\$\$\$\$|^M {2}(?!CHG|ISO|RAD|END)|^[AVGS] {2}|^M {2}END[ \t]*\r?\n\s*\S/m.test(text))
    throw Error(tr('此文件包含扩展数据，保留只读预览。'));
}

export default class ChemView extends Plugin {
  private mounted=new Set<Mount>();
  private show3D=(fragment:ChemFragment)=>{
    try{new SpatialPanel(this.app,fragment).open()}catch(e){explain(e)}
  };
  async onload(){
    const stored:unknown=await this.loadData?.();
    const preferences:Record<string,unknown>=stored && typeof stored==='object' && !Array.isArray(stored)
      ? stored as Record<string,unknown> : {};
    const auto=typeof getLanguage==='function'?getLanguage():activeDocument.documentElement.lang||'zh';
    language(preferences.language==='en'||preferences.language==='zh'?preferences.language:auto);
    this.addCommand({id:'language',name:'Language · English / 中文',callback:async()=>{
      const next=english()?'zh':'en';
      preferences.language=next;
      await this.saveData(preferences);
      new Notice(next==='zh'?'重新加载插件后使用中文。':'Reload ChemView to use English.');
    }});
    const live=()=>preferences.liveChemistry===true;
    const toggle=async()=>{
      const next=!live();
      await this.saveData({...preferences,liveChemistry:next});
      preferences.liveChemistry=next;
      new Notice(next?label('ChemView · Live formatting on','ChemView · 已开启实时排版'):label('ChemView · Live formatting off','ChemView · 已关闭实时排版'));
    };
    this.registerEditorExtension(typingExtension(live));
    this.addCommand({id:'toggle-live-formatting',name:label('Toggle live chemistry formatting','开启或关闭实时化学排版'),callback:()=>{void toggle().catch(explain)}});
    const tools=(editor:Editor,info:MarkdownFileInfo,page?:Page|'format')=>{
      try{
        if(info.file?.extension!=='md')throw Error(tr('请在 Markdown 笔记中编辑'));
        const source=editor.getValue(),path=info.file.path;
        const start=editor.getCursor('from'),end=editor.getCursor('to');
        const from=editor.posToOffset(start),to=editor.posToOffset(end);
        const selected=source.slice(from,to),line=editor.getLine(start.line);
        const lineStart=from-start.ch;
        const put=async(value:string,at:'selection'|'line'|'after')=>{
          const a=at==='line'?lineStart:at==='after'?to:from;
          const b=at==='line'?lineStart+line.length:to;
          if(tokens(source).some(token=>a<token.to&&b>token.from)){
            throw Error(label('Move the cursor outside the structure or reaction record.','请将光标移到结构或反应记录之外。'));
          }
          return this.replace({editor,path,source,from:a,to:b},value);
        };
        if(page==='format'){
          const raw=selected||line;
          const pretty=formatChemistry(raw);
          void put(raw.replace(raw.trim(),pretty),selected?'selection':'line').catch(explain);
          return;
        }
        const initial=page??(/->|=|→|↔|⇌|←|⇒/.test(selected||line)?'balance':selected?'mass':'symbols');
        new ChemistryTools(this.app,{selected,line,live,toggle,commit:put},initial).open();
      }catch(e){explain(e)}
    };
    for(const [id,name,tab] of [
      ['chemistry-tools',label('Chemistry tools','化学工具'),undefined],
      ['insert-symbol',label('Insert a chemistry symbol','插入化学符号'),'symbols'],
      ['molar-mass',label('Calculate molar mass','计算摩尔质量'),'mass'],
      ['balance-equation',label('Balance equation','配平化学方程式'),'balance'],
      ['format-chemistry',label('Format formula or equation','排版化学式或方程式'),'format']
    ] as const)this.addCommand({id,name,editorCallback:(editor,info)=>tools(editor,info,tab)});
    this.addRibbonIcon('sigma',label('Chemistry tools','化学工具'),()=>{
      const view=this.app.workspace.getActiveViewOfType(MarkdownView);
      if(view?.getMode()==='source')tools(view.editor,view);
      else new Notice(tr('请先进入笔记编辑模式'))
    });
    const reaction=(editor:Editor,info:MarkdownFileInfo)=>{
      try{
        if(info.file?.extension!=='md')throw Error(tr('请在 Markdown 笔记中编辑'));
        const source=editor.getValue(),from=editor.posToOffset(editor.getCursor('from')),to=editor.posToOffset(editor.getCursor('to'));
        const token=focused(source,from);
        if(token?.lang==='chemview-reaction'){
          this.openTarget({source,path:info.file.path,editor,token,from:token.from,to:token.to},'block');return;
        }
        if(token&&from<token.to&&to<=token.to){
          if(token.kind==='link'||!['smiles','mol','rxn'].includes(detect(token.value,token.lang)))throw Error(tr('请在结构块之外新建反应'));
          const end=source.indexOf('\n',token.to),at=end<0?source.length:end;
          const target={source,path:info.file.path,editor,from:at,to:at};
          new ReactionPanel(this.app,fromText(token.value),body=>this.replace(target,'\n\n'+body),true).open();
          return;
        }
        const target={source,path:info.file.path,editor,from,to};
        const record=fromText(source.slice(from,to));
        new ReactionPanel(this.app,record,body=>this.replace(target,atLine(source,from,to,body)),true).open();
      }catch(e){explain(e)}
    };
    this.addCommand({id:'reaction',name:tr('插入或编辑反应与化学计量表'),editorCallback:reaction});
    this.addRibbonIcon('flask-conical',tr('反应与化学计量'),()=>{
      const view=this.app.workspace.getActiveViewOfType(MarkdownView);
      if(view?.getMode()==='source')reaction(view.editor,view);
      else new Notice(tr('请先进入笔记编辑模式'))
    });
    this.registerMarkdownCodeBlockProcessor('chemview-reaction',(source,el,ctx)=>{
      try{
        const record=readReaction(source);
        const wrap=el.createDiv({cls:'cv4-preview'});
        scheme(wrap,record);
        const edit=()=>{void this.openInNote(ctx,el,'block',source,undefined,'chemview-reaction').catch(explain)};
        wrap.ondblclick=edit;
        const b=wrap.createEl('button',{cls:'cv4-edit',text:record.frozen?tr('已冻结 · 只读'):tr('编辑反应与计量')});
        b.onclick=edit;
        b.ondblclick=e=>e.stopPropagation()
      }catch(e){failed(el,source,e,false)}
    });
    this.addRibbonIcon('hexagon',tr('插入或编辑化学结构'),()=>{
      const view=this.app.workspace.getActiveViewOfType(MarkdownView);
      if(!view||view.getMode()!=='source'){new Notice(tr('请先进入笔记的编辑模式。'));return;}
      this.command(view.editor,view,'inline');
    });
    for(const mode of ['inline','block'] as const){
      this.addCommand({
        id:mode==='inline'?'insert-structure':'insert-block',
        name:mode==='inline'?tr('插入或编辑行内化学结构'):tr('插入或编辑独立结构图'),
        editorCallback:(editor,ctx)=>this.command(editor,ctx,mode)
      });
    }
    this.registerEvent(this.app.workspace.on('editor-menu',(menu,editor,ctx)=>{
      menu.addItem(item=>item.setTitle(label('Chemistry tools','化学工具')).setIcon('sigma').onClick(()=>tools(editor,ctx)));
      if(editor.somethingSelected()){
        menu.addItem(item=>item.setTitle(label('Calculate molar mass','计算摩尔质量')).setIcon('calculator').onClick(()=>tools(editor,ctx,'mass')));
        menu.addItem(item=>item.setTitle(label('Balance equation','配平化学方程式')).setIcon('equal').onClick(()=>tools(editor,ctx,'balance')));
      }
      menu.addItem(item=>item.setTitle(tr('插入或编辑化学结构')).setIcon('hexagon').onClick(()=>this.command(editor,ctx,'inline')));
      menu.addItem(item=>item.setTitle(tr('反应与化学计量')).setIcon('flask-conical').onClick(()=>reaction(editor,ctx)));
    }));
    this.registerEditorExtension(livePreview(this));
    // chemview is the canonical fence. Third-party and legacy aliases are best effort.
    for(const lang of ['chemview','cdxml','mol','smiles','sdf','rxn']){
      try{
        this.registerMarkdownCodeBlockProcessor(lang,(source,el,ctx)=>{
          const format=detect(source,lang);
          const wrap=el.createDiv();
          preview(wrap,source,format,false,writeable(format)?()=>{
            void this.openInNote(ctx,el,'block',source,undefined,lang).catch(explain);
          }:undefined,this.show3D);
        });
      }catch(e){if(lang==='chemview')throw e}
    }
    // Host still owns the wiki links, outgoing references and renames.
    for(const ext of supported){
      try{this.registerExtensions([ext],'markdown')}catch{/* respect other handlers */}
    }
    this.registerMarkdownPostProcessor((el,ctx)=>this.reading(el,ctx));
    const refresh=(file:unknown)=>{for(const item of this.mounted)if(item.file===file)item.refresh()};
    this.registerEvent(this.app.vault.on('modify',refresh));
    this.registerEvent(this.app.vault.on('rename',refresh));
    this.registerEvent(this.app.vault.on('delete',refresh));
  }
  onunload(){this.mounted.clear();hideZoom();clearCache()}

  private reading(el:HTMLElement,ctx:MarkdownPostProcessorContext){
    const seen=new Map<string,number>();
    for(const code of el.querySelectorAll('code')){
      if(code.closest('pre,.cv-inline,.cv-block,.cm-editor'))continue;
      const raw=code.textContent??'';
      if(!/^chem:\S+$/i.test(raw))continue;
      const value=raw.slice(5),ord=seen.get(value)??0;
      seen.set(value,ord+1);
      const span=el.ownerDocument.createElement('span');
      code.replaceWith(span);
      preview(span,value,'smiles',true,()=>{
        void this.openInNote(ctx,el,'inline',value,ord).catch(explain);
      });
    }
    for(const link of el.querySelectorAll<HTMLElement>('a.internal-link,.internal-embed')){
      if(link.closest('.cv-inline,.cv-block')||link.dataset.cvMounted)continue;
      const inline=link.matches('a');
      if(inline&&![alias,'Structure'].includes(link.textContent?.trim()??''))continue;
      const path=link.getAttribute(inline?'data-href':'src')??'';
      if(!/\.(mol|cdxml|sdf|rxn)$/i.test(path))continue;
      if(inline){
        const mount=el.ownerDocument.createElement('span');
        link.replaceWith(mount);
        const child=new MarkdownRenderChild(mount);
        ctx.addChild(child);
        child.register(this.mountFile(mount,path,ctx.sourcePath,true));
      }else{
        const child=new MarkdownRenderChild(link);
        ctx.addChild(child);
        child.register(this.attachEmbed(link,path,ctx.sourcePath));
      }
    }
  }

  // The host can populate a generic file link after the note postprocessor.
  // Keep it intact and watch only this embed's direct children.
  attachEmbed(link:HTMLElement,path:string,source:string){
    const mount=link.ownerDocument.createElement('span');
    const attach=()=>{
      if(link.getAttribute('src')===path && mount.parentElement!==link)link.append(mount);
    };
    link.dataset.cvMounted='true';link.classList.add('cv-embed');
    const observer=new MutationObserver(attach);
    observer.observe(link,{childList:true});attach();
    const dispose=this.mountFile(mount,path,source,false);
    return ()=>{
      observer.disconnect();dispose();mount.remove();link.classList.remove('cv-embed');
      delete link.dataset.cvMounted;
    };
  }

  mountFile(el:HTMLElement,path:string,source:string,inline:boolean){
    const file=this.app.metadataCache.getFirstLinkpathDest(path,source);
    if(!(file instanceof TFile)){
      failed(el,path,tr('未找到结构附件。'),inline);
      return ()=>{};
    }
    let generation=0;
    const draw=async()=>{
      const ticket=++generation;
      try{
        if(this.app.vault.getAbstractFileByPath(file.path)!==file)throw Error(tr('附件已移动或删除。'));
        if(file.stat.size>5*1024*1024)throw Error(tr('附件超过 5 MiB，请单独打开。'));
        const value=await this.app.vault.read(file);
        if(ticket!==generation)return;
        const format=file.extension.toLowerCase() as Format;
        if(!supported.includes(format))throw Error(tr('文件类型已改变。'));
        preview(el,value,format,inline,writeable(format)?()=>this.fileEditor(file,value,format):undefined,this.show3D);
      }catch(e){if(ticket===generation)failed(el,path,e,inline)}
    };
    const ref={file,refresh:()=>void draw()};
    this.mounted.add(ref);ref.refresh();
    return ()=>{generation++;this.mounted.delete(ref)};
  }

  private fileEditor(file:TFile,base:string,format:Format){
    const path=file.path;
    const submit=async(next:string)=>{
      if(file.path!==path||this.app.vault.getAbstractFileByPath(path)!==file)
        throw Error(tr('原件已移动或删除，未保存。'));
      await this.app.vault.process(file,current=>{
        if(file.path!==path||this.app.vault.getAbstractFileByPath(path)!==file)throw Error(tr('原件已改变。'));
        return guarded(current,base,0,base.length,next);
      });
      // Also invalidate local views on adapters where modify events are delayed.
      for(const m of this.mounted)if(m.file===file)m.refresh();
    };
    try{
      if(format==='cdxml'){
        new OriginalPanel(this.app,base,path,submit).open();
      }else if(format==='mol'){
        safeMol(base);
        const graph=graphFrom(base,format);
        if(graph.atoms.some(a=>a.z))throw Error(tr('三维结构仅供预览。'));
        const preserveSource=!base.split(/\r?\n/)[1]?.includes('ChemView')||graph.atoms.some(a=>a.mapNumber||a.radical);
        new StructurePanel(this.app,{linked:path,graph,preserveSource,mode:'block',save:async draft=>{
          const next=validateMol(draft.graph).replace(/\n/g,base.includes('\r\n')?'\r\n':'\n');
          await submit(next);
        }}).open();
      }
    }catch(e){explain(e)}
  }

  private sourceEditor(path:string,preferred?:Editor):Editor|undefined{
    const views=this.app.workspace.getLeavesOfType('markdown').map(l=>l.view)
      .filter((v):v is MarkdownView=>v instanceof MarkdownView&&v.file?.path===path&&v.getMode()==='source');
    if(preferred)return views.find(v=>v.editor===preferred)?.editor;
    return views[0]?.editor;
  }
  private async openInNote(ctx:MarkdownPostProcessorContext,el:HTMLElement,kind:'inline'|'block',value:string,ordinal?:number,lang?:string){
    const path=ctx.sourcePath, file=this.app.vault.getAbstractFileByPath(path);
    if(!(file instanceof TFile)||file.extension!=='md')throw Error(tr('请在原笔记中编辑。'));
    const editor=this.sourceEditor(path);
    const source=editor?.getValue()??await this.app.vault.read(file);
    const section=ctx.getSectionInfo(el);
    const token=matching(source,kind,value,section,ordinal);
    if(lang&&token.lang!==lang)throw Error(tr('代码块类型已改变，请重新打开。'));
    this.openTarget({path,editor,source,from:token.from,to:token.to,token},kind);
  }
  editInline(info:MarkdownFileInfo,t:Token){
    const editor=info.editor,path=info.file?.path;
    if(!editor||!path)return;
    const source=editor.getValue();
    if(source.slice(t.from,t.to).slice(6,-1)!==t.value){new Notice(tr('结构已改变，请重新打开。'));return}
    this.openTarget({path,source,from:t.from,to:t.to,editor,token:t},'inline');
  }
  private command(editor:Editor,ctx:MarkdownFileInfo,mode:Mode){
    if(!ctx.file||ctx.file.extension!=='md'){new Notice(tr('请先打开 Markdown 笔记。'));return;}
    const source=editor.getValue(),path=ctx.file.path;
    const from=editor.posToOffset(editor.getCursor('from')),to=editor.posToOffset(editor.getCursor('to'));
    const token=focused(source,from);
    if(token?.kind==='block'&&from!==to&&(from!==token.from||to!==token.to)){
      new Notice(tr('请取消局部选区，再编辑整个结构块。'));return;
    }
    if(token && to<=token.to && (from<token.to||from!==to)){
      if(token.kind==='link'){
        const f=this.app.metadataCache.getFirstLinkpathDest(token.value,path);
        if(!f){new Notice(tr('找不到原始附件。'));return}
        void this.app.vault.read(f).then(text=>this.fileEditor(f,text,'mol')).catch(explain);return;
      }
      this.openTarget({path,source,from:token.from,to:token.to,token,editor},token.kind);return;
    }
    this.openTarget({path,source,from,to,editor},mode);
  }
  private openTarget(target:Target,mode:Mode){
    try{
      const {token:t,source,from,to}=target,raw=t?.value??source.slice(from,to);
      if(t?.lang==='chemview-reaction'){
        const record=readReaction(raw);
        const end=endWithTable(source,to);
        if(record.table&&end===to)throw Error(tr('未找到配套的计量表，未覆盖原文。请检查表格和标记。'));
        new ReactionPanel(this.app,record,body=>this.replace({...target,to:end},body)).open();
        return
      }
      const format=detect(raw,t?.lang);
      if(!writeable(format))throw Error(tr('多记录和反应块仅供预览。'));
      if(format==='cdxml'&&t){
        new OriginalPanel(this.app,raw,'',async next=>{
          const s=source.slice(from,to);
          const a=s.indexOf('\n')+1;
          if(s.slice(a,a+raw.length)!==raw)throw Error(tr('原始代码块定位失败。'));
          await this.replace(target,s.slice(0,a)+next+s.slice(a+raw.length));
        }).open();return;
      }
      if(format==='cdxml')throw Error(tr('请将 CDXML 原稿放在 cdxml 代码块中。'));
      if(format==='mol')safeMol(raw);
      const spec:EditSpec={mode,newEntry:!t,save:draft=>this.saveDraft(target,draft)};
      if(raw.trim()){
        if(format==='smiles')spec.smiles=raw.trim();
        try{
          spec.graph=graphFrom(raw,format);
          if(format==='mol')spec.preserveSource=!raw.split(/\r?\n/)[1]?.includes('ChemView')||spec.graph.atoms.some(a=>a.mapNumber||a.radical);
          if(spec.graph.atoms.some(a=>a.z))throw Error(tr('三维结构仅供预览。'));
        }catch(e){if(format!=='smiles')throw e;spec.initialError=asText(e)}
      }
      new StructurePanel(this.app,spec).open();
    }catch(e){explain(e)}
  }

  private async saveDraft(t:Target,d:Draft){
    const caption=!t.token&&d.caption?d.caption:'';
    const data=d.keepLayout?validateMol(d.graph):d.smiles;
    if(!d.keepLayout)graphFrom(data,'smiles');
    let insert:string;
    if(d.mode==='block'){
      const lang=d.keepLayout?(t.token?.lang==='mol'?'mol':'chemview'):(t.token?.lang==='smiles'?'smiles':'chemview');
      const text=block(data,lang,t.token?.fence)+(caption?'\n\n'+caption:'');
      insert=t.token?.kind==='block'?text:atLine(t.source,t.from,t.to,text);
    }else if(d.keepLayout){
      // Never delete files on undo or failure: the newly created drawing can be recovered.
      await this.ensureFresh(t);
      const path=await this.app.fileManager.getAvailablePathForAttachment('ChemView-'+Date.now()+'.mol',t.path);
      if(/[[\]|#^\r\n]/.test(path))throw Error(tr('附件路径含不支持的链接字符，请调整附件目录。'));
      const file=await this.app.vault.create(path,data);
      insert='[['+file.path+'|'+tr(alias)+']]'+(caption?' '+caption:'');
      try{await this.replace(t,insert)}catch(e){throw Error(asText(e)+tr(' 新稿在 ')+file.path)}
      return;
    }else insert=inlineSmiles(data)+(caption?' '+caption:'');
    await this.replace(t,insert);
  }
  private async ensureFresh(t:Target){
    if(t.editor&&!this.sourceEditor(t.path,t.editor))throw Error(tr('原笔记已切换，请重新打开。'));
    const file=this.app.vault.getAbstractFileByPath(t.path);
    if(!(file instanceof TFile))throw Error(tr('原笔记已移动。'));
    const current=this.sourceEditor(t.path,t.editor)?.getValue()??await this.app.vault.read(file);
    guarded(current,t.source,t.from,t.to,'');
    return file;
  }
  private async replace(t:Target,insert:string){
    const file=await this.ensureFresh(t);
    const editor=this.sourceEditor(t.path,t.editor);
    if(editor){
      guarded(editor.getValue(),t.source,t.from,t.to,insert);
      const pos=editor.offsetToPos(t.from);
      editor.replaceRange(insert,pos,editor.offsetToPos(t.to));
      editor.setCursor(editor.offsetToPos(t.from+insert.length));
      editor.focus();
    }else{
      if(t.editor)throw Error(tr('原编辑器已关闭。'));
      await this.app.vault.process(file,current=>{
        if(file.path!==t.path||this.app.vault.getAbstractFileByPath(t.path)!==file)throw Error(tr('笔记已移动，未覆盖。'));
        const replacement=t.token?.lang==='cdxml'?insert:insert.replace(/\r?\n/g,current.includes('\r\n')?'\r\n':'\n');
        return guarded(current,t.source,t.from,t.to,replacement);
      });
    }
  }
}
