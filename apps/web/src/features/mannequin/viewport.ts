import {
  Box3, BufferGeometry, CatmullRomCurve3, Color, DirectionalLight, GridHelper, Group, HemisphereLight, MOUSE,
  Line, LineBasicMaterial, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Scene,
  TubeGeometry, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { sections, type Length } from "./measurements";
import type { Mannequin } from "./model";
import { measurements } from "@/components/characters/profile-prompts";
import { dragJoint, handles, jointPosition, poseRig, type Handle, type Pose } from "./pose";

export const views = { 정면: 0, 사선: 42, 측면: 90, 후면: 180 };
export type View = keyof typeof views;
// Existing orthographic drafts store position, target, zoom and half-height.
export type Framing = number[] | { perspective: number[] };

export const selfieFov = 75;
export function selfieFrame(scale: number) {
  // Eye, chin, forearm and foot landmarks fitted in the rig's 170-unit space.
  // Keep the lens just beyond the raised wrist as character height changes.
  const position = new Vector3(-4.48, 172.2, 57.29).multiplyScalar(scale);
  const target = new Vector3(1.79, 136.16, 12.28).multiplyScalar(scale);
  return { perspective: [...position.toArray(), ...target.toArray(), 1] };
}

function guidesFor(model: Mannequin) {
  const guides = new Group();
  const h = model.size.max.y;
  const material = (key: Length) => {
    const mat = new MeshBasicMaterial({ color: 0xa896ff });
    mat.name = key;
    return mat;
  };
  for (const key of sections) {
    const path = new CatmullRomCurve3(model.loops[key], true);
    guides.add(new Mesh(new TubeGeometry(path, 120, h * .00165, 8, true), material(key)));
  }
  const x = model.size.min.x - h * .055;
  const [l, r] = model.shoulders;
  const a = h * .012;
  const bracket = (key: Length, points: Vector3[]) => {
    const mat = new LineBasicMaterial({ color: 0xb7b1fc, transparent: true, opacity: .9, depthTest: false });
    mat.name = key;
    const line = new Line(new BufferGeometry().setFromPoints(points), mat);
    line.renderOrder = 1;
    guides.add(line);
  };
  bracket("height_cm", [new Vector3(x + a, 0), new Vector3(x - a, 0), new Vector3(x, 0),
    new Vector3(x, h), new Vector3(x - a, h), new Vector3(x + a, h)]);
  bracket("shoulder_cm", [l, l.clone().setY(l.y + 4 * a), r.clone().setY(r.y + 4 * a), r]);
  return guides;
}

// Screen-space text stays crisp and is never part of the GLB. Hide it when
// the camera is tilted enough for several sections to project onto one another.
function drawReadings(ctx: CanvasRenderingContext2D, w: number, h: number, model: Mannequin,
  camera: OrthographicCamera, active?: Length) {
  const project = (p: Vector3) => {
    const v = p.clone().project(camera);
    return { x: (1 + v.x) * w / 2, y: (1 - v.y) * h / 2 };
  };
  const height = model.size.max.y;
  const axis = camera.getWorldDirection(new Vector3());
  if (Math.abs(axis.y) > .22) return;
  const frontal = Math.abs(axis.z) > .55;
  const small = w < 470;
  ctx.font = '500 12px system-ui, sans-serif';
  ctx.textBaseline = "middle";
  const origin = project(new Vector3(0, height / 2, 0));
  const px = height * camera.zoom * h / (2 * camera.top);
  const labelX = origin.x + px * .22 + 14;
  let last = 0;
  for (const [key, title] of measurements) {
    if (key === "weight_kg") continue;
    const text = (small ? "" : title + "   ") + Number(model.measured[key].toFixed(2)) + " cm";
    ctx.fillStyle = key === active ? "#d6ff78" : "#f1f1fb";
    if (key === "height_cm") {
      if (!frontal) continue;
      const x = project(new Vector3((model.size.min.x - height * .055) * -Math.sign(axis.z), height / 2, 0)).x - 10;
      ctx.textAlign = "right";
      if (x > ctx.measureText(text).width + 4) ctx.fillText(text, x, origin.y);
      continue;
    }
    const shoulder = key === "shoulder_cm";
    if (shoulder && !frontal) continue;
    const points = shoulder ? model.shoulders : model.loops[key];
    const anchor = points.map(project).reduce((a, b) => a.x > b.x ? a : b);
    if (shoulder) anchor.y -= .048 * px;
    const y = Math.max(last + 18, anchor.y);
    if (anchor.y < 0 || y > h - 6 || labelX + ctx.measureText(text).width > w - 6) continue;
    last = y;
    ctx.textAlign = "left";
    ctx.fillText(text, labelX, y);
    ctx.beginPath();
    ctx.moveTo(anchor.x + 3, anchor.y);
    ctx.lineTo(labelX - 8, y);
    ctx.strokeStyle = key === active ? "#d6ff78" : "#b1b2ccaa";
    ctx.stroke();
  }
}

// Render only on camera, size, guide or model changes.
export function createViewport(host: HTMLElement, onOrbit: () => void, onLost: () => void, framed = false) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-label", "3D 마네킹 미리보기");
  const overlay = document.createElement("canvas");
  overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  overlay.setAttribute("aria-hidden", "true");
  const ctx = overlay.getContext("2d");
  host.append(canvas);
  if (!framed) host.append(overlay);
  const orthographic = new OrthographicCamera(-1, 1, 1, -1, .01, 30);
  const perspective = new PerspectiveCamera(selfieFov, 4 / 5, .005, 30);
  let camera: OrthographicCamera | PerspectiveCamera = orthographic;
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = .05;
  controls.maxDistance = 12;
  controls.minZoom = .65;
  controls.maxZoom = 5;
  controls.minPolarAngle = Math.PI * .22;
  controls.maxPolarAngle = Math.PI * .72;
  controls.zoomToCursor = true;
  const scene = new Scene();
  if (framed) scene.background = new Color(0x434954);
  scene.add(new HemisphereLight(0xf1f4ff, 0x797786, 1.15));
  const light = (color: number, intensity: number, x: number, y: number, z: number) => {
    const source = new DirectionalLight(color, intensity);
    source.position.set(x, y, z);
    scene.add(source);
  };
  light(0xfff6ea, 2.15, -3, 5, 3);
  light(0xe2e7ff, 1.65, 3, 2, -3);
  light(0xc6d9ff, .38, 2, 1, 3);
  const grid = new GridHelper(6, 60, 0xb1b5c8, 0xa7aec3);
  grid.material.transparent = true;
  grid.material.opacity = .16;
  scene.add(grid);
  let height = 1.7;
  let guides = new Group();
  let current: Mannequin | undefined;
  let rig: ReturnType<typeof poseRig> | undefined;
  let currentPose: Pose = {};
  const markers = framed ? handles.map(handle => ({
    handle, element: host.querySelector<HTMLElement>(`[data-joint="${handle[0]}"]`),
  })) : [];
  function project(point: Vector3) {
    const v = point.project(camera);
    return { x: (1 + v.x) * canvas.clientWidth / 2, y: (1 - v.y) * canvas.clientHeight / 2, z: v.z };
  }
  function positionMarkers() {
    if (!current) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const left = canvas.offsetLeft, top = canvas.offsetTop;
    for (const { handle, element } of markers) {
      if (!element) continue;
      const { x, y, z } = project(jointPosition(current.joints, currentPose, handle));
      element.style.visibility = z >= -1 && z <= 1 && x >= 0 && x <= w && y >= 0 && y <= h ? "visible" : "hidden";
      element.style.left = left + x + "px";
      element.style.top = top + y + "px";
    }
  }
  let ratio = 9 / 16;
  let focused: Length | undefined;
  function draw() {
    grid.visible = !framed && Math.abs(camera.position.y - controls.target.y) > .01;
    const direction = camera.getWorldDirection(new Vector3());
    for (const guide of guides.children) {
      if (!(guide instanceof Line)) continue;
      guide.visible = Math.abs(direction.z) > .55;
      if (guide.material.name === "height_cm") guide.scale.x = direction.z > 0 ? -1 : 1;
    }
    renderer.render(scene, camera);
    if (framed) positionMarkers();
    if (framed || !ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (current && guides.visible) drawReadings(ctx, host.clientWidth, host.clientHeight, current, orthographic, focused);
  }
  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    if (framed) {
      const frameHeight = Math.min(h, w / ratio);
      renderer.setSize(Math.round(frameHeight * ratio), Math.round(frameHeight));
      draw();
      return;
    }
    renderer.setSize(w, h);
    overlay.width = canvas.width;
    overlay.height = canvas.height;
    ctx?.scale(renderer.getPixelRatio(), renderer.getPixelRatio());
    const aspect = w / h;
    setBounds(height * Math.max(.55, .32 / aspect), aspect);
    draw();
  }
  function setBounds(top: number, aspect: number) {
    Object.assign(orthographic, { top, bottom: -top, right: top * aspect, left: -top * aspect });
    orthographic.updateProjectionMatrix();
  }
  function switchToOrthographic() {
    if (camera === orthographic) return;
    // Back out of the close-up before fitting the whole figure, preserving
    // the viewing angle and keeping all vertices in front of the near plane.
    orthographic.position.copy(camera.position).sub(controls.target).setLength(4).add(controls.target);
    orthographic.lookAt(controls.target);
    controls.object = camera = orthographic;
  }
  function fitFrame() {
    if (!current || !framed) return;
    switchToOrthographic();
    camera.updateMatrixWorld();
    const box = new Box3(), p = new Vector3();
    // Fit the projected vertices rather than the axis-aligned world bounds.
    for (const mesh of current.body.children) {
      if (!(mesh instanceof Mesh)) continue;
      const v = mesh.geometry.getAttribute("position");
      for (let i = 0; i < v.count; i++) box.expandByPoint(p.fromBufferAttribute(v, i).applyMatrix4(camera.matrixWorldInverse));
    }
    const center = box.getCenter(new Vector3()).applyMatrix4(camera.matrixWorld);
    camera.position.add(center.clone().sub(controls.target));
    controls.target.copy(center);
    camera.zoom = 1;
    setBounds(Math.max(box.max.y - box.min.y, (box.max.x - box.min.x) / ratio) * .56, ratio);
    controls.update();
    draw();
  }
  function face(view: View) {
    switchToOrthographic();
    const angle = views[view] * Math.PI / 180;
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.target.set(0, height * .5, 0);
    camera.position.set(4 * Math.sin(angle), height * .5 + (view === "사선" ? .4 : 0), 4 * Math.cos(angle));
    controls.update();
    if (framed) fitFrame();
    draw();
  }
  controls.addEventListener("change", draw);
  controls.addEventListener("start", onOrbit);
  canvas.addEventListener("webglcontextlost", onLost);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  face("정면");
  return {
    face,
    fitFrame,
    isPerspective: () => camera === perspective,
    framing(): Framing {
      const values = [...camera.position.toArray(), ...controls.target.toArray(), camera.zoom];
      return camera === perspective ? { perspective: values } : [...values, orthographic.top];
    },
    restoreFrame(frame: Framing) {
      const ortho = Array.isArray(frame);
      const values = ortho ? frame : frame?.perspective;
      if (!framed || !Array.isArray(values) || values.length !== (ortho ? 8 : 7)
        || !values.every(n => Number.isFinite(n) && Math.abs(n) < 30)
        || values[6] < controls.minZoom || values[6] > controls.maxZoom || (ortho && values[7] <= 0)) return;
      controls.object = camera = ortho ? orthographic : perspective;
      camera.position.fromArray(values);
      controls.target.fromArray(values, 3);
      camera.zoom = values[6];
      if (ortho) setBounds(values[7], ratio);
      else {
        perspective.aspect = ratio;
        perspective.updateProjectionMatrix();
      }
      controls.update();
      draw();
    },
    pan(enabled: boolean) { controls.mouseButtons.LEFT = enabled ? MOUSE.PAN : MOUSE.ROTATE; },
    pose(value: Pose) {
      currentPose = value;
      rig?.(value);
      draw();
    },
    move(handle: Handle, clientX: number, clientY: number) {
      if (!current || !framed) return;
      const rect = canvas.getBoundingClientRect();
      return dragJoint(current.joints, currentPose, handle, {
        x: (clientX - rect.left) * canvas.clientWidth / rect.width,
        y: (clientY - rect.top) * canvas.clientHeight / rect.height,
      }, project);
    },
    aspect(value: string) {
      const [a, b] = value.split(":").map(Number);
      if (!(a > 0 && b > 0 && a / b >= .25 && a / b <= 4)) throw new Error("화면 비율을 확인하세요.");
      ratio = a / b;
      if (camera === perspective) {
        perspective.aspect = ratio;
        perspective.updateProjectionMatrix();
      } else fitFrame();
      resize();
    },
    async poseFile() {
      if (!current || !framed) throw new Error("3D 화면을 다시 열어 주세요.");
      const body = current.body.clone();
      body.name = "Posed mannequin";
      body.userData = { ...body.userData, pose: currentPose };
      // Freeze vertex buffers before loading the exporter. The editor can
      // keep moving while the file is encoded.
      for (const mesh of body.children) if (mesh instanceof Mesh) mesh.geometry = mesh.geometry.clone();
      const lens = camera.clone();
      if (lens instanceof PerspectiveCamera) lens.fov = lens.getEffectiveFOV();
      else {
        // Three's GLTFExporter writes twice right/top as xmag/ymag.
        lens.right /= 2 * lens.zoom;
        lens.top /= 2 * lens.zoom;
      }
      lens.zoom = 1;
      lens.name = "Pose camera";
      return glbFile(new Scene().add(body, lens), "pose.glb");
    },
    async capture(): Promise<File> {
      if (!current || !framed || renderer.getContext().isContextLost()) throw new Error("3D 화면을 다시 열어 주세요.");
      const pixelRatio = renderer.getPixelRatio();
      const longSide = 1920;
      try {
        renderer.setPixelRatio(1);
        renderer.setSize(Math.round(longSide * Math.min(ratio, 1)), Math.round(longSide / Math.max(ratio, 1)), false);
        renderer.render(scene, camera);
        // Canvas encoding snapshots the pixels synchronously before returning.
        return new Promise((resolve, reject) => canvas.toBlob(blob => {
          if (blob) resolve(new File([blob], "mannequin-pose.png", { type: "image/png" }));
          else reject(new Error("포즈 렌더링을 완료하지 못했습니다."));
        }, "image/png"));
      } finally {
        renderer.setPixelRatio(pixelRatio);
        resize();
      }
    },
    zoom(multiplier: number) {
      camera.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, camera.zoom * multiplier));
      camera.updateProjectionMatrix();
      draw();
    },
    show(model: Mannequin) {
      current = model;
      const nextHeight = model.size.max.y;
      camera.position.y += (nextHeight - height) / 2;
      controls.target.y += (nextHeight - height) / 2;
      height = nextHeight;
      if (framed) rig = poseRig(model);
      else guides = guidesFor(model);
      scene.add(model.body, guides);
      resize();
      return () => {
        current = undefined;
        rig?.({});
        rig = undefined;
        scene.remove(model.body, guides);
        guides.children.forEach(obj => {
          if (obj instanceof Mesh || obj instanceof Line) { obj.geometry.dispose(); obj.material.dispose(); }
        });
      };
    },
    highlight(enabled: boolean, active?: Length) {
      focused = active;
      guides.visible = enabled;
      guides.children.forEach(obj => {
        if (obj instanceof Mesh || obj instanceof Line) {
          obj.material.color.set(obj.material.name === active ? 0xd6ff78 : 0x8272ff);
        }
      });
      draw();
    },
    dispose() {
      observer.disconnect();
      controls.dispose();
      grid.dispose();
      canvas.removeEventListener("webglcontextlost", onLost);
      renderer.dispose();
      canvas.remove();
      overlay.remove();
    },
  };
}

export async function downloadMannequin(model: Mannequin, name: string) {
  downloadPoseFile(await glbFile(model.body, name + "-mannequin.glb"));
}

async function glbFile(object: Group | Scene, filename: string) {
  const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
  const binary = await new GLTFExporter().parseAsync(object, { binary: true });
  if (!(binary instanceof ArrayBuffer)) throw new Error("GLB export failed");
  return new File([binary], filename, { type: "model/gltf-binary" });
}

export function downloadPoseFile(file: File, filename = file.name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
