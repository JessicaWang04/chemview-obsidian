// SPDX-License-Identifier: MPL-2.0
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { checkedMol } from '../src/chem/checked';
import { parseMol, parseSmiles, writeMol, writeSmiles } from '../src/chem';
import type { Bond } from '../src/chem';

test('checked MOL • authored coordinates, labels, chiral flag, atom metadata and blank names',()=>{
  const f=parseMol(readFileSync('tests/fixtures/F.mol','utf8'));
  f.molTitle='试剂 α';
  f.molComment='Lot A';
  f.molChiral=1;
  f.atoms[0].element='Cl';
  f.atoms[0].isotope=37;
  f.atoms[0].mapNumber=217;
  const saved=checkedMol(f);
  assert.equal(saved,writeMol(f));
  const copy=parseMol(saved);
  assert.equal(copy.molTitle,'试剂 α');
  assert.equal(copy.molComment,'Lot A');
  assert.equal(copy.molChiral,1);
  assert.equal(copy.atoms[0].mapNumber,217);
  assert.equal(copy.atoms[0].isotope,37);
  assert.match(checkedMol(parseSmiles('CC')),/^\n/);
});

test('checked MOL • ordinary drawings, salts, aromatic, tetrahedral and alkene graphs',()=>{
  for(const s of ['C','CC','C#N','Fc1ccccc1','Clc1ccccc1','c1ccc2ccccc2c1','c1cc[nH]c1',
      '[Na+].[O-]C(=O)C','[13CH3:8][NH3+]','N[C@@H](C)C(=O)O','F/C=C/F','F/C=C\\F','CC=CC']){
    const f=parseSmiles(s),before=JSON.stringify(f);
    assert.equal(checkedMol(f),writeMol(f),s);
    assert.equal(JSON.stringify(f),before);
  }
});

test('checked MOL • arbitrary IDs and the narrow end of an inverted wedge survive renumbering',()=>{
  for(const s of ['N[C@H](C)C(=O)O','N[C@@H](C)C(=O)O']){
    const f=parseSmiles(s);
    const w=f.bonds.find(b=>b.display)!;
    [w.from,w.to]=[w.to,w.from];
    w.display=w.display.replace('Begin','End');
    for(const a of f.atoms)a.id='custom-'+a.id;
    for(const b of f.bonds){b.from='custom-'+b.from;b.to='custom-'+b.to;}
    assert.equal(writeSmiles(parseMol(checkedMol(f))),s);
  }
  for(const display of ['Wavy','WedgeBegin','WedgedHashBegin','WedgeEnd','WedgedHashEnd']){
    const f=parseSmiles('CF');
    f.bonds[0].display=display;
    const b=parseMol(checkedMol(f)).bonds[0];
    assert.equal(b.from,display.endsWith('End')?'a2':'a1');
    assert.equal(b.display,display.replace('End','Begin'));
  }
});

test('checked MOL • reject data outside the chemical subset and geometric collapse',()=>{
  const f=parseSmiles('CC');
  f.sdfData='>  <details>\nkeep\n\n';
  assert.throws(()=>checkedMol(f),/SDF/);
  delete f.sdfData;
  f.bonds[0].display='Dash';
  assert.throws(()=>checkedMol(f),/样式/);
  f.bonds[0].display='';
  f.atoms[0].mapNumber=1000;
  assert.throws(()=>checkedMol(f),/超限/);
  f.atoms[0].mapNumber=1;
  f.atoms[0].z=Number.NaN;
  assert.throws(()=>checkedMol(f),/二维/);
  f.atoms[0].z=0;
  f.atoms[1].x=f.atoms[0].x+0.00001;
  f.atoms[1].y=f.atoms[0].y;
  assert.throws(()=>checkedMol(f),/重叠/);
});

test('checked MOL • reject side loss under V2000 rounding or invalid stereo metadata',()=>{
  const f=parseSmiles('F/C=C/F');
  f.molScale=1;
  for(const [i,a] of f.atoms.entries()){a.x=i;a.y=i===0?0.00001:i===3?-1:0;}
  assert.throws(()=>checkedMol(f),/侧链方向/);
  const plain=parseSmiles('CF');
  (plain.bonds[0] as Bond).doubleStereo='defined';
  assert.throws(()=>checkedMol(plain),/立体方向/);
});
