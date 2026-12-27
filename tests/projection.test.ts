// SPDX-License-Identifier: MPL-2.0
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { parseMol, parseSmiles, writeSmiles } from '../src/chem';
import { checkedMol } from '../src/chem/checked';
import type { Bond } from '../src/chem/graph';
import { generate3D, verify3D } from '../src/three/conformer';
import type { XYZ } from '../src/three/conformer';
import { bestView, project2D } from '../src/three/projection';

const p = (x: number, y: number, z = 0) => ({ x, y, z });
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, a + ' vs ' + b);

test('projection • orthographic view preserves the authored centre and scale, without mutating inputs', () => {
  const f = parseSmiles('CCO');
  const pts = [p(7, 12, 1), p(10, 12, -1), p(10, 16, 2)];
  const original = JSON.stringify({ f, pts });
  const out = project2D(f, pts);
  const [a, b, c] = out.atoms;
  close(a.y, b.y);
  close(b.x, c.x);
  close(b.x - a.x, 40 * 3 / 3.5);
  close(b.y - c.y, 40 * 4 / 3.5);
  const total = (atoms: typeof f.atoms, k: 'x' | 'y') => atoms.reduce((s, a) => s + a[k], 0);
  close(total(f.atoms, 'x'), total(out.atoms, 'x'));
  close(total(f.atoms, 'y'), total(out.atoms, 'y'));
  assert.equal(out.showPerspective, false);
  assert.ok(out.atoms.every(a => a.z == null));
  out.atoms[0].x += 3;
  out.bonds[0].order = 2;
  assert.equal(JSON.stringify({ f, pts }), original);
});

test('projection • reject an edge-on bond, atom on a bond, missing and invalid coordinates', () => {
  const f = parseSmiles('CCO');
  assert.throws(() => project2D(f, [p(0, 0), p(0, 0, 1.54), p(2, 0)]), /转动/);
  assert.throws(() => project2D(f, [p(0, 0), p(1.5, 0), p(0.5, 0.01, 1)]), /转动/);
  assert.throws(() => project2D(f, [p(0, 0)]));
  assert.throws(() => project2D(f, [p(0, 0), p(NaN, 1), p(2, 0)]));
  assert.throws(() => bestView(f, [p(0, 0), p(2, 1, Infinity), p(2, 0)]));
});

test('projection • no silent correction of flipped E/Z or collapsed side bonds', () => {
  const e = parseSmiles('F/C=C/F'), z = parseSmiles('F/C=C\\F');
  const p1 = [p(-0.7, 1), p(0, 0), p(1.34, 0), p(2.04, -1)];
  const p2 = p1.slice(0, 3).concat(p(2.04, 1));
  assert.equal(writeSmiles(project2D(e, p1)), writeSmiles(e));
  assert.equal(writeSmiles(project2D(z, p2)), writeSmiles(z));
  assert.throws(() => project2D(e, p2), /双键构型/);
  assert.throws(() => project2D(z, p1), /双键构型/);
  assert.throws(() => project2D(e, p1.slice(0, 3).concat(p(2.04, 0, 1))), /共线/);
  const unknown = parseSmiles('FC=CF');
  for (const points of [p1, p2]) {
    const projected = project2D(unknown, points);
    assert.equal(writeSmiles(projected), 'FC=CF');
    assert.equal((parseMol(checkedMol(projected)).bonds[1] as Bond).doubleStereo, 'unknown');
  }
});

test('projection • a same-half-plane tripod is unsafe with one implicit H', () => {
  const f = parseSmiles('F[C@H](Cl)Br');
  const points = [p(-1, 0.5, 1), p(0, 0), p(0, 1.5, -1), p(1, 0.5, 1)];
  assert.throws(() => project2D(f, points), /手性中心/);
  const unknown = parseSmiles('FC(Cl)Br');
  const out = project2D(unknown, points);
  assert.ok(out.bonds.every(b => !b.display));
  assert.equal(writeSmiles(out), 'FC(Cl)Br');
});

test('projection • returning behind the paper changes the wedge, not the enantiomer', () => {
  const f = parseSmiles('N[C@@H](C)C(=O)O');
  const view = bestView(f, generate3D(f));
  const reverse = view.map(({ x, y, z }) => p(-x, y, -z));
  const front = project2D(f, view), back = project2D(f, reverse);
  for (const out of [front, back]) {
    assert.equal(writeSmiles(out), writeSmiles(f));
    assert.equal(writeSmiles(parseMol(checkedMol(out))), writeSmiles(f));
  }
  assert.notDeepEqual(front.bonds.map(b => b.display), back.bonds.map(b => b.display));
});

