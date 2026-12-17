import * as THREE from "three";
import { contours } from "./head-contours";
import { AttachmentMotion, LIMIT, MOVING, type Angles } from "./head-motion";
import { CELL, KEYS, faceOffsets, weights, type HeadProfile, type Mark, type Pair } from "./head-profile";
import { jsWarp, PIN_COUNT, SEGMENTS, wasmWarp } from "./head-warp";
import type { RigFaceValues } from "./face-rig";

const vertexShader = `
attribute vec4 warpAB, warpCD;
uniform vec2 faceShift; // vertical eye and chin offsets
uniform vec4 faceFrame; // cheek midpoint X, eye line Y, chin XY
uniform vec3 faceWidths; // cheek ratio, jaw ratio, cheek radius
varying vec4 sourceAB, sourceCD;
uniform vec2 nose, mouth;
varying vec2 art, noseCenter, mouthCenter;
vec2 shapePoint(vec2 p) {
  float h = (p.y-faceFrame.y)/max(32.,faceFrame.w-faceFrame.y);
  float x = p.x-mix(faceFrame.x,faceFrame.z,smoothstep(.42,1.,h));
  float width = mix(faceWidths.x,faceWidths.y,smoothstep(.42,.78,h));
  // The underside of the jaw remains visible below its pivot when looking up.
  float mask = (1.-smoothstep(12.,60.,p.y-faceFrame.w)) *
               (1.-smoothstep(1.,2.15,abs(x)/faceWidths.z));
  float dx = x*(width-1.)*smoothstep(-.025*max(0.,faceShift.x),.45,h);
  // Keep the fringe fixed above the eyes and fade the correction into the locks.
  float dy = mix(faceShift.x,faceShift.y,clamp(h,0.,1.))*smoothstep(0.,.28,h);
  return p + vec2(dx,dy)*mask;
}
void main() {
  sourceAB = position.xyxy + warpAB;
  sourceCD = position.xyxy + warpCD;
  // Move anchors with the contour, but scale each feature independently.
  art = shapePoint(position.xy);
  noseCenter = shapePoint(nose);
  mouthCenter = shapePoint(mouth);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(art, position.z, 1.);
}`;

