import { defaultEyeFit, type EyeFit } from "./eye-fit";
import { AXES, LIMIT, MOVING, responses, springs, type Axis, type MovingPart, type Response, type Spring } from "./head-motion";

export const CELL = 418;
export const TILE_NAMES = ["왼쪽 위", "위", "오른쪽 위", "왼쪽", "정면", "오른쪽", "왼쪽 아래", "아래", "오른쪽 아래"];
export const MARKS = {
  crown: "정수리", earL: "왼쪽 귀 끝", earR: "오른쪽 귀 끝", ornament: "장식 중심",
  fringe: "앞머리 끝", templeL: "왼쪽 관자놀이", templeR: "오른쪽 관자놀이",
  edgeL: "왼쪽 머리 윤곽", edgeR: "오른쪽 머리 윤곽", hairL: "왼쪽 머리 끝", hairR: "오른쪽 머리 끝",
  cheekL: "왼쪽 볼", cheekR: "오른쪽 볼", jawL: "왼쪽 턱", jawR: "오른쪽 턱",
  chin: "턱 끝", nose: "코", eyeL: "왼쪽 눈 중심", eyeR: "오른쪽 눈 중심", mouth: "입 중심",
  baseL: "왼쪽 귀 안쪽", baseR: "오른쪽 귀 안쪽", lockL: "왼쪽 머리 중간", lockR: "오른쪽 머리 중간",
  lowerL: "왼쪽 머리 하단", lowerR: "오른쪽 머리 하단", napeL: "왼쪽 뒷머리", napeR: "오른쪽 뒷머리",
};
export type Mark = keyof typeof MARKS;
export const KEYS = Object.keys(MARKS) as Mark[];
export type Pair = [number, number];
export type Tile = { points: Record<Mark, Pair>; offset: Pair };
export type HeadProfile = {
  schema_version: "avatar.head_angles.v1";
  name: string;
  sheet: string;
  tiles: Tile[];
  scale: number;
  offset: Pair;
  eyeScale: number;
  eyeFit: EyeFit;
  irisColor: string;
  irisTint: number;
  mouthScale: number;
  noseScale: number;
  cheekWidth: number;
  jawWidth: number;
  faceLength: number;
  referenceStyle: number;
  blush?: number;
  occlusion: number;
  axes: Record<Axis, Response>;
  parts: Record<MovingPart, Spring>;
};
const ROOT = "/avatars/cat-2d-v1/head-angles-v1/";
export const SHEETS = [ROOT + "sheet.png", ROOT + "mint.png"];

// Coordinates traced in the original 1254-square sheets. At runtime every cell
// uses the same logical units, regardless of an imported texture's resolution.
function trace(row: number[], index: number): Tile {
  const x = CELL * (index % 3), y = CELL * Math.floor(index / 3);
  const points = Object.fromEntries(KEYS.map((key, i) => [key, [row[2*i+1]-x, row[2*i+2]-y]])) as Record<Mark, Pair>;
  return { points, offset: [CELL/2 + x - row[0], 0] };
}

