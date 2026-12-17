import { eyelidCurves, freshEyelidRig, traceLid, type LidPoint } from "./eyelid-rig";
import { drawIrisSurface } from "./iris-surface";
import { loadFaceParts, paintStroke } from "./face-parts";
import type { EyePair } from "./eye-fit";
import type { RigFaceValues } from "./face-rig";
import { projectEye } from "./eye-projection";

export type EyeAppearance = {enabled:boolean;size:number;pupil:number;spacing?:number;focusDistance?:number};
export const DEFAULT_EYE: EyeAppearance = {enabled:true,size:1,pupil:.38,focusDistance:60,spacing:.94};

// Lower edge of the painted upper lash and midline of the closed lash.
// The last segment extends past the outer canthus and carries the wing.
const openInk: LidPoint[] = [[871,271],[904,245],[937,224],[970,211],[1003,205],
  [1036,205],[1069,210],[1102,219],[1135,235],[1221,235]];
const closedInk: LidPoint[] = [[492,644],[522,646],[552,651],[582,659],[612,665],
  [642,667],[672,664],[702,658],[732,650],[773,637]];

export class LeftEyeRenderer {
  readonly canvas = document.createElement("canvas");
  private parts?: HTMLImageElement;

  constructor() {
    this.canvas.width = 500;
    this.canvas.height = 300;
  }
  async load() { this.parts = await loadFaceParts(); }

  render(values: RigFaceValues, appearance: EyeAppearance) {
    const blink=values.eyeBlinkLeft;
    const gx=values.eyeLookOutLeft-values.eyeLookInLeft, gy=values.eyeLookDownLeft-values.eyeLookUpLeft;
    const curves=eyelidCurves(blink,values.eyeWideLeft,freshEyelidRig().left,values.eyeSquintLeft);
    return this.renderPose({blink,curves},appearance,projectEye(gx,gy,1));
  }

  renderPose(eye: Pick<EyePair["left"],"blink"|"curves">, appearance: EyeAppearance, rotation: {yaw:number;pitch:number},
         mirror=false, referenceStyle=0) {
    if (!this.parts) return null;
    const ctx = this.canvas.getContext("2d")!;
    ctx.setTransform(.5,0,0,.5,0,0);
    ctx.clearRect(0,0,1000,600);
    const { blink, curves: {upper,lower} } = eye;
    const opening = Math.max(0,1-blink);
    ctx.lineJoin = ctx.lineCap = "round";
    if (opening > .01) {
      ctx.save();
      ctx.beginPath();
      traceLid(ctx,upper);
      traceLid(ctx,[...lower].reverse(),false);
      ctx.closePath();
      ctx.clip();

      ctx.fillStyle = "#fffaf4";
      ctx.fillRect(0,0,1000,600);
      const pupil = appearance.pupil + (.75-appearance.pupil)*.18*referenceStyle;
      drawIrisSurface(ctx,this.parts,(191+12*referenceStyle)*appearance.size,219*appearance.size,pupil,
        0,0,rotation,mirror,referenceStyle);

      // A shallow shadow follows the lid across both the sclera and the iris.
      ctx.strokeStyle = "rgba(45,18,10,"+(.17+.04*referenceStyle)+")";
      ctx.lineWidth = (107+12*referenceStyle)*opening;
      ctx.beginPath(); traceLid(ctx,upper); ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = opening;
      ctx.strokeStyle = "rgba(102,57,42,"+(1-.48*referenceStyle)+")";
      ctx.lineWidth = 8;
      ctx.beginPath(); traceLid(ctx,lower); ctx.stroke();
      ctx.strokeStyle = "rgba(109,56,36,.55)";
      ctx.globalAlpha = opening*opening;
      ctx.lineWidth = 7;
      ctx.beginPath();
      // Keep the crease parallel to the edited upper lid.
      const crease = upper.slice(1,7).map(([x,y],i):LidPoint=>
        [x,y-[40,69,81,86,89,93][i]]);
      traceLid(ctx,crease);
      ctx.stroke();
      ctx.restore();
    }
    // Share the exact aperture curve with the lash. This fine contact line
    // covers the subpixel edge between the clip and the painted lid.
    ctx.beginPath();
    traceLid(ctx,upper);
    ctx.strokeStyle="#33211c";
    ctx.lineWidth=12;
    ctx.stroke();
    const [x,y] = upper[8];
    const closed = Math.min(1,Math.max(0,(blink-.5)*2));
    if (closed<1) {
      ctx.save();
      ctx.globalAlpha = 1-closed;
      paintStroke(ctx,this.parts,"lash",openInk,[...upper,[x+138,y-30]],3.08+.48*referenceStyle);
      ctx.restore();
    }
    if (closed>0) {
      ctx.save();
      ctx.globalAlpha = closed;
      paintStroke(ctx,this.parts,"closed",closedInk,[...upper,[x+117,y-15]],2.25);
      ctx.restore();
    }
    return this.canvas;
  }
}
