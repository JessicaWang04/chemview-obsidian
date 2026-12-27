// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemAtom, ChemBond, ChemFragment } from '../models/ChemDocument';
import { implicitH } from '../chem';
import { distance } from './graph';

export function svg<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string,string|number> = {}): SVGElementTagNameMap[K] {
  const el = createSvg(name);
  for (const key of Object.keys(attrs)) el.setAttribute(key, String(attrs[key]));
  return el;
}

type Label = { text: string; left: number; right: number; above: number; below: number };
export interface Box { x: number; y: number; width: number; height: number }

function label(atom: ChemAtom, neighbours: ChemAtom[], order: number, scale = 1): Label | null {
  if (atom.element === 'C' && neighbours.length > 0 && !atom.isotope && !atom.charge && !atom.radical &&
      !atom.queryLabel && atom.nodeType === 'Element' &&
      (atom.hydrogenCount == null || atom.hydrogenCount === implicitH({...atom,hydrogenCount:undefined},order))) return null;
  const element = atom.queryLabel || atom.element;
  const count = !atom.queryLabel && atom.nodeType === 'Element' ? implicitH(atom, order) : 0;
  const digits = (n: number, alphabet: string) => String(n).replace(/\d/g, d => alphabet[Number(d)]);
  const hydrogens = count > 0 ? 'H' + (count > 1 ? digits(count, '₀₁₂₃₄₅₆₇₈₉') : '') : '';
  const isotope = atom.isotope ? digits(atom.isotope, '⁰¹²³⁴⁵⁶⁷⁸⁹') : '';
  const charge = (Math.abs(atom.charge) > 1 ? digits(Math.abs(atom.charge), '⁰¹²³⁴⁵⁶⁷⁸⁹') : '') +
    (atom.charge > 0 ? '⁺' : atom.charge < 0 ? '⁻' : '');
  const radical = atom.radical ? (atom.radical === 2 ? '•' : '••') : '';
  const hLeft = neighbours.length
    ? neighbours.reduce((dx,a) => dx + a.x - atom.x, 0) > 0.2
    : !atom.charge && ['O','S','F','Cl','Br','I'].includes(element);
  const start = hLeft ? hydrogens + isotope : isotope;
  const end = (hLeft ? '' : hydrogens) + charge + radical;
  const half = (element.length * 8 + 3) / 2;
  return {
    text: start + element + end,
    left: (half + start.length * 8.5)*scale, right: (half + end.length * 8.5)*scale, above: 10*scale, below: 10*scale,
  };
}

function clip(l: Label | null | undefined, x: number, y: number) {
  if (!l) return 0;
  return Math.min((x < 0 ? l.left : l.right) / Math.abs(x), (y < 0 ? l.above : l.below) / Math.abs(y)) + 2;
}

// Estimate the interior side using the shortest alternate path around this bond.
function ringSide(a: ChemAtom, b: ChemAtom, neighbours: Map<string,ChemAtom[]>) {
  const seen = new Set([a.id]);
  const queue = [{ atom: a, depth: 0, side: 0 }];
  for (let i = 0; i < queue.length; i++) {
    const {atom, depth, side} = queue[i];
    if (depth > 12) break;
    for (const n of neighbours.get(atom.id) ?? []) {
      if (n === b) { if (depth > 0) return Math.sign(side); continue; }
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      queue.push({ atom:n, depth:depth+1, side:side+(b.x-a.x)*(n.y-a.y)-(b.y-a.y)*(n.x-a.x) });
    }
  }
  return 0;
}

