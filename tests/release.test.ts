// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {tokens,detect} from '../src/notation';
import {readReaction,endWithTable,encode,fromText} from '../src/lab/model';
test('0.4 example records remain readable; changed or nested tables cannot absorb prose',()=>{
 for(const name of ['反应与化学计量','冻结记录示例']){
   const raw=readFileSync('examples/'+name+'.md','utf8');
   const t=tokens(raw).find(x=>x.lang==='chemview-reaction')!;
   const r=readReaction(t.value);
   assert.equal(r.rows.length,4);assert.ok(endWithTable(raw,t.to)>t.to);
   assert.throws(()=>detect(t.value,t.lang));
   assert.throws(()=>endWithTable(raw.replace('<!-- /chemview-table -->','<!-- /chemview-table -->manual'),t.to));
   assert.throws(()=>endWithTable(raw.replace('<!-- /chemview-table -->','<!-- accidental -->\n<!-- /chemview-table -->'),t.to));
 }
});
test('an orphaned frozen snapshot cannot silently become editable',()=>{
 const x=fromText('CCO>>CC=O');
 x.snapshot='draft';assert.throws(()=>encode(x));
});