const fragmentShader = `
varying vec4 sourceAB, sourceCD;
varying vec2 art, noseCenter, mouthCenter;
uniform sampler2D sheet, features, distances;
uniform vec4 weights, eyeCenters, sizes, cells;
uniform vec2 turn;
uniform vec4 noseAB, noseCD;
uniform vec2 cheeks;
uniform vec3 lightDirection, irisColor;
uniform float cell, lightMix, strength, roll, noseScale, referenceStyle;
vec4 plate(float index, vec2 p, vec2 nosePin, out vec3 d) {
  vec2 tile = vec2(mod(index, 3.), floor(index / 3.));
  vec2 uv = (tile + clamp(p/cell, .003, .997))/3.;
  uv.y = 1.-uv.y;
  // Replace the small printed nose at the source pin before combining views.
  // Use the original gradients. A jump to nearby skin would otherwise pick
  // a coarse mip level and reintroduce dark ink from the nose or jaw.
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  if(noseScale>0. && length((p-nosePin)/vec2(6.,10.))<1.) {
    vec2 offset=vec2(7./(cell*3.),0.);
    vec2 flank=uv+offset*sign(p.x-nosePin.x+.001);
    if(texture2D(distances,flank).g>.52) uv=flank;
  }
  vec4 region = texture2D(distances,uv);
  d = (region.rga - .5)*64.;
  vec4 color = textureGrad(sheet,uv,dx,dy);
  color.a *= region.b;
  return color;
}
vec4 feature(vec2 p, float lod) {
  vec2 uv = (p - vec2(420.,145.)) / vec2(180.,145.);
  if (min(uv.x,uv.y)<0. || max(uv.x,uv.y)>1.) return vec4(0.);
  return textureLod(features,vec2(uv.x,1.-uv.y),lod);
}
void main() {
  // Derive the texel footprint from the continuous head surface. Derivatives
  // of the disjoint eye, nose and mouth UVs can sample the whole atlas.
  float texels = 4.*max(length(dFdx(art)),length(dFdy(art)));
  float lod = max(0.,log2(max(.01,texels))-.38);
  vec3 da,db,dc,dd;
  vec4 a = plate(cells.x,sourceAB.xy,noseAB.xy,da);
  vec4 b = plate(cells.y,sourceAB.zw,noseAB.zw,db);
  vec4 c = plate(cells.z,sourceCD.xy,noseCD.xy,dc);
  vec4 d = plate(cells.w,sourceCD.zw,noseCD.zw,dd);
  vec4 alpha = vec4(a.a,b.a,c.a,d.a);
  vec3 edge = da*weights.x+db*weights.y+dc*weights.z+dd*weights.w;
  float jaw = smoothstep(260.,292.,art.y);
  edge.x = mix(edge.x,min(edge.x,max(edge.y+1.35,edge.z+.6)),jaw);
  float transition = smoothstep(0.,.16,1.-dot(weights,weights));
  float coverage = mix(dot(alpha,weights), smoothstep(-.6,.6,edge.x),transition);
  if (coverage < .025) discard;
  // Prefer samples inside each region. Edge colours in one view must not
  // leave skin-coloured lines in the hair of a neighbouring view.
  vec4 faceDepth = vec4(da.y,db.y,dc.y,dd.y);
  vec4 hairDepth = vec4(da.z,db.z,dc.z,dd.z);
  float face = smoothstep(-.85,.85,edge.y);
  vec4 inside = mix(smoothstep(vec4(-.1),vec4(1.9),hairDepth),
                    smoothstep(vec4(-.1),vec4(1.9),faceDepth),face);
  vec4 w = weights*alpha*mix(vec4(1.),max(vec4(.00001),inside*inside),transition);
  w *= mix(vec4(1.),weights,transition*.65);
  w /= max(.0000001,dot(w,vec4(1.)));
  vec4 base = vec4(a.rgb*w.x+b.rgb*w.y+c.rgb*w.z+d.rgb*w.w,coverage);
  base.rgb *= mix(1.,.58+.42*smoothstep(0.,1.1,edge.x),transition);
  // The outline is narrow enough to disappear between two displaced views.
  // Reconstruct it at the blended skin-to-neck boundary only.
  float outline = transition*jaw*(1.-smoothstep(-2.,.5,edge.z))*(1.-smoothstep(.6,2.,edge.x));
  base.rgb = mix(base.rgb,vec3(.032,.017,.012),outline);
  bool left = art.x < .5*(eyeCenters.x + eyeCenters.z);
  vec2 eye = left ? eyeCenters.xy : eyeCenters.zw;
  float far = max(0.,left ? -turn.x : turn.x);
  vec2 eyeScale = sizes.x * vec2(1.09-far*.46, 1.055+.09*referenceStyle-abs(turn.y)*.18);
  vec2 ep = vec2(left ? 470.34 : 543.66,198.) + (art-eye)/eyeScale;
  vec2 np = (art-noseCenter) / max(.01,noseScale) / vec2(1.-.18*abs(turn.x),1.-.25*abs(turn.y));
  vec2 mp = vec2(507.,250.4) + (art-mouthCenter)/(sizes.y*vec2(1.-.24*abs(turn.x),1.-.24*abs(turn.y)));
  vec4 eyes = ep.y < 226. ? feature(ep,lod) : vec4(0.);
  float iris = smoothstep(.04,.28,eyes.r-eyes.b) * step(181.,ep.y);
  eyes.rgb = mix(eyes.rgb,irisColor*eyes.r,iris*sizes.w);
  vec4 lips = mp.y >= 226. && mp.x > 445. ? feature(mp,lod) : vec4(0.);
  vec4 bridge = noseScale>0. && max(abs(np.x)/3.,abs(np.y)/7.)<1. ? feature(vec2(433.,257.)+np,lod) : vec4(0.);
  vec4 ink = mix(eyes,lips,step(.01,lips.a));
  ink = mix(ink,bridge,step(.01,bridge.a));
  // Occlude the expression layer under the contour and bangs of the current view.
  float skin = smoothstep(.09,.58,base.r);
  vec2 cheek = (ep-vec2(left ? 462. : 552.,219.))/vec2(25.,13.);
  float flush = (1.-smoothstep(0.,1.,length(cheek)))*skin*(left?cheeks.x:cheeks.y);
  // A warm penumbra under the bangs gives the pale cheek a curved edge.
  float shade = (1.-smoothstep(0.,6.,edge.y))*skin*referenceStyle;
  base.rgb *= vec3(1.-.07*shade,1.-flush-.16*shade,1.-flush*.8-.19*shade);
  base.rgb = mix(base.rgb,ink.rgb,ink.a*mix(1.,skin,sizes.z));
  vec2 xy = (art-vec2(209.,205.))/vec2(230.,360.) + turn*vec2(.13,.12);
  xy = mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*xy;
  float sun = dot(normalize(vec3(xy,sqrt(max(.05,1.-dot(xy,xy))))),lightDirection);
  float cel = mix(.63,.92,smoothstep(.12,.22,sun));
  cel = mix(cel,1.12,smoothstep(.7,.85,sun));
  base.rgb *= mix(1.,.25+cel*strength*.75,lightMix);
  gl_FragColor = base;
  #include <colorspace_fragment>
}`;