function bondGlyph(bond: ChemBond, a: ChemAtom, b: ChemAtom, labels: Map<string,Label|null>, neighbours: Map<string,ChemAtom[]>, weight: number) {
  const g = svg('g',{'data-bond-id':bond.id,'stroke-linecap':'round',stroke:'currentColor','stroke-width':weight,fill:'none'});
  const d = distance(a,b);
  if (!d) return g;
  const x = (b.x-a.x)/d, y = (b.y-a.y)/d;
  const cutA = Math.min(clip(labels.get(a.id),x,y),d*0.43);
  const cutB = Math.min(clip(labels.get(b.id),-x,-y),d*0.43);
  const length = d-cutA-cutB;
  g.setAttribute('transform', `matrix(${x} ${y} ${-y} ${x} ${a.x+cutA*x} ${a.y+cutA*y})`);
  const line = (offset = 0, inset = 0, dash = '') => {
    const el = svg('line',{x1:inset,x2:length-inset,y1:offset,y2:offset});
    if (dash) el.setAttribute('stroke-dasharray',dash);
    g.append(el);
  };
  if (/^(Wedge|WedgedHash|Hash)(Begin|End)?$/.test(bond.display)) {
    const reverse = bond.display.endsWith('End');
    const tip = reverse ? length : 0, base = length-tip;
    if (bond.display.includes('Hash')) {
      const n = Math.max(3, Math.round(length / 4.2));
      for (let i=0; i<=n; i++) {
        const u = tip + (base-tip)*i/n, w = 0.12 + 3.5*i/n;
        g.append(svg('line',{x1:u,x2:u,y1:-w,y2:w}));
      }
    } else {
      g.append(svg('polygon',{points:`${tip},-0.55 ${base},-4.4 ${base},4.4 ${tip},0.55`,fill:'currentColor',stroke:'none'}));
    }
  } else if (bond.order === 2 && 'doubleStereo' in bond && bond.doubleStereo === 'unknown') {
    g.append(svg('path',{d:`M0 -2.5L${length} 2.5 M0 2.5L${length} -2.5`}));
  } else if (bond.order === 1.5 || bond.order === 2) {
    const side = ringSide(a,b,neighbours);
    if (side || bond.order === 1.5) {
      line();
      line((side || 1)*5.2,Math.min(4,length/6),bond.order === 1.5 ? '4 3' : '');
    } else { line(-2.5); line(2.5); }
  } else if (bond.order === 3) {
    line(); line(-4.7); line(4.7);
  } else if (/Wavy|Either/.test(bond.display)) {
    let d = 'M0 0';
    for(let i=0;i<8;i++) d += `q${length/16} ${i%2 ? -4 : 4} ${length/8} 0`;
    g.append(svg('path',{d}));
  } else {
    if (bond.display === 'Bold') g.setAttribute('stroke-width','4.5');
    line(0,0,bond.display === 'Dash' ? '4 3' : '');
  }
  return g;
}

/** Reusable single-fragment plot. All labels enter the DOM as text. */
export function plot(f: ChemFragment, inline = false): {layer: SVGGElement; box: Box} {
  const layer = svg('g', {class:'cv-structure'});
  const byId = new Map(f.atoms.map(a=>[a.id,a]));
  const neighbours = new Map<string,ChemAtom[]>(), sums = new Map<string,number>();
  const labels = new Map<string,Label|null>();
  for (const a of f.atoms) neighbours.set(a.id,[]);
  for (const bond of f.bonds) {
    const a = byId.get(bond.from), b = byId.get(bond.to);
    if (!a || !b) continue;
    neighbours.get(a.id)!.push(b);
    neighbours.get(b.id)!.push(a);
    for (const v of [a,b]) sums.set(v.id,(sums.get(v.id) ?? 0)+bond.order);
  }
  const style = inline ? inlineStyle(f,neighbours,sums) : {size:1,weight:1.8};
  const circles = inline ? aromaticCircles(f, layer, style.weight) : undefined;
  let x = Infinity, y = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const a of f.atoms) {
    const l = label(a,neighbours.get(a.id)!,sums.get(a.id) ?? 0,style.size);
    labels.set(a.id,l);
    x = Math.min(x,a.x-(l?.left ?? 0)); y = Math.min(y,a.y-(l?.above ?? 0));
    maxX = Math.max(maxX,a.x+(l?.right ?? 0)); maxY = Math.max(maxY,a.y+(l?.below ?? 0));
  }
  for (const bond of f.bonds) {
    const a = byId.get(bond.from), b = byId.get(bond.to);
    const line = circles?.has(bond.id) ? {...bond, order:1} : bond;
    if (a && b) layer.append(bondGlyph(line,a,b,labels,neighbours,style.weight));
  }
  for (const a of f.atoms) {
    const l = labels.get(a.id);
    const g = svg('g',{'data-atom-id':a.id,'data-element':a.element,transform:`translate(${a.x} ${a.y})`});
    g.append(svg('circle',{r:8,fill:'transparent'}));
    if (l) {
      const text = svg('text',{x:(l.right-l.left)/2,y:0,'dominant-baseline':'central','text-anchor':'middle',
        fill:'currentColor','font-family':'Arial, Helvetica, sans-serif','font-size':16*style.size,'font-weight':inline ? 600 : 500});
      text.textContent = l.text;
      g.append(text);
    }
    layer.append(g);
  }
  const pad = inline ? 5 : 10;
  if (inline && maxY-y<30) { const cy = (y+maxY)/2; y=cy-15; maxY=cy+15; }
  const box = f.atoms.length ? {x:x-pad,y:y-pad,width:maxX-x+2*pad,height:maxY-y+2*pad} : {x:-40,y:-20,width:80,height:40};
  return {layer,box};
}

function moleculeSvg(f: ChemFragment, inline: boolean): SVGSVGElement {
  const {layer,box:b} = plot(f, inline);
  const el = svg('svg',{class:'cv-molecule',viewBox:`${b.x} ${b.y} ${b.width} ${b.height}`,
    width:Math.ceil(b.width),height:Math.ceil(b.height),role:'img',
    'aria-label':`${tr("分子结构，")}${f.atoms.length}${tr(" 个原子，")}${f.bonds.length}${tr(" 条键")}`});
  el.append(layer);
  return el;
}

