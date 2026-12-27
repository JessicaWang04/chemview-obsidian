// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import {strict as a} from 'node:assert';
import {language,tr,english,graphCounts} from '../src/i18n';
import {encode,fromText,readReaction,report,freeze} from '../src/lab/model';
import {tokens} from '../src/notation';
import {parseSmiles} from '../src/chem';
import {readFileSync} from 'node:fs';
test('locale switches at presentation boundaries, not structure data',()=>{
  language('zh-CN');const r=fromText('CCO>>CC=O');
  r.rows[0].name='样品 A';
  const serialized=JSON.stringify(r);
  language('en-US');a.ok(english());a.equal(tr('生成'),'Draw');
  a.equal(graphCounts(1,0,' · '),'1 atom · 0 bonds');
  a.equal(graphCounts(2,1,' · '),'2 atoms · 1 bond');
  a.match(report(r),/Reactant · reference/);
  a.match(report(r),/样品 A/);
  a.equal(JSON.stringify(r),serialized);
  a.equal(tokens('[[one.mol|Structure]] [[two.mol|结构式]]').length,2);
  a.throws(()=>parseSmiles('C1CC'),/Unclosed ring/);
  const old=readFileSync('examples/冻结记录示例.md','utf8');
  const t=tokens(old).find(e=>e.lang==='chemview-reaction')!;
  const oldRecord=readReaction(t.value);
  a.ok(encode(oldRecord).includes(oldRecord.snapshot!));
  freeze(r);const frozen=encode(r);
  language('zh-TW');a.equal(english(),false);a.equal(tr('生成'),'生成');
  a.equal(encode(r),frozen);
});
test('the install bundle has a license, version and third-party notices',()=>{
  const read=(p:string)=>readFileSync(p,'utf8');
  a.equal(JSON.parse(read('package.json')).license,'MPL-2.0');
  a.match(read('LICENSE'),/Mozilla Public License Version 2\.0/);
  a.match(read('THIRD_PARTY_NOTICES.md'),/Rational Discovery/);
});

