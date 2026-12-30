// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import {strict as a} from 'node:assert';
import {parseSmiles,parseMol,writeMol} from '../src/chem';
import {structureNames} from '../src/chem/names';
const name=(s:string)=>structureNames(parseSmiles(s));
test('identical molecular formula is not an identifier',()=>{
  const left=name('CCO'),right=name('COC');
  a.equal(left.formula,right.formula);
  a.deepEqual([left.zh,left.en,right.zh,right.en],['乙醇','ethanol','甲氧基甲烷','methoxymethane']);
  a.equal(name('OCC').en,left.en);
  a.equal(name('CCC').en,'propane');
});
test('select chain, senior group, substituents and smallest locants',()=>{
  for(const [s,en,zh] of [
    ['CC(C)C','2-methylpropane','2-甲基丙烷'],
    ['CC(C)(C)C','2,2-dimethylpropane','2,2-二甲基丙烷'],
    ['CC(C)CC(O)C','4-methylpentan-2-ol','4-甲基-2-戊醇'],
    ['CC(C)O','propan-2-ol','2-丙醇'],
    ['CC(=O)O','ethanoic acid','乙酸'],
    ['CC(=O)OC','methyl ethanoate','乙酸甲酯'],
    ['CCOC(C)=O','ethyl ethanoate','乙酸乙酯'],
    ['CC(C)=O','propan-2-one','丙酮'],
    ['CC=O','ethanal','乙醛'],
    ['CC#N','ethanenitrile','乙腈'],
    ['CC(=O)N','ethanamide','乙酰胺'],
    ['ClCCl','dichloromethane','二氯甲烷'],
    ['C#CC','propyne','丙炔'],
    ['C1CCCCC1','cyclohexane','环己烷'],
    ['c1ccncc1','pyridine','吡啶'],
    ['C1CCOC1','oxolane','四氢呋喃'],
    ['Fc1ccccc1','fluorobenzene','氟苯'],
    ['ClC1=CC=CC=C1','chlorobenzene','氯苯'],
    ['Clc1ccc(F)cc1','1-chloro-4-fluorobenzene','1-氯-4-氟苯'],
    ['O=C(O)c1ccccc1','benzoic acid','苯甲酸'],
    ['Oc1ccccc1Cl','2-chlorophenol','2-氯苯酚']
  ]){
    const result=name(s);a.deepEqual([result.en,result.zh],[en,zh],s);
  }
});
test('assigned stereo is read from the graph and survives permutations and a MOL round trip',()=>{
  for(const [s,en] of [
    ['N[C@@H](C)C(=O)O','(S)-2-aminopropanoic acid'],
    ['N[C@H](C)C(=O)O','(R)-2-aminopropanoic acid'],
    ['C[C@H](O)C(=O)O','(S)-2-hydroxypropanoic acid'],
    ['F/C=C/F','(E)-1,2-difluoroethene'],
    ['F/C=C\\F','(Z)-1,2-difluoroethene'],
    ['C/C=C/C','(E)-but-2-ene']
  ]){
    const f=parseSmiles(s);const before=JSON.stringify(f);
    a.equal(structureNames(f).en,en);a.equal(JSON.stringify(f),before);
    f.atoms.reverse();f.bonds.reverse();
    a.equal(structureNames(f).en,en);
    a.equal(structureNames(parseMol(writeMol(f))).en,en);
  }
  a.equal(name('FC=CF').stereo,false);
  a.equal(name('NC(C)C(=O)O').stereo,false);
});
test('fail closed on unsupported stereo, queried, disconnected or nonstandard structures',()=>{
  for(const s of ['CCO.O','[13CH3]C','[NH4+]','C1CC2CCC1C2','CC(=O)OC(=O)C','C=C=C','CC[C@H](F)CCC','CN(C)C','[CH3]','N#N']){
    a.throws(()=>name(s),s);
  }
  const f=parseSmiles('CCO');f.atoms[0].queryLabel='R';a.throws(()=>structureNames(f));
  const t=parseSmiles('CCO');t.atoms[2].element='Cl';a.equal(structureNames(t).en,'chloroethane');
});
