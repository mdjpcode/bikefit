# VeloFit Studio — Video Bike Fit & 6-Hour Endurance Aero Monitor

A mobile-first cycling ergonomics, video-based positioning, hands-on adjustment playbook, and 6-hour endurance aero position tracker built for **Team Time Trial (TTT) / Ironman**, **Road**, and **Gravel Commuter** bikes.

## What Is Built

### 1. Five-Layer Biomechanics & Calibration Engine (`src/engine/`)
- **Layer 1 — Signal Processing & Calibration (`signalProcessing.ts`)**:
  - 4th-order zero-lag Butterworth low-pass filter (6 Hz cutoff) with `<0.35` keypoint confidence gating.
  - Pedal-circle yaw-skew eccentricity validation (auto-flags camera angles >10° / aspect ratio <0.985).
  - Crank-length pixel-to-mm calibration (co-planar with near-side leg, eliminating +4.2% to +8.7% wheelbase Z-offset error).
  - Dynamic crank-cycle segmentation separating Bottom Dead Center (180°), Maximum Knee Extension (~164°–170°), and Top Dead Center (0°), with −2.2° 2D-to-3D projection bias compensation and ±2.5° deadband.
- **Layer 2 — Rider Screening & Anthropometrics (`diagnostics.ts`)**:
  - Off-bike mobility screens (Hamstring Active SLR, Lumbar Forward Fold, Modified Thomas Test, Ankle WBLT), segment proportions, SQlab sit-bone usable saddle width rule, and weight-shift (>4.5 kg) recheck trigger.
- **Layer 3 — Discipline-Aware Diagnostics & Multi-Objective Scoring (`diagnostics.ts`)**:
  - Personalized target windows across **TTT**, **Road Race**, **Road Endurance**, and **Gravel Commuter** (including Commuter Cargo Toggle biasing torso +5° upright for backpacks ≥10% BW).
  - Three cross-checks: Compensated High Saddle (toe-down >22° / hip rock ≥25 mm), Coupled Upper-Body Root-Cause Clustering vs. Cranks Too Long, and Steve Hogg Balance Test disambiguation.
  - 0–100 weighted scoring with hard caps (≤70 compensated high saddle / ≥40 mm rock; ≤65 closed hip <43° or failed UCI TTT rules).
  - 11-zone discomfort tie-breaker matrix, hard-stop clinical escalation pause, and UK MHRA / EU MDR / US FDA 2026 non-diagnostic runtime claims filter.
- **Layer 4 — Exact Trigonometric & Coupled Geometry Solver (`kinematics.ts`)**:
  - Law-of-cosines two-link inverse kinematics (`R(θ)` and `dR/dθ`) clamped to 3–5 mm single-iteration steps.
  - Seatpost height ↔ setback coupling (`ΔH_eff ≈ −Δx cos(STA)`), head-tube spacer & stem-flip math (`+20.0 mm stack / −6.1 mm reach` on a 100 mm ±6° stem at 73° HTA), cleat fore-aft ankle drop (`Δc sin(α_f)`), crank shortening (`1:1` saddle raise / `2×` TDC clearance), 14-system pedal stack lookup table, and 38–45 mm gravel tubeless tire pressure calculator.
- **Layer 5 — Mechanical Playbook, 2026 Rulesets & Adaptation (`playbook.ts`, `regulations.ts`)**:
  - Strict 5-step adjustment hierarchy with expected benefits, trade-offs, coupled side-effect compensation, hands-on wrench instructions, and carbon torque/oval-rail/steerer-spacer safety guardrails.
  - 2026 regulatory compliance checks: **UCI Cat 1 / 2 / 3 / Default TT**, **World Triathlon / IRONMAN 2026**, **UK CTT**, and **UCI 2026 Mass-Start Road**.
  - 14–28 day neuromuscular adaptation schedule (including 60–70% aero volume target for TTT/Ironman).

### 2. Interactive Demo Mode (Explore While Off the Bike)
- Live 60 fps HTML5 Canvas inverse-kinematics cyclist simulator (`KinematicCanvas.tsx`, `DemoLabView.tsx`) across 4 scenarios:
  1. TTT / Ironman — Compensated High Saddle & Low Pad Stack
  2. TTT / Ironman — Dialed Aero Benchmark
  3. Road Performance — Over-Reached Cockpit & Hand Pressure
  4. Gravel Commuter — Low Saddle Trap & Heavy Backpack
- Interactive live millimeter geometry sliders, one-click **"Apply Recommended Fixes"** preview, BDC/Max-Ext/TDC freeze frames, and draggable manual keypoint verification.

### 3. Samsung Galaxy S21 Camera Capture & Short-Clip Recording (`CameraCaptureView.tsx`)
- Rear camera 1080p @ 60 fps stream with on-device MediaPipe BlazePose WebGL skeleton overlay.
- Records 15-second fit clips or short rides via `MediaRecorder` for instant replay, local S21 download, IndexedDB storage, or optional Google Drive upload (`drive.file` scope).
- Also analyzes pre-recorded video files imported from your phone gallery.

### 4. Up-to-6-Hour Ironman / 70.3 Endurance Monitor (`EnduranceMonitorView.tsx`)
- **Telemetry-Only Mode** (1 Hz sampling, ~45 KB for 6 hours instead of ~58 GB of video).
- Screen Wake Lock API + OLED Battery-Saver HUD for long indoor trainer rides.
- Tracks Time in Aero %, Posture Drift %, Base-Bar Sit-Up episodes (+0.10 m² CdA penalty), hour-by-hour fatigue breakdown, SVG torso-drift timeline, and CSV/JSON export.
- Includes a pre-loaded 5h 42m Ironman 140.6 demo session + an accelerated live 6-hour simulator.

## Running Locally

```bash
bun install        # or npm install
bun run test       # run 14 biomechanics & regulatory unit tests
bun run dev        # local Vite dev server (http://localhost:5173)
bun run build      # TypeScript check + production build
npm start          # production Node.js server (http://localhost:8080)
```

## Optional Google Drive Backup
Copy `.env.example` to `.env` and add your Google OAuth 2.0 Web Client ID (`VITE_GOOGLE_CLIENT_ID`) to enable direct Google Drive uploads for recorded short clips and 6-hour endurance telemetry reports. All local S21 recording, playback, and CSV/video downloads work offline without configuring Drive.
