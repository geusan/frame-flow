import {
  Box3, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Vector3,
} from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { sections, type Dimensions, type Length, type Section } from "./measurements";

// Station coordinates use a 170-unit standing form. Convert once at the vertex
// buffer so the exported glTF and the preview both use metres, with +Y up.
type Station = [y: number, widthRadius: number, depthRadius: number, z?: number, x?: number, contour?: "chest" | "face"];
const sides = 80;
const steps = 5;

function point([y, a, b, z = 0, x = 0, contour]: Station, index: number) {
  const angle = index * 2 * Math.PI / sides;
  const u = Math.sin(angle), v = Math.cos(angle);
  // A shallow central bridge on the front of the dress form, flat across the back.
  let depth = b * v;
  if (v > 0 && contour === "chest") depth *= 1 + .19 * Math.exp(-(((Math.abs(u) - .41) / .38) ** 2));
  if (v > 0 && contour === "face") depth += v ** 24 * 1.1;
  return new Vector3(x + a * u, y, z + depth);
}

function perimeter(points: Vector3[]) {
  return points.reduce((length, p, i) => length + p.distanceTo(points[(i + 1) % points.length]), 0);
}

// Fit the actual polygon rather than an analytic ellipse. The same vertices
// become both the cross-section in the body mesh and the guide path.
function fitted(y: number, target: number, depthRatio: number, z: number, contour?: Station[5]): Station {
  const unit: Station = [y, 1, depthRatio, 0, 0, contour];
  const radius = target / perimeter(Array.from({ length: sides }, (_, i) => point(unit, i)));
  return [y, radius, radius * depthRatio, z, 0, contour];
}

// Monotone Hermite interpolation keeps anchor planes exact without overshooting
// small sections (in particular the wrist and ankle).
function slope(before: number, after: number) {
  return before * after > 0 ? 2 * before * after / (before + after) : 0;
}

