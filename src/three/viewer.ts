// SPDX-License-Identifier: MPL-2.0
import {tr,english,graphCounts} from '../i18n';
import type { XYZ } from './conformer';
import type { ChemFragment } from '../models/ChemDocument';
import { copy } from '../chem/graph';
import { makeScene, Orientation } from './viewScene';
import type { Scene } from './viewScene';
import { Surface } from './viewRaster';

interface Finger { x: number; y: number }
let viewerSerial = 0;
const span = (a: Finger,b: Finger) => Math.hypot(a.x-b.x,a.y-b.y);
const angle = (a: Finger,b: Finger) => Math.atan2(a.y-b.y,a.x-b.x);
const bound = (factor: number) => Math.max(0.45,Math.min(3.5,factor));

/** Orthographic preview. This class owns its canvas and an isolated snapshot
 * of the molecular graph. Neither projection nor zoom modifies the source. */
export class MoleculeViewer {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly graph: ChemFragment;
  private readonly view: Window;
  private readonly resize: ResizeObserver;
  private readonly theme: MutationObserver;
  private readonly fingers = new Map<number,Finger>();
  private readonly events = new AbortController();
  private scene: Scene;
  private pose = new Orientation();
  private magnification = 1;
  private labels = false;
  private hydrogens = false;
  private frame: number | null = null;
  private surface?: Surface;
  private pixels?: ImageData;

  constructor(host: HTMLElement, f: ChemFragment, points: readonly XYZ[], private readonly onChange: ()=>void) {
    this.graph=copy(f);
    this.scene=makeScene(this.graph,points);
    const doc=host.ownerDocument;
    this.view=doc.defaultView ?? window;
    this.canvas=doc.createElement('canvas');
    const context=this.canvas.getContext('2d',{alpha:true});
    if (!context) throw new Error(tr('当前设备无法显示三维画布'));
    this.context=context;
    const canvas=this.canvas;
    canvas.className='cv-3d-canvas';
    canvas.tabIndex=0;
    canvas.setAttribute('role','application');
    // The host turns aria-label into a tooltip, obscuring the toolbar during rotation.
    const help=doc.createElement('span');
    help.id='cv3-help-'+(++viewerSerial);
    help.textContent=tr("分子球棍模型，")+graphCounts(f.atoms.length,f.bonds.length,english()?' and ':'，')
      +tr("。拖动或方向键旋转，双指、滚轮或加减键缩放。");
    canvas.append(help);
    canvas.setAttribute('aria-labelledby',help.id);
    const signal=this.events.signal;
    canvas.addEventListener('pointerdown',event=>this.down(event),{signal});
    canvas.addEventListener('pointermove',event=>this.move(event),{signal});
    const release=(e:PointerEvent)=>this.fingers.delete(e.pointerId);
    canvas.addEventListener('pointerup',release,{signal});
    canvas.addEventListener('pointercancel',release,{signal});
    canvas.addEventListener('lostpointercapture',release,{signal});
    canvas.addEventListener('wheel',e=>{
      if (!e.deltaY) return;
      e.preventDefault();
      e.stopPropagation();
      const pixels=e.deltaY*(e.deltaMode===1 ? 16 : e.deltaMode===2 ? 300 : 1);
      this.zoom(Math.exp(Math.max(-0.35,Math.min(0.35,-pixels*0.0015))));
    },{passive:false,signal});
    canvas.addEventListener('keydown',event=>this.key(event),{signal});
    host.append(canvas);
    this.resize=new ResizeObserver(()=>this.requestDraw());
    this.resize.observe(host);
    this.view.addEventListener('resize',()=>this.requestDraw(),{signal});
    this.theme=new MutationObserver(()=>this.requestDraw());
    for(const target of [doc.body,doc.documentElement]) {
      this.theme.observe(target,{attributes:true,attributeFilter:['class','data-theme']});
    }
    this.requestDraw();
  }

  /** Returns Å coordinates around the source centroid. Screen scale, screen Y
   * inversion and visual-only hydrogens are deliberately absent. */
  getPoints(): XYZ[] {
    return this.scene.points.slice(0,this.scene.count).map(p=>this.pose.apply(p,this.scene.origin));
  }

  setPoints(p: readonly XYZ[]) {
    this.scene=makeScene(this.graph,p);
    this.pose=new Orientation();
    this.magnification=1;
    this.fingers.clear();
    this.changed();
  }

  zoom(factor: number) {
    if (!(factor>0) || !Number.isFinite(factor)) return;
    const next=bound(factor*this.magnification);
    if (next!==this.magnification) {
      this.magnification=next;
      this.requestDraw();
    }
  }

  setLabels(v: boolean) { this.labels=v; this.requestDraw(); }
  setHydrogens(v: boolean) { this.hydrogens=v; this.requestDraw(); }

