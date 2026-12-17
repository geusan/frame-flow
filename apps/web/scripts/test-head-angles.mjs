import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { Euler, Matrix4, Quaternion } from "three";

const require = createRequire(import.meta.url);
const cache = resolve(import.meta.dirname,"../../../node_modules/.cache");
mkdirSync(cache,{ recursive:true });
const out = mkdtempSync(join(cache,"head-test-"));
try {
  execFileSync(process.execPath, [
    join(dirname(require.resolve("typescript/package.json")),"bin/tsc"),
    ...["head-profile","head-warp","head-contours","upper-body","face-parts"].map(n=>resolve(import.meta.dirname,"../src/features/avatar-2d/"+n+".ts")),
    "--ignoreConfig","--outDir",out,"--target","ES2022","--module","commonjs","--skipLibCheck",
  ],{ stdio:"inherit" });
  const { HeadTracker, AttachmentMotion, responses, springs, front, readRotation, MOVING } = require(join(out,"head-motion.js"));
  const { preset, parseHead, faceOffsets, weights, KEYS, CELL } = require(join(out,"head-profile.js"));
  const { wasmWarp, jsWarp, PIN_COUNT } = require(join(out,"head-warp.js"));
  const { signedDistance, neckMatte, hairMask } = require(join(out,"head-contours.js"));
  const { PARTS, PARTS_URL, paintStroke } = require(join(out,"face-parts.js"));
  const atlas = readFileSync(join(import.meta.dirname,"../public",PARTS_URL));
  assert.equal(atlas.toString("ascii",1,4),"PNG");
  assert.deepEqual([atlas.readUInt32BE(16),atlas.readUInt32BE(20),atlas[25]],[1254,1254,6]);
  const boxes=Object.values(PARTS);
  assert.equal(boxes.length,9);
  for(const [i,[x,y,w,h]] of boxes.entries()){
    assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=1254&&y+h<=1254);
    for(const [a,b,c,d] of boxes.slice(0,i))
      assert.ok(x+w<=a || a+c<=x || y+h<=b || b+d<=y);
  }
  const calls=[];
  const ctx={save(){},restore(){},translate(){},transform(...v){assert.ok(v.every(Number.isFinite));},
    drawImage(_image,...v){calls.push(v);}};
  paintStroke(ctx,{},"brow",[[73,664],[225,600],[377,631]],[[0,0],[13,0],[34,5]],.12);
  assert.equal(calls.length,2);
  assert.equal(calls[0][0]+calls[0][2],calls[1][0]);
  const cat = preset(0), mint = preset(1);
  assert.ok(cat.cheekWidth < 1 && cat.jawWidth < cat.cheekWidth);
  assert.ok(cat.noseScale > 1 && cat.mouthScale > 1.08);
  assert.deepEqual([mint.cheekWidth,mint.jawWidth,mint.noseScale,mint.mouthScale],[1,1,1,1.08]);
  assert.deepEqual([mint.faceLength,mint.referenceStyle],[1,0]);
  const oldHead = {...cat};
  delete oldHead.eyeFit;
  assert.deepEqual(parseHead(oldHead),cat);
  assert.notEqual(mint.eyeFit,cat.eyeFit);
  const adjusted = {...cat,eyeFit:{browGap:-.55,browFollow:.28,lidFollow:.92}};
  assert.deepEqual(parseHead(JSON.parse(JSON.stringify(adjusted))),adjusted);
  for (const eyeFit of [null,{}, {...cat.eyeFit,browGap:4.5},{...cat.eyeFit,browFollow:-1},{...cat.eyeFit,lidFollow:Infinity}])
    assert.throws(()=>parseHead({...cat,eyeFit}));
  const span=cat.tiles[4].points.chin[1]-cat.tiles[4].points.eyeL[1];
  const shift=faceOffsets(cat.faceLength,span,0,0);
  assert.ok(shift.eyes>0 && shift.chin<0 && cat.referenceStyle===1);
  assert.ok(Math.abs(span+shift.chin-shift.eyes-span*cat.faceLength)<1e-6);
  for (const yaw of [-30,0,30]) for (const pitch of [-20,0,20]) {
    const corner=faceOffsets(cat.faceLength,span,yaw,pitch);
    assert.ok(corner.eyes<=shift.eyes && corner.chin>=shift.chin);
    const original=faceOffsets(1,span,yaw,pitch);
    assert.ok(original.eyes===0 && original.chin===0);
  }
  const legacy = {...cat,mouthScale:1.17};
  for (const key of ["cheekWidth","jawWidth","noseScale","faceLength","referenceStyle"]) delete legacy[key];
  assert.deepEqual(parseHead(legacy),{...cat,mouthScale:1.17});
  const portable = {...legacy,sheet:"data:image/png;base64,AA=="};
  assert.deepEqual(parseHead(portable),{...portable,cheekWidth:1,jawWidth:1,noseScale:1,faceLength:1,referenceStyle:0});
  const customized = {...cat,faceLength:.91,referenceStyle:.57,noseScale:0,blush:1.7,cheekWidth:.78,jawWidth:1.12,mouthScale:1.45};
  assert.deepEqual(parseHead(JSON.parse(JSON.stringify(customized))),customized);
  for (const change of [{noseScale:-1},{noseScale:3},{blush:Infinity},{blush:-.2},
    {faceLength:.74},{faceLength:1.11},{referenceStyle:null},{referenceStyle:-.01},{referenceStyle:1.01},
    {cheekWidth:null},{cheekWidth:.77},{jawWidth:1.13},{jawWidth:NaN},{mouthScale:1.51}])
    assert.throws(()=>parseHead({...customized,...change}));
  console.log("Transparent face atlas, stroke continuity and character overrides passed.");
  const rad = Math.PI/180;
  const q = (yaw,pitch,roll) => new Quaternion().setFromEuler(new Euler(pitch*rad,yaw*rad,-roll*rad,"YXZ"));
  const matrix = rotation => new Matrix4().makeRotationFromQuaternion(rotation).setPosition(13,12,-18).toArray();
  assert.equal(readRotation([]),null);
  assert.equal(readRotation(Array(16).fill(0)),null);
  assert.equal(readRotation(Array(16).fill(NaN)),null);
  const h = new HeadTracker(), settings = responses(), base = q(9,-5,8);
  for(let i=1;i<=24;i++) h.receive(matrix(base),i,i);
  assert.deepEqual(h.tick(24,.05,settings),front());
  const input = matrix(base.clone().multiply(q(39,-12,17)));
  h.receive(input,30);
  function settle(t) { for(let i=0;i<60;i++) h.tick(t,.016,settings);return h.tick(t,.016,settings); }
  const a = settle(31);
  assert.equal(a.yaw,30);
  assert.ok(Math.abs(a.pitch+11)<1e-6 && Math.abs(a.roll-16.4)<1e-6);
  settings.yaw.invert = true;
  assert.equal(settle(35).yaw,-30);
  assert.deepEqual(settle(531),front());
  h.manual = {yaw:0,pitch:14,roll:6};
  assert.deepEqual(settle(600),h.manual);
  h.reset();assert.deepEqual(h.tick(620,.1,settings),front());
  const motion = new AttachmentMotion(), parts = springs();
  parts.hairL.strength=0;
  const pose = {yaw:20,pitch:10,roll:6};
  const state = motion.step(pose,.016,parts);
  assert.equal(state.get("hairL").x,0);
  for (const k of MOVING.filter(k=>k!=="hairL")) assert.notEqual(state.get(k).x,0);
  for(let j=0;j<120;j++) motion.step(pose,.05,parts);
  for(const p of state.values()) assert.ok(Math.abs(p.x)+Math.abs(p.y)<.01);
  assert.equal(KEYS.length,PIN_COUNT);
  for(const index of [0,1]) {
    const p = preset(index);
    assert.deepEqual(parseHead(JSON.parse(JSON.stringify(p))),p);
    assert.equal(p.tiles.length,9);
    for(let i=0;i<9;i++) {
      const { indices, blend } = weights((i%3-1)*30,(Math.floor(i/3)-1)*20);
      assert.equal(indices[blend.indexOf(1)],i);
      assert.equal(Object.keys(p.tiles[i].points).length,PIN_COUNT);
    }
    p.tiles[4].points.nose[0] = -1;
    assert.throws(()=>parseHead(p));
    assert.notEqual(preset(index).tiles[4].points.nose[0],-1);
  }
  for(const p of [{sheet:"https://invalid.test/x.png"},{scale:NaN},{tiles:[]},{axes:{}},{parts:{}}])
    assert.throws(()=>parseHead({...preset(0),...p}));
  assert.deepEqual(weights(15,-10),{indices:[4,5,1,2],blend:[.25,.25,.25,.25]});
  const mask = new Uint8Array(81);
  for(let y=1;y<8;y++) for(let x=1;x<8;x++) mask[y*9+x]=1;
  const dist = signedDistance(mask,9);
  assert.ok(dist[0]<0 && dist[40]>3 && dist[10]===.5);
  // A two-pixel jaw outline next to a longer lock must not become a hair bridge.
  const side=96, silhouette=new Uint8Array(side*side), skin=new Uint8Array(side*side);
  for(let y=8;y<29;y++) for(let x=6;x<=22;x++){
    silhouette[y*side+x]=+(y<=22 || x<10);
    skin[y*side+x]=+(y<=20);
  }
  const hairRegions=new Uint8Array(side*side);
  hairMask(hairRegions,signedDistance(silhouette,side),signedDistance(skin,side),side);
  assert.equal(hairRegions[21*side+15],0,"jaw");
  assert.equal(hairRegions[22*side+8],1,"lock");
  assert.equal(hairRegions[20*side+15],0,"skin");
  const size = CELL*3;
  const rgba = new Uint8ClampedArray(size*size*4);
  const paint = (x,y,color) => rgba.set(color,(y*size+x)*4);
  const peach = [224,180,152,255];
  const hair = [40,34,31,255];
  for (let y=244;y<348;y++) for (let x=170;x<255;x++) paint(x,y,peach);
  paint(200,321,hair);
  paint(200,348,hair);
  paint(210+CELL,322,peach);
  paint(210,CELL+323,peach);
  for (let y=290;y<=316;y++) {
    paint(221,CELL+y,y>303?[207,165,141,255]:peach);
    paint(222,CELL+y,peach);
  }
  paint(221,CELL+317,[144,116,104,52]);
  const matte = neckMatte(rgba,size);
  const at = (x,y) => matte[y*size+x];
  assert.equal(at(200,272),255,"keep the shaded chin");
  assert.equal(at(200,321),255,"do not cut overlapping locks");
  assert.equal(at(200,322),0,"remove the duplicate neck");
  assert.equal(at(200,348),0,"do not leave a floating ink line");
  assert.equal(at(210+CELL,322),255,"skip neck-free imported tiles");
  assert.equal(at(210,CELL+323),255,"preserve unshaded skin");
  assert.equal(at(221,CELL+303),255,"preserve the lit jaw");
  assert.equal(at(221,CELL+308),0,"trim a short remnant of neck shadow");
  assert.equal(at(221,CELL+317),0,"clear the partial-alpha edge of the neck");
  assert.equal(at(222,CELL+308),255,"preserve the plain adjacent column");

  const { FOLLOW_DEFAULTS, UpperBodyRig } = require(join(out,"upper-body.js"));
  const { REST, CONNECTIONS, sub, length, neutralPose, torsoTransform } = require(join(out,"rig.js"));
  const rig = new UpperBodyRig();
  const landmarks = Array.from({length:33},()=>[0,0,0,0]);
  const follow = (time,settings=FOLLOW_DEFAULTS) => rig.solve(landmarks,4/3,time,REST,settings);
  assert.equal(follow(0),undefined);
  landmarks[11]=[.65,.62,0,.94];landmarks[12]=[.35,.62,0,.93];
  for(let n=0;n<6;n++){
    const res=follow(n*75);
    assert.equal(res.calibrating,n<5);
    assert.deepEqual(res.pose,neutralPose(REST));
  }
  landmarks[11]=[.73,.59,0,.92];landmarks[12]=[.44,.53,0,.93];
  landmarks[13]=[.87,.58,0,.91];landmarks[15]=[.9,.38,0,.96];
  landmarks[14]=[.35,1.07,0,.99];
  follow(450);
  const seated = follow(525);
  assert.equal(seated.elbows,1);assert.equal(seated.wrists,1);
  const j = seated.pose.joints;
  assert.ok(j.neck[0]>REST.neck[0] && j.neck[1]<REST.neck[1]);
  assert.ok(j.leftShoulder[1]>j.rightShoulder[1]);
  assert.ok(j.leftWrist[1]<j.leftElbow[1]);
  assert.equal(seated.pose.headTurn,0);
  for(const [a,b] of CONNECTIONS)
    assert.ok(Math.abs(length(sub(j[b],j[a]))-length(sub(REST[b],REST[a])))<1e-6);
  assert.ok(length(sub(torsoTransform(REST.head,REST,seated.pose).point,j.head))<1e-6);
  landmarks[15][3]=.2;
  assert.deepEqual(follow(605).pose.joints.leftWrist,j.leftWrist,"hold a briefly hidden wrist");
  assert.notDeepEqual(follow(895).pose.joints.leftWrist,j.leftWrist,"release a lost wrist");
  assert.deepEqual(follow(960,{arms:0,lift:0,roll:0,lateral:0}).pose,neutralPose(REST));
  landmarks[12][0]=NaN;
  assert.equal(follow(1030),undefined);
  landmarks[12][0]=.44;
  assert.ok(follow(3000).calibrating,"recentre after an extended absence");
  rig.reset();
  assert.deepEqual(follow(3010,{...FOLLOW_DEFAULTS,arms:0}).pose,neutralPose(REST));
  console.log("Jaw matte, seated shoulder motion, occlusion, missing hips and rig lengths passed.");

  const wasm = await wasmWarp(readFileSync(new URL("../public/avatars/head-warp-v1.wasm",import.meta.url)));
  const js = jsWarp();
  for(let i=0;i<wasm.pins.length;i++) wasm.pins[i] = i%10<2 ? (i*83)%CELL : (i*47)%145-72;
  js.pins.set(wasm.pins);
  for(const impl of [js,wasm]) {
    for(let i=0;i<5;i++) impl.run(CELL);
    const start=performance.now();
    for(let i=0;i<60;i++) impl.run(CELL);
    console.log(impl.engine,((performance.now()-start)/60).toFixed(3),"ms per 97×97 mesh");
  }
  assert.equal(wasm.field.length,js.field.length);
  assert.ok(wasm.field.some(v=>Math.abs(v)>10));
  for(let i=0;i<js.field.length;i++) assert.ok(Math.abs(js.field[i]-wasm.field[i])<.0002);
  wasm.pins.fill(0);wasm.run(CELL);assert.ok(wasm.field.every(v=>v===0));
  console.log("Head angles, calibration, springs, sheets, contours and WASM parity passed.");
} finally {
  rmSync(out,{ recursive:true, force:true });
}
