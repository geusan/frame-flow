import {projectEyeSurface} from './eye-projection';
import {affineTriangle} from './face-triangulation';
import type {FacePoint} from './face-rig';
const RINGS=5,SEGMENTS=32;
const vertices:FacePoint[]=[[0,0]];const triangles:[number,number,number][]=[];
for(let r=1;r<=RINGS;r++)for(let s=0;s<SEGMENTS;s++){const a=s/SEGMENTS*Math.PI*2;vertices.push([r/RINGS*Math.cos(a),r/RINGS*Math.sin(a)]);}
for(let s=0;s<SEGMENTS;s++)triangles.push([0,1+s,1+(s+1)%SEGMENTS]);
for(let r=1;r<RINGS;r++)for(let s=0;s<SEGMENTS;s++){const a=1+(r-1)*SEGMENTS+s,b=1+(r-1)*SEGMENTS+(s+1)%SEGMENTS,c=1+r*SEGMENTS+s,d=1+r*SEGMENTS+(s+1)%SEGMENTS;triangles.push([a,c,d],[a,d,b]);}
export function drawIrisSurface(ctx:CanvasRenderingContext2D,image:HTMLImageElement,rx:number,ry:number,pupil:number,gx:number,gy:number,rotation?:{yaw:number;pitch:number},mirror=false,referenceStyle=0){
 // Map the inner ring to the painted pupil and the rim to the limbus.
 // Dilation redistributes the iris texture without growing the globe.
 const source:FacePoint[]=[],target:FacePoint[]=[];
 const pupilWidth=pupil*(.76+.22*referenceStyle);
 for(let i=0;i<vertices.length;i++){
  const [u,v]=vertices[i],r=i?Math.ceil(i/SEGMENTS):0;
  const t=(r-1)/(RINGS-1);
  const x=r?u*RINGS/r:0,y=r?v*RINGS/r:0;
  source.push([626+x*(mirror?-1:1)*(24+92*t),236+y*(41+78*t)]);
  const p=projectEyeSurface(x*rx*(pupilWidth+(1-pupilWidth)*t),y*ry*(pupil+(1-pupil)*t),gx,gy,350,rotation);
  target.push([p.x,p.y]);
 }
 for(const triangle of triangles){const from=triangle.map(i=>source[i]),to=triangle.map(i=>target[i]),matrix=affineTriangle(from,to);if(!matrix)continue;
  ctx.save();ctx.beginPath();const cx=to.reduce((s,p)=>s+p[0],0)/3,cy=to.reduce((s,p)=>s+p[1],0)/3;
  to.forEach(([x,y],i)=>{const px=x+(x-cx)*.075,py=y+(y-cy)*.075;if(i)ctx.lineTo(px,py);else ctx.moveTo(px,py);});ctx.closePath();ctx.clip();ctx.transform(...matrix);ctx.drawImage(image,503,110,244,250,503,110,244,250);ctx.restore();
 }
 const contour=(scale:number)=>{ctx.beginPath();for(let s=0;s<=64;s++){const a=s/64*Math.PI*2,p=projectEyeSurface(Math.cos(a)*rx*scale,Math.sin(a)*ry*scale,gx,gy,350,rotation);if(s)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);}ctx.closePath();};
 contour(1);
 if(referenceStyle>0){
   // Anchor the amber crescent and catchlight to the same rotating surface.
   const center=projectEyeSurface(0,0,gx,gy,350,rotation);
   const light=projectEyeSurface((mirror?1:-1)*rx*(.34+.4*pupilWidth),-ry*(.31+.36*pupil),gx,gy,350,rotation);
   ctx.save();ctx.clip();
   ctx.globalAlpha=referenceStyle;
   const depth=ctx.createLinearGradient(0,center.y-ry*.7,0,center.y+ry*.72);
   depth.addColorStop(0,"rgba(18,9,6,.75)");
   depth.addColorStop(.51,"rgba(39,15,7,.31)");
   depth.addColorStop(.74,"rgba(245,160,88,.04)");
   depth.addColorStop(1,"rgba(255,216,168,.53)");
   ctx.fillStyle=depth;ctx.fill();
   ctx.fillStyle="#fffef8";
   ctx.beginPath();ctx.ellipse(light.x,light.y,rx*.205,ry*.148,mirror ? .38 : -.38,0,Math.PI*2);ctx.fill();
   ctx.restore();
   contour(1);
 }
 ctx.strokeStyle='#321b10';ctx.lineWidth=9+5*referenceStyle;ctx.stroke();
}