  destroy() {
    this.events.abort();
    this.resize.disconnect();
    this.theme.disconnect();
    this.fingers.clear();
    if (this.frame!=null) this.view.cancelAnimationFrame(this.frame);
    this.frame=null;
    this.surface=undefined;
    this.pixels=undefined;
    this.canvas.remove();
    this.canvas.width=this.canvas.height=0;
  }

  private down(e:PointerEvent) {
    if(e.button!==0 || this.fingers.size>=2) return;
    e.preventDefault();
    this.canvas.focus({preventScroll:true});
    this.canvas.setPointerCapture(e.pointerId);
    this.fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  }

  private move(e:PointerEvent) {
    const prev=this.fingers.get(e.pointerId);
    if(!prev) return;
    const next={x:e.clientX,y:e.clientY};
    const dx=next.x-prev.x,dy=next.y-prev.y;
    if (!dx && !dy) return;
    this.fingers.set(e.pointerId,next);
    if(this.fingers.size===2) {
      const other=[...this.fingers.values()].find(p=>p!==next)!;
      const oldDistance=span(prev,other), newDistance=span(next,other);
      if(Math.min(oldDistance,newDistance)<4) return;
      this.zoom(newDistance/oldDistance);
      const twist=angle(prev,other)-angle(next,other);
      if (Math.abs(twist)<1e-8) return;
      this.pose.turn(0,0,twist);
    } else if(e.shiftKey) {
      this.pose.turn(0,0,-dx*0.012);
    } else {
      this.pose.turn(dy*0.012,dx*0.012);
    }
    this.changed();
  }

  private key(e:KeyboardEvent) {
    if(e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const step=Math.PI/24;
    const yaw=e.key==='ArrowLeft' ? -step : e.key==='ArrowRight' ? step : 0;
    const pitch=e.key==='ArrowUp' ? -step : e.key==='ArrowDown' ? step : 0;
    if(yaw || pitch) {
      this.pose.turn(pitch,e.shiftKey ? 0 : yaw,e.shiftKey ? -yaw : 0);
      this.changed();
    } else if(e.key==='+' || e.key==='=') this.zoom(1.15);
    else if(e.key==='-' || e.key==='_') this.zoom(1/1.15);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  private changed() {
    if(this.events.signal.aborted) return;
    this.requestDraw();
    this.onChange();
  }

  private requestDraw() {
    if(this.events.signal.aborted || this.frame!==null) return;
    this.frame=this.view.requestAnimationFrame(()=>{this.frame=null; this.paint();});
  }

  private paint() {
    const el=this.canvas, ctx=this.context;
    const w=el.clientWidth,h=el.clientHeight;
    if(!w || !h) return;
    // Supersample a standard monitor as well. Bound the backing storage when a
    // high-DPI screen or resizable workspace makes the physical canvas large.
    const ratio=Math.min(Math.max(2,this.view.devicePixelRatio || 1),3,Math.sqrt(2_400_000/(w*h)),4096/w,4096/h);
    const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio));
    if(!this.surface || !this.pixels || el.width!==width || el.height!==height) {
      el.width=width;
      el.height=height;
      this.pixels=ctx.createImageData(width,height);
      this.surface=new Surface(width,height,this.pixels.data);
    }
    const dark=!!el.closest('.theme-dark,[data-theme="dark"]');
    const balls=this.surface.draw(this.scene,this.pose,this.magnification,this.hydrogens,dark);
    ctx.putImageData(this.pixels,0,0);
    if (!this.labels) return;
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.lineJoin='round';
    const font=this.view.getComputedStyle(el);
    const maxSize=(parseFloat(font.fontSize) || 15)*ratio*1.1;
    // Preserve heteroatom labels first when several projected centres overlap.
    const placed: {x:number; y:number; halfWidth:number; halfHeight:number}[]=[];
    const priority=(s:string)=>s==='H' ? 2 : s==='C' ? 1 : 0;
    balls.sort((a,b)=>priority(a.text)-priority(b.text) || b.z-a.z);
    for(const ball of balls) {
      if(!this.surface.visible(ball)) continue;
      const size=Math.min(maxSize,ball.r*(ball.text.length>1 ? 1.05 : 1.35));
      if (size<7*ratio) continue;
      ctx.font='600 '+size+'px '+font.fontFamily;
      const halfWidth=ctx.measureText(ball.text).width/2+ratio, halfHeight=size/2+ratio;
      if (placed.some(p=>Math.abs(p.x-ball.x)<halfWidth+p.halfWidth &&
        Math.abs(p.y-ball.y)<halfHeight+p.halfHeight)) continue;
      placed.push({x:ball.x,y:ball.y,halfWidth,halfHeight});
      ctx.lineWidth=Math.max(1,size*0.17);
      ctx.strokeStyle='rgba(15, 23, 42, .72)';
      ctx.fillStyle='#fff';
      ctx.strokeText(ball.text,ball.x,ball.y);
      ctx.fillText(ball.text,ball.x,ball.y);
    }
  }
}

