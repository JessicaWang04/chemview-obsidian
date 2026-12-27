// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import type { ChemFragment, Point } from '../models/ChemDocument';
import { layout } from '../chem';
import { applyTool, cloneGraph, distance, EditHistory, hitTest, isBondTool } from './graph';
import type { Hit, Tool } from './graph';
import { plot, svg } from './render';
import type { Box } from './render';
import { makeButton, primary, secondary } from './tools';
import type { Action } from './tools';
import {graft,groups,transform,Op,selectedMolecules} from '../lab/operations';

export { renderMolecule, renderInline } from './render';

interface Drag {
  id: number;
  start: Point;
  screen: Point;
  origin: Point;
  radius: number;
  hit: Hit;
  tool: Tool;
}

const mid = (a: Point,b: Point): Point => ({x:(a.x+b.x)/2, y:(a.y+b.y)/2});
const zero = (): Point => ({x:0,y:0});
const clamp = (v: number) => Math.max(0.06,Math.min(v,6));

function div(cls: string) {
  const el = createDiv();
  el.className = cls;
  return el;
}

/** A document-local drawing surface. No clipboard, file handling or keyboard
 * listeners outside the component. All graph exchange is by detached copies. */
export class Sketchpad {
  private range=new Set<string>();
  private boxing=false;
  private readonly boxMarks=svg('g', {class:'cv-marks'});
  element(symbol:string){
    this.command(('atom-'+symbol) as Tool);this.hint.textContent=tr('点击放置 ')+symbol;
    this.notice.textContent=tr('已选 ')+symbol+tr('，点击原子替换或点击空白放置');
  }
  group(name:keyof typeof groups){this.setGraph(graft(this.getGraph(),name,this.selected.atom))}
  modify(op:Op){
    const b=this.graph.bonds.find(b=>b.id===this.selected.bond);
    const id=this.selected.atom??b?.from;
    this.setGraph(transform(this.getGraph(),op,id?new Set([id]):this.range))
  }
  boxSelect(){
    this.command('select');this.boxing=true;
    this.notice.textContent=tr('拖框选中完整分子，再点复制或变换');
  }
  private clearRange(){this.boxing=false;this.range.clear();this.boxMarks.replaceChildren()}
  private readonly root = div('cv-sketch');
  private readonly area = div('cv-canvas');
  private readonly stage = svg('svg',{class:'cv-stage',tabindex:0,role:'application','aria-label':tr('结构画布，拖动画键，空格拖动平移')});
  private readonly world = svg('g');
  private readonly marks = svg('g',{class:'cv-marks'});
  private readonly extra = div('cv-extra');
  private readonly hint = div('cv-draw-hint');
  private readonly notice = div('cv-draw-notice');
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly history: EditHistory;
  private readonly observer: ResizeObserver;
  private readonly pointers = new Map<number,Point>();
  private graph: ChemFragment;
  private layer = svg('g');
  private box!: Box;
  private selected: Hit = {};
  private tool: Tool = 'single';
  private drag?: Drag;
  private pinch?: { distance: number; scale: number; anchor: Point };
  private space = false;
  private width = 0;
  private height = 0;
  private scale = 1;
  private offset = zero();
  private ready = false;

