// SPDX-License-Identifier: MPL-2.0
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { parseSmiles, parseMol, writeMol } from '../src/chem';
import { generate3D, verify3D } from '../src/three/conformer';
import type { XYZ } from '../src/three/conformer';

const length=(a:XYZ,b:XYZ)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function angle(a:XYZ,b:XYZ,c:XYZ){
  const ab=length(a,b),bc=length(b,c),ac=length(a,c);
  return Math.acos(Math.max(-1,Math.min(1,(ab*ab+bc*bc-ac*ac)/(2*ab*bc))))*180/Math.PI;
}
function rotate(p:readonly XYZ[]){
  return p.map(({x,y,z})=>({x:1.8-z,y:y+4,z:x-.3}));
}
const centers=[
  'N[C@@H](C)C(=O)O','N[C@H](C)C(=O)O','F[C@](Cl)(Br)I','F[C@@](Cl)(Br)I',
  'N[C@H](CO)[C@@H](F)Cl','C1CC[C@@H](F)C1Cl','C1[C@@H](CCO[C@@H]1C)Br',
  'F[C@@H]1CC[C@H](Br)CO1','CC(=O)N[C@@H](CS)C(=O)O','[C@@H](F)(Cl)Br',
  'C[C@](O)(C(=O)O)N','N[C@@H](Cc1ccccc1)C(=O)O','C[C@@H]1CC[C@H](C)CC1',
  'F[C@@H]1CCC[C@H](Cl)C1','C[C@H](O)[C@@H](C)O','CC[C@H](C)[C@@H](N)C(=O)O',
  'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O',
];
const alkenes=['F/C=C/F','F/C=C\\F','C/C=C/C=C\\F','F/C(Cl)=C(/Br)I','C/C=C(/C)Br'];

test('3D • complete detached, finite, centred and reproducible atom positions',()=>{
  const cases=['C','F','Cl','CC','CCC','CCO','CC#N','O=C=O','CCCC','CCCCCCCCC','CC(=O)O','CC(=O)NC',
    'C#CC#N','N#Cc1ccc(F)cc1','c1ccccc1','c1cc[nH]c1','n1ccccc1','c1ccc2ccccc2c1','C1=CC=CC=C1',
    'CC(=O)OC1=CC=CC=C1C(=O)O','[13CH3:8][NH3+]','CN1C(=O)N(C)c2ncn(C)c2C1=O',
    '[nH]1cccc1','c1ccsc1','O=S(=O)(O)O','c1ccc(-c2ccccc2)cc1','[NH4+]','[Li+].[Cl-]',
    '[2H]O[2H]','C1CC2CCC1C2','c1ccc2[nH]ccc2c1','CC(C)(C)OC(=O)N1CCNCC1','C1CCCCC1',
    'C1CCNCC1','C1CCOC1','C1CCC1','C1CC1','C1C2CC3CC1CC(C2)C3','C12C3C4C1C5C2C3C45','C'.repeat(96)];
  for(const s of cases){
    const f=parseSmiles(s),initial=JSON.stringify(f),p=generate3D(f);
    assert.equal(p.length,f.atoms.length,s);
    for(const v of p)assert.ok(Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z));
    for(const key of ['x','y','z'] as const)assert.ok(Math.abs(p.reduce((sum,v)=>sum+v[key],0))<1e-7,s);
    verify3D(f,rotate(p));
    assert.equal(JSON.stringify(f),initial);
    if(s.length<=12)assert.deepEqual(generate3D(f),p);
  }
});

test('3D • hybridisation, aromatic plane and a chair with nonzero puckering',()=>{
  const ring=generate3D(parseSmiles('C1CCCCC1'));
  for(let i=0;i<6;i++){
    const a=ring[i],b=ring[(i+1)%6],c=ring[(i+2)%6];
    assert.ok(a.z*b.z<0&&Math.abs(a.z)>.2&&Math.abs(a.z)<.4);
    assert.ok(Math.abs(length(a,b)-1.54)<.02);
    assert.ok(Math.abs(angle(a,b,c)-109.47)<1.5);
  }
  for(const s of ['c1ccccc1','C1=CC=CC=C1','n1ccccc1','c1cc[nH]c1']){
    const p=generate3D(parseSmiles(s));
    assert.ok(p.every(a=>Math.abs(a.z)<1e-6),s);
  }
  const [a,b,c]=generate3D(parseSmiles('CC#N'));
  assert.ok(angle(a,b,c)>179);
  assert.ok(Math.abs(length(b,c)-1.16)<.01);
  const chain=generate3D(parseSmiles('CCCCCC'));
  assert.ok(Math.abs(angle(chain[1],chain[2],chain[3])-109.47)<2);
  assert.ok(Math.max(...chain.map(v=>v.z))-Math.min(...chain.map(v=>v.z))>.15);
});

