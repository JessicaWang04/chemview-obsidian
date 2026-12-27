// SPDX-License-Identifier: MPL-2.0
import {tr} from './i18n';
// All positions refer to the exact snapshot that was shown when editing began.
export type Format = 'smiles'|'mol'|'sdf'|'rxn'|'cdxml';
export type Mode = 'inline'|'block';
export type Token = {
  from: number; to: number; first: number; last: number;
  kind: 'inline'|'block'|'link'; value: string; lang: string; fence?: string;
};
const langSet = new Set(['chemview','cdxml','mol','smiles','rxn','sdf','chemview-reaction']);
export function detect(text: string, tag='chemview'): Format {
  if (tag==='chemview-reaction')throw Error(tr('请使用反应记录入口。'));
  if (tag !== 'chemview' && langSet.has(tag)) return tag as Format;
  if (/^\s*</.test(text)) return 'cdxml';
  if (/^\s*\$RXN\b/.test(text)) return 'rxn';
  if (/^\$\$\$\$\s*$/m.test(text)) return 'sdf';
  if (/V[23]000\b/.test(text)) return 'mol';
  return 'smiles';
}
export const alias = '结构式';
export function tokens(doc:string):Token[] {
  const out: Token[]=[];
  let offset=0, front=false, fence:Token|undefined;
  const lines=doc.split('\n');
  for (let i=0;i<lines.length;i++) {
    const line=lines[i].replace(/\r$/,'');
    const start=offset;
    offset+=lines[i].length+1;
    if (i===0 && line==='---'){front=true;continue;}
    if(front){if (/^(---|\.\.\.)\s*$/.test(line))front=false;continue;}
    const mark=/^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if(fence){
      if(mark && !mark[2].trim() && mark[1].startsWith(fence.fence!)){
        if(langSet.has(fence.lang)) {
          const body=doc.slice(doc.indexOf('\n',fence.from)+1,start).replace(/\r?\n$/,'');
          out.push({...fence,last:i,to:start+line.length,value:body});
        }
        fence=undefined;
      }
      continue;
    }
    if(mark){
      fence={kind:'block',from:start+line.indexOf(mark[1]),to:0,first:i,last:i,value:'',lang:mark[2].trim().toLowerCase(),fence:mark[1]};
      continue;
    }
    if (/^( {4}|\t)/.test(line))continue;
    // Skip other code spans, including literal examples with doubled backticks.
    if(!/chem:|\.mol\|(?:结构式|Structure)/i.test(line))continue;
    const pattern=/(\x60{1,12})(?!\x60)([^\n]*?)\1(?!\x60)|\[\[([^[\]|\r\n]+?\.mol)\|(?:结构式|Structure)\]\]/gi;
    let m:RegExpExecArray|null;
    while((m=pattern.exec(line))){
      const at=m.index;
      if((line.slice(0,at).match(/\\+$/)?.[0].length??0)%2)continue;
      const pos={from:start+at,to:start+at+m[0].length,first:i,last:i};
      if(m[3]){
        if(line[at-1]!=='!')out.push({...pos,kind:'link',value:m[3],lang:'mol'});
      }else if(m[1].length===1&&/^chem:\S+$/i.test(m[2])){
        out.push({...pos,kind:'inline',value:m[2].slice(5),lang:'smiles'});
      }
    }
  }
  return out;
}
export function focused(doc:string,where:number){
  return tokens(doc).find(t=>t.from<=where&&t.to>=where);
}
export function matching(doc:string,kind:Token['kind'],value:string,section:{lineStart:number,lineEnd:number}|null,ordinal:number|undefined):Token{
  const normalized=value.replace(/\r\n/g,'\n').trim();
  const matches=tokens(doc).filter(t=>t.kind===kind &&
    t.value.replace(/\r\n/g,'\n').trim()===normalized &&
    (!section||(section.lineStart<=t.first&&t.first<=section.lineEnd)));
  if(matches.length===1 && (!ordinal || ordinal===0))return matches[0];
  if(section && ordinal!==undefined && matches[ordinal])return matches[ordinal];
  throw Error(tr('没有定位到唯一的结构，请把光标移到对应源码内再编辑。'));
}
export function inlineSmiles(s:string){
  if(!s||/[\s\x60]/.test(s))throw Error(tr('行内结构需要一行有效的 SMILES。'));
  return '\x60chem:'+s+'\x60';
}
export function block(value:string,lang='chemview',fence='\x60\x60\x60'){
  if(!langSet.has(lang))throw Error(tr('不支持该结构块。'));
  if(value.split(/\r?\n/).some(l=>l.trimStart().startsWith(fence)))throw Error(tr('结构数据包含代码块结束符。'));
  return fence+lang+'\n'+value.replace(/\r?\n$/,'')+'\n'+fence;
}
export function atLine(doc:string,from:number,to:number,data:string){
  const left=from&&doc[from-1]!=='\n'?'\n':'';
  const right=doc[to]==='\n'?'':'\n';
  return left+data+right;
}
export function guarded(current:string,original:string,from:number,to:number,insert:string){
  if(original!==current||from<0||to<from||to>current.length)throw Error(tr('原文在编辑期间已变化。未覆盖，请保留草稿并重新打开。'));
  return current.slice(0,from)+insert+current.slice(to);
}