export function renderMolecule(f: ChemFragment): SVGSVGElement {
  return moleculeSvg(f, false);
}

/** Inline view only: rotate the entire graph. No reflection or per-bond edits. */
export function renderInline(f: ChemFragment,keepOrientation=false): SVGSVGElement {
  return moleculeSvg(keepOrientation ? f : orientInline(f), true);
}

// Pick the smallest scale penalty in an approximately 140 × 36 px inline slot.
// Include a margin for non-carbon glyphs, so a halogen preferentially sits at
// the end of the drawing instead of below a tilted six-ring.
export function orientInline(f: ChemFragment): ChemFragment {
  if (f.atoms.length < 2 || f.atoms.length > 160) return f;
  let best = Infinity, angle = 0;
  for (let step=-18; step<=18; step++) {
    const theta = step*Math.PI/36, cos = Math.cos(theta), sin = Math.sin(theta);
    let x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity, low=Infinity, high=-Infinity;
    for (const a of f.atoms) {
      const r = a.element==='C' && !a.isotope && !a.charge ? 0 : 16;
      const x = cos*a.x - sin*a.y, y = sin*a.x + cos*a.y;
      low=Math.min(low,y); high=Math.max(high,y);
      x0=Math.min(x0,x-r); x1=Math.max(x1,x+r);
      y0=Math.min(y0,y-r); y1=Math.max(y1,y+r);
    }
    const cost = Math.max((x1-x0+10)/140,(y1-y0+10)/36)
      + 0.002*(high-low) + 0.0001*Math.abs(step);
    if (cost < best) { best=cost; angle=theta; }
  }
  const c=Math.cos(angle),s=Math.sin(angle);
  return {...f,atoms:f.atoms.map(a=>({...a,x:c*a.x-s*a.y,y:s*a.x+c*a.y}))};
}

function inlineStyle(f: ChemFragment, adj: Map<string,ChemAtom[]>, sums: Map<string,number>) {
  let y0=Infinity,y1=-Infinity;
  const tagged: { a:ChemAtom; l:Label }[] = [];
  for (const a of f.atoms) {
    y0=Math.min(y0,a.y); y1=Math.max(y1,a.y);
    const l=label(a,adj.get(a.id)!,sums.get(a.id) ?? 0);
    if (l) tagged.push({a,l});
  }
  // Never inflate a label through the next atom. For large graphs leave the
  // authored placement intact and rely on the expanded preview for details.
  let size = f.atoms.length>160 ? 1 : Math.min(1.85,Math.max(1,(y1-y0+10)/46));
  if (size>1) {
    const byAtom=new Map(tagged.map(q=>[q.a,q.l]));
    for (const {a,l} of tagged) for (const b of f.atoms) {
      if (a===b) continue;
      const r=byAtom.get(b);
      const width = b.x>a.x ? l.right+(r?.left ?? 0) : l.left+(r?.right ?? 0);
      const height = l.above+(r?.above ?? 0);
      size=Math.min(size,Math.max(Math.abs(a.x-b.x)/(width+4),Math.abs(a.y-b.y)/(height+4)));
    }
  }
  return {size:Math.max(1,size),weight:Math.min(3.05,Math.max(2,(y1-y0+10)/29))};
}

// Only substitute a circle for a single, regular, isolated aromatic six-cycle.
// Fused systems and non-six rings keep their per-edge representation.
function aromaticCircles(f: ChemFragment, layer: SVGGElement, weight: number): Set<string> {
  const byId=new Map(f.atoms.map(a=>[a.id,a]));
  const adj=new Map<string,ChemBond[]>(), seen=new Set<string>(), done=new Set<string>();
  for (const b of f.bonds) if (b.order===1.5) for (const id of [b.from,b.to]) {
    if (!adj.has(id)) adj.set(id,[]);
    adj.get(id)!.push(b);
  }
  for (const id of adj.keys()) {
    if (seen.has(id)) continue;
    const ids=new Set([id]), edges=new Set<string>(), pts:ChemAtom[]=[];
    let regular=true;
    for (const key of ids) {
      seen.add(key);
      const a=byId.get(key), bonds=adj.get(key)!;
      if (a) pts.push(a);
      if (bonds.length!==2) regular=false;
      for (const b of bonds) { ids.add(b.from); ids.add(b.to); edges.add(b.id); }
    }
    if (!regular || pts.length!==6 || edges.size!==6) continue;
    const x=pts.reduce((s,p)=>s+p.x,0)/6, y=pts.reduce((s,p)=>s+p.y,0)/6;
    const radii=pts.map(p=>distance({x,y},p)), radius=Math.min(...radii);
    if (radius<10 || Math.max(...radii)>1.15*radius) continue;
    layer.append(svg('circle',{cx:x,cy:y,r:radius*0.54,fill:'none',stroke:'currentColor','stroke-width':weight}));
    edges.forEach(k=>done.add(k));
  }
  return done;
}

