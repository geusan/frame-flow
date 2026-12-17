export type LidPoint=[number,number];
export type EyelidSide={upper:number[];lower:number[];upperShare:number};
export type EyelidRig={version:1;left:EyelidSide;right:EyelidSide};
const side=():EyelidSide=>({upper:Array(9).fill(0),lower:Array(9).fill(0),upperShare:.78});
export const freshEyelidRig=():EyelidRig=>({version:1,left:side(),right:side()});
const clamp=(v:number,a:number,b:number)=>Number.isFinite(v)?Math.max(a,Math.min(b,v)):a;
export function parseEyelidRig(value:unknown):EyelidRig{const r=freshEyelidRig(),v=value as EyelidRig;if(!v||v.version!==1)return r;for(const s of ['left','right'] as const){const p=v[s];if(!p)continue;if(Number.isFinite(p.upperShare))r[s].upperShare=clamp(p.upperShare,.4,.95);for(const edge of ['upper','lower'] as const)if(Array.isArray(p[edge])&&p[edge].length===9)r[s][edge]=p[edge].map((n,i)=>i===0||i===8?0:clamp(n,-30,30));}return r;}
// Trace the inner edge of the reference lashes. Both lids meet at the canthi.
const REST=[[94,315,315],[180,249,402],[266,209,456],[352,188,480],[438,176,482],[524,172,465],[610,176,420],[696,192,333],[782,218,218]];
// Downward gaze recruits the upper lid more than the lower one. Apply it
// before the blink so both edges still close on the same seam.
export function upperLidTravel(gazeY:number, wide:number, squint:number) {
 return clamp(gazeY,-1,1)*(gazeY>0?68:27)-20*clamp(wide,0,1)+25*clamp(squint,0,1);
}
export function eyelidCurves(blink:number,wide:number,rig:EyelidSide,squint=0,gazeY=0){const b=clamp(blink,0,1),w=clamp(wide,0,1)*(1-b),upper:LidPoint[]=[],lower:LidPoint[]=[];
 const gaze=clamp(gazeY,-1,1)*(1-b);
 const up=upperLidTravel(gaze,w,squint);
 const down=gaze*(gaze>0?26:12)+w*8-clamp(squint,0,1)*65;
 REST.forEach(([x,u,l],i)=>{
   const weight=i===0||i===8?0:Math.sin(i/8*Math.PI);
   const a=u+rig.upper[i]+up*weight,z=l+rig.lower[i]+down*weight;
   const lo=Math.min(a,z),hi=Math.max(a,z),seam=lo+(hi-lo)*rig.upperShare;
   // The outer wing relaxes as the lids meet. Keep the inner corner anchored.
   const closed=seam+79*(i/8)**5-16*weight;
   upper.push([x,lo+(closed-lo)*b]);lower.push([x,hi+(closed-hi)*b]);});return {upper,lower};}
/** Midpoint quadratic segments keep the contour inside the control-point hull. */
export function traceLid(ctx:CanvasRenderingContext2D,points:LidPoint[],move=true){if(move)ctx.moveTo(...points[0]);else ctx.lineTo(...points[0]);for(let i=1;i<points.length-1;i++)ctx.quadraticCurveTo(...points[i],(points[i][0]+points[i+1][0])/2,(points[i][1]+points[i+1][1])/2);ctx.lineTo(...points[points.length-1]);}
