// SPDX-License-Identifier: MPL-2.0
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import type { XYZ } from '../src/three/conformer';
import type { ChemFragment } from '../src/models/ChemDocument';
import { makeScene, Orientation } from '../src/three/viewScene';
import { Surface } from '../src/three/viewRaster';
import type { Ball } from '../src/three/viewRaster';
import { atom,bond } from '../src/chem/graph';

const center = {x:0,y:0,z:0};
const close = (a:number,b:number,e=1e-7) => assert.ok(Math.abs(a-b)<e,`${a} vs ${b}`);
const vec = (a:XYZ,b:XYZ) => ({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const dot = (a:XYZ,b:XYZ) => a.x*b.x+a.y*b.y+a.z*b.z;
const dist = (a:XYZ,b:XYZ) => Math.sqrt(dot(vec(a,b),vec(a,b)));
const sample = (names:string[],edges:number[][]):ChemFragment=>({
  atoms:names.map((s,i)=>atom(String(i),s)),
  bonds:edges.map(([a,b,n],i)=>bond('b'+i,String(a),String(b),n)),
  showPerspective:false,
});

test('camera applies a proper rotation around an off-origin pivot, preserving signed volume',()=>{
  const p=[{x:10,y:5,z:-40},{x:13,y:5,z:-40},{x:10,y:7,z:-40},{x:10,y:5,z:-36}];
  const pose=new Orientation();
  for(let i=0;i<2000;i++) pose.turn(0.021,0.034,-0.01);
  const q=p.map(a=>pose.apply(a,p[0]));
  assert.deepEqual(q[0],p[0]);
  const a=vec(q[1],q[0]), b=vec(q[2],q[0]), c=vec(q[3],q[0]);
  close(a.x*(b.y*c.z-b.z*c.y) - a.y*(b.x*c.z-b.z*c.x) + a.z*(b.x*c.y-b.y*c.x),24);
  for(let i=0;i<4;i++) for(let j=0;j<i;j++) close(dist(q[i],q[j]),dist(p[i],p[j]));
});

test('camera right and down drags move the nearest atom right and down on screen',()=>{
  const front={x:0,y:0,z:1};
  const x=new Orientation(), y=new Orientation();
  x.turn(0,Math.PI/2); y.turn(Math.PI/2,0);
  close(x.apply(front,center).x,1);
  close(y.apply(front,center).y,-1);
});

test('display hydrogens are tetrahedral and detached from the input graph',()=>{
  const f=sample(['C'],[]), points=[{...center}], before=JSON.stringify(f);
  const scene=makeScene(f,points);
  assert.equal(scene.count,1);
  assert.equal(scene.elements.join(''),'CHHHH');
  assert.equal(scene.bonds.length,4);
  for(let i=1;i<=4;i++){
    const p=scene.points[i];
    close(dist(p,center),1.09);
    for(let j=1;j<i;j++) close(dot(p,scene.points[j])/(1.09**2),-1/3);
  }
  scene.points[0].x=99;
  assert.deepEqual(points,[center]);
  assert.equal(JSON.stringify(f),before);
});

test('explicit H is counted once, linear and trigonal ligands retain their geometry',()=>{
  const acetylene=makeScene(sample(['C','C','H'],[[0,1,3],[1,2,1]]),[center,{x:1.2,y:0,z:0},{x:2.29,y:0,z:0}]);
  assert.equal(acetylene.elements.join(''),'CCHH');
  close(acetylene.points[3].x,-1.09);
  const alkene=makeScene(sample(['C','C'],[[0,1,2]]),[center,{x:1.34,y:0,z:0}]);
  assert.equal(alkene.elements.length,6);
  for(const p of alkene.points.slice(2)) close(Math.abs(p.x-0.67),0.67+1.09/2);
});

test('scene rejects invalid coordinates, duplicate IDs and missing bond endpoints',()=>{
  const f=sample(['C','O'],[[0,1,1]]);
  assert.throws(()=>makeScene(f,[center]),/数量/);
  assert.throws(()=>makeScene(f,[center,{...center,z:Infinity}]),/有限/);
  f.atoms[1].id='0';
  assert.throws(()=>makeScene(f,[center,center]),/重复/);
  f.atoms[1].id='2';
  assert.throws(()=>makeScene(f,[center,center]),/端点/);
});

test('aromatic guide follows the rest of the ring; primary amide hydrogens stay in its plane',()=>{
  const ring=Array.from({length:6},(_,i)=>({x:1.4*Math.cos(i*Math.PI/3),y:1.4*Math.sin(i*Math.PI/3),z:0}));
  const benzene=makeScene(sample(ring.map(()=>'C'),ring.map((_,i)=>[i,(i+1)%6,1.5])),ring);
  assert.equal(benzene.elements.length,12);
  for(const e of benzene.bonds.slice(0,6)) {
    assert.equal(e.interior?.length,4);
    assert.ok(!e.interior?.includes(e.from) && !e.interior?.includes(e.to));
  }
  const f=sample(['N','C','O'],[[0,1,1],[1,2,2]]);
  const amide=makeScene(f,[center,{x:1.4,y:0,z:0},{x:2,y:1,z:0}]);
  assert.equal(amide.elements.length,6);
  close(amide.points[3].z,0);
  close(amide.points[4].z,0);
});

const ball = (x:number,y:number,z:number,color:number):Ball=>({x,y,z,r:8,color,text:'C'});
const frame = () => new Surface(81,81,new Uint8ClampedArray(81*81*4));
function pixel(surface:Surface,x:number,y:number) {
  const i=(surface.width*y+x)*4;
  return Array.from(surface.data.slice(i,i+4));
}

test('depth buffer resolves crossed bonds and front atoms independently of drawing order',()=>{
  const horizontal=[ball(10,40,0,0xe33221),ball(70,40,0,0xe33221)] as const;
  const vertical=[ball(40,10,18,0x264ae0),ball(40,70,18,0x264ae0)] as const;
  const a=frame(), b=frame();
  a.cylinder(...horizontal,4,0);
  a.cylinder(...vertical,4,0);
  b.cylinder(...vertical,4,0);
  b.cylinder(...horizontal,4,0);
  assert.deepEqual(a.data,b.data);
  const [r,,blue]=pixel(a,40,40);
  assert.ok(blue>r);
  const behind=ball(40,40,-11,0x3ab357), near=ball(40,40,26,0x3ab357);
  a.sphere(behind);
  assert.ok(!a.visible(behind));
  assert.deepEqual(pixel(a,40,40),pixel(b,40,40));
  a.sphere(near);
  const [r1,g1,b1]=pixel(a,40,40);
  assert.ok(g1>r1 && g1>b1 && a.visible(near));
  assert.equal(pixel(a,1,1)[3],0);
});

test('ball radii stay constant across depth, zoom only affects projection, theme changes carbon shade',()=>{
  const scene=makeScene(sample(['C','C'],[[0,1,1]]),[{x:0.5,y:0.1,z:0.7},{x:-0.5,y:-0.1,z:-0.7}]);
  const snapshot=JSON.stringify(scene);
  const panel=frame(), pose=new Orientation();
  const light=panel.draw(scene,pose,1,false,false);
  close(light[0].r,light[1].r);
  const dark=panel.draw(scene,pose,2,false,true);
  assert.notEqual(light[0].color,dark[0].color);
  close(dark[0].r,light[0].r*2);
  assert.equal(panel.draw(scene,pose,1,true,false).length,8);
  assert.equal(JSON.stringify(scene),snapshot);
});

