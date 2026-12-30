// SPDX-License-Identifier: MPL-2.0
import {elements} from '../lab/elements';
import {english} from '../i18n';

const weights = new Map(elements.map(([symbol,,,weight])=>[symbol,weight]));
const sub='₀₁₂₃₄₅₆₇₈₉', sup='⁰¹²³⁴⁵⁶⁷⁸⁹';
export const subscripts=(s:string)=>s.replace(/\d/g,d=>sub[Number(d)]);
export const superscripts=(s:string)=>s.replace(/\d/g,d=>sup[Number(d)]).replace(/\+/g,'⁺').replace(/[-−]/g,'⁻');
export const plainDigits=(s:string)=>s.replace(/[₀-₉]/g,d=>String(sub.indexOf(d)));
export const label=(en:string,zh:string)=>english()?en:zh;
function invalid():never{
  throw Error(label('Check the formula. Use Fe^3+ for a charge and · for a hydrate.','请检查化学式。电荷写作 Fe^3+，结晶水用 · 分隔。'));
}
function bounded(n:number){
  if(!Number.isSafeInteger(n)||n<1||n>1000000)invalid();
  return n;
}
export type Species={atoms:Map<string,number>;charge:number;pretty:string};
function amount(raw:string){
  if(raw.startsWith('0'))invalid();
  return raw?bounded(Number(raw)):1;
}

/** Counts elements without guessing bonding, salt form, isotope abundances or oxidation state. */
export function parseFormula(input:string):Species {
  let s=input.trim();
  if(!s||s.length>256)invalid();
  const state=/\((?:aq|s|l|g)\)$/i.exec(s)?.[0]??'';
  s=s.slice(0,s.length-state.length).trimEnd().replace(/−/g,'-')
    .replace(/\^\{(\d*[+-])\}$/,'^$1')
    .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]*)([⁺⁻])$/,(_,digits:string,sign:string)=>
      '^'+[...digits].map(d=>sup.indexOf(d)).join('')+(sign==='⁺'?'+':'-'));
  const chargeToken=/\^(\d*)([+-])$/.exec(s);
  let charge=0;
  if(chargeToken){
    charge=amount(chargeToken[1])*(chargeToken[2]==='+'?1:-1);
    s=s.slice(0,chargeToken.index);
  }else if(/[+-]$/.test(s)){
    if(/^[A-Z][a-z]?\d+[+-]$/.test(s))invalid(); // e.g. Fe3+ vs O2+
    charge=s.endsWith('+')?1:-1;
    s=s.slice(0,-1);
  }
  const suffix=charge?superscripts((Math.abs(charge)===1?'':String(Math.abs(charge)))+(charge>0?'+':'-')):'';
  if(s==='e'&&charge===-1)return {atoms:new Map(),charge,pretty:'e⁻'+state};
  const atoms=new Map<string,number>();
  const parts=plainDigits(s).split(/[·⋅*]/);
  const rendered=parts.map((part,index)=>{
    let p=0;
    const number=()=>{
      const digits=/^\d+/.exec(part.slice(p))?.[0]??'';
      p+=digits.length;
      return amount(digits);
    };
    const factor=index?number():1;
    const body=part.slice(p);
    function group(end:string,depth:number):Map<string,number>{
      if(depth>10)invalid();
      const out=new Map<string,number>();
      while(p<part.length&&part[p]!==end){
        let items:Map<string,number>;
        const open=part[p];
        if(open==='('||open==='['){
          p++;
          items=group(open==='('?')':']',depth+1);
        }else{
          const sym=/^[A-Z][a-z]?/.exec(part.slice(p))?.[0];
          if(!sym||!weights.has(sym))invalid();
          p+=sym.length;items=new Map([[sym,1]]);
        }
        const mult=number();
        for(const [k,v] of items)out.set(k,bounded((out.get(k)??0)+mult*v));
      }
      if(!out.size||(end&&part[p++]!==end))invalid();
      return out;
    }
    for(const [k,v] of group('',0))atoms.set(k,bounded((atoms.get(k)??0)+factor*v));
    return (index&&factor!==1?String(factor):'')+subscripts(body);
  });
  return {atoms,charge,pretty:rendered.join('·')+suffix+state};
}

export function molarMass(text:string){
  const f=parseFormula(text);
  if(!f.atoms.size)invalid();
  const rows=[...f.atoms].map(([symbol,count])=>{
    const weight=weights.get(symbol);
    if(weight==null)throw Error(label('No standard atomic weight for ','没有标准原子量：')+symbol);
    return {symbol,count,weight,mass:weight*count};
  });
  return {formula:f.pretty,rows,total:rows.reduce((m,r)=>m+r.mass,0)};
}

export const arrows:Record<string,string>={'<=>':'⇌','<->':'↔','->':'→','<-':'←','=>':'⇒'};
export const symbols:Record<string,string>={
  'eq':'⇌','rev':'↔','to':'→','left':'←','retro':'⇒','up':'↑','down':'↓','dot':'·',
  'delta':'Δ','deg':'°C','pm':'±','mu':'µ','alpha':'α','beta':'β','gamma':'γ','shift':'δ','lambda':'λ','nu':'ν'
};
export const arrowRe=/<=>|<->|->|<-|=>|→|←|⇌|↔|⇒|⟶|⇄|=/g;

export function parseSide(s:string){
  // Keep + on charged ions. A separator may be adjacent to a neutral species.
  const parts=s.trim().split(/\+(?!\s*(?:\+|$|\((?:aq|g|s|l)\)))/i);
  if(parts.length>16||!parts.length)invalid();
  return parts.map(v=>{
    const body=v.trim();
    const coeff=/^(\d+)\s*/.exec(body);
    if(coeff)amount(coeff[1]);
    return {coefficient:coeff?.[1]??'',...parseFormula(body.slice(coeff?.[0].length??0))};
  });
}
export function formatChemistry(s:string){
  if(s.length>1024)invalid();
  const tokens=s.trim().split(/(<=>|<->|->|<-|=>|→|←|⇌|↔|⇒|⟶|⇄|=)/);
  if(tokens.length>3)invalid();
  return tokens.map((part,i)=>i===1?(arrows[part]??part):parseSide(part)
    .map(f=>f.coefficient+f.pretty).join(' + ')).join(' ');
}
