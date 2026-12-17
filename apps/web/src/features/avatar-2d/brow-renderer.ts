import { browSpline } from "./brow-detail";
import { RIG_HEAD_IMAGE } from "./avatar-artwork";
import { FACE_CROP, type FacePoint } from "./face-rig";
import { loadFaceParts, PARTS } from "./face-parts";
import type { EyePair } from "./eye-fit";

// Sample the painted brow's coverage and ink once. Drawing adjacent
// antialiased strips individually left translucent cuts at every handle.
function readBrow(image: HTMLImageElement) {
  const [x,y,w,h] = PARTS.brow;
  const canvas = document.createElement("canvas");
  canvas.width=w; canvas.height=h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image,x,y,w,h,0,0,w,h);
  const { data } = ctx.getImageData(0,0,w,h);
  const halfWidth = Array.from({length:9},(_,i)=>{
    if (i===0 || i===8) return 0;
    const col = Math.round((w-1)*i/8);
    let coverage=0;
    for (let row=0;row<h;row++) coverage+=data[4*(row*w+col)+3]/255;
    return coverage*.136/2;
  });
  const sample = 4*((620-y)*w+149-x);
  return { halfWidth, color: "rgb("+data.slice(sample,sample+3).join(",")+")" };
}

export class BrowRenderer {
  private ink?: ReturnType<typeof readBrow>;
  private hair?: HTMLCanvasElement;

  async load() {
    if (this.ink) return;
    const clean = new Image();
    clean.src = RIG_HEAD_IMAGE;
    const [sprite] = await Promise.all([loadFaceParts(),clean.decode()]);
    const h = document.createElement("canvas");
    h.width=360; h.height=290;
    const hc=h.getContext("2d")!;
    hc.drawImage(clean,420,145,180,145,0,0,360,290);
    const pixels=hc.getImageData(0,0,360,290);
    for(let y=0;y<290;y++) for(let x=0;x<360;x++) {
      const i=(y*360+x)*4,shade=Math.max(pixels.data[i],pixels.data[i+1],pixels.data[i+2]);
      pixels.data[i+3]=y<72?Math.round(Math.max(0,Math.min(1,(115-shade)/40))*255):0;
    }
    hc.putImageData(pixels,0,0);
    this.hair=h;
    this.ink=readBrow(sprite);
  }

  draw(ctx:CanvasRenderingContext2D,eyes:EyePair,thickness:number,includeHair:boolean) {
    const ink = this.ink;
    if (!ink) return;
    ctx.save();
    ctx.scale(2,2);
    ctx.translate(-FACE_CROP.x,-FACE_CROP.y);
    ctx.fillStyle=ink.color;
    for (const side of ["left","right"] as const) {
      const edge=(sign:number)=>eyes[side].brow.map(([x,y],i):FacePoint=>
        [x,y+sign*ink.halfWidth[i]*thickness]);
      ctx.fill(new Path2D(browSpline(edge(-1))+browSpline(edge(1).reverse(),false)+"Z"));
    }
    ctx.restore();
    if (includeHair && this.hair) ctx.drawImage(this.hair,0,0);
  }
}
