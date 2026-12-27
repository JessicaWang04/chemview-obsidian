// SPDX-License-Identifier: MPL-2.0
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import type { ChemFragment, Point } from '../src/models/ChemDocument';
import { applyTool, cloneGraph, distance, EditHistory, hitTest, LENGTH, snapEnd } from '../src/draw/graph';
import { formula, parseMol, parseSmiles, writeMol, writeSmiles } from '../src/chem';
import { orientInline } from '../src/draw/render';

const blank = (): ChemFragment => ({ atoms:[], bonds:[], showPerspective:false });
const origin: Point = {x:0,y:0};
const close = (a:number,b:number) => assert.ok(Math.abs(a-b) < 1e-6, a+' ≠ '+b);
function regular(f: ChemFragment) {
  const pairs = new Set<string>();
  const atoms = new Map(f.atoms.map(a=>[a.id,a]));
  assert.equal(atoms.size,f.atoms.length);
  for (const b of f.bonds) {
    const pair = [b.from,b.to].sort().join('/');
    assert.ok(!pairs.has(pair));
    pairs.add(pair);
    assert.notEqual(b.from,b.to);
    close(distance(atoms.get(b.from)!,atoms.get(b.to)!), LENGTH);
  }
}

test('atom tool changes the actual F node and both graph serializations',()=>{
  const f = parseSmiles('Fc1ccccc1');
  const at = f.atoms.find(a=>a.element==='F')!;
  const before = cloneGraph(f);
  const h = new EditHistory(f);
  applyTool(f,'atom-Cl',{atom:at.id},at);
  assert.equal(f.atoms.find(a=>a.id===at.id)?.element,'Cl');
  assert.deepEqual(f.bonds,before.bonds);
  assert.equal(f.atoms.length,7);
  assert.equal(f.bonds.length,7);
  assert.equal(formula(parseMol(writeMol(f))),'C6H5Cl');
  assert.equal(formula(parseSmiles(writeSmiles(f))),'C6H5Cl');
  assert.ok(h.replace(f));
  assert.ok(h.undo());
  assert.deepEqual(h.snapshot(),before);
  assert.ok(h.redo());
  assert.deepEqual(h.snapshot(),f);
});

test('snapshot isolation, no-op, undo depth and redo invalidation',()=>{
  const h = new EditHistory(blank(),2);
  assert.equal(h.undo(),false);
  const f = blank();
  applyTool(f,'single',{},origin);
  assert.ok(h.replace(f));
  f.bonds[0].queryLabelInfo = {text:'q',fontName:'Arial',fontSize:10,colorIndex:3};
  assert.ok(h.replace(f));
  f.bonds[0].queryLabelInfo.text='p';
  assert.equal(h.snapshot().bonds[0].queryLabelInfo?.text,'q');
  assert.ok(h.replace(f));
  assert.ok(h.undo());
  assert.equal(h.replace(h.snapshot()),false);
  assert.ok(h.canRedo);
  assert.ok(h.undo());
  assert.equal(h.canUndo,false);
  assert.equal(h.snapshot().bonds.length,1);
  assert.ok(h.replace(blank()));
  assert.equal(h.canRedo,false);
});

test('inline view rotates acetonitrile horizontally without changing the parent document or stereochemistry',()=>{
  const nitrile = parseSmiles('CC#N');
  const before = cloneGraph(nitrile);
  const oriented = orientInline(nitrile);
  assert.deepEqual(nitrile,before);
  close(oriented.atoms[0].y,oriented.atoms[2].y);
  const chiral = parseSmiles('N[C@](Cl)(Br)I');
  const rotated = orientInline(chiral);
  assert.equal(writeSmiles(rotated),writeSmiles(chiral));
  function area(f: ChemFragment) {
    const [a,b,c] = f.atoms;
    return (b.x-a.x)*(c.y-a.y) - (c.x-a.x)*(b.y-a.y);
  }
  assert.ok(Math.abs(area(chiral))>1);
  close(area(rotated),area(chiral));
});

test('snap to 30 degrees, continue at 120 degrees, hit endpoint or bond centre',()=>{
  const p = snapEnd(origin,{x:15,y:9});
  close(p.x,20*Math.sqrt(3));
  close(p.y,20);
  const f = blank();
  applyTool(f,'single',{},origin);
  const [a,b] = f.atoms;
  assert.deepEqual(hitTest(f,a,13),{atom:a.id});
  assert.deepEqual(hitTest(f,{x:(a.x+b.x)/2,y:(a.y+b.y)/2},25),{bond:f.bonds[0].id});
  assert.deepEqual(hitTest(f,{x:150,y:100},12),{});
  applyTool(f,'single',{atom:b.id},b);
  close(distance(a,f.atoms[2]),Math.sqrt(3)*LENGTH);
  regular(f);
});