test('projection • readable chair, face-on benzene and proper rotations', () => {
  for (const input of ['C1CCCCC1', 'c1ccccc1', 'F[C@](Cl)(Br)I']) {
    const f = parseSmiles(input), xyz = generate3D(f);
    const before = JSON.stringify({ f, xyz });
    const view = bestView(f, xyz);
    verify3D(f, view);
    for (const [i, a] of xyz.entries()) {
      for (const [j, b] of xyz.entries()) {
        const u = view[i], v = view[j];
        close(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z));
      }
    }
    const depth = Math.max(...view.map(a => a.z)) - Math.min(...view.map(a => a.z));
    if (input === 'C1CCCCC1') assert.ok(depth > 1.2);
    if (input === 'c1ccccc1') assert.ok(depth < 0.35);
    assert.equal(writeSmiles(project2D(f, view)), writeSmiles(f));
    assert.equal(JSON.stringify({ f, xyz }), before);
  }
});

function rotate(points: readonly XYZ[], i: number, count: number): XYZ[] {
  const phi = 2.399963 * i, theta = Math.asin((2 * i + 1) / count - 1);
  const a = Math.cos(phi), b = Math.sin(phi), c = Math.cos(theta), d = Math.sin(theta);
  return points.map(({ x, y, z }) => p(x * a + z * b, y * c - (z * a - x * b) * d, y * d + (z * a - x * b) * c));
}

const probes = [
  "C1CCCCC1",
  "c1ccccc1",
  "N[C@@H](C)C(=O)O",
  "N[C@H](C)C(=O)O",
  "F[C@](Cl)(Br)I",
  "F[C@@](Cl)(Br)I",
  "F/C=C/F",
  "F/C=C\\F",
  "C/C=C/C=C\\F",
  "N[C@H](CO)[C@@H](F)Cl",
  "C1CC[C@@H](F)C1Cl",
  "C1[C@@H](CCO[C@@H]1C)Br",
  "F[C@@H]1CC[C@H](Br)CO1",
  "CC(=O)N[C@@H](CS)C(=O)O",
  "[C@@H](F)(Cl)Br",
  "C[C@](O)(C(=O)O)N",
  "F/C(Cl)=C(/Br)I",
  "C/C=C(/C)Br",
  "C1CC2CCC1C2",
  "c1ccc2[nH]ccc2c1",
  "CC(C)(C)OC(=O)N1CCNCC1",
  "F[C@@](CC)(OC)C(=O)O",
  "O[C@H](C)[C@@H](F)C",
  "C[C@H](F)[C@H](Cl)[C@H](Br)I",
  "F[C@@]1(Cl)CCOC1",
  "FC(Cl)(Br)I",
  "FC=CF",
  "[13CH3:8][NH3+]",
  "C/C=C/[C@H](O)F",
  "C1[C@H]2CC[C@@H]1C2",
  "C[C@](Cl)(F)[C@@](Br)(O)N"
];

test('projection • optional independent RDKit checks for 31 molecules and 73 views each',
  { skip: process.env.CHEMVIEW_TEST_RDKIT !== '1' }, t => {
    const cases: { s: string; i: number; mol: string; smiles: string }[] = [];
    let rejected = 0;
    for (const s of probes) {
      const f = parseSmiles(s), xyz = generate3D(f), best = bestView(f, xyz);
      for (let i = -1; i < 72; i++) {
        const v = i === -1 ? best : rotate(xyz, i, 72);
        verify3D(f, v);
        let out;
        try { out = project2D(f, v); }
        catch (e) {
          if (i === -1 || !(e instanceof Error) || !e.message.includes('转动')) throw e;
          rejected++;
          continue;
        }
        cases.push({ s, i, mol: checkedMol(out), smiles: writeSmiles(out) });
      }
    }
    const script = [
      'from rdkit import Chem,rdBase',
      'import json,sys',
      'xs=json.load(sys.stdin)',
      'bad=[]',
      'for x in xs:',
      '    before=Chem.MolToSmiles(Chem.MolFromSmiles(x["s"]),isomericSmiles=True)',
      '    smi=Chem.MolToSmiles(Chem.MolFromSmiles(x["smiles"]),isomericSmiles=True)',
      '    saved=Chem.MolFromMolBlock(x["mol"])',
      '    after=Chem.MolToSmiles(saved,isomericSmiles=True) if saved else None',
      '    if before!=after or before!=smi: bad.append([x["s"],x["i"],before,after,smi])',
      'print(json.dumps(dict(rdkit=rdBase.rdkitVersion,total=len(xs),bad=bad)))',
    ].join('\n');
    const run = spawnSync('python', ['-B', '-X', 'utf8', '-c', script], {
      input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024,
    });
    assert.equal(run.status, 0, run.stderr);
    const { rdkit, total, bad } = JSON.parse(run.stdout);
    t.diagnostic('RDKit ' + rdkit + ' checked ' + total + ' projected SMILES and MOL pairs; ' + rejected + ' unsafe views rejected');
    assert.equal(total + rejected, probes.length * 73);
    assert.deepEqual(bad, []);
  });
