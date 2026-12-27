// SPDX-License-Identifier: MPL-2.0
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  parseSmiles, writeSmiles, parseMol, writeMol, parseSdf, writeSdf, parseRxn,
  layout, formula, implicitH,
} from '../src/chem';

const fixture=(name:string)=>readFileSync('tests/fixtures/'+name,'utf8');
const cases:Record<string,string>={
  C:'CH4', CCO:'C2H6O', 'CC#N':'C2H3N', 'O=C=O':'CO2', 'C1CCCCC1':'C6H12',
  'Fc1ccccc1':'C6H5F', 'ClC1=CC=CC=C1':'C6H5Cl', 'c1ccc2ccccc2c1':'C10H8',
  'CC(C)(C)O':'C4H10O', 'COC(=O)C':'C3H6O2', 'c1cc[nH]c1':'C4H5N',
  'c1ccsc1':'C4H4S', 'n1ccccc1':'C5H5N', 'c1ccoc1':'C4H4O', '[NH4+]':'H4N+',
  '[Na+].[O-]C(=O)C':'C2H3NaO2', '[13CH3:8][NH3+]':'CH6N+',
  'C%12CCCCC%12':'C6H12', 'O=S(=O)(O)O':'H2O4S', 'C1CCC2(CC1)CCCCC2':'C11H20',
  'CC(=O)OC1=CC=CC=C1C(=O)O':'C9H8O4', 'c1ccc(-c2ccccc2)cc1':'C12H10',
};

test('chem • formula and atom/edge counts survive both codecs',()=>{
  for(const [s,expected] of Object.entries(cases)){
    const f=parseSmiles(s);
    for(const sample of [f,parseSmiles(writeSmiles(f)),parseMol(writeMol(f))]){
      assert.equal(formula(sample),expected,s);
      assert.equal(sample.atoms.length,f.atoms.length,s);
      assert.equal(sample.bonds.length,f.bonds.length,s);
    }
  }
  assert.equal(implicitH(parseSmiles('C').atoms[0],4.5),0);
  assert.equal(formula(parseSmiles('c1ccccc1c2ccccc2')),'C12H10');
  assert.throws(()=>parseSmiles('FC(F)(F)(F)F'));
  const cage=parseSmiles('C1C2CC3CC1CC(C2)C3');
  for(const a of cage.atoms)for(const b of cage.atoms)if(a!==b)
    assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>12);
});

test('chem • zigzags, cyclic and fused geometry have finite standard length bonds',()=>{
  for(const s of ['C1CC1','CC#N','CC(C)C','Fc1ccccc1','C1CCC2(CC1)CCCCC2','c1ccc2ccccc2c1','C1CCC1.CC']){
    const f=parseSmiles(s);
    const positions=new Map(f.atoms.map(a=>[a.id,a]));
    for(const b of f.bonds){
      const a=positions.get(b.from)!,c=positions.get(b.to)!;
      const len=Math.hypot(a.x-c.x,a.y-c.y);
      assert.ok(Math.abs(len-40)<1e-6,s+' '+len);
    }
    for(const a of f.atoms) for(const c of f.atoms) if(a!==c)
      assert.ok(Math.hypot(a.x-c.x,a.y-c.y)>1,s+' overlap');
  }
  const [a,b,c]=parseSmiles('CC#N').atoms;
  assert.ok(Math.abs(Math.hypot(a.x-c.x,a.y-c.y)-80)<1e-6);
  assert.ok(Number.isFinite(b.x));
});

test('chem • stable tetrahedral winding, both alkene directions, no source mutation',()=>{
  for(const s of ['N[C@@H](C)C(=O)O','N[C@H](C)C(=O)O','F[C@](Cl)(Br)I','[C@@H](F)(Cl)Br','F/C=C/F','F/C=C\\F','C/C=C/C=C\\F']){
    const a=parseSmiles(s),before=JSON.stringify(a);
    assert.equal(writeSmiles(a),s);
    assert.equal(writeSmiles(layout(a)),s);
    assert.equal(writeSmiles(parseMol(writeMol(a))),s);
    assert.equal(JSON.stringify(a),before);
  }
});

