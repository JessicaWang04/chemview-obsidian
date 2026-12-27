// SPDX-License-Identifier: MPL-2.0
import type { XYZ } from './conformer';
import { atomRadius, Orientation } from './viewScene';
import type { Scene } from './viewScene';

const palette: Record<string,number> = {
  H:0xe8eef5, C:0x485666, N:0x2d67e4, O:0xe33738, F:0x5cc950,
  Cl:0x27ad5e, Br:0xac4a2e, I:0x9954cb, S:0xf0b820, P:0xf18020,
  B:0xe78694, Si:0x98a9ba, Fe:0xc77747, Cu:0xb96d3d,
};
export const elementColor = (name: string, dark: boolean): number =>
  name==='C' && dark ? 0x8394aa : palette[name] ?? 0x12a2bc;

export interface Ball extends XYZ { r: number; color: number; text: string }

/** Orthographic ray intersections in device pixels. The frontmost fragment wins;
 * a bond crossing another bond or the front of a sphere is clipped per pixel. */
export class Surface {
  private depth: Float32Array;
  constructor(readonly width:number, readonly height:number, readonly data:Uint8ClampedArray) {
    this.depth = new Float32Array(width*height);
    this.clear();
  }

  clear() {
    this.data.fill(0);
    this.depth.fill(-Infinity);
  }

  visible(a: Ball) {
    const x=Math.floor(a.x), y=Math.floor(a.y);
    return x>=0 && x<this.width && y>=0 && y<this.height && this.depth[x+y*this.width]<=a.z+a.r+0.05;
  }

  // Upper-left key light, soft fill and a smaller specular reflection.
  private shade(i:number,z:number,color:number,nx:number,ny:number,nz:number,occlusion=1) {
    this.depth[i]=z;
    const light=Math.max(0,-0.41*nx-0.56*ny+0.72*nz);
    const diffuse=(0.44+light*0.58+0.07*nz)*occlusion;
    const shine=Math.max(0,-0.22*nx-0.30*ny+0.928*nz);
    const s2=shine*shine, s4=s2*s2, s8=s4*s4, s16=s8*s8;
    const rim=1-nz;
    const specular=(s16*28+s16*s16*s16*96+rim*rim*12)*occlusion;
    const o=i*4;
    this.data[o]=(color>>16)*diffuse+specular;
    this.data[o+1]=((color>>8)&255)*diffuse+specular;
    this.data[o+2]=(color&255)*diffuse+specular;
    this.data[o+3]=255;
  }

  sphere(a: Ball) {
    const {width:w,height:h}=this;
    const r=a.r, y0=Math.max(0,Math.floor(a.y-r)), y1=Math.min(h,Math.ceil(a.y+r));
    for(let y=y0;y<y1;y++) {
      const dy=y+0.5-a.y, t=r*r-dy*dy;
      if (t<0) continue;
      const dx0=Math.sqrt(t);
      const x1=Math.min(w,Math.ceil(a.x+dx0-0.5));
      for(let x=Math.max(0,Math.ceil(a.x-dx0-0.5)); x<x1; x++) {
        const dx=x+0.5-a.x, dz=Math.sqrt(Math.max(0,t-dx*dx)), z=a.z+dz;
        const i=x+w*y;
        if(z>this.depth[i]) this.shade(i,z,a.color,dx/r,dy/r,dz/r);
      }
    }
  }

  cylinder(a:Ball,b:Ball,r:number,offset:number,dashed=false) {
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
    const xy=Math.hypot(dx,dy), len=Math.hypot(xy,dz);
    if(xy<0.01 || r<=0) return;
    const ux=dx/xy, uy=dy/xy, slope=dz/xy, cos=xy/len, sin=dz/len;
    const ox=-uy*offset, oy=ux*offset;
    const ax=a.x+ox, ay=a.y+oy;
    const x0=Math.max(0,Math.floor(Math.min(ax,ax+dx)-r));
    const y0=Math.max(0,Math.floor(Math.min(ay,ay+dy)-r));
    const x1=Math.min(this.width,Math.ceil(Math.max(ax,ax+dx)+r));
    const y1=Math.min(this.height,Math.ceil(Math.max(ay,ay+dy)+r));
    for(let y=y0;y<y1;y++) {
      const py=y+0.5-ay;
      // Narrow the scanline to a strip around the projected axis.
      const k= Math.abs(uy)>1e-6 ? ax+py*ux/uy : 0;
      const span=Math.abs(uy)>1e-6 ? r/Math.abs(uy) : Infinity;
      const right=Math.min(x1,Math.ceil(k+span));
      for(let x=Math.max(x0,Math.floor(k-span)); x<right; x++) {
        const px=x+0.5-ax;
        const t=py*ux-px*uy;
        if(Math.abs(t)>r) continue;
        const l=px*ux+py*uy;
        const radial=Math.sqrt(Math.max(0,r*r-t*t));
        const along=l+slope*radial;
        if(along<0 || along>xy) continue;
        const fraction=along/xy;
        if(dashed && (fraction*6)%1>0.59) continue;
        const z=a.z+l*slope+radial/cos, i=x+y*this.width;
        if(z<=this.depth[i]) continue;
        const contact=Math.min(along/cos-a.r,(xy-along)/cos-b.r);
        const shade=0.76+0.24*Math.max(0,Math.min(1,contact/(r*2.5)));
        this.shade(i,z,fraction<0.5 ? a.color : b.color,
          (-ux*sin*radial-uy*t)/r,(-uy*sin*radial+ux*t)/r,cos*radial/r,shade);
      }
    }
  }

  draw(scene: Scene, orientation: Orientation, zoom: number, hydrogens: boolean, dark: boolean): Ball[] {
    this.clear();
    const n=hydrogens ? scene.points.length : scene.count;
    const radius=hydrogens ? scene.radiusWithH : scene.radius;
    const unit=Math.min(this.width,this.height)*0.46/radius*zoom;
    const balls: Ball[]=[];
    for(let i=0;i<n;i++){
      const p=orientation.apply(scene.points[i],scene.origin);
      const text=scene.elements[i];
      balls.push({
        x:this.width/2+(p.x-scene.origin.x)*unit,
        y:this.height/2-(p.y-scene.origin.y)*unit,
        z:(p.z-scene.origin.z)*unit,
        r:Math.max(1,atomRadius(text)*unit),
        color:elementColor(text,dark), text,
      });
    }
    for(const a of balls)this.sphere(a);
    for(const link of scene.bonds) {
      const a=balls[link.from], b=balls[link.to];
      if(!a || !b) continue;
      if(link.order===2 || link.order===1.5) {
        const inside=link.interior?.reduce((total,i)=>total+
          (b.x-a.x)*(balls[i].y-a.y)-(b.y-a.y)*(balls[i].x-a.x),0) ?? 0;
        const offset=inside<0 ? -0.108*unit : 0.108*unit;
        this.cylinder(a,b,0.073*unit,-offset);
        this.cylinder(a,b,0.073*unit,offset,link.order===1.5);
      } else if(link.order===3) {
        for(const side of [-1,0,1]) this.cylinder(a,b,0.052*unit,0.152*unit*side);
      } else {
        const thin=a.text==='H' || b.text==='H';
        this.cylinder(a,b,unit*(thin ? 0.078 : 0.105),0);
      }
    }
    return balls;
  }
}

