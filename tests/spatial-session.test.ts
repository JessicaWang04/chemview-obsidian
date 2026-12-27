// SPDX-License-Identifier: MPL-2.0
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { parseSmiles,parseMol,writeSmiles } from '../src/chem';
import { checkedMol } from '../src/chem/checked';
import { EditHistory } from '../src/draw/graph';
import { SpatialSession,verifySave } from '../src/three/session';
import { Orientation } from '../src/three/viewScene';
import { readMolForDisplay,parseSdf } from '../src/chem/mol';

test('3D session • imported MOL coordinates are kept verbatim, never written as a projection',()=>{
  const raw=checkedMol(parseSmiles('CCO')).replace('2D','3D');
  const src=raw.split('\n');
  src[4]=src[4].slice(0,20)+'    1.2060'+src[4].slice(30);
  const text=src.join('\n');
  assert.throws(()=>parseMol(text));
  const mol=readMolForDisplay(text);
  assert.ok(mol.showPerspective);
  assert.equal(parseSdf(text+'$$$$\n',true)[0].atoms[0].z,1.206);
  const s=new SpatialSession(mol),p=s.getPoints(0);
  assert.deepEqual(p[0],{x:Number(src[4].slice(0,10)),y:Number(src[4].slice(10,20)),z:1.206});
  assert.throws(()=>s.commit(0,p,mol),/只读/);
  assert.throws(()=>checkedMol(mol));
});

test('3D session • working copy, exact undo / redo, camera and serialization',()=>{
  for(const smiles of ['C1CCCCC1','N[C@H](C)C(=O)O','N[C@@H](C)C(=O)O','F/C=C\\F','F/C=C/F','F[C@](Cl)(Br)I','FC=CF']){
    const f=parseSmiles(smiles),src=JSON.stringify(f),history=new EditHistory(f),start=history.checkpoint;
    const s=new SpatialSession(history.snapshot());
    const p=s.recommended(0),rot=new Orientation();
    rot.turn(0,0,.42);
    const angle=p.map(v=>rot.apply(v,{x:0,y:0,z:0}));
    const expected=s.project(0,angle);
    const {graph,shape}=s.commit(0,angle,history.snapshot());
    assert.deepEqual(expected,graph);
    assert.deepEqual(shape.points,angle);
    assert.equal(history.canUndo,false);
    assert.equal(JSON.stringify(f),src);
    assert.equal(writeSmiles(graph),writeSmiles(f));
    const persisted=parseMol(checkedMol(graph));
    verifySave(f,persisted);
    assert.ok(history.replace(graph));
    const applied=history.checkpoint;
    assert.notEqual(applied,start);
    const reload=new SpatialSession(history.snapshot(),{},shape);
    assert.deepEqual(reload.getPoints(0),angle);
    assert.equal(history.undo(),true);
    assert.equal(history.checkpoint,start);
    assert.equal(JSON.stringify(history.snapshot()),src);
    assert.equal(history.canUndo,false);
    assert.equal(history.redo(),true);
    assert.equal(history.checkpoint,applied);
    assert.deepEqual(history.snapshot(),graph);
    assert.throws(()=>s.commit(0,p,history.snapshot()),/变化/);
  }
});
test('3D session • selected bond or atom addresses the same whole component, untouched neighbours',()=>{
  const f=parseSmiles('CCO.C1CCCCC1');
  const a=new SpatialSession(f,{atom:f.atoms[5].id}),b=new SpatialSession(f,{bond:f.bonds[3].id});
  assert.equal(a.start,1);assert.equal(b.start,1);assert.equal(a.parts.length,2);
  assert.equal(a.parts[1].fragment.atoms.length,6);
  const {graph}=b.commit(1,b.recommended(1),f);
  assert.deepEqual(graph.atoms.slice(0,3),f.atoms.slice(0,3));
  assert.deepEqual(graph.bonds.slice(0,2),f.bonds.slice(0,2));
  assert.notDeepEqual(graph.atoms.slice(3),f.atoms.slice(3));
});
test('3D session • suppress a stale or reflected result before editing',()=>{
  const f=parseSmiles('F[C@H](Cl)Br'),s=new SpatialSession(f);
  const pts=s.recommended(0);
  assert.throws(()=>s.commit(0,pts.map(p=>({...p,z:-p.z})),f));
  assert.throws(()=>s.commit(0,pts,parseSmiles('CO')),/变化/);
  assert.throws(()=>verifySave(parseSmiles('F/C=C/F'),parseSmiles('F/C=C\\F')));
});

