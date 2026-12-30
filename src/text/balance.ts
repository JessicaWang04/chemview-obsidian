// SPDX-License-Identifier: MPL-2.0
import {arrowRe,arrows,label,parseSide} from './formula';

function gcd(a:bigint,b:bigint){
  if(a<0n)a=-a;
  if(b<0n)b=-b;
  while(b)[a,b]=[b,a%b];
  return a;
}
function reduce(row:bigint[]){
  const g=row.reduce(gcd,0n);
  return g>1n?row.map(v=>v/g):row;
}
function fail():never{
  throw Error(label('No unique positive balance. Check missing species, charges or independent reactions.',
    '无法得到唯一的正整数配平。请检查反应物、产物、电荷，或拆开多个反应。'));
}

/** Integer row reduction. Only a one-dimensional positive null space is an unambiguous balance. */
export function balance(text:string){
  if(text.length>1024||/[\r\n]/.test(text))fail();
  const arrowsFound=text.match(arrowRe);
  if(arrowsFound?.length!==1)throw Error(label('Use one arrow, e.g. Fe + O2 -> Fe2O3.','请使用一个箭头，例如 Fe + O2 -> Fe2O3。'));
  const arrow=arrowsFound[0];
  const [lhs,rhs]=text.split(arrow);
  const left=parseSide(lhs),right=parseSide(rhs);
  const species=[...left,...right],n=species.length;
  const keys=new Set(species.flatMap(f=>[...f.atoms.keys()]));
  if(!keys.size)fail();
  const matrix=[...keys,'charge'].map(k=>species.map((f,j)=>
    BigInt((k==='charge'?f.charge:f.atoms.get(k)??0)*(j<left.length?1:-1))));
  const rows=matrix.map(reduce);
  const pivots:number[]=[];
  for(let col=0;col<n;col++){
    const r=pivots.length, swap=rows.findIndex((row,i)=>i>=r&&row[col]!==0n);
    if(swap<0)continue;
    [rows[r],rows[swap]]=[rows[swap],rows[r]];
    const p=rows[r][col];
    for(let i=0;i<rows.length;i++){
      const q=rows[i][col];if(i===r||q===0n)continue;
      const g=gcd(p,q);
      rows[i]=reduce(rows[i].map((v,j)=>v*(p/g)-rows[r][j]*(q/g)));
    }
    pivots.push(col);
  }
  if(pivots.length!==n-1)fail();
  const free=species.findIndex((_,i)=>!pivots.includes(i));
  const multiple=pivots.reduce((m,c,i)=>{
    const v=rows[i][c],d=v<0n?-v:v;
    return m/gcd(m,d)*d;
  },1n);
  const sol=species.map(()=>multiple);
  pivots.forEach((c,i)=>{sol[c]=-rows[i][free]*multiple/rows[i][c]});
  const coefficients=reduce(sol);
  if(coefficients.some(v=>v<=0n||v>1000000n))fail();
  if(matrix.some(row=>row.reduce((sum,v,i)=>sum+v*coefficients[i],0n)!==0n))fail();
  const list=species.map((s,i)=>(coefficients[i]===1n?'':String(coefficients[i]))+s.pretty);
  return [list.slice(0,left.length).join(' + '),arrows[arrow]??arrow,list.slice(left.length).join(' + ')].join(' ');
}
