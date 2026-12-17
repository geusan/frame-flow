import {tongueShape,drawExtendedTongue} from './tongue-rig';
import {parseTongue,mouthContours,type MouthRig} from './mouth-rig';
import {paintStroke, PARTS} from './face-parts';
import {traceLid} from './eyelid-rig';
import {FACE_CROP,type FacePoint,type FacePoints,type RigFaceValues} from './face-rig';
import type {FeatureAlignment} from './feature-alignment';
const lipInk: FacePoint[] = [[155,1039],[171,1039],[187,1037],[203,1035],[218,1035],
  [233,1035],[249,1037],[265,1039],[281,1039]];

export function drawMouth(ctx:CanvasRenderingContext2D,source:HTMLCanvasElement|null,rest:FacePoints,values:RigFaceValues,alignment:FeatureAlignment,rig:MouthRig,parts:HTMLImageElement,referenceStyle=0){
 const c=mouthContours(rest,values,alignment,rig);
 const tonguePose=parseTongue(rig.tonguePose),tongue=tongueShape(c,tonguePose);
 ctx.save();ctx.scale(2,2);ctx.translate(-FACE_CROP.x,-FACE_CROP.y);
 // Erase the old neutral mouth only, before drawing the independently rigged aperture.
 if(source){
 const sample=source.getContext('2d')!.getImageData((rest.philtrum[0]-420)*2,(rest.philtrum[1]-145)*2,1,1).data;
 const ox=(rest.mouthRight[0]+rest.mouthLeft[0])/2,oy=(rest.mouthUpper[1]+rest.mouthLower[1])/2;
 ctx.save();ctx.translate(ox,oy);ctx.scale((rest.mouthLeft[0]-rest.mouthRight[0])/2+4,5);const skin=ctx.createRadialGradient(0,0,.7,0,0,1);skin.addColorStop(0,`rgba(${sample[0]},${sample[1]},${sample[2]},1)`);skin.addColorStop(1,`rgba(${sample[0]},${sample[1]},${sample[2]},0)`);ctx.fillStyle=skin;ctx.fillRect(-1,-1,2,2);ctx.restore();
 }
 if(c.aperture>.001){ctx.save();ctx.beginPath();traceLid(ctx,c.upper);traceLid(ctx,[...c.lower].reverse(),false);ctx.closePath();ctx.clip();const fill=ctx.createLinearGradient(0,c.cy-4,0,c.cy+13);fill.addColorStop(0,'#341b21');fill.addColorStop(1,'#823b48');ctx.fillStyle=fill;ctx.fillRect(c.cx-40,c.cy-15,80,45);
 // Only the inside of the mouth uses the painted materials. Contours,
 // lower teeth, lip compression and manual tongue remain independent.
 const x=c.upper[0][0], width=c.upper[8][0]-x;
 const top=Math.min(...c.upper.map(p=>p[1])), bottom=Math.max(...c.lower.map(p=>p[1]));
 const height=bottom-top;
 if(rig.tongue && c.jaw>.05){
   const round=Math.max(c.funnel,c.pucker);
   if(rig.teeth) ctx.drawImage(parts,...PARTS.smile,x-width*.05,top-height*.07,width*1.1,height*1.15);
   ctx.globalAlpha=rig.teeth?round:1;
   ctx.drawImage(parts,...PARTS.round,x-width*.12,top-height*.12,width*1.24,height*1.25);
   ctx.globalAlpha=1;
   if(tonguePose.y || tonguePose.x || tonguePose.out){
     ctx.fillStyle='#de887b';ctx.beginPath();
     ctx.ellipse(tongue.rootX,tongue.rootY+.5+tonguePose.y*3,tongue.width*1.2,3,0,0,Math.PI*2);
     ctx.fill();
   }
 }
 if(rig.teeth){
   ctx.globalAlpha=1-c.funnel*.9;
   ctx.fillStyle='#fdf1de';
   if(c.upperLift>.02 || !rig.tongue || c.jaw<=.05) ctx.fillRect(x,top,width,Math.min(4,height*.42));
   if(c.lowerLift>.02)ctx.fillRect(x,c.cy+c.jaw*9+.5,width,4);
 }
 ctx.restore();}
 const open=Math.min(1,c.aperture/1.8);
 const pressure=(1+c.press*.7+c.pucker*.35+c.shrugUpper*.4)*(1-.5*c.rollUpper);
 ctx.save();
 ctx.globalAlpha=1-open;
 const restWeight = 1-Math.max(values.mouthSmileLeft,values.mouthSmileRight);
 // Let the two small neutral lip strokes reach their full width as the mouth opens.
 const relaxed = referenceStyle*(1-open)*restWeight*(1-Math.max(values.mouthFrownLeft,values.mouthFrownRight));
 const seam = c.upper.map(([x,y],i):FacePoint=>[
   x+(c.cx-x)*.19*relaxed,y-(1.55*restWeight-.86*relaxed)*Math.sin(Math.PI*i/8),
 ]);
 ctx.globalAlpha *= 1-.72*relaxed;
 paintStroke(ctx,parts,"lips",lipInk,seam,.156*pressure);
 ctx.restore();
 ctx.lineCap='round';
 ctx.strokeStyle='#633325';ctx.lineWidth=.83*pressure;
 ctx.globalAlpha=.66+.34*open;
 const line = seam.map(([x,y],i):FacePoint=>[x,y+(c.upper[i][1]-y)*open]);
 ctx.beginPath();
 traceLid(ctx,line.slice(0,4));traceLid(ctx,line.slice(5));
 ctx.stroke();
 // Let the break in the neutral ink close gradually when speaking or smiling.
 ctx.globalAlpha*=1-(1-open)*restWeight;
 ctx.beginPath();traceLid(ctx,line.slice(3,6));ctx.stroke();
 if(c.aperture>.01){
   ctx.globalAlpha=open;
   ctx.strokeStyle='#864534';
   ctx.lineWidth=(.64+c.pucker*.35+c.shrugLower*.4)*(1-.6*c.rollLower);
   ctx.beginPath();traceLid(ctx,c.lower);ctx.stroke();
 }
 ctx.globalAlpha=1;
 if(rig.tongue)drawExtendedTongue(ctx,tongue,tonguePose);
 ctx.restore();return c;
}