test('chem • V2000 preserves blank name, Y direction, mapping, isotopes, charges and stereo',()=>{
  const f=parseMol(fixture('F.mol'));
  const lines=fixture('F.mol').split(/\r?\n/);
  assert.ok(f.atoms[2].y>0);
  assert.equal(formula(f),'C6H5F');
  f.atoms[0].element='Cl';
  const newMol=writeMol(f),newLines=newMol.split('\n');
  for(let i=4;i<11;i++)assert.equal(newLines[i].slice(0,30),lines[i].slice(0,30));
  assert.equal(formula(parseMol(newMol)),'C6H5Cl');
  const charged=parseSmiles('[13CH3:8][NH3+]');
  const saved=writeMol(charged);
  assert.match(saved,/^\n/);
  assert.equal(writeSmiles(parseMol(saved.trim().replace(/\n/g,'\r\n'))),'[13CH3:8][NH3+]');
  const stereo=parseSmiles('F[C@](Cl)(Br)I');
  const edge=stereo.bonds.find(b=>b.display)!;
  edge.display=edge.display.replace('Begin','End');
  [edge.from,edge.to]=[edge.to,edge.from];
  assert.equal(writeSmiles(parseMol(writeMol(stereo))),'F[C@](Cl)(Br)I');
});

test('chem • V3000 non-sequential IDs, bond direction and property conversion',()=>{
  const v3=[
    'demo','  ChemView          2D','',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB','M  V30 COUNTS 2 1 0 0 0','M  V30 BEGIN ATOM',
    'M  V30 9 C 0 0 0 7 MASS=13','M  V30 5 O 0 1.5 0 0 CHG=-1',
    'M  V30 END ATOM','M  V30 BEGIN BOND','M  V30 6 1 9 5 CFG=3','M  V30 END BOND',
    'M  V30 END CTAB','M  END',
  ].join('\n');
  const f=parseMol(v3);
  assert.equal(f.atoms[0].isotope,13);
  assert.equal(f.atoms[0].mapNumber,7);
  assert.equal(f.atoms[1].charge,-1);
  assert.equal(f.atoms[1].y,-40);
  assert.equal(f.bonds[0].from,f.atoms[0].id);
  assert.equal(f.bonds[0].display,'WedgedHashBegin');
  assert.equal(parseMol(writeMol(f)).bonds[0].display,'WedgedHashBegin');
  assert.throws(()=>parseMol(v3.replace('MASS=13','CFG=1')));
});

test('chem • SDF and RXN retain record boundaries and order, including a blank title',()=>{
  assert.deepEqual(parseSdf(fixture('pair.sdf')).map(formula),['C6H5F','C6H5Cl']);
  const c=parseSmiles('C'),o=parseSmiles('O');
  c.sdfData='>  <sample_id>\nA001\n\n';
  const records=parseSdf(writeSdf([c,o]).replace(/\n/g,'\r\n'));
  assert.deepEqual(records.map(formula),['CH4','H2O']);
  assert.equal(records[0].sdfData,c.sdfData);
  const rxn='$RXN\nname\nprogram\n\n  1  1\n$MOL\n'+writeMol(c)+'$MOL\n'+writeMol(o);
  const {reactants,products}=parseRxn(rxn);
  assert.deepEqual(reactants.map(formula),['CH4']);
  assert.deepEqual(products.map(formula),['H2O']);
  assert.throws(()=>parseRxn(rxn.replace('  1  1','  1  2')));
  assert.throws(()=>parseMol(writeSdf(records)));
  assert.throws(()=>parseSdf(writeSdf(records)+'broken'));
});

