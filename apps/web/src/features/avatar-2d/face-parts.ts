import type { FacePoint } from "./face-rig";

// Native atlas coordinates. The eye in the top left is the painted reference
// for the lid geometry, not a composite to stamp over the moving pupil.
export const PARTS_URL = "/avatars/cat-2d-v1/face-parts-v2/parts.png";
export const PARTS = {
  reference: [50,150,356,176],
  iris: [503,110,244,250],
  lash: [868,175,356,118],
  brow: [72,585,305,84],
  closed: [489,610,288,83],
  nose: [1006,565,45,106],
  lips: [155,1026,126,35],
  smile: [536,990,184,113],
  round: [1000,995,84,102],
} as const;

let pending: Promise<HTMLImageElement> | undefined;
export function loadFaceParts() {
  if (!pending) {
    const image = new Image();
    image.src = PARTS_URL;
    pending = image.decode().then(() => {
      if (image.naturalWidth !== 1254 || image.naturalHeight !== 1254)
        throw new Error("얼굴 부품 시트의 크기를 확인하세요.");
      return image;
    }).catch(error => { pending = undefined; throw error; });
  }
  return pending;
}

// Piecewise affine mapping of painted strokes. Each source knot is an
// (x, baseline y) pair, each destination knot follows an editable rig point.
// Shearing individual strips keeps adjacent vertical seams coincident.
export function paintStroke(ctx: CanvasRenderingContext2D, image: HTMLImageElement,
  part: keyof typeof PARTS, knots: FacePoint[], points: FacePoint[], scaleY: number) {
  const [,top,,height] = PARTS[part];
  for (let i=1; i<points.length; i++) {
    const [x,y] = points[i-1], [x1,y1] = points[i];
    const [u,v] = knots[i-1], [u1,v1] = knots[i];
    if (x1 <= x || u1 <= u) continue;
    const skew = (y1-y-(v1-v)*scaleY)/(x1-x);
    ctx.save();
    ctx.translate(x,y);
    ctx.transform(1,skew,0,1,0,0);
    ctx.drawImage(image,u,top,u1-u,height,0,(top-v)*scaleY,x1-x+.12*scaleY,height*scaleY);
    ctx.restore();
  }
}
