// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import {strict as a} from 'node:assert';
import {tokens,block,inlineSmiles,matching,guarded,detect,atLine,focused} from '../src/notation';
test('duplicate inline structures, unicode, nitrile, links',()=>{
 const x=inlineSmiles('CC#N'), doc='中文🧪 '+x+' 和 '+x+'。 [[图/1.mol|结构式]]';
 const t=matching(doc,'inline','CC#N',{lineStart:0,lineEnd:0},1);
 a.equal(guarded(doc,doc,t.from,t.to,inlineSmiles('F')),doc.replace('和 '+x,'和 '+inlineSmiles('F')));
 a.equal(focused(doc,t.from+2)?.value,'CC#N');
 a.equal(tokens(doc)[2].value,'图/1.mol');
 a.throws(()=>matching(doc,'inline','CC#N',null,undefined));
});
test('ignore frontmatter, fenced examples, escaped markup and longer backticks',()=>{
 const x=inlineSmiles('CCO');
 a.equal(tokens('---\nx: '+x+'\n---\n~~~js\n'+x+'\n~~~\n\\'+x+'\n\x60\x60 '+x+' \x60\x60').length,0);
});
test('preserve blank MOL title and existing CRLF outside replacement',()=>{
 const v='\n  Program\n\n title V2000\nM  END';
 const md='A\r\n'+block(v,'mol').replace(/\n/g,'\r\n')+'\r\nB';
 const [t]=tokens(md);a.equal(t.value.replace(/\r/g,''),v);
 a.equal(guarded(md,md,t.from,t.to,'x'),'A\r\nx\r\nB');
 a.throws(()=>guarded(md+'!',md,t.from,t.to,'x'));
 a.throws(()=>block('a\n~~~\nb','mol','~~~'));
 a.equal(detect('CC#N'),'smiles');a.equal(detect(v),'mol');
 a.equal(atLine('ab',1,1,'BLOCK'),'\nBLOCK\n');
});