export async function decodeSheet(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (image.width !== image.height || image.width < 384 || image.width > 4096)
    throw new Error("한 변이 384~4096px인 정사각형 3×3 투명 시트를 사용하세요.");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image,0,0,96,96);
  const pixels = ctx.getImageData(0,0,96,96).data;
  for (let row=0;row<3;row++) for(let col=0;col<3;col++) {
    let solid=0, clear=0;
    for (let y=0;y<32;y++) for (let x=0;x<32;x++) {
      const alpha = pixels[((row*32+y)*96+col*32+x)*4+3];
      if (alpha>128) solid++;
      if (alpha<32) clear++;
    }
    if (solid<32 || clear<12) throw new Error("아홉 칸 모두 투명 배경과 머리 그림이 필요합니다.");
  }
  return image;
}

/** Independent of the body mesh. The canvas feature plate only changes on expression updates. */
export class HeadSurface {
  private warp = jsWarp();
  private buffer = new THREE.InterleavedBuffer(this.warp.field, 8).setUsage(THREE.DynamicDrawUsage);
  private texture: THREE.Texture | null = null;
  private revision = 0;
  private url = "";
  private motion = new AttachmentMotion();
  private last = new Float32Array(PIN_COUNT * 10).fill(NaN);
  private uniforms = {
    sheet: { value: null as THREE.Texture | null }, distances: { value: null as THREE.Texture | null }, features: { value: null as THREE.Texture | null },
    cell: { value: CELL }, weights: { value: new THREE.Vector4() }, cells: { value: new THREE.Vector4() },
    faceShift: { value: new THREE.Vector2() }, referenceStyle: { value: 0 },
    faceFrame: { value: new THREE.Vector4() }, faceWidths: { value: new THREE.Vector3() },
    eyeCenters: { value: new THREE.Vector4() }, mouth: { value: new THREE.Vector2() },
    noseScale: { value: 1 }, nose: { value: new THREE.Vector2() }, cheeks: { value: new THREE.Vector2() },
    noseAB: { value: new THREE.Vector4() }, noseCD: { value: new THREE.Vector4() },
    turn: { value: new THREE.Vector2() }, sizes: { value: new THREE.Vector4() },
    irisColor: { value: new THREE.Color() }, lightDirection: { value: new THREE.Vector3() }, lightMix: { value: 0 }, strength: { value: 1 }, roll: { value: 0 },
  };
  readonly jaw = new THREE.Vector2();
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor() {
    if (KEYS.length !== PIN_COUNT) throw new Error("머리 기준점 개수가 맞지 않습니다.");
    const geometry = new THREE.PlaneGeometry(CELL, CELL, SEGMENTS, SEGMENTS);
    geometry.scale(1,-1,1).translate(CELL/2,CELL/2,0);
    geometry.setAttribute("warpAB", new THREE.InterleavedBufferAttribute(this.buffer,4,0));
    geometry.setAttribute("warpCD", new THREE.InterleavedBufferAttribute(this.buffer,4,4));
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader, fragmentShader,
      uniforms: this.uniforms, transparent: true, side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
    this.mesh.material.forceSinglePass = true;
    this.mesh.renderOrder = 65;
    this.mesh.visible = false;
    void fetch("/avatars/head-warp-v1.wasm").then(r => r.arrayBuffer()).then(wasmWarp)
      .then(warp => { this.warp = warp; this.last.fill(NaN); })
      .catch(() => { /* Keep the numerically equivalent JS implementation. */ });
  }

