/// <reference lib="webworker" />
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { HolisticWorkerMessage } from "@/lib/motion-preview";

type Input =
  | { type: "init"; wasmRoot: string; modelUrl: string; minConfidence: number }
  | { type: "frame"; bitmap: ImageBitmap; timestampMs: number };

const scope = self as DedicatedWorkerGlobalScope;
const send = (message: HolisticWorkerMessage) => scope.postMessage(message);
let detector: PoseLandmarker | undefined;

// The local holistic bundle contains both pose models. Run only that graph:
// the face session already owns blendshapes, landmarks and head rotation.
scope.onmessage = async ({ data }: MessageEvent<Input>) => {
  try {
    if (data.type === "init") {
      detector = await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(data.wasmRoot), {
        baseOptions: { modelAssetPath: data.modelUrl, delegate: "CPU" },
        runningMode: "VIDEO",
        minPoseDetectionConfidence: data.minConfidence,
        minPosePresenceConfidence: data.minConfidence,
        minTrackingConfidence: .5,
        outputSegmentationMasks: false,
      });
      send({ type: "ready", delegate: "CPU" });
      return;
    }
    if (!detector) throw new Error("상체 추적 준비 중");
    const result = detector.detectForVideo(data.bitmap, Math.round(data.timestampMs));
    send({ type: "frame", frame: {
      pose: result.landmarks[0] ?? [], timestampMs: data.timestampMs,
      face: [], blendshapes: {}, leftHand: [], rightHand: [],
    } });
  } catch (error) {
    send({ type: "error", message: error instanceof Error ? error.message : "상체 추적 오류" });
  } finally {
    if (data.type === "frame") data.bitmap.close();
  }
};
