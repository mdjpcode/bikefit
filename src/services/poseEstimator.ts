import { dependencies } from '../../package.json';
import type { PoseFrameLandmarks } from '../engine/types';

export type PoseFacingDirection = 'right' | 'left';

interface MediaPipeLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

interface PoseLandmarkerInstance {
  detectForVideo(video: HTMLVideoElement, timestampMs: number): {
    landmarks?: MediaPipeLandmark[][];
  };
  close(): void;
}

let cachedLandmarker: PoseLandmarkerInstance | null = null;
let loadingPromise: Promise<PoseLandmarkerInstance> | null = null;

/**
 * Lazily load MediaPipe BlazePose WebGL landmarker for on-device Samsung S21 / browser inference.
 */
export async function getPoseLandmarker(): Promise<PoseLandmarkerInstance> {
  if (cachedLandmarker) return cachedLandmarker;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const vision = await import('@mediapipe/tasks-vision');
    const filesetResolver = await vision.FilesetResolver.forVisionTasks(
      `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${dependencies['@mediapipe/tasks-vision']}/wasm`
    );
    const landmarker = await vision.PoseLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.45,
      minPosePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    });
    cachedLandmarker = landmarker as unknown as PoseLandmarkerInstance;
    return cachedLandmarker;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

/**
 * Map MediaPipe 33-keypoint normalized image coordinates (origin top-left, +y down)
 * into our standardized sagittal biomechanical coordinates (+x forward, +y upward, pixel units).
 */
export function mapMediaPipeToSagittalLandmarks(
  mpLandmarks: MediaPipeLandmark[],
  videoWidth: number,
  videoHeight: number,
  facing: PoseFacingDirection
): PoseFrameLandmarks | null {
  if (!mpLandmarks || mpLandmarks.length < 33) return null;

  // Choose near-side landmarks automatically based on camera facing direction
  // Facing right -> rider's right side faces the camera (indices 12, 14, 16, 24, 26, 28, 30, 32)
  // Facing left  -> rider's left side faces the camera (indices 11, 13, 15, 23, 25, 27, 29, 31)
  const useRight = facing === 'right';
  const idx = useRight
    ? {
        shoulder: 12,
        elbow: 14,
        wrist: 16,
        hip: 24,
        knee: 26,
        ankle: 28,
        heel: 30,
        toe: 32,
      }
    : {
        shoulder: 11,
        elbow: 13,
        wrist: 15,
        hip: 23,
        knee: 25,
        ankle: 27,
        heel: 29,
        toe: 31,
      };

  const toBio = (lm: MediaPipeLandmark) => ({
    x: (useRight ? lm.x : 1 - lm.x) * videoWidth,
    y: (1 - lm.y) * videoHeight, // invert screen Y so +y points vertically upward
    confidence: typeof lm.visibility === 'number' ? lm.visibility : 0.85,
  });

  return {
    shoulder: toBio(mpLandmarks[idx.shoulder]),
    elbow: toBio(mpLandmarks[idx.elbow]),
    wrist: toBio(mpLandmarks[idx.wrist]),
    hip: toBio(mpLandmarks[idx.hip]),
    knee: toBio(mpLandmarks[idx.knee]),
    ankle: toBio(mpLandmarks[idx.ankle]),
    heel: toBio(mpLandmarks[idx.heel]),
    toe: toBio(mpLandmarks[idx.toe]),
  };
}