const cat = [
  // center, crown, ears, hoops, bangs, temples, sides, locks, cheeks, jaw, chin, nose, eyes, lips
  [224,222,64,146,32,313,20,326,111,179,188,133,171,250,190,78,183,386,224,149,373,291,374,126,234,235,242,145,278,243,276,179,294,156,207,139,181,197,177,161,248,144,96,294,93,80,224,380,263,85,280,362,299,118,354,319,355],
  [630,627,64,536,21,719,20,739,110,644,185,559,177,704,177,474,183,784,230,553,375,709,375,561,219,697,219,579,277,680,277,630,272,630,202,592,171,668,171,630,240,539,97,713,96,477,235,783,235,488,280,772,280,521,350,739,350],
  [1030,1031,64,947,21,1114,32,1129,111,1087,179,1008,191,1126,171,869,225,1175,183,968,374,1108,371,1020,242,1130,234,1014,276,1112,278,1079,295,1101,207,1060,177,1117,181,1096,248,959,93,1110,96,878,263,1174,225,894,299,1170,280,935,355,1136,354],
  [222,214,470,114,445,293,434,309,525,176,646,130,608,241,637,69,601,387,614,152,785,296,784,135,673,235,684,150,711,241,711,173,736,153,670,142,642,196,641,165,702,121,510,283,503,77,663,382,661,98,705,370,701,119,769,341,755],
  [630,625,471,526,435,731,434,743,526,645,645,563,630,702,630,474,604,783,604,555,792,714,792,570,686,695,686,593,717,669,717,631,741,631,673,592,640,670,640,631,705,536,508,715,508,473,665,784,665,488,708,771,708,516,762,742,762],
  [1034,1041,470,963,434,1141,445,1144,525,1085,638,1018,637,1130,608,868,614,1184,601,962,784,1109,784,1025,684,1125,673,1019,711,1110,711,1087,736,1107,670,1064,641,1118,642,1095,702,973,503,1132,510,874,661,1179,663,886,701,1158,705,915,755,1137,769],
  [220,212,877,98,866,283,855,305,943,186,1097,137,1061,248,1081,69,1019,385,1016,149,1200,296,1203,149,1118,244,1122,171,1145,232,1146,196,1161,167,1120,155,1098,207,1096,188,1139,116,934,276,924,78,1087,383,1066,94,1128,370,1104,122,1179,340,1159],
  [630,625,878,518,853,734,854,743,942,646,1101,564,1087,703,1087,472,1020,783,1020,554,1206,714,1206,574,1116,692,1116,596,1152,667,1152,631,1173,631,1130,594,1103,668,1103,631,1151,534,931,713,931,474,1086,783,1086,487,1128,772,1128,515,1178,745,1178],
  [1035,1041,877,974,855,1155,866,1155,946,1062,1081,1009,1082,1126,1060,869,1016,1182,1019,964,1203,1108,1200,1017,1122,1111,1118,1028,1146,1087,1145,1062,1161,1093,1120,1053,1096,1105,1098,1072,1139,985,925,1138,934,873,1066,1177,1087,886,1104,1161,1128,917,1159,1136,1179],
];
const mint = [
  [222,222,54,106,122,334,116,287,151,123,180,125,176,271,174,73,187,378,248,112,316,286,330,119,229,265,233,138,281,246,280,175,294,153,206,138,177,196,176,159,246,127,120,312,110,77,233,363,234,74,282,362,286,155,341,293,335],
  [629,627,53,516,120,742,120,718,152,555,183,554,182,707,182,484,185,781,246,517,322,722,335,549,230,711,230,569,281,688,281,627,274,627,202,587,172,668,172,627,241,536,117,721,112,483,226,766,232,474,282,765,286,532,341,701,337],
  [1034,1042,54,937,116,1156,122,1145,152,999,180,1004,174,1136,176,875,248,1180,187,954,330,1118,316,996,233,1142,229,1014,280,1120,281,1080,294,1107,206,1063,176,1125,177,1100,246,939,111,1128,120,895,230,1181,232,889,285,1175,280,963,336,1103,339],
  [217,214,458,92,530,329,523,251,574,111,619,115,619,234,622,65,610,379,650,110,726,292,743,121,675,234,675,138,710,223,713,159,741,139,669,129,640,183,640,150,703,117,513,300,509,80,650,351,648,75,688,357,691,141,748,262,747],
  [629,627,458,509,529,737,529,718,574,555,625,554,626,709,626,475,613,781,651,520,731,714,742,553,684,703,684,583,718,672,718,627,746,627,672,587,640,668,640,627,705,539,509,720,509,485,649,757,647,481,691,771,692,550,748,694,749],
  [1034,1042,458,943,523,1164,530,1158,575,1029,628,1018,622,1148,619,873,650,1190,610,952,743,1120,726,1023,675,1138,675,1034,713,1121,710,1099,741,1117,669,1073,640,1129,640,1106,703,967,509,1130,514,898,647,1172,649,891,692,1170,691,987,749,1110,747],
  [216,208,869,85,947,324,931,249,1012,112,1068,119,1063,236,1060,57,1045,379,1092,105,1150,293,1171,139,1119,234,1118,161,1146,226,1145,186,1169,153,1113,141,1092,196,1090,168,1141,108,927,302,918,71,1090,349,1079,73,1127,357,1127,137,1176,272,1175],
  [629,626,867,507,941,741,941,720,1012,556,1071,558,1071,708,1071,475,1052,781,1092,521,1150,715,1173,565,1115,697,1115,593,1155,664,1155,628,1176,628,1123,590,1098,666,1098,628,1149,537,922,719,921,486,1080,756,1077,482,1127,768,1125,548,1177,694,1177],
  [1035,1043,869,943,931,1164,947,1166,1012,1020,1078,1017,1060,1150,1063,873,1092,1196,1045,957,1171,1119,1150,1018,1118,1122,1119,1030,1145,1101,1146,1071,1169,1108,1113,1066,1090,1119,1092,1093,1141,965,923,1143,926,898,1079,1184,1086,890,1123,1180,1129,988,1175,1110,1175],
];

export const WIDTH_RANGE = [.78, 1.12] as const;
export const LENGTH_RANGE = [.75, 1.1] as const;

// Split the change around the midface so shortening the face doesn't expose
// a long strip of neck. Pitched views are already foreshortened in the sheet.
export function faceOffsets(length: number, eyeToChin: number, yaw: number, pitch: number) {
  const turn = Math.abs(yaw / LIMIT.yaw), tilt = Math.abs(pitch / LIMIT.pitch);
  const depth = Math.min(120, Math.max(0, eyeToChin));
  const delta = depth * (1-length) * (1-.25*turn) * (1-.65*tilt);
  return { eyes: delta*.38, chin: -delta*.62 };
}