  constructor(host: HTMLElement, initial: ChemFragment, private readonly onChange: (f:ChemFragment)=>void) {
    this.history = new EditHistory(initial);
    this.graph = this.history.snapshot();
    this.world.append(this.layer,this.marks,this.boxMarks);
    this.stage.append(this.world);
    this.notice.setAttribute('role','status');
    this.hint.textContent = tr('点击生成单键，或选择下方工具');
    this.area.append(this.stage,this.hint,this.notice);
    const bar = div('cv-toolrow');
    const strip = div('cv-tools');
    bar.setAttribute('role','toolbar');
    bar.setAttribute('aria-label',tr('结构绘图'));
    bar.append(strip);
    for (const entry of [...primary,...secondary]) {
      const btn = makeButton(entry);
      const id = entry[0];
      this.buttons.set(id,btn);
      btn.addEventListener('click',() => this.command(id));
      if (id === 'more') bar.append(btn);
      else (primary.includes(entry) ? strip : this.extra).append(btn);
    }
    this.extra.hidden = true;
    this.root.append(this.area,this.extra,bar);
    host.append(this.root);
    this.stage.addEventListener('pointerdown',e=>this.down(e));
    this.stage.addEventListener('pointermove',e=>this.move(e));
    this.stage.addEventListener('pointerup',e=>this.up(e));
    this.stage.addEventListener('pointercancel',()=>this.cancel());
    this.stage.addEventListener('lostpointercapture',e=>{ if (this.pointers.has(e.pointerId)) this.cancel(); });
    this.stage.addEventListener('pointerleave',()=>{ if (!this.drag) this.mark(this.selected); });
    this.stage.addEventListener('wheel',e=>{
      e.preventDefault();
      if (!this.pointers.size) this.zoom(this.scale*Math.exp(-e.deltaY*(e.deltaMode?0.04:0.0018)),this.local(e));
    },{passive:false});
    this.root.addEventListener('keydown',e=>this.key(e));
    this.root.addEventListener('keyup',e=>{ if(e.code==='Space') this.space=false; });
    this.stage.addEventListener('blur',()=>{this.space=false;});
    this.observer = new ResizeObserver(()=>this.resize());
    this.observer.observe(this.area);
    this.paint(this.graph);
    this.resize();
    this.refreshControls();
  }

  getGraph(): ChemFragment { return this.history.snapshot(); }

  get checkpoint():object {return this.history.checkpoint}
  selection():Hit {return {...this.selected}}
  focus(){this.stage.focus({preventScroll:true})}

  setGraph(f: ChemFragment) {
    this.cancel();
    if (this.history.replace(f)) this.publish(true);
  }
  undo() { this.cancel(); if (this.history.undo()) this.publish(true); }
  redo() { this.cancel(); if (this.history.redo()) this.publish(true); }

  destroy() {
    this.observer.disconnect();
    this.pointers.clear();
    this.root.remove();
  }

  private publish(fit: boolean) {
    this.clearRange();
    this.selected = {};
    this.notice.textContent = '';
    this.graph = this.history.snapshot();
    this.paint(this.graph);
    this.mark({});
    if (fit) this.fit();
    this.refreshControls();
    this.onChange(this.getGraph());
  }

  private refreshControls() {
    this.buttons.get('undo')!.disabled = !this.history.canUndo;
    this.buttons.get('redo')!.disabled = !this.history.canRedo;
    this.buttons.get('clean')!.disabled = !this.graph.bonds.length;
    this.buttons.get('more')!.setAttribute('aria-expanded',String(!this.extra.hidden));
    for (const [key,button] of this.buttons) {
      if (['fit','zoom-in','zoom-out','clean','undo','redo','more'].includes(key)) continue;
      button.setAttribute('aria-pressed',String(this.tool===key));
    }
    this.root.dataset.activeTool = this.tool;
    this.hint.textContent = this.tool === 'single' ? tr('点击生成单键，拖动调整方向') : this.buttons.get(this.tool)?.title ?? '';
  }

  private command(action: Tool | Action) {
    this.clearRange();
    this.cancel();
    this.notice.textContent = '';
    switch (action) {
      case 'undo': this.undo(); break;
      case 'redo': this.redo(); break;
      case 'zoom-in': this.zoom(this.scale*1.25); break;
      case 'zoom-out': this.zoom(this.scale/1.25); break;
      case 'fit': this.fit(); break;
      case 'more': this.extra.hidden = !this.extra.hidden; break;
      case 'clean':
        try { this.setGraph(layout(this.getGraph())); } catch(e) { this.report(e); }
        break;
      default:
        this.selected = {};
        this.mark({});
        this.tool = action;
        if (primary.some(([k])=>k===action)) this.extra.hidden = true;
    }
    this.refreshControls();
    this.stage.focus({preventScroll:true});
  }

  private report(e: unknown) {
    this.notice.textContent = e instanceof Error ? e.message : String(e);
  }

