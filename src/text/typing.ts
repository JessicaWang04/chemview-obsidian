// SPDX-License-Identifier: MPL-2.0
import {EditorState, Transaction} from '@codemirror/state';
import {EditorView,ViewPlugin} from '@codemirror/view';
import {syntaxTree,syntaxTreeAvailable} from '@codemirror/language';
import {arrows,parseFormula,symbols} from './formula';

export type Change={from:number;insert:string};

/** Match only the token at the caret. Never normalize the rest of the paragraph. */
export function typedSuffix(before:string,after=''):Change|null {
  if(before.length>4096||!before||/^[ \t]{4}|^\t/.test(before))return null;
  if(/(?:https?:\/\/|obsidian:\/\/|www\.|[#@/\\])\S*$/i.test(before.trimEnd()))return null;
  if(/^(?:\s*>[ \t]?)*\s*(?:\x60{3,}|~{3,}|%%|<!--)/.test(before))return null;
  // Cover unfinished inline markup even when the Markdown parser hasn't closed it yet.
  if(before.lastIndexOf('[')>before.lastIndexOf(']')||(before.match(/\x60+/g)?.length??0)%2 || (before.match(/\$+/g)?.length??0)%2 ||
    before.lastIndexOf('[[')>before.lastIndexOf(']]')||/\]\([^)]*$|<!--[^>]*$|(?:^|\s)<[a-zA-Z][^>]*$/.test(before))return null;
  const symbol=/(?:^|[\s(])(;([a-z]+))([; \t])$/.exec(before);
  if(symbol&&Object.prototype.hasOwnProperty.call(symbols,symbol[2])){
    return {from:before.length-symbol[1].length-1,insert:symbols[symbol[2]]+(symbol[3]===';'?'':symbol[3])};
  }
  const arrow=/(<=>|<->|←>|->|<-|=>)$/.exec(before);
  if(arrow&&!before.endsWith('-->'))return {from:before.length-arrow[0].length,insert:arrows[arrow[0]]??'↔'};
  if(!/[0-9+\-−}\])A-Za-z]$/.test(before)||/^[A-Za-z0-9_]/.test(after))return null;
  const hit=/(?:^|[\s，。；、：（=→⇌↔←⇒+>])(\d*)([A-Z([][A-Za-z0-9₀-₉()[\]·⋅]*(?:\^(?:\d*[+\-−]|\{\d*[+\-−]\}))?)$/.exec(before);
  if(!hit||!/[0-9^]/.test(hit[2]))return null;
  const token=hit[2];
  // A closed [link] or [[wiki link]] may also look like a nested chemical group.
  if(token.startsWith('[')||token.includes('[['))return null;
  try{
    const pretty=parseFormula(token).pretty;
    if(pretty!==token)return {from:before.length-token.length,insert:pretty};
  }catch{ /* Incomplete groups and unknown words stay literal. */ }
  return null;
}

function protectedAt(state:EditorState,at:number){
  if(!syntaxTreeAvailable(state,at))return true;
  let node=syntaxTree(state).resolveInner(at,-1);
  for(;;){
    if(/code|math|link|url|frontmatter|metadata|yaml|comment|hashtag|tag-|html|inline-title|embed/i.test(node.name))return true;
    if(!node.parent)return false;
    node=node.parent;
  }
}

// Some keyboards compose *the entire Latin word*. Only format after composition
// has ended, and only if the committed text is still next to the original caret.
export function committedSuffix(before:string,after:string,committed:string){
  if(!committed||committed.length>256||/[\r\n]/.test(committed))return null;
  const gap=before.endsWith(' ')?' ':'';
  const text=gap?before.slice(0,-1):before;
  if(!text.endsWith(committed)&&!before.endsWith(committed))return null;
  const symbol=typedSuffix(before,after);
  if(symbol||!gap)return symbol;
  const formula=typedSuffix(text,gap);
  return formula?{from:formula.from,insert:formula.insert+gap}:null;
}

export function typingExtension(enabled:()=>boolean){
  const completed=ViewPlugin.fromClass(class{
    private timer?:number;
    private win:Window|null;
    private cancel=()=>{
      if(this.timer!==undefined)this.win?.clearTimeout(this.timer);
      this.timer=undefined;
    };
    private finish=(event:CompositionEvent)=>{
      this.cancel();
      if(!enabled()||!event.data)return;
      const {view}=this;
      const original=view.state.selection.main.head;
      const lineNo=view.state.doc.lineAt(original).number;
      this.timer=this.win?.setTimeout(()=>{
        this.timer=undefined;
        if(!enabled()||!view.hasFocus||view.composing)return;
        const state=view.state,{head,empty}=state.selection.main;
        if(!empty||state.selection.ranges.length!==1||head<original||head>original+1||protectedAt(state,head))return;
        const line=state.doc.lineAt(head),pos=head-line.from;
        if(line.number!==lineNo)return;
        const patch=committedSuffix(line.text.slice(0,pos),line.text.slice(pos),event.data);
        if(!patch)return;
        const from=line.from+patch.from;
        view.dispatch({changes:{from,to:head,insert:patch.insert},selection:{anchor:from+patch.insert.length},userEvent:'input.complete'});
      },90);
    };
    constructor(private view:EditorView){
      this.win=view.dom.ownerDocument.defaultView;
      view.contentDOM.addEventListener('compositionstart',this.cancel);
      view.contentDOM.addEventListener('compositionend',this.finish);
    }
    destroy(){
      this.cancel();
      this.view.contentDOM.removeEventListener('compositionstart',this.cancel);
      this.view.contentDOM.removeEventListener('compositionend',this.finish);
    }
  });
  const immediate=EditorState.transactionFilter.of(tx=>{
    if(!enabled()||!tx.docChanged||tx.annotation(Transaction.userEvent)!=='input.type'||
      tx.startState.selection.ranges.length!==1||!tx.startState.selection.main.empty||
      tx.newSelection.ranges.length!==1||!tx.newSelection.main.empty)return tx;
    const at=tx.startState.selection.main.head,head=tx.newSelection.main.head;
    let edits=0,ok=false;
    tx.changes.iterChanges((a,b,_c,d,value)=>{
      edits++;
      ok=a===at&&a===b&&d===head&&value.lines===1&&value.length<=24;
    });
    if(edits!==1||!ok||protectedAt(tx.startState,at))return tx;
    const line=tx.newDoc.lineAt(head);
    const pos=head-line.from;
    const patch=typedSuffix(line.text.slice(0,pos),line.text.slice(pos));
    if(!patch)return tx;
    const from=line.from+patch.from;
    return [tx,{sequential:true,changes:{from,to:head,insert:patch.insert},
      selection:{anchor:from+patch.insert.length}}];
  });
  return [immediate,completed];
}
