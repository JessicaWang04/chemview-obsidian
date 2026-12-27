// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import {strict as a} from 'node:assert';
import {elements} from '../src/lab/elements';
import {elementSymbol} from '../src/models/ElementData';
import {graft,groups,transform} from '../src/lab/operations';
import {adjust,add,arrows,calc,changeBase,encode,endWithTable,freeze,fromText,graph,parts,readReaction,report,revise} from '../src/lab/model';
import {formula,writeSmiles,parseMol} from '../src/chem';
import {tokens} from '../src/notation';
import {checkedMol} from '../src/chem/checked';
const close=(x:number,y:number)=>a.ok(Math.abs(x-y)<1e-6,x+' vs '+y);
test('all 118 atomic numbers agree with the renderer',()=>{
 a.equal(elements.length,118);
 elements.forEach(([s,zh,name],i)=>{a.equal(elementSymbol(i+1),s);a.ok(zh&&name);a.equal(parseMol(checkedMol(graph('['+s+']'))).atoms[0].element,s)})
});
test('mixture, reaction roles, equivalents, purity, density, molarity, yield and scale',()=>{
 const r=fromText('CC(=O)O.CCO>O>CCOC(C)=O');
 const [x,y,z,p]=r.rows;
 a.deepEqual(r.rows.map(v=>v.role),['反应物','反应物','试剂','产物']);
 close(calc(r,x).mw!,60.052);close(calc(r,y).mw!,46.069);
 adjust(r,y,'eq',1.5);adjust(r,x,'purity',80);adjust(r,x,'density',1.1);
 close(calc(r,x).mg!,75.065);close(calc(r,x).ml!,75.065/1100);
 adjust(r,x,'ml',75.065/550);close(calc(r,y).mmol,3);
 adjust(r,z,'concentration',2);close(calc(r,z).ml!,1);
 adjust(r,z,'ml',3);close(calc(r,x).mmol,6);
 adjust(r,x,'mg',75.065);close(calc(r,x).mmol,1);
 adjust(r,p,'actual',44.053);close(calc(r,p).yieldPct!,50);
 adjust(r,p,'purity',80);close(calc(r,p).yieldPct!,40);
 changeBase(r,y);close(r.scale,1.5);close(calc(r,p).mg!,88.106);
 adjust(r,z,'mmol',2);close(calc(r,x).mmol,2);
 a.throws(()=>changeBase(r,p));a.throws(()=>adjust(r,y,'eq',2));
});
test('arrow, free label location, molecular coordinates, freeze and markdown edit safety',()=>{
 for(const arrow of arrows){
  const r=fromText('CCO>>CC=O');
  r.rows[0].source=checkedMol(graph('CCO'));r.arrow=arrow;r.above='H_{2}O';r.below='25 °C';r.notes.push({body:'A^{+}',x:5,y:80});
  r.rows[0].name='test|data';
  const source=encode(r);const t=tokens(source)[0];a.equal(t.lang,'chemview-reaction');
  a.deepEqual(readReaction(t.value),r);a.equal(endWithTable(source,t.to),source.length);
  a.equal(endWithTable(source+'\nuser note',t.to),source.length);
  a.throws(()=>endWithTable(source.replace('基准','手改'),t.to));
  const crlf=source.replace(/\n/g,'\r\n');a.equal(endWithTable(crlf,tokens(crlf)[0].to),crlf.length);
  freeze(r);a.throws(()=>adjust(r,r.rows[0],'mmol',3));
  a.throws(()=>readReaction(JSON.stringify({...r,scale:7})));
  a.equal(readReaction(tokens(encode(r))[0].value).frozen,r.frozen);
 }
});
test('invalid amounts, structure revision and missing weights',()=>{
 for(const input of [0,-5,NaN,Infinity]){const r=fromText('O');a.throws(()=>adjust(r,r.rows[0],'mmol',input))}
 const r=fromText('O>>CC');const row=r.rows[1];row.actual=23;
 revise(row,'[13CH4]');a.ok(row.review);a.equal(row.actual,undefined);a.throws(()=>encode(r));
 delete row.review;a.equal(calc(r,row).mw,undefined);a.throws(()=>freeze(r));
 adjust(r,row,'mw',17.04);freeze(r);a.match(report(r),/手填/)
});
test('grafting abbreviations adds actual atoms and bonds',()=>{
 const formulas={Ph:'C7H8',Me:'C2H6',Et:'C3H8',Boc:'C6H12O2',Ts:'C8H10O2S',TBS:'C7H18Si',Ac:'C3H6O',OMe:'C2H6O',Bn:'C8H10',CF3:'C2H3F3',CN:'C2H3N',COOH:'C2H4O2'};
 for(const k of Object.keys(groups) as (keyof typeof groups)[]){
  const f=graft(graph('C'),k,'a1');a.equal(formula(f),formulas[k],k);a.equal(parts(f).length,1);
  a.equal(formula(parseMol(checkedMol(f))),formulas[k],k);
 }
});
test('copy selected component, align, mirror, rotate without inverting stereo',()=>{
 const src=graph('N[C@@H](C)C(=O)O.F/C=C\\F');
 const c=transform(src,'copy',new Set(['a1']));a.equal(parts(c).length,3);
 for(const k of ['rotate','mirror','align','distribute'] as const){
  const t=transform(src,k);a.equal(writeSmiles(src),writeSmiles(t));a.equal(formula(t),formula(src));
 }
});