test('chem • malformed and unsupported stereochemistry must not silently flatten',()=>{
  for(const s of ['','Q','CC(','%10','C()C','C.','C==O','C1CC','C1C1','C-1CC=1',
    'C..C','C#','C  C','[C@H](F)Cl','[Pt@SP1](Cl)(Br)(I)F','C/C=C','C>C>C','[C','c','F/C(\\Cl)=C/F'])
    assert.throws(()=>parseSmiles(s),s);
  const mol=fixture('F.mol');
  assert.throws(()=>parseMol(mol.replace('M  END','')));
  assert.throws(()=>parseMol(mol.replace('    0.0000 F','    1.0000 F')));
  assert.throws(()=>parseMol(mol.replace('  1  2  1  0','  1  2  8  0')));
  const f=parseSmiles('FC(Cl)Br');
  f.bonds[0].display='Wavy';
  assert.throws(()=>writeSmiles(f));
  assert.equal(parseMol(writeMol(f)).bonds[0].display,'Wavy');
  f.bonds[0].to='absent';
  assert.throws(()=>writeMol(f));
});

const probes=['C','O','CCO','N','[CH3]','[O-]','[Na+].[O-]C(=O)C','N[C@@H](C)C(=O)O','N[C@H](C)C(=O)O',
  'F[C@](Cl)(Br)I','F[C@@](Cl)(Br)I','F/C=C/F','F/C=C\\F','C/C=C/C=C\\F','N[C@H](CO)[C@@H](F)Cl',
  'C1CC[C@@H](F)C1Cl','C1[C@@H](CCO[C@@H]1C)Br','c1ccccc1','c1cc[nH]c1','n1ccccc1','c1ccc2ccccc2c1',
  'C1=CC=CC=C1','CC(=O)OC1=CC=CC=C1C(=O)O','[13CH3:8][NH3+]','CN1C(=O)N(C)c2ncn(C)c2C1=O',
  'F[C@@H]1CC[C@H](Br)CO1','CC(=O)N[C@@H](CS)C(=O)O','[C@@H](F)(Cl)Br','C[C@](O)(C(=O)O)N',
  'F/C(Cl)=C(/Br)I','[nH]1cccc1','c1ccsc1','O=S(=O)(O)O','C#CC#N','c1ccc(-c2ccccc2)cc1',
  'C/C=C(/C)Br','[NH4+]','[Li+].[Cl-]','[2H]O[2H]','C1CC2CCC1C2','c1ccc2[nH]ccc2c1','CC(C)(C)OC(=O)N1CCNCC1'];

test('chem • optional independent RDKit graph roundtrips (no runtime dependency)',{skip:process.env.CHEMVIEW_TEST_RDKIT!=='1'},()=>{
  function python(body:string,data:unknown){
    const p=spawnSync('python',['-B','-X','utf8','-c','from rdkit import Chem\nimport json,sys\ndata=json.load(sys.stdin)\n'+body],{
      input:JSON.stringify(data),encoding:'utf8',timeout:30000});
    assert.equal(p.status,0,p.stderr);
    return JSON.parse(p.stdout);
  }
  const mols:string[]=python('print(json.dumps([Chem.MolToMolBlock(Chem.MolFromSmiles(s)) for s in data]))',probes);
  const samples=probes.map((s,i)=>{
    const f=parseSmiles(s),m=writeMol(f),foreign=parseMol(mols[i]);
    const values=[s,writeSmiles(f),writeSmiles(layout(f)),writeSmiles(parseMol(m))];
    if(s!=='[CH3]')values.push(writeSmiles(foreign));
    else assert.throws(()=>writeSmiles(foreign),/自由基/);
    return {values,m};
  });
  const checks:string[][]=python([
    'result=[]',
    'for x in data:',
    ' ms=[Chem.MolFromSmiles(v) for v in x["values"]]+[Chem.MolFromMolBlock(x["m"])]',
    ' result.append([Chem.MolToSmiles(m,isomericSmiles=True) if m is not None else None for m in ms])',
    'print(json.dumps(result))',
  ].join('\n'),samples);
  checks.forEach((list,i)=>{
    assert.ok(list[0],probes[i]);
    assert.equal(new Set(list).size,1,probes[i]+': '+JSON.stringify(list));
  });
});
