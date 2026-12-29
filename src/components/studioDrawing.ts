import type { BikeConfig, LandmarkName } from '../engine/types';

type Point = { cx: number; cy: number };
type Context = CanvasRenderingContext2D;
type Pose = Record<LandmarkName, Point>;
const point = (cx: number, cy: number) => ({ cx, cy });
const tau = 2 * Math.PI;

function line(ctx: Context, a: Point, b: Point, width: number, color: string | CanvasGradient) {
  ctx.beginPath();
  ctx.moveTo(a.cx, a.cy);
  ctx.lineTo(b.cx, b.cy);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function ring(ctx: Context, p: Point, radius: number, width: number, color: string | CanvasGradient) {
  ctx.beginPath();
  ctx.arc(p.cx, p.cy, radius, 0, tau);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function metal(ctx: Context, a: Point, b: Point, width: number) {
  const theta = Math.atan2(b.cy - a.cy, b.cx - a.cx);
  const dx = (-Math.sin(theta) * width) / 2;
  const dy = (Math.cos(theta) * width) / 2;
  const tint = ctx.createLinearGradient(a.cx - dx, a.cy - dy, a.cx + dx, a.cy + dy);
  tint.addColorStop(0, '#a5b7cc');
  tint.addColorStop(0.28, '#617896');
  tint.addColorStop(0.83, '#344661');
  tint.addColorStop(1, '#243349');
  line(ctx, a, b, width, tint);
}

// Decorative frame and wheels. Landmarks are always projected separately from the pose data.
export function drawBike(
  ctx: Context,
  bike: BikeConfig,
  project: (x: number, y: number) => Point,
  scale: number
) {
  ctx.save();
  const bb = project(0, 0);
  const rear = project(-415, 65);
  const front = project(590, 65);
  const radius = 340 * scale;
  const floor = rear.cy + radius;
  const rim = ctx.createLinearGradient(0, floor - 2 * radius, 0, floor);
  rim.addColorStop(0, '#61748d');
  rim.addColorStop(0.36, '#2d405a');
  rim.addColorStop(1, '#43536a');
  line(ctx, point(70, floor + 1), point(690, floor + 1), 1, '#41526c');
  for (const hub of [rear, front]) {
    ring(ctx, hub, radius - 3, 7, '#050a14');
    ring(ctx, hub, radius, 1.2, '#7f91ac');
    ring(ctx, hub, radius - 13, 15, rim);
    ring(ctx, hub, radius - 13, 12, '#17243a');
    ring(ctx, hub, radius - 6, 0.8, '#9aabbd');
    for (let i = 0; i < 20; i++) {
      const t = (tau * i) / 20;
      line(
        ctx,
        hub,
        point(hub.cx + Math.cos(t) * (radius - 20), hub.cy + Math.sin(t) * (radius - 20)),
        0.8,
        '#415572'
      );
    }
    ring(ctx, hub, 12, 2, '#506482');
    ring(ctx, hub, 6, 7, '#30445e');
  }
  const height = Math.sqrt(Math.max(10000, bike.saddleHeightMm ** 2 - bike.saddleSetbackMm ** 2));
  const seat = project(-bike.saddleSetbackMm, height);
  const cluster = project(-bike.saddleSetbackMm * 0.71, height * 0.71);
  const head = project(bike.cockpitReachMm - 95, bike.cockpitStackMm - 58);
  const fork = project(bike.cockpitReachMm - 60, bike.cockpitStackMm - 182);
  const bars = project(bike.cockpitReachMm, bike.cockpitStackMm);
  ctx.lineCap = 'round';
  metal(ctx, rear, cluster, 5);
  metal(ctx, rear, bb, 8);
  metal(ctx, seat, cluster, 9);
  metal(ctx, bb, cluster, 14);
  metal(ctx, fork, front, 9);
  metal(ctx, bb, fork, 16);
  metal(ctx, cluster, head, 9);
  metal(ctx, head, fork, 15);
  metal(ctx, head, bars, 6);
  line(ctx, point(seat.cx - 26, seat.cy), point(seat.cx + 28, seat.cy), 7, '#526681');
  if (bike.discipline === 'ttt') {
    const tilt = (bike.extensionTiltDeg * Math.PI) / 180;
    line(ctx, point(bars.cx - 15, bars.cy + 6), point(bars.cx + 11, bars.cy + 6), 6, '#879bb4');
    metal(ctx, bars, point(bars.cx + 82 * Math.cos(tilt), bars.cy - 82 * Math.sin(tilt)), 5);
  } else {
    ctx.beginPath();
    ctx.arc(bars.cx, bars.cy + 18, 18, -Math.PI / 2, Math.PI * 0.62);
    ctx.strokeStyle = '#98a9be';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  for (const side of [-1, 1]) {
    line(ctx, point(rear.cx, rear.cy + 10 * side), point(bb.cx, bb.cy + 28 * side), 1.4, '#8494af');
  }
  for (const hub of [rear, front]) ring(ctx, hub, 2.5, 2, '#aec2d6');
  ring(ctx, bb, 16, 27, '#0c1423');
  ring(ctx, bb, 23, 6, rim);
  ring(ctx, bb, 28, 1.5, '#879bb4');
  for (let i = 0; i < 5; i++) {
    line(
      ctx,
      bb,
      point(bb.cx + 22 * Math.cos((i * tau) / 5), bb.cy + 22 * Math.sin((i * tau) / 5)),
      5,
      '#506480'
    );
  }
  ctx.setLineDash([3, 5]);
  ring(ctx, bb, bike.crankLengthMm * scale, 1, '#789dc7');
  ctx.restore();
}

// Tapered anatomical shapes follow the measured joint axes. The helmet is illustrative.
export function drawPose(ctx: Context, pose: Pose, bb: Point, dragging: LandmarkName | null) {
  const { hip, knee, ankle, toe, heel, shoulder, elbow, wrist } = pose;
  ctx.save();
  ctx.lineCap = 'round';
  metal(ctx, bb, toe, 7);
  ring(ctx, bb, 4, 3, '#bbc9df');

  function segment(a: Point, b: Point, path: string, bright: boolean) {
    ctx.save();
    ctx.translate(a.cx, a.cy);
    ctx.rotate(Math.atan2(b.cy - a.cy, b.cx - a.cx));
    ctx.scale(Math.hypot(b.cx - a.cx, b.cy - a.cy) / 100, 1);
    const fill = ctx.createLinearGradient(0, -24, 0, 24);
    fill.addColorStop(0, bright ? '#527cd0' : '#405a85');
    fill.addColorStop(0.55, bright ? '#294d90' : '#24395f');
    fill.addColorStop(1, '#12213c');
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#6483b9';
    ctx.lineWidth = 0.9;
    const shape = new Path2D(path);
    ctx.fill(shape);
    ctx.stroke(shape);
    ctx.restore();
  }

  segment(knee, ankle, 'M-5 -12 Q11 -15 40 -9 L98 -6 Q110 0 100 8 L66 10 Q25 26 11 14 L-5 10Z', false);
  segment(heel, toe, 'M-4 4 Q-9 -22 7 -27 L31 -24 Q64 -7 105 -6 Q132 -4 128 5 L9 8Z', false);
  segment(hip, shoulder, 'M-7 -22 Q42 -50 94 -24 Q119 -21 114 4 Q103 32 67 32 Q37 25 8 26Z', true);
  segment(
    hip,
    knee,
    'M-17 8 C-25 -21 -3 -33 28 -25 Q54 -26 92 -14 Q115 -11 108 9 Q105 18 83 14 Q55 15 30 24 Q-10 29 -17 8Z',
    false
  );
  segment(hip, knee, 'M51 -23 L56 -22 L56 18 L51 19Z', true);
  line(ctx, shoulder, point(shoulder.cx + 28, shoulder.cy - 10), 23, '#304976');
  ctx.save();
  ctx.translate(shoulder.cx + 37, shoulder.cy - 14);
  ctx.rotate(0.13);
  ctx.fillStyle = '#2c436b';
  ctx.fill(new Path2D('M-18 -4 L19 -8 L24 13 L19 14 Q15 30 6 27 L-15 13Z'));
  ctx.fillStyle = '#0b162a';
  ctx.fill(new Path2D('M1 -5 L25 -8 L22 8 L9 12Z'));
  const helmet = new Path2D('M-42 1 Q-24 -21 2 -22 Q23 -22 26 -5 L-1 4 L-7 12 L-23 6Z');
  const shell = ctx.createLinearGradient(0, -23, 0, 10);
  shell.addColorStop(0, '#91acd9');
  shell.addColorStop(1, '#284576');
  ctx.fillStyle = shell;
  ctx.fill(helmet);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#7295c0';
  ctx.stroke(helmet);
  ctx.fillStyle = '#203354';
  ctx.fill(new Path2D('M-27 -3 Q-9 -17 13 -16 L-8 -8Z M-21 1 L12 -11 L-3 -3Z'));
  ctx.restore();
  segment(
    shoulder,
    elbow,
    'M-10 -12 Q1 -24 35 -15 L102 -10 Q117 0 102 10 L25 17 Q-30 24 -10 -12Z',
    true
  );
  segment(
    elbow,
    wrist,
    'M-2 -10 Q18 -15 51 -10 L99 -6 Q121 -11 112 8 Q99 9 94 7 L21 12 Q-25 13 -2 -10Z',
    false
  );

  ctx.shadowColor = '#18cfff';
  ctx.shadowBlur = 10;
  for (const [a, b] of [
    [hip, shoulder],
    [shoulder, elbow],
    [elbow, wrist],
    [hip, knee],
    [knee, ankle],
    [ankle, toe],
    [ankle, heel],
    [heel, toe],
  ]) {
    line(ctx, a, b, 3, '#54e3ff');
  }
  ctx.shadowBlur = 0;
  for (const key of Object.keys(pose) as LandmarkName[]) {
    const joint = pose[key];
    ring(ctx, joint, dragging === key ? 10 : 7, 1.3, '#62defd');
    ring(ctx, joint, 3, 6, '#123457');
    ring(ctx, joint, 2.1, 4, dragging === key ? '#fed273' : '#fff');
  }
  ctx.restore();
}