export function faceProportions(sheet: string) {
  return sheet === SHEETS[0]
    ? { faceLength: .85, referenceStyle: 1, cheekWidth: .91, jawWidth: .86, noseScale: 1.25, mouthScale: 1.31 }
    : { faceLength: 1, referenceStyle: 0, cheekWidth: 1, jawWidth: 1, noseScale: 1, mouthScale: 1.08 };
}

export function preset(index: number): HeadProfile {
  return { schema_version: "avatar.head_angles.v1", name: index ? "민트" : "고양이",
    sheet: SHEETS[index], tiles: (index ? mint : cat).map(trace), scale: .91, offset: [0,-14],
    eyeScale: 1.06, eyeFit: defaultEyeFit(), irisColor: index ? "#239bce" : "#ffad20", irisTint: index ? .94 : 0, ...faceProportions(SHEETS[index]),
    occlusion: .74, axes: responses(), parts: springs(!index) };
}

export function parseHead(value: unknown): HeadProfile {
  const p = value as HeadProfile;
  const bad = () => { throw new Error("캐릭터 이미지와 9방향 리그 설정을 확인해 주세요."); };
  const check = (v: number, min: number, max: number) => {
    if (!Number.isFinite(v) || v < min || v > max) bad();
  };
  const pair = (v: Pair, min: number, max: number) => {
    if (!Array.isArray(v) || v.length !== 2) bad();
    check(v[0], min, max); check(v[1], min, max);
  };
  if (!p || p.schema_version !== "avatar.head_angles.v1" || typeof p.name !== "string" ||
      !p.name.trim() || p.name.length > 32 || typeof p.sheet !== "string" ||
      (!SHEETS.includes(p.sheet) && (p.sheet.length > 16000000 || !/^data:image\/(png|webp);base64,[A-Za-z0-9+/]+=*$/.test(p.sheet))) ||
      !Array.isArray(p.tiles) || p.tiles.length !== 9 || !p.parts || !p.axes) bad();
  check(p.scale, .5, 1.4); pair(p.offset, -80, 80);
  if (typeof p.irisColor !== "string" || !/^#[0-9a-f]{6}$/i.test(p.irisColor)) bad();
  check(p.irisTint, 0, 1);
  // Older v1 profiles omit these fields. Keep every explicit setting, including zero.
  const defaults = faceProportions(p.sheet);
  const { noseScale = defaults.noseScale, cheekWidth = defaults.cheekWidth, jawWidth = defaults.jawWidth } = p;
  const { faceLength = defaults.faceLength, referenceStyle = defaults.referenceStyle } = p;
  const eyeFit = p.eyeFit === undefined ? defaultEyeFit() : p.eyeFit;
  if (!eyeFit || typeof eyeFit !== "object") bad();
  check(eyeFit.browGap,-4,4);
  check(eyeFit.browFollow,0,1);
  check(eyeFit.lidFollow,0,1);
  check(faceLength, ...LENGTH_RANGE);
  check(referenceStyle, 0, 1);
  check(cheekWidth, ...WIDTH_RANGE);
  check(jawWidth, ...WIDTH_RANGE);
  check(noseScale,0,1.6);
  if (p.blush !== undefined) check(p.blush,0,2);
  check(p.eyeScale, .5, 1.5); check(p.mouthScale, .5, 1.5); check(p.occlusion, 0, 1);
  for (const tile of p.tiles) {
    if (!tile?.points) bad();
    pair(tile.offset, -100, 100);
    for (const key of KEYS) pair(tile.points[key], 0, CELL);
    if (tile.points.eyeL[0] >= tile.points.eyeR[0] || tile.points.mouth[1] <= Math.max(tile.points.eyeL[1], tile.points.eyeR[1])) bad();
  }
  for (const key of MOVING) {
    const part = p.parts[key];
    if (!part) bad();
    check(part.strength, 0, 2); check(part.frequency, 1, 9); check(part.damping, .2, 1.4);
  }
  for (const key of AXES) {
    const r = p.axes[key];
    if (!r || typeof r.invert !== "boolean") bad();
    check(r.gain, 0, 3); check(r.deadzone, 0, 8); check(r.limit, 0, LIMIT[key]); check(r.smoothing, 16, 400);
  }
  return { ...p, eyeFit, faceLength, referenceStyle, cheekWidth, jawWidth, noseScale };
}

export function weights(yaw: number, pitch: number) {
  const u = Math.min(1, Math.abs(yaw) / LIMIT.yaw), v = Math.min(1, Math.abs(pitch) / LIMIT.pitch);
  const x = yaw < 0 ? -1 : 1, y = pitch < 0 ? -3 : 3;
  return { indices: [4, 4+x, 4+y, 4+x+y], blend: [(1-u)*(1-v), u*(1-v), (1-u)*v, u*v] };
}
