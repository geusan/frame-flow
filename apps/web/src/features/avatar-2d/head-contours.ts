import * as THREE from "three";

// A signed chamfer distance for silhouette and skin. Interpolating the distances
// gives one contour between views even where strands appear or disappear.
export function signedDistance(mask: Uint8Array, size: number) {
  const d = new Float32Array(mask.length);
  d.fill(32);
  for (let i = 0; i < mask.length; i++) {
    if (i % size !== 0 && mask[i] !== mask[i-1]) d[i] = d[i-1] = .5;
    if (i >= size && mask[i] !== mask[i-size]) d[i] = d[i-size] = .5;
  }
  for (const dir of [1,-1]) {
    const row = size*dir;
    let i = dir === 1 ? 0 : d.length-1;
    for (let y=0; y<size; y++) {
      for (let x=0; x<size; x++, i+=dir) {
        let best = d[i];
        if (x) best = Math.min(best,d[i-dir]+1);
        if (y) {
          best = Math.min(best,d[i-row]+1);
          if (x) best = Math.min(best,d[i-row-dir]+1.414);
          if (x+1<size) best = Math.min(best,d[i-row+dir]+1.414);
        }
        d[i] = best;
      }
    }
  }
  for (let i=0; i<d.length; i++) if (!mask[i]) d[i] = -d[i];
  return d;
}

// The upward views have a painted neck that would otherwise rotate a second
// time over the torso. Cut only the warm backing in cells where it continues
// well past the chin. Preserve overlapping hair and transparent head-only art.
export function neckMatte(rgba: Uint8ClampedArray, size: number) {
  const cell = size / 3;
  const matte = new Uint8Array(size * size).fill(255);
  const skin = (i: number) => rgba[i*4] > 118 && rgba[i*4] > rgba[i*4+1] + 10
    && rgba[i*4+1] > rgba[i*4+2] && rgba[i*4+2] > 71 && rgba[i*4+3] > 64;
  for (let tile = 0; tile < 3; tile++) {
    const origin = tile * cell;
    let backing = 0;
    for (let x=165; x<255; x++) {
      if (skin(330*size+origin+x) && skin(318*size+origin+x)) backing++;
    }
    if (backing < 24) continue;
    const side = tile - 1;
    const cx = 209 + 29*side;
    for (let x=115; x<305; x++) {
      const dx = x - cx;
      const jaw = (side ? 300 : 294) - (side ? .0055 : .0038)*dx*dx - .11*side*dx;
      for (let y=Math.max(267,Math.floor(jaw)); y<374; y++) {
        const i = y*size+origin+x;
        if (skin(i)) matte[i] = Math.round(255*Math.max(0, jaw-y));
      }
    }
    // Trim the ink at the bottom of the backing too, but leave locks in front.
    for (let y=374; y>285; y--) for (let x=115; x<305; x++) {
      const i = y*size+origin+x;
      if (!matte[i] || !rgba[4*i+3]) continue;
      if (rgba[(i+6*size)*4+3] >= 100) continue;
      if (y > 325 && x > 156 && x < 262 && rgba[4*i+3]<26) matte[i] = 0;
      for (let k=1;k<=5;k++) {
        if (!matte[i-k*size]) { matte[i]=0; break; }
      }
    }
  }
  // In the two horizontal profiles a shorter strip of painted neck can
  // run from the jaw into the transparent opening. Stop at the first row
  // of lit skin or ink, preserving any lock crossing the strip.
  for (const tile of [0,2]) {
    for (let x=165;x<255;x++) {
      const column = tile*cell+x;
      for (let y=325;y>=275;y--) {
        const bottom=(cell+y)*size+column;
        if (!skin(bottom) || rgba[(bottom+size)*4+3]>=64) continue;
        const shade = Math.max(rgba[bottom*4],rgba[(bottom-size)*4],rgba[(bottom-2*size)*4]);
        let row=bottom;
        while (row>bottom-24*size && skin(row) && rgba[row*4]<shade+14) row-=size;
        if (row<=bottom-4*size && row>bottom-24*size && rgba[row*4+3]>=128) {
          for (let i=bottom;i>row+size;i-=size) matte[i]=0;
          // Clear the antialiased fringe that otherwise draws a second arc.
          for (let i=bottom+size;i<=bottom+3*size && rgba[i*4+3]<64;i+=size) matte[i]=0;
        }
        break;
      }
    }
  }
  return matte;
}

// A thin outline between skin above and transparent neck below belongs to
// the jaw. Counting it as hair joins it to the locks in the turned view.
export function hairMask(mask: Uint8Array, silhouette: Float32Array, skin: Float32Array, size: number) {
  const cell = size/3;
  for (let i=0; i<mask.length; i++) {
    const y = Math.floor(i/size)%cell;
    const outline = y > .53*cell && y < .9*cell && skin[i] >= -3.5 &&
      skin[i-4*size] > 0 && silhouette[i+4*size] < 0;
    mask[i] = +(silhouette[i]>0 && skin[i]<0 && !outline);
  }
}

export function contours(image: HTMLImageElement) {
  // Always work at logical resolution. The original texture remains untouched.
  const size = 1254, canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image,0,0,size,size);
  const rgba = ctx.getImageData(0,0,size,size).data;
  const mask = new Uint8Array(size*size);
  const matte = neckMatte(rgba,size);
  const pixels = new Uint8Array(mask.length*4);
  for (let i=0; i<mask.length; i++) mask[i] = +(matte[i] >= 128 && rgba[4*i+3] >= 128);
  const silhouette = signedDistance(mask,size);
  for (let i=0; i<mask.length; i++) {
    const r = rgba[4*i], g = rgba[4*i+1], b = rgba[4*i+2];
    const y = Math.floor(i/size)%418;
    mask[i] = +(mask[i] && y>99 && r > 144 && r > g+18 && g > b && b > 88);
  }
  const skin = signedDistance(mask,size);
  // Hair and jaw can both end at a transparent neck opening. Interpolate
  // them independently there to avoid a dark bridge between the two edges.
  hairMask(mask,silhouette,skin,size);
  const hair = signedDistance(mask,size);
  for (let i=0; i<mask.length; i++) {
    pixels[i*4] = Math.round(127.5+silhouette[i]*3.95);
    pixels[i*4+1] = Math.round(127.5+skin[i]*3.95);
    pixels[i*4+2] = matte[i];
    pixels[i*4+3] = Math.round(127.5+hair[i]*3.95);
  }
  const texture = new THREE.DataTexture(pixels,size,size,THREE.RGBAFormat);
  texture.flipY = true;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
