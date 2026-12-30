// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {parseFormula,formatChemistry,molarMass} from '../src/text/formula';
import {balance} from '../src/text/balance';
import {typedSuffix,committedSuffix} from '../src/text/typing';
test('IME commit retains delimiter, checks committed word and refuses other content',()=>{
  assert.deepEqual(committedSuffix('文 H2O ','','H2O'),{from:2,insert:'H₂O '});
  assert.deepEqual(committedSuffix('H2O','','H2O'),{from:0,insert:'H₂O'});
  assert.deepEqual(committedSuffix(';delta ','','delta'),{from:0,insert:'Δ '});
  assert.equal(committedSuffix('CuSO4 ','','H2O'),null);
  assert.equal(committedSuffix('[[H2O ','','H2O'),null);
  assert.equal(committedSuffix('H2O ','',''),null);
});

function keys(text:string){
  let line='';
  for(const c of text){
    line+=c;
    const patch=typedSuffix(line);
    if(patch)line=line.slice(0,patch.from)+patch.insert;
  }
  return line;
}

test('ordinary formulas, grouped salts, hydrates and explicit ionic notation',()=>{
  const cases=[
    ['Fe2(SO4)3','Fe₂(SO₄)₃'],['K4[Fe(CN)6]','K₄[Fe(CN)₆]'],
    ['CuSO4·5H2O','CuSO₄·5H₂O'],['NH4+','NH₄⁺'],['Cl-','Cl⁻'],
    ['[Fe(CN)6]^4-','[Fe(CN)₆]⁴⁻'],['SO4^{2-}(aq)','SO₄²⁻(aq)'],
    ['2Na^+ + SO4^2- -> Na2SO4','2Na⁺ + SO₄²⁻ → Na₂SO₄']
  ];
  for(const [a,b] of cases){
    assert.equal(formatChemistry(a),b);
    assert.equal(formatChemistry(b),b);
  }
});
test('average molar mass and per-element amounts',()=>{
  const hydrate=molarMass('CuSO₄·5H₂O');
  assert.ok(Math.abs(hydrate.total-249.684)<1e-6);
  assert.deepEqual(hydrate.rows.map(r=>[r.symbol,r.count]),[['Cu',1],['S',1],['O',9],['H',10]]);
  assert.deepEqual(Object.fromEntries(parseFormula('K4[Fe(CN)6]').atoms),{K:4,Fe:1,C:6,N:6});
  assert.ok(Math.abs(molarMass('H2O').total-18.015)<1e-5);
  assert.ok(Math.abs(molarMass('C6H12O6').total-180.156)<1e-5);
  assert.equal(molarMass('NH₄⁺').formula,'NH₄⁺');
});
test('invalid, ambiguous and unsupported masses do not silently return numbers',()=>{
  for(const s of ['','2H2O','H0','Fe3+','(OH]2','Xx','NaCL','[13C]','H2.O','CuSO4·','Og','e-','(CH3)999999999','H2O\nC6','H2O + O2']){
    assert.throws(()=>molarMass(s),s);
  }
});
test('stoichiometric coefficients satisfy atom and charge conservation',()=>{
  for(const [a,b] of [
    ['Fe + O2 -> Fe2O3','4Fe + 3O₂ → 2Fe₂O₃'],
    ['C2H6+O2->CO2+H2O','2C₂H₆ + 7O₂ → 4CO₂ + 6H₂O'],
    ['H2 + O2 = H2O','2H₂ + O₂ = 2H₂O'],
    ['12H2 + 6O2 -> 12H2O','2H₂ + O₂ → 2H₂O'],
    ['N2(g) + H2(g) <=> NH3(g)','N₂(g) + 3H₂(g) ⇌ 2NH₃(g)'],
    ['CuSO4·5H2O -> CuSO4 + H2O','CuSO₄·5H₂O → CuSO₄ + 5H₂O'],
    ['Al + HCl -> AlCl3 + H2','2Al + 6HCl → 2AlCl₃ + 3H₂'],
    ['Fe^3+ + e- -> Fe^2+','Fe³⁺ + e⁻ → Fe²⁺'],
    ['MnO4^- + Fe^2+ + H^+ -> Mn^2+ + Fe^3+ + H2O','MnO₄⁻ + 5Fe²⁺ + 8H⁺ → Mn²⁺ + 5Fe³⁺ + 4H₂O'],
    ['Ag+(aq) + Cl-(aq) -> AgCl(s)','Ag⁺(aq) + Cl⁻(aq) → AgCl(s)']
  ]){
    assert.equal(balance(a),b);
    assert.equal(balance(b),b);
  }
});
test('reject incomplete, invalid or underdetermined equations',()=>{
  for(const eq of ['H2 -> H2O','Fe^2+ -> Fe^3+','C + O2 -> CO + CO2','CH4 -> C + H2 + O2','H2 +','->','H2 -> H2 -> H2','CuSO4 -> Xx','H2\n-> H2'])assert.throws(()=>balance(eq),eq);
});
test('typing uses real elements, shortcuts and delimiters',()=>{
  for(const [a,b] of [
    ['H2SO4','H₂SO₄'],['C12H22O11','C₁₂H₂₂O₁₁'],['Fe^3+','Fe³⁺'],['SO4^2-','SO₄²⁻'],
    ['H2 + O2 -> H2O','H₂ + O₂ → H₂O'],['<->','↔'],['<=>','⇌'],[';delta ','Δ '],[';eq;','⇌'],
    ['Na2(SO4)','Na₂(SO₄)'],['2H2O','2H₂O'],['CuSO4·5H2O','CuSO₄·5H₂O']
  ])assert.equal(keys(a),b);
});
test('do not rewrite inline syntax, URL paths, identifiers or incomplete shortcuts',()=>{
  for(const s of ['Q1 Test2','SampleC2',';del',';constructor ','https://host/H2O','[[Fe2O3]]','`chem:C1CCCCC1`','$H2O$','    H2O','#H2O','[H2O](link)','<!-- H2O -->'])assert.equal(keys(s),s);
  assert.equal(typedSuffix('H2','8'),null);
});