function loft(rows: Station[], scale: number, ends?: { openBase?: boolean; join?: Vector3[] }) {
  const positions: number[] = [], triangles: number[] = [];
  const rings = rows.map(row => Array.from({ length: sides }, (_, i) => point(row, i)));
  if (ends?.join) rings.push(ends.join);
  for (let r = 0; r < rings.length; r++) {
    const last = r === rings.length - 1;
    for (let j = 0; j < (last ? 1 : steps); j++) {
      const t = j / steps;
      for (let i = 0; i < sides; i++) {
        const a = rings[r][i], b = rings[r + 1]?.[i] ?? a;
        const prev = rings[r - 1]?.[i], next = rings[r + 2]?.[i];
        const dy = b.y - a.y;
        const blend = (k: "x" | "z") => {
          if (!j) return a[k];
          const d = b[k] - a[k];
          const ma = prev ? slope((a[k] - prev[k]) * dy / (a.y - prev.y), d) : d;
          const mb = next ? slope(d, (next[k] - b[k]) * dy / (next.y - b.y)) : d;
          return a[k] + t * (ma + t * (3 * d - 2 * ma - mb + t * (ma + mb - 2 * d)));
        };
        const index = positions.length / 3;
        positions.push(blend("x") * scale, (a.y + dy * t) * scale, blend("z") * scale);
        if (!last) {
          const right = index + (i === sides - 1 ? 1 - sides : 1);
          triangles.push(index, right, index + sides, right, right + sides, index + sides);
        }
      }
    }
  }
  const top = positions.length / 3 - sides;
  for (let i = 1; i < sides - 1; i++) {
    if (!ends?.openBase) triangles.push(0, i + 1, i);
    if (!ends?.join) triangles.push(top, top + i, top + i + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

// Split the lower torso rim between the two outer thigh arcs. Both inner
// arcs meet along one curved seam so the pelvis and legs form a closed mesh.
function thighJoin(rim: Station, side: number) {
  return Array.from({ length: sides }, (_, i) => {
    const j = side > 0 ? i : (sides - i) % sides;
    const p = point(rim, i);
    if (j > sides / 2) {
      p.y -= 5.1 * (p.x / rim[1]) ** 2;
      p.x = 0;
    }
    return p;
  });
}

// Relax the split into the two thigh loops. Keep every measurement plane
// pinned, including the hip at y=89, so smoothing cannot change the fit.
function smoothJoin(geometry: BufferGeometry, scale: number) {
  const p = geometry.getAttribute("position");
  const indices = geometry.getIndex()!;
  const adjacent = new Map<number, number[]>();
  for (let i = 0; i < indices.count; i++) {
    const a = indices.getX(i);
    const y = p.getY(a) / scale;
    if (y < 70 || y > 87) continue;
    const neighbours = adjacent.get(a) ?? [];
    neighbours.push(indices.getX(i % 3 === 2 ? i - 2 : i + 1));
    adjacent.set(a, neighbours);
  }
  const next = new Float32Array(p.count * 3);
  for (let pass = 0; pass < 12; pass++) {
    for (const [i, neighbours] of adjacent) {
      let x = 0, y = 0, z = 0;
      for (const j of neighbours) { x += p.getX(j); y += p.getY(j); z += p.getZ(j); }
      next[i*3] = (p.getX(i) + x / neighbours.length) / 2;
      next[i*3+1] = (p.getY(i) + y / neighbours.length) / 2;
      next[i*3+2] = (p.getZ(i) + z / neighbours.length) / 2;
    }
    for (const i of adjacent.keys()) p.setXYZ(i, next[i*3], next[i*3+1], next[i*3+2]);
  }
}

function readRing(mesh: Mesh, row: number) {
  const vertices = mesh.geometry.getAttribute("position");
  return Array.from({ length: sides }, (_, i) => new Vector3().fromBufferAttribute(vertices, row * steps * sides + i));
}

export function createMannequin(d: Dimensions) {
  const scale = d.height_cm / 170 / 100;
  const units = (cm: number) => cm / (100 * scale);
  const body = new Group();
  body.name = "Standing mannequin";
  const shell = new MeshStandardMaterial({ color: 0xdfe4e7, roughness: .57, metalness: .06 });
  function part(name: string, rows: Station[], ends?: Parameters<typeof loft>[2]) {
    const mesh = new Mesh(loft(rows, scale, ends), shell);
    mesh.name = name;
    body.add(mesh);
    return mesh;
  }

  const shoulder = units(d.shoulder_cm) / 2;
  const hip = fitted(89, units(d.hip_cm), .731, -1.55);
  const waist = fitted(106, units(d.waist_cm), .78, 0);
  const under = fitted(115, units(d.underbust_cm), .75, -.25);
  const chest = fitted(122, units(d.chest_cm), .735, 0, "chest");
  const baseWidth = Math.min(shoulder * .9, chest[1]);
  const rim: Station = [82.6, hip[1] * .946, hip[2] * .895, -1.65];
  const torsoRows: Station[] = [
    rim, [86, hip[1] * .985, hip[2] * .98, -1.65], hip,
    [96, hip[1] * .68 + waist[1] * .32, hip[2] * .61 + waist[2] * .39, -.25],
    waist, under, chest, [128.5, baseWidth, .9 * chest[2], -.6],
    [133.4, shoulder * .95, 8, -.9], [135.5, shoulder, 7.25, -.9],
    [137.8, shoulder * .89, 6.3, -.85], [140.5, 8.1, 5.7, -.55],
    [143.2, 5.25, 5.2, -.16], [147.5, 4.95, 5.3, .85], [152, 5.2, 5.1, 1.15],
  ];
  const torso = part("Body", torsoRows, { openBase: true });
  part("Head", [
    [147.4, 1.3, 1.6, 7.7], [148.6, 3.45, 4.6, 5.4],
    [151.6, 5.88, 8.65, 1.62], [154, 6.83, 9.45, .93],
    [155.2, 7.02, 9.67, .68, 0, "face"], [158.5, 7.55, 9.96, .7],
    [160.2, 7.8, 10.2, .62], [163.4, 7.72, 9.89, .42],
    [166.5, 6.88, 8.5, .1], [168.8, 4.5, 5.6, -.3], [169.85, 1.9, 2.55, -.5],
    [170, .42, .57, -.5],
  ]);

  // Weight is a bounded style hint for limb fullness. It never overwrites a
  // measured torso section or implies a particular mass for the mesh.
  const fullness = d.weight_kg == null ? 1 : Math.min(1.22, Math.max(.84,
    (d.weight_kg / (60 * (d.height_cm / 170) ** 2)) ** .28));
  const thigh = Math.min(hip[1] * .5, 8.35 * fullness);
  const legs: BufferGeometry[] = [];
  const hipJoint = Math.max(thigh - .24, hip[1] * .47);
  const elbow = Math.max(shoulder + 4.6, hip[1] + 5);
  for (const side of [-1, 1]) {
    const limb = (name: string, rows: Station[]) => part(name + (side === -1 ? ".R" : ".L"),
      rows.map(([y, w, depth, z, x = 0]) => [y, w, depth, z, x * side]));
    limb("Ear", [[152.5, .35, .55, .3, 6.8], [154.8, .95, 1.4, .5, 7], [157.9, .68, 1.6, .2, 7.41], [158.8, .27, .6, .2, 7.43]]);
    limb("Arm", [
      [76.3, 2.12, 2.75, 2.6, elbow + 6.8], [79.6, 2.25, 2.85, 1.95, elbow + 6.35],
      [87, 2.88 * fullness, 3.7 * fullness, .2, elbow + 4.6],
      [94, 3.77 * fullness, 4.32 * fullness, -1.3, elbow + 2.65],
      [101, 3.29 * fullness, 3.72 * fullness, -2.75, elbow + .85],
      [104.5, 3.34 * fullness, 3.75 * fullness, -3.1, elbow],
      [111, 3.6 * fullness, 4.05 * fullness, -2.7, elbow * .72 + shoulder * .28],
      [121, 4.26 * fullness, 5.02 * fullness, -1.72, elbow * .35 + shoulder * .65],
      [129, 4.92 * fullness, 5.65 * fullness, -.65, shoulder + .32],
      [133, 4.79 * fullness, 5.46 * fullness, -.48, shoulder - .87],
      [136.7, 3.42 * fullness, 4, -.43, shoulder - 2.36], [138, 1.42, 1.97, -.56, shoulder - 3.27],
    ]);
    const wrist = elbow + 6.8;
    limb("Hand", [
      [58.7, .33, .55, 3.6, wrist + 1.33], [59.7, .78, 1.74, 3.77, wrist + 1.65],
      [62.4, 1.12, 2.98, 3.98, wrist + 2], [67, 1.4, 3.73, 3.88, wrist + 1.72],
      [72, 1.75, 3.47, 3.58, wrist + .85], [76.55, 2, 2.6, 2.72, wrist],
    ]);
    limb("Thumb", [[65.25, .54, .5, 8.54, wrist], [66.3, .92, .86, 8.56, wrist],
      [70.6, 1.22, 1.36, 6.82, wrist + .18], [74, 1.05, 1.2, 4.4, wrist + .17]]);
    const root = hipJoint;
    const ankle = root + 3.85;
    const leg: Station[] = [
      [5, 2.8, 3.65, -.8, ankle], [8, 2.96, 3.91, -1.08, ankle],
      [12, 2.87, 3.63, -1.15, ankle - .31], [19, 3.49 * fullness, 4.32 * fullness, -1.42, ankle - .88],
      [31, 5.33 * fullness, 6.12 * fullness, -1.42, root + 2.62],
      [36.5, 5.38 * fullness, 6.1 * fullness, -.85, root + 2.47],
      [43, 4.57 * fullness, 4.95 * fullness, .55, root + 1.85],
      [47, 4.94 * fullness, 5.52 * fullness, 1.17, root + 1.78],
      [52.5, 5.28 * fullness, 5.98 * fullness, 1.02, root + 1.65],
      [62, thigh * .83, thigh * 1.03, .67, root + 1.22],
      [74, thigh * .99, Math.min(hip[2] * .86, thigh * 1.21), -.27, root + .63],
    ];
    legs.push(loft(leg.map(([y, w, depth, z, x = 0]) => [y, w, depth, z, x * side]), scale, { join: thighJoin(rim, side) }));
    limb("Foot", [
      [0, 3.55, 11.5, 5.12, ankle + .36], [.65, 4.2, 12.18, 5.3, ankle + .33],
      [2.5, 4.4, 12, 5.45, ankle + .28], [3.65, 4.26, 11.29, 4.89, ankle + .18],
      [4.95, 3.85, 8.15, 1.97, ankle], [6.8, 3.24, 5.62, -.05, ankle],
      [9.65, 2.66, 3.18, -.8, ankle],
    ]);
  }

  const size = new Box3().setFromObject(body);
  const anchors = readRing(torso, torsoRows.findIndex(row => row[0] === 135.5));
  const loops = {} as Record<Section, Vector3[]>;
  const measured = {} as Record<Length, number>;
  for (const key of sections) {
    const row = { chest_cm: chest, underbust_cm: under, waist_cm: waist, hip_cm: hip }[key];
    loops[key] = readRing(torso, torsoRows.indexOf(row));
    measured[key] = perimeter(loops[key]) * 100;
  }
  const shoulders = [anchors[sides * 3 / 4], anchors[sides / 4]];
  measured.shoulder_cm = shoulders[0].distanceTo(shoulders[1]) * 100;
  measured.height_cm = (size.max.y - size.min.y) * 100;
  const pieces = [torso.geometry, ...legs];
  const joined = mergeGeometries(pieces.map(piece => piece.deleteAttribute("normal")));
  torso.geometry = mergeVertices(joined, 1e-6);
  smoothJoin(torso.geometry, scale);
  torso.geometry.computeVertexNormals();
  for (const geometry of [...pieces, joined]) geometry.dispose();
  body.userData = { schema: "mannequin.v1", dimensions: { ...d }, measured_cm: measured };
  const joints = { shoulder, elbow, hip: hipJoint, scale };
  return { body, measured, loops, shoulders, size, joints, dispose() {
    body.children.forEach(child => { if (child instanceof Mesh) child.geometry.dispose(); });
    shell.dispose();
  } };
}

export type Mannequin = ReturnType<typeof createMannequin>;