  private paint(f: ChemFragment) {
    const {layer,box} = plot(f);
    this.layer.replaceWith(layer);
    this.layer = layer;
    if (f === this.graph) this.box = box;
    this.hint.hidden = f.atoms.length > 0;
  }

  private resize() {
    const w = this.area.clientWidth, h = this.area.clientHeight;
    if (!w || !h) return;
    this.offset.x += (w-this.width)/2;
    this.offset.y += (h-this.height)/2;
    this.width = w;
    this.height = h;
    if (!this.ready) { this.fit(); this.ready = true; }
    else this.transform();
  }

  private fit() {
    if (!this.width || !this.height) return;
    const b = this.box;
    this.scale = clamp(Math.min(1.55, (this.width-24)/b.width, (this.height-24)/b.height));
    this.offset = {x:this.width/2-(b.x+b.width/2)*this.scale,y:this.height/2-(b.y+b.height/2)*this.scale};
    this.transform();
  }

  private zoom(value: number, at: Point = {x:this.width/2,y:this.height/2}, anchor = this.toDoc(at)) {
    this.scale = clamp(value);
    this.offset = {x:at.x-anchor.x*this.scale,y:at.y-anchor.y*this.scale};
    this.transform();
  }

  private transform() {
    this.world.setAttribute('transform',`translate(${this.offset.x} ${this.offset.y}) scale(${this.scale})`);
  }

  private local(e: MouseEvent): Point {
    const r = this.stage.getBoundingClientRect();
    return {x:e.clientX-r.left, y:e.clientY-r.top};
  }

  private toDoc(p: Point): Point {
    return {x:(p.x-this.offset.x)/this.scale,y:(p.y-this.offset.y)/this.scale};
  }

  private radius(e: PointerEvent) {
    return Math.min(18,(e.pointerType==='touch' ? 20 : 12)/this.scale);
  }

  private hit(p: Point, e: PointerEvent): Hit {
    const label = (e.target as Element).closest?.('[data-atom-id]')?.getAttribute('data-atom-id');
    if (label && this.graph.atoms.some(a=>a.id===label)) return {atom:label};
    return hitTest(this.graph,p,this.radius(e));
  }

  private mark(hit: Hit) {
    this.marks.replaceChildren();
    const a = this.graph.atoms.find(v=>v.id===hit.atom);
    if (a) this.marks.append(svg('circle',{cx:a.x,cy:a.y,r:10}));
    const bond = this.graph.bonds.find(v=>v.id===hit.bond);
    if (!bond) return;
    const x = this.graph.atoms.find(v=>v.id===bond.from), y = this.graph.atoms.find(v=>v.id===bond.to);
    if (x && y) this.marks.append(svg('line',{x1:x.x,y1:x.y,x2:y.x,y2:y.y,'stroke-width':10,'stroke-linecap':'round'}));
  }

  private down(e: PointerEvent) {
    if (e.button>1 || this.pointers.size>=2) return;
    e.preventDefault();
    this.stage.focus({preventScroll:true});
    const screen = this.local(e), start = this.toDoc(screen), hit = this.hit(start,e);
    this.notice.textContent = '';
    this.pointers.set(e.pointerId,screen);
    this.stage.setPointerCapture(e.pointerId);
    if (this.pointers.size===2) {
      const [a,b] = [...this.pointers.values()];
      this.pinch = {distance:Math.max(1,distance(a,b)),scale:this.scale,anchor:this.toDoc(mid(a,b))};
      this.drag = undefined;
      this.paint(this.graph);
      this.mark({});
      return;
    }
    const pan = !this.boxing&&(this.space || e.button===1 || (this.tool==='select' && !hit.atom && !hit.bond));
    this.drag = {id:e.pointerId,screen,start,hit,radius:this.radius(e),origin:{...this.offset},tool:pan?'pan':this.tool};
    this.mark(hit);
  }

