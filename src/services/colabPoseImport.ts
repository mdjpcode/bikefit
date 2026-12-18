import type { PoseFrame, PoseFrameLandmarks } from '../engine/types';

export const COLAB_NOTEBOOK_URL =
  'https://colab.research.google.com/github/mdjpcode/bikefit/blob/main/colab/VeloFit_ViTPose_Pipeline.ipynb';

export interface ColabPoseExport {
  schema: 'velofit-colab-pose-v1';
  model: string;
  sourceClip: string;
  fps: number;
  width: number;
  height: number;
  facing: 'right' | 'left';
  processedAtIso: string;
  processingSeconds?: number;
  frames: PoseFrame[];
}

const REQUIRED_KEYS: Array<keyof PoseFrameLandmarks> = [
  'toe',
  'heel',
  'ankle',
  'knee',
  'hip',
  'shoulder',
  'elbow',
  'wrist',
];

/**
 * Validate and parse a `.velofit-pose.json` file exported from the Google Colab ViTPose GPU notebook.
 */
export function parseColabPoseJson(rawText: string): ColabPoseExport {
  const parsed = JSON.parse(rawText) as Partial<ColabPoseExport>;
  if (!parsed || parsed.schema !== 'velofit-colab-pose-v1') {
    throw new Error(
      'Invalid pose file format. Expected a .velofit-pose.json exported from the VeloFit Colab GPU notebook.'
    );
  }
  if (!Array.isArray(parsed.frames) || parsed.frames.length < 10) {
    throw new Error(
      'Colab pose file contains fewer than 10 frames. Record at least 10–15 seconds of steady pedaling.'
    );
  }

  const validFrames: PoseFrame[] = [];
  for (const frame of parsed.frames) {
    if (
      typeof frame?.timestampMs !== 'number' ||
      !frame.landmarks ||
      typeof frame.landmarks !== 'object'
    ) {
      continue;
    }
    const ok = REQUIRED_KEYS.every((k) => {
      const p = frame.landmarks[k];
      return p && typeof p.x === 'number' && typeof p.y === 'number';
    });
    if (ok) {
      validFrames.push({
        timestampMs: frame.timestampMs,
        crankAngleDeg: frame.crankAngleDeg,
        landmarks: frame.landmarks,
      });
    }
  }

  if (validFrames.length < 10) {
    throw new Error('Could not find enough valid 8-landmark frames in the Colab pose export.');
  }

  return {
    schema: 'velofit-colab-pose-v1',
    model: parsed.model || 'ViTPose (Colab GPU)',
    sourceClip: parsed.sourceClip || 'colab-clip.mp4',
    fps: typeof parsed.fps === 'number' && parsed.fps > 0 ? parsed.fps : 60,
    width: parsed.width || 1920,
    height: parsed.height || 1080,
    facing: parsed.facing === 'left' ? 'left' : 'right',
    processedAtIso: parsed.processedAtIso || new Date().toISOString(),
    processingSeconds: parsed.processingSeconds,
    frames: validFrames,
  };
}