test('3D • mirrored and flattened coordinates are refused at every marked tetrahedral centre',()=>{
  for(const s of centers){
    const f=parseSmiles(s);
    const xyz=generate3D(f);
    verify3D(f,xyz);
    verify3D(f,rotate(xyz));
    assert.throws(()=>verify3D(f,xyz.map(v=>({...v,z:-v.z}))),/手性/,s);
    assert.throws(()=>verify3D(f,xyz.map(v=>({...v,z:0}))),s);
  }
  const first=parseSmiles('N[C@H](CO)[C@@H](F)Cl');
  const second=parseSmiles('N[C@H](CO)[C@H](F)Cl');
  assert.throws(()=>verify3D(second,generate3D(first)),/手性/);
});

test('3D • distinguish E/Z, test both sides and retain V2000 wedge direction',()=>{
  for(const s of alkenes){
    const f=parseSmiles(s),p=generate3D(f);
    verify3D(f,p);
    verify3D(f,rotate(p));
  }
  const e=parseSmiles('F/C=C/F'),z=parseSmiles('F/C=C\\F');
  assert.throws(()=>verify3D(z,generate3D(e)),/E\/Z/);
  assert.throws(()=>verify3D(e,generate3D(z)),/E\/Z/);
  const raw=parseSmiles('N[C@H](CO)[C@@H](F)Cl');
  verify3D(parseMol(writeMol(raw)),generate3D(raw));
});

test('3D • missing or invalid coordinates, ambiguous stereo and unsupported sizes fail closed',()=>{
  const f=parseSmiles('CCO');
  const p=generate3D(f);
  assert.throws(()=>verify3D(f,p.slice(0,2)),/数量/);
  assert.throws(()=>verify3D(f,[...p,p[0]]),/数量/);
  assert.throws(()=>verify3D(f,[{...p[0],z:NaN},p[1],p[2]]),/不完整/);
  assert.throws(()=>verify3D(f,[p[1],p[1],p[2]]),/重合/);
  assert.throws(()=>verify3D(f,[0,1.54,2.97].map(x=>({x,y:0,z:0}))),/键角/);
  assert.throws(()=>generate3D(parseSmiles('C'.repeat(97))),/96/);
  f.bonds[0].display='Wavy';
  assert.throws(()=>generate3D(f),/波浪/);
  f.bonds[0].display='WedgeBegin';
  assert.throws(()=>generate3D(f));
  assert.throws(()=>generate3D(parseSmiles('[Fe]Cl')),/配位/);
});

test('3D • optional RDKit reassignment from coordinates alone, 22 annotated molecules',
  {skip:process.env.CHEMVIEW_TEST_RDKIT!=='1'},()=>{
  const input=[...centers,...alkenes].map(smiles=>{
    const f=parseSmiles(smiles);
    return {smiles,xyz:generate3D(f),elements:f.atoms.map(a=>a.element)};
  });
  // Compare every originally defined centre/alkene; avoid inventing a source
  // assignment for any originally unspecified centre in the trial conformer.
  const py=[
    'from rdkit import Chem',
    'import json,sys',
    'def labels(m):',
    ' Chem.AssignStereochemistry(m, cleanIt=True, force=True)',
    ' atoms=dict(Chem.FindMolChiralCenters(m,includeUnassigned=False,useLegacyImplementation=False))',
    ' bonds={b.GetIdx():str(b.GetStereo()) for b in m.GetBonds() if str(b.GetStereo()) not in ("STEREONONE","STEREOANY")}',
    ' return atoms,bonds',
    'count=0',
    'for row in json.load(sys.stdin):',
    ' m=Chem.MolFromSmiles(row["smiles"])',
    ' assert [a.GetSymbol() for a in m.GetAtoms()]==row["elements"]',
    ' expected=labels(m)',
    ' assert any(expected),row["smiles"]',
    ' Chem.RemoveStereochemistry(m)',
    ' c=Chem.Conformer(m.GetNumAtoms())',
    ' c.Set3D(True)',
    ' for i,p in enumerate(row["xyz"]): c.SetAtomPosition(i,(p["x"],p["y"],p["z"]))',
    ' m.AddConformer(c)',
    ' Chem.AssignStereochemistryFrom3D(m,replaceExistingTags=True)',
    ' observed=labels(m)',
    ' for before,after in zip(expected,observed):',
    '  for i,value in before.items():',
    '   assert after.get(i)==value,(row["smiles"],before,after)',
    '   count+=1',
    'print(count)',
  ].join('\n');
  const r=spawnSync('python',['-B','-X','utf8','-c',py],{input:JSON.stringify(input),encoding:'utf8',timeout:30000});
  assert.equal(r.status,0,r.stderr);
  assert.equal(Number(r.stdout),34,'Expected all 34 source stereo assignments');
});