  private move(e: PointerEvent) {
    const screen = this.local(e);
    if (!this.pointers.has(e.pointerId)) {
      if (!this.pointers.size && e.pointerType!=='touch') {
        const hit = this.hit(this.toDoc(screen),e);
        this.mark(hit.atom || hit.bond ? hit : this.selected);
      }
      return;
    }
    this.pointers.set(e.pointerId,screen);
    if (this.pinch && this.pointers.size===2) {
      const [a,b] = [...this.pointers.values()];
      this.zoom(this.pinch.scale*distance(a,b)/this.pinch.distance,mid(a,b),this.pinch.anchor);
      return;
    }
    const d = this.drag;
    if (!d || d.id!==e.pointerId) return;
    if(this.boxing){
      const a=d.start,b=this.toDoc(screen);
      this.boxMarks.replaceChildren(svg('rect',{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)}));
      return
    }
    if (d.tool==='pan') {
      this.offset = {x:d.origin.x+screen.x-d.screen.x,y:d.origin.y+screen.y-d.screen.y};
      this.transform();
    } else if (d.tool==='select' || isBondTool(d.tool)) {
      this.mark({});
      try { this.paint(this.draft(d,screen)); this.notice.textContent=''; }
      catch (error) { this.paint(this.graph); this.report(error); }
    }
  }

  private draft(d: Drag, screen: Point) {
    const draft = cloneGraph(this.graph);
    const end = distance(screen,d.screen)>=5 ? this.toDoc(screen) : undefined;
    applyTool(draft,d.tool,d.hit,d.start,end,d.radius);
    return draft;
  }

  private up(e: PointerEvent) {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pinch) { if (!this.pointers.size) this.pinch=undefined; return; }
    const d = this.drag;
    this.drag = undefined;
    if (!d || d.id!==e.pointerId) return;
    if(this.boxing){
      this.clearRange();this.selected={};this.mark({});
      const a=d.start,b=this.toDoc(this.local(e));
      const hits=new Set(this.graph.atoms.filter(p=>(p.x-a.x)*(p.x-b.x)<=0&&(p.y-a.y)*(p.y-b.y)<=0).map(p=>p.id));
      const picked=hits.size?selectedMolecules(this.graph,hits):[];
      for(const part of picked)for(const p of part.atoms){
        this.range.add(p.id);this.boxMarks.append(svg('circle',{cx:p.x,cy:p.y,r:9}))
      }
      if(!picked.length)this.range.add('');
      this.notice.textContent=tr('选中 ')+picked.length+tr(' 个完整分子');
      return
    }
    this.clearRange();
    this.selected = d.tool==='select' ? d.hit : {};
    this.mark(this.selected);
    if (d.tool==='pan') return;
    try {
      const next = this.draft(d,this.local(e));
      if (this.history.replace(next)) { this.publish(false); return; }
    } catch(error) { this.report(error); }
    this.paint(this.graph);
  }

  private cancel() {
    this.pointers.clear();
    this.pinch = undefined;
    if (this.drag) {
      this.drag = undefined;
      this.paint(this.graph);
      this.mark(this.selected);
    }
  }

  private key(e: KeyboardEvent) {
    const key = e.key.toLowerCase();
    let action: Tool | Action | undefined;
    if (e.ctrlKey || e.metaKey) {
      if (key==='z') action = e.shiftKey ? 'redo' : 'undo';
      if (key==='y') action = 'redo';
      if (!action) return;
    } else if (e.target!==this.stage || e.altKey || e.isComposing) return;
    else if (key===' ') this.space=true;
    else if (key==='escape' && (this.drag || this.selected.atom || this.selected.bond || !this.extra.hidden)) {
      this.cancel(); this.extra.hidden=true; this.selected={}; this.mark({}); this.refreshControls();
    } else if ((key==='delete' || key==='backspace') && (this.selected.atom || this.selected.bond)) {
      const next=this.getGraph();
      applyTool(next,'erase',this.selected,zero());
      if (this.history.replace(next)) this.publish(false);
    } else {
      const shortcuts: Record<string,Tool|Action> = {
        '0':'fit','1':'single','2':'double','3':'triple',v:'select','+':'zoom-in','-':'zoom-out',
        c:'atom-C',n:'atom-N',o:'atom-O',f:'atom-F',s:'atom-S',p:'atom-P',b:'benzene',
      };
      action = shortcuts[key];
      if (!action) return;
    }
    e.stopPropagation();
    e.preventDefault();
    if (action) this.command(action);
  }
}