  get engine() { return this.warp.engine; }
  ready(url: string) { return url === this.url && !!this.texture; }

  async load(url: string) {
    const revision = ++this.revision;
    if (this.ready(url)) return;
    const image = await decodeSheet(url);
    if (revision !== this.revision) return;
    const mask = contours(image);
    this.uniforms.distances.value?.dispose();
    this.uniforms.distances.value = mask;
    const texture = new THREE.Texture(image);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    this.texture?.dispose();
    this.texture = this.uniforms.sheet.value = texture;
    this.url = url;
    this.motion = new AttachmentMotion();
  }

  render(profile: HeadProfile, angle: Angles, dt: number, values: RigFaceValues, features: THREE.Texture,
         center: Pair, light: THREE.Vector3, mix: number, strength: number) {
    const { indices, blend } = weights(angle.yaw, angle.pitch);
    const tiles = indices.map(i => profile.tiles[i]);
    const pins = this.warp.pins;
    const targets = {} as Record<Mark, Pair>;
    for (const key of KEYS) {
      let x = 0, y = 0;
      for (let i = 0; i < 4; i++) {
        x += (tiles[i].points[key][0] + tiles[i].offset[0]) * blend[i];
        y += (tiles[i].points[key][1] + tiles[i].offset[1]) * blend[i];
      }
      targets[key] = [x,y];
    }
    const motion = this.motion.step(angle, dt, profile.parts);
    for (const key of MOVING) {
      const p = motion.get(key)!;
      targets[key][0] += p.x;
      targets[key][1] += p.y;
    }
    for (const side of ["L","R"] as const) {
      const lock = motion.get(`hair${side}`)!, ear = motion.get(`ear${side}`)!;
      for (const axis of [0,1] as const) {
        const delta = axis ? lock.y : lock.x;
        targets[`lock${side}`][axis] += .3*delta;
        targets[`lower${side}`][axis] += .55*delta;
        targets[`nape${side}`][axis] += .85*delta;
        targets[`base${side}`][axis] += .35*(axis ? ear.y : ear.x);
      }
    }
    // Measure the resting span before applying the jaw-open channel.
    const eyeY = (targets.eyeL[1]+targets.eyeR[1])/2;
    const shift = faceOffsets(profile.faceLength, targets.chin[1]-eyeY, angle.yaw, angle.pitch);
    targets.chin[0] += 5*(values.jawLeft - values.jawRight);
    targets.chin[1] += 2*values.jawForward + 4*values.jawOpen;
    targets.cheekL[0] -= 4*values.cheekPuff + values.jawForward;
    targets.cheekR[0] += 4*values.cheekPuff + values.jawForward;
    targets.cheekL[1] -= 3*values.cheekSquintRight + values.noseSneerRight;
    targets.cheekR[1] -= 3*values.cheekSquintLeft + values.noseSneerLeft;
    targets.nose[0] += .8*(values.noseSneerLeft-values.noseSneerRight);
    targets.nose[1] -= 1.5*Math.max(values.noseSneerLeft,values.noseSneerRight);
    let n = 0;
    for (const key of KEYS) {
      const [x,y] = targets[key];
      pins[n++] = x; pins[n++] = y;
      for (const tile of tiles) {
        pins[n++] = tile.points[key][0] - x;
        pins[n++] = tile.points[key][1] - y;
      }
    }
    if (pins.some((v,i) => v !== this.last[i])) {
      this.last.set(pins);
      this.warp.run(CELL);
      if (this.buffer.array !== this.warp.field) this.buffer.array.set(this.warp.field);
      this.buffer.needsUpdate = true;
    }
    const u = this.uniforms;
    u.features.value = features;
    u.cells.value.fromArray(indices);
    u.weights.value.fromArray(blend);
    u.referenceStyle.value = profile.referenceStyle;
    u.faceShift.value.set(shift.eyes,shift.chin);
    u.mouth.value.set(targets.mouth[0],targets.mouth[1]-3);
    // The distant cheek foreshortens on a turn. Ease the contour there
    // to leave room for the far eye and the mouth at extreme angles.
    u.turn.value.set(angle.yaw/LIMIT.yaw, angle.pitch/LIMIT.pitch);
    const fit = 1 - .45 * Math.abs(u.turn.value.x);
    const left = targets.cheekL[0], right = targets.cheekR[0];
    const spacing = (targets.eyeR[0]-targets.eyeL[0])*.022*profile.referenceStyle
      * (1-Math.abs(u.turn.value.x)) * (1-.6*Math.abs(u.turn.value.y));
    u.eyeCenters.value.set(targets.eyeL[0]-spacing,targets.eyeL[1]+1+shift.eyes,
      targets.eyeR[0]+spacing,targets.eyeR[1]+1+shift.eyes);
    u.faceFrame.value.set((left+right)/2, eyeY, ...targets.chin);
    u.faceWidths.value.set(1 + (profile.cheekWidth-1)*fit, 1 + (profile.jawWidth-1)*fit,
      Math.max(32, (right-left)/2));
    u.noseScale.value = profile.noseScale;
    u.nose.value.set(...targets.nose);
    u.noseAB.value.set(...tiles[0].points.nose,...tiles[1].points.nose);
    u.noseCD.value.set(...tiles[2].points.nose,...tiles[3].points.nose);
    const blush = .09+.07*profile.referenceStyle;
    u.cheeks.value.set(blush+.12*values.cheekSquintRight+.08*values.mouthSmileRight,
      blush+.12*values.cheekSquintLeft+.08*values.mouthSmileLeft).multiplyScalar(profile.blush ?? 1);
    u.sizes.value.set(profile.eyeScale,profile.mouthScale,profile.occlusion,profile.irisTint);
    u.irisColor.value.set(profile.irisColor);
    u.lightDirection.value.copy(light);
    u.lightMix.value = mix;
    u.strength.value = strength;
    const roll = u.roll.value = angle.roll*Math.PI/180;
    // Pivot in the neck, just below the jaw, even for a resized head.
    const x = profile.offset[0] - profile.scale*CELL/2, y = profile.offset[1] - profile.scale*CELL/2 - 62;
    this.mesh.scale.setScalar(profile.scale);
    this.mesh.rotation.z = roll;
    this.mesh.position.set(center[0]+x*Math.cos(roll)-y*Math.sin(roll),center[1]+62+x*Math.sin(roll)+y*Math.cos(roll),65);
    const chin = targets.chin;
    this.jaw.set(chin[0],chin[1]+shift.chin).multiplyScalar(profile.scale);
    const jx = this.jaw.x, jy = this.jaw.y;
    this.jaw.set(this.mesh.position.x+jx*Math.cos(roll)-jy*Math.sin(roll),
      this.mesh.position.y+jx*Math.sin(roll)+jy*Math.cos(roll));
  }

  dispose() {
    this.revision++;
    this.texture?.dispose();
    this.uniforms.distances.value?.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