test('drag to close an existing pair, replace order, flip stereo and remove stale markers',()=>{
  const f = blank();
  applyTool(f,'atom-C',{},origin);
  applyTool(f,'atom-C',{},{x:83,y:4});
  const [a,b] = f.atoms;
  applyTool(f,'double',{atom:a.id},a,b);
  applyTool(f,'triple',{atom:a.id},a,b);
  assert.equal(f.atoms.length,2);
  assert.equal(f.bonds.length,1);
  const edge = f.bonds[0];
  assert.equal(edge.order,3);
  Object.assign(edge,{doubleStereo:'defined'});
  applyTool(f,'wedge',{bond:edge.id},a);
  assert.ok(!('doubleStereo' in edge));
  assert.equal(edge.display,'WedgeBegin');
  assert.equal(edge.order,1);
  applyTool(f,'wedge',{bond:edge.id},a);
  assert.equal(edge.from,b.id);
  applyTool(f,'hash',{bond:edge.id},a);
  assert.equal(edge.display,'WedgedHashBegin');
  applyTool(f,'single',{bond:edge.id},a);
  assert.equal(edge.display,'');
});

test('regular ring placement, substitution and fusion share only the intended vertices',()=>{
  for(const tool of ['ring3','ring4','ring5','ring6','ring7','ring8'] as const){
    const f=blank();
    applyTool(f,tool,{},origin);
    assert.equal(f.atoms.length,Number(tool.slice(4)));
    regular(f);
  }
  const f=blank();
  applyTool(f,'benzene',{},origin);
  assert.equal(formula(f),'C6H6');
  assert.ok(f.bonds.every(b=>b.order===1.5));
  applyTool(f,'benzene',{bond:f.bonds[0].id},origin);
  assert.equal(f.atoms.length,10);
  assert.equal(f.bonds.length,11);
  assert.equal(formula(f),'C10H8');
  regular(f);
  assert.throws(()=>applyTool(f,'ring5',{atom:f.atoms[0].id},origin),/空余价键/);
  applyTool(f,'ring5',{atom:f.atoms[3].id},origin);
  assert.equal(f.atoms.length,15);
  assert.equal(f.bonds.length,17);
  regular(f);
});

test('a saturated halogen rejects another bond; relabeling a ring vertex as F is not allowed',()=>{
  const f = parseSmiles('Fc1ccccc1');
  const fluoro = f.atoms.find(a=>a.element==='F')!;
  const ring = f.atoms.find(a=>a.element==='C')!;
  const before = cloneGraph(f);
  assert.throws(()=>applyTool(f,'single',{atom:fluoro.id},fluoro),/价键/);
  assert.throws(()=>applyTool(f,'atom-F',{atom:ring.id},ring),/价键/);
  assert.deepEqual(f,before);
});

test('delete affects only the intended atom and its incident bonds',()=>{
  const f=blank();
  applyTool(f,'ring6',{},origin);
  const [a,b]=f.atoms;
  applyTool(f,'erase',{atom:a.id},origin);
  assert.equal(f.bonds.length,4);
  assert.ok(!f.bonds.some(e=>e.from===a.id||e.to===a.id));
  assert.ok(f.atoms.includes(b));
  applyTool(f,'erase',{bond:f.bonds[0].id},origin);
  assert.equal(f.atoms.length,5);
  assert.equal(f.bonds.length,3);
});

test('moving an edge translates both endpoints, replacement clears element-specific annotations',()=>{
  const f=blank();
  applyTool(f,'single',{},origin,{x:44,y:1});
  const [a,b]=f.atoms;
  applyTool(f,'select',{bond:f.bonds[0].id},origin,{x:12,y:17});
  close(a.x,12);
  close(b.x,52);
  close(b.y,17);
  Object.assign(a,{isotope:13,hydrogenCount:3,radical:2,queryLabel:'old'});
  applyTool(f,'atom-N',{atom:a.id},origin);
  assert.equal(a.isotope,0);
  assert.equal(a.radical,0);
  assert.equal(a.hydrogenCount,undefined);
  assert.equal(a.queryLabel,undefined);
  applyTool(f,'plus',{atom:a.id},origin);
  assert.equal(a.charge,1);
  applyTool(f,'minus',{atom:a.id},origin);
  assert.equal(a.charge,0);
});

