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
- Live 60 fps HTML5 Canvas inverse-kinematics cyclist simulator (`KinematicCanvas.tsx`, `FitLabView.tsx`) across 4 scenarios:
  1. TTT / Ironman — Compensated High Saddle & Low Pad Stack
  2. TTT / Ironman — Dialed Aero Benchmark
  3. Road Performance — Over-Reached Cockpit & Hand Pressure
  4. Gravel Commuter — Low Saddle Trap & Heavy Backpack
- Interactive live millimeter geometry sliders, one-at-a-time adjustment previews, BDC/Max-Ext/TDC freeze frames, and draggable manual keypoint verification.

### 3. Samsung Galaxy S21 Camera Capture & Short-Clip Recording (`CameraCaptureView.tsx`)
- Rear camera 1080p @ 60 fps stream with on-device MediaPipe BlazePose WebGL skeleton overlay.
- Records 15-second fit clips or short rides via `MediaRecorder` for instant replay, local S21 download, IndexedDB storage, or optional Google Drive upload (`drive.file` scope).
- Also analyzes pre-recorded video files imported from your phone gallery.

### 4. Up-to-6-Hour Ironman / 70.3 Endurance Monitor (`EnduranceMonitorView.tsx`)
- **Telemetry-Only Mode** (1 Hz sampling, ~45 KB for 6 hours instead of ~58 GB of video).
- Screen Wake Lock API + OLED Battery-Saver HUD for long indoor trainer rides.
- Tracks Time in Aero %, Posture Drift %, Base-Bar Sit-Up episodes (+0.10 m² CdA penalty), hour-by-hour fatigue breakdown, SVG torso-drift timeline, and CSV/JSON export.
- Includes an optional 5h 42m Ironman 140.6 demo session + an accelerated live 6-hour simulator.

## Personal data and demos

- **Rider & Garage** starts with editable measurements and three generic bike templates from [defaults.ts](src/services/defaults.ts). Open **Body measurements & component specifications** to edit limb lengths, frame angles, rail and clamp types, spacer stacks and other dimensions. Confirm both the rider and bike to enable personal adjustments. Recheck changed dimensions and always follow the equipment manufacturer’s limits. The browser restores the rider, garage and selected bike from IndexedDB.
- **Fit Lab** labels the current result as a simulation, a capture or a demo. Use **Explore Demo Scenarios** to try the [four examples](src/demo/scenarios.ts) and **Return to My Fit** to go back. Lab and playbook changes are previews. Only **Save Changes to Garage** commits personal geometry. Leaving the lab and playbook discards unsaved previews.
- **Download Fit Snapshot** exports a standalone JSON report. Camera and pose-file analyses populate personal history. Demo reports can be downloaded separately.
- **6h Ironman Monitor** opens on personal rides. **View Demo Ride** and **Run Demo Simulator** use [temporary examples](src/demo/endurance.ts). For camera rides, select your facing direction. The monitor saves a local draft on the first reading, every 15 readings and at checkpoints. Leaving the monitor stops the camera and attempts a final save. Return to resume, save or discard the draft. A sudden shutdown can lose recent readings. Charts sample up to 740 points and CSV retains all readings. Head rise is estimated from torso pitch. Demo rides can be inspected or downloaded as CSV. They stay out of saved rides and sync bundles.
- When reading existing data, [legacy checks](src/demo/legacy.ts) skip unchanged sample profiles and bikes, tagged demo sessions and the old simulator's generated ride titles. Customized records are retained because earlier versions reused demo identifiers for real data. Review any inherited measurements and symptoms. Loading the app does not delete legacy records.
- Sync bundles transfer profiles, bikes, reports and endurance checkpoints, including any still images. Video files stay on the recording device. Review the replacement summary before confirming. The browser commits all changes in one IndexedDB transaction. An import replaces the profile and garage when present and keeps local sessions on ID conflicts.

## Running Locally

```bash
bun install        # or npm install
bun run test       # run the test suite
bun run dev        # local Vite dev server (http://localhost:5173)
bun run build      # TypeScript check + production build
npm start          # production Node.js server (http://localhost:8080)
```

## Studio-Grade GPU Pose Pipeline (Free Google Colab + ViTPose)
For hidden TTT arm-cup elbows, dark kit, commuter clothing, or `120 fps` native Samsung S21 video, run the included **[`colab/VeloFit_ViTPose_Pipeline.ipynb`](colab/VeloFit_ViTPose_Pipeline.ipynb)** notebook on Colab's free T4 GPU:

1. Film a 15-second clip on your Samsung S21 and upload to `My Drive/VeloFit/inbox/` (or click **Send Clip to Drive Inbox** in **Camera Capture**).
2. Click **Open Colab GPU Pipeline** (opens directly in Google Colab from GitHub), select **T4 GPU**, and press **Run All** (~25 seconds).
3. Colab processes the clip in batches and downloads `<clip>.velofit-pose.json`. Drive mode also saves it in `My Drive/VeloFit/processed/`.
4. Use **Import JSON** inside **Camera Capture**. **Pull from Drive** lists only app-authorized files. If the browser blocked the download, download the JSON from the processed folder yourself.

COCO-17 models approximate the foot from the ankle. The app treats these and unmarked legacy exports as provisional, excludes foot pitch from the score and withholds adjustments. A measured flag records landmark origin only. Validate scale and joint tracking against visible reference markers before making changes. The report averages complete strokes at dead center and lists cycle extremes separately. Tracking interruptions longer than 250 ms require a fresh clip.

## Free Hosting on GitHub Pages
A GitHub Actions workflow (`.github/workflows/deploy-pages.yml`) is included to deploy the app for free at `https://mdjpcode.github.io/bikefit/` (enable **Settings → Pages → Source: GitHub Actions** once on GitHub).

## Optional Google Drive Backup & S21 ↔ Desktop Sync
Copy `.env.example` to `.env` and add your Google OAuth 2.0 Web Client ID (`VITE_GOOGLE_CLIENT_ID`) to enable direct Google Drive uploads/loads for recorded short clips, Colab inbox/processed pose files, and S21 ↔ Desktop sync bundles. All local S21 recording, playback, `.velofit.json` sync export/import, and CSV/video downloads work offline without configuring Drive.
