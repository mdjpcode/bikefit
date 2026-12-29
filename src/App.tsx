import React, { useEffect, useMemo, useState } from 'react';
import { Camera, ScanLine, CircleHelp, X, UserRound, Activity, Bike } from 'lucide-react';
import { runFitAnalysis } from './engine/diagnostics';
import { DEMO_SCENARIOS, type DemoScenario } from './demo/scenarios';
import { runSimulatedKinematics } from './engine/simulator';
import { STARTER_GARAGE, STARTER_RIDER } from './services/defaults';
import type { VeloFitSyncBundle } from './services/syncBundle';
import type {
  BikeConfig,
  Discipline,
  DynamicKinematicsSummary,
  EnduranceSessionSummary,
  PoseFrame,
  RiderProfile,
  SavedFitSession,
} from './engine/types';
import {
  deleteFitSession,
  listEnduranceSessions,
  listFitSessions,
  loadBikeGarage,
  loadRiderProfile,
  loadSelectedBikeId,
  saveBikeGarage,
  importBundle,
  saveEnduranceSession,
  saveFitSession,
  saveRiderProfile,
} from './services/storage';
import { FitLabView, type PreviewDiffItem } from './components/FitLabView';
import { CameraCaptureView } from './components/CameraCaptureView';
import { EnduranceMonitorView } from './components/EnduranceMonitorView';
import { RiderGarageView } from './components/RiderGarageView';
import { QuickSetupModal } from './components/QuickSetupModal';

type TabId = 'lab' | 'capture' | 'endurance' | 'profile';

function computePreviewDiffs(base: BikeConfig, next: BikeConfig | null): PreviewDiffItem[] {
  if (!next) return [];
  const diffs: PreviewDiffItem[] = [];
  const checkMm = (label: string, a: number, b: number, unit = 'mm') => {
    if (a === b) return;
    const d = b - a;
    diffs.push({
      label,
      before: `${a} ${unit}`,
      after: `${b} ${unit}`,
      delta: `${d > 0 ? '+' : ''}${d} ${unit}`,
    });
  };
  checkMm('Saddle height', base.saddleHeightMm, next.saddleHeightMm);
  checkMm('Saddle setback', base.saddleSetbackMm, next.saddleSetbackMm);
  checkMm(
    base.discipline === 'ttt' ? 'Pad stack' : 'Bar stack',
    base.cockpitStackMm,
    next.cockpitStackMm
  );
  checkMm(
    base.discipline === 'ttt' ? 'Pad reach' : 'Bar reach',
    base.cockpitReachMm,
    next.cockpitReachMm
  );
  checkMm('Cranks', base.crankLengthMm, next.crankLengthMm);
  checkMm('Cleat offset', base.cleatForeAftOffsetMm, next.cleatForeAftOffsetMm);
  checkMm('Saddle tilt', base.saddleTiltDeg, next.saddleTiltDeg, '°');
  checkMm('Spacers below stem', base.spacersBelowStemMm, next.spacersBelowStemMm);
  checkMm('Spacers above stem', base.spacersAboveStemMm, next.spacersAboveStemMm);
  checkMm('Stem length', base.stemLengthMm, next.stemLengthMm);
  checkMm('Stem angle', base.stemAngleDeg, next.stemAngleDeg, '°');
  checkMm('Extension tilt', base.extensionTiltDeg, next.extensionTiltDeg, '°');
  checkMm('Extension reach', base.extensionTipReachMm, next.extensionTipReachMm);
  checkMm('Bar width', base.barOuterWidthMm, next.barOuterWidthMm);
  checkMm('Hood width', base.hoodInnerWidthMm, next.hoodInnerWidthMm);
  checkMm('Lever tilt', base.brakeLeverTiltDeg, next.brakeLeverTiltDeg, '°');
  if (base.cargoMode !== next.cargoMode) {
    diffs.push({
      label: 'Cargo',
      before: base.cargoMode.replace('_', ' '),
      after: next.cargoMode.replace('_', ' '),
      delta: 'changed',
    });
  }
  if (base.cargoWeightKg !== next.cargoWeightKg) {
    checkMm('Cargo weight', base.cargoWeightKg, next.cargoWeightKg, 'kg');
  }
  if (base.tttRuleset !== next.tttRuleset) {
    diffs.push({
      label: 'TT rules',
      before: base.tttRuleset,
      after: next.tttRuleset,
      delta: 'changed',
    });
  }
  return diffs;
}

export const App: React.FC = () => {
  const [reviewMeasurements, setReviewMeasurements] = useState(false);
  const [quickSetupOpen, setQuickSetupOpen] = useState(false);
  const [justCapturedTitle, setJustCapturedTitle] = useState<string | null>(null);
  const help = React.useRef<HTMLDialogElement>(null);
  const [activeTab, setActiveTab] = useState<TabId>('lab');
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [rider, setRider] = useState(STARTER_RIDER);
  const [bikes, setBikes] = useState(STARTER_GARAGE);
  // Default new users to Road bike rather than specialized Time Trial bike
  const [selectedBikeId, setSelectedBikeId] = useState(
    STARTER_GARAGE[1]?.id ?? STARTER_GARAGE[0].id
  );
  const bike = bikes.find((b) => b.id === selectedBikeId) ?? bikes[0];
  const [savedSessions, setSavedSessions] = useState<SavedFitSession[]>([]);
  const [enduranceSessions, setEnduranceSessions] = useState<EnduranceSessionSummary[]>([]);
  const [capture, setCapture] = useState<{
    frames: PoseFrame[];
    summary: DynamicKinematicsSummary;
  } | null>(null);

  // Temporary demo & what-if preview values stay separate from saved bikes/history.
  const [demo, setDemo] = useState<DemoScenario | null>(null);
  const [preview, setPreview] = useState<BikeConfig | null>(null);
  const fitBike = demo?.bike ?? preview ?? bike;
  const fitRider = demo?.rider ?? rider;
  const measured = !demo && !preview ? capture : null;
  const source: 'Demo' | 'Capture' | 'Simulation' = demo
    ? 'Demo'
    : measured
      ? 'Capture'
      : 'Simulation';

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      listFitSessions(),
      listEnduranceSessions(),
      loadBikeGarage(),
      loadRiderProfile(),
      loadSelectedBikeId(),
    ]).then(([sessions, endurance, garage, profile, selected]) => {
      if (cancelled) return;
      setSavedSessions(sessions);
      setEnduranceSessions(endurance);
      if (garage?.length) setBikes(garage);
      if (selected) setSelectedBikeId(selected);
      if (profile) setRider(profile);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const { frames, summary } = useMemo(
    () => measured ?? runSimulatedKinematics(fitRider, fitBike),
    [measured, fitRider, fitBike]
  );
  const report = useMemo(
    () => runFitAnalysis(fitRider, fitBike, summary, !demo),
    [fitRider, fitBike, summary, demo]
  );

  const demoBaseline = useMemo(
    () => (demo ? DEMO_SCENARIOS.find((s) => s.id === demo.id) ?? null : null),
    [demo]
  );

  // Baseline score before preview tweaks, so the Preview diff banner can show exact score delta
  const baselineScore = useMemo(() => {
    if (demo && demoBaseline) {
      const baseSummary = runSimulatedKinematics(demoBaseline.rider, demoBaseline.bike).summary;
      return runFitAnalysis(demoBaseline.rider, demoBaseline.bike, baseSummary, false).overallScore;
    }
    if (!preview) return undefined;
    const baseSummary = capture?.summary ?? runSimulatedKinematics(rider, bike).summary;
    return runFitAnalysis(rider, bike, baseSummary, true).overallScore;
  }, [demo, demoBaseline, preview, capture, rider, bike]);

  const previewDiffs = useMemo(
    () =>
      demo && demoBaseline
        ? computePreviewDiffs(demoBaseline.bike, demo.bike)
        : computePreviewDiffs(bike, preview),
    [demo, demoBaseline, bike, preview]
  );

  const navigate = (tab: TabId, review = false) => {
    setReviewMeasurements(review);
    if (tab !== 'lab') {
      setDemo(null);
    }
    setActiveTab(tab);
    window.scrollTo(0, 0);
  };

  // Preserve confirmation state while previewing what-if adjustments
  const updatePreview = (patch: Partial<BikeConfig>) => {
    const next: BikeConfig = { ...fitBike, ...patch };
    if (demo) setDemo({ ...demo, bike: next });
    else setPreview(next);
  };

  const handleUpdateBike = (patch: Partial<BikeConfig>) => {
    const explicitConfirm = 'measurementsConfirmed' in patch;
    const updated = bikes.map((b) =>
      b.id === bike.id
        ? {
            ...b,
            ...(explicitConfirm ? {} : { measurementsConfirmed: false }),
            ...patch,
          }
        : b
    );
    setBikes(updated);
    if (Object.keys(patch).some((key) => key !== 'measurementsConfirmed' && key !== 'name')) {
      setCapture(null);
    }
    setPreview(null);
    void saveBikeGarage(updated, bike.id).catch(() => setStorageError(true));
  };

  const handleSavePreviewToBike = () => {
    if (!preview || demo) return;
    // Saving a deliberately previewed tweak preserves confirmation if bike was already confirmed
    handleUpdateBike({
      ...preview,
      measurementsConfirmed: bike.measurementsConfirmed,
    });
  };

  const handleAddBike = (discipline: Discipline) => {
    const template =
      STARTER_GARAGE.find((b) => b.discipline === discipline) ?? STARTER_GARAGE[1];
    const count = bikes.filter((b) => b.discipline === discipline).length + 1;
    const label =
      discipline === 'ttt'
        ? 'Time Trial Bike'
        : discipline === 'gravel_commuter'
          ? 'Gravel Bike'
          : 'Road Bike';
    const created: BikeConfig = {
      ...template,
      id: `bike_${Date.now()}`,
      name: `${label} #${count}`,
      measurementsConfirmed: false,
    };
    const nextBikes = [...bikes, created];
    setBikes(nextBikes);
    setSelectedBikeId(created.id);
    setCapture(null);
    setPreview(null);
    void saveBikeGarage(nextBikes, created.id).catch(() => setStorageError(true));
  };

  const handleDeleteBike = (bikeId: string) => {
    if (bikes.length <= 1) return;
    const remaining = bikes.filter((b) => b.id !== bikeId);
    const nextSelected = selectedBikeId === bikeId ? remaining[0].id : selectedBikeId;
    setBikes(remaining);
    setSelectedBikeId(nextSelected);
    setCapture(null);
    setPreview(null);
    void saveBikeGarage(remaining, nextSelected).catch(() => setStorageError(true));
  };

  const handleUpdateRider = (next: RiderProfile) => {
    const explicitConfirmChange = next.measurementsConfirmed !== rider.measurementsConfirmed;
    const bodyChanged =
      (Object.keys(next) as (keyof RiderProfile)[]).some(
        (key) => typeof next[key] === 'number' && next[key] !== rider[key]
      ) || next.previousWeightKg !== rider.previousWeightKg;
    if (bodyChanged && !explicitConfirmChange) {
      next = { ...next, measurementsConfirmed: false };
    }
    setRider(next);
    void saveRiderProfile(next).catch(() => setStorageError(true));
  };

  const handleSelectGarageBike = (bikeId: string) => {
    if (bikeId === bike.id) return;
    setCapture(null);
    setPreview(null);
    setJustCapturedTitle(null);
    setSelectedBikeId(bikeId);
    void saveBikeGarage(bikes, bikeId).catch(() => setStorageError(true));
  };

  const handleApplyTopFixes = () => {
    const patch = report.recommendations.find((rec) => rec.simulatedBikePatch)?.simulatedBikePatch;
    if (patch) updatePreview(patch);
  };

  const handleCaptureAnalyzed = async (params: {
    frames: PoseFrame[];
    summary: DynamicKinematicsSummary;
    videoBlob: Blob | null;
    durationSec: number;
    title: string;
  }) => {
    setDemo(null);
    setPreview(null);
    setCapture({ frames: params.frames, summary: params.summary });
    setJustCapturedTitle(params.title);
    const freshReport = runFitAnalysis(rider, bike, params.summary, true);
    const session: SavedFitSession = {
      id: `cap_${Date.now()}`,
      title: params.title,
      bikeId: bike.id,
      bikeName: bike.name,
      discipline: bike.discipline,
      createdAtIso: new Date().toISOString(),
      overallScore: freshReport.overallScore,
      report: freshReport,
      hasLocalVideo: Boolean(params.videoBlob),
      videoDurationSec: params.durationSec,
    };
    try {
      await saveFitSession(session, params.videoBlob);
      setSavedSessions((prev) => [session, ...prev]);
      // Route straight to Fit Studio so the rider sees their tracked skeleton + top adjustments immediately
      navigate('lab');
    } catch {
      setStorageError(true);
    }
  };

  const handleSaveEnduranceSession = async (session: EnduranceSessionSummary) => {
    if (session.isDemo) return;
    await saveEnduranceSession(session);
    setEnduranceSessions((prev) => [session, ...prev]);
  };

  const handleDeleteFitSession = async (id: string) => {
    await deleteFitSession(id);
    setSavedSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleImportSyncBundle = async (bundle: VeloFitSyncBundle) => {
    const message = [
      bundle.rider ? 'Replace your rider profile.' : 'Keep your rider profile.',
      bundle.bikes.length
        ? `Replace your ${bikes.length} bikes with ${bundle.bikes.length} imported bikes.`
        : 'Keep your garage.',
      `Import up to ${bundle.fitSessions.length} fits and ${bundle.enduranceSessions.length} rides. Existing sessions and recordings are kept.`,
      'Continue?',
    ].join('\n');
    if (!window.confirm(message)) throw new Error('Import cancelled. No changes made.');
    await importBundle(bundle);
    if (bundle.rider || bundle.bikes.length) setCapture(null);
    if (bundle.rider) setRider(bundle.rider);
    if (bundle.bikes.length) {
      setBikes(bundle.bikes);
      setSelectedBikeId(bundle.bikes[0].id);
    }
    setSavedSessions(await listFitSessions());
    setEnduranceSessions(await listEnduranceSessions());
  };

  if (!ready) return <main className="main-container">Loading your bike garage…</main>;

  const navItems: { id: TabId; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    { id: 'lab', label: 'Fit Studio', shortLabel: 'Fit', icon: <ScanLine size={18} /> },
    { id: 'capture', label: 'Capture', shortLabel: 'Capture', icon: <Camera size={16} /> },
    { id: 'endurance', label: 'Long Ride', shortLabel: 'Long Ride', icon: <Activity size={18} /> },
    { id: 'profile', label: 'Garage', shortLabel: 'Garage', icon: <Bike size={18} /> },
  ];

  const initials = rider.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

  return (
    <div className="app-shell">
      {/* Material 3 Navigation Rail (Desktop >= 1040px) */}
      <aside className="m3-nav-rail" aria-label="Primary navigation">
        <button
          type="button"
          className="m3-rail-brand"
          aria-label="VeloFit Studio home"
          onClick={() => navigate('lab')}
        >
          <img width="34" height="30" src={import.meta.env.BASE_URL + 'mark.svg'} alt="" />
        </button>

        <nav className="m3-rail-destinations" aria-label="Sections">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`m3-rail-item ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(item.id)}
              >
                <span className="m3-nav-indicator">{item.icon}</span>
                <span className="m3-nav-label">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="m3-content-frame">
        {/* Material 3 Top App Bar */}
        <header className="top-header">
          <div className="top-header-inner">
            <div className="brand-lockup">
              <img
                className="mobile-brand-mark"
                width="32"
                height="28"
                src={import.meta.env.BASE_URL + 'mark.svg'}
                alt=""
              />
              <div className="brand-title">
                VeloFit <span>Studio</span>
              </div>
            </div>

            <div className="account">
              <button
                type="button"
                aria-label="How VeloFit works"
                title="How VeloFit works"
                onClick={() => help.current?.showModal()}
              >
                <CircleHelp size={20} />
              </button>
              <button
                type="button"
                className="avatar"
                aria-label="Open garage and profile"
                title="Garage & profile"
                onClick={() => navigate('profile')}
              >
                {initials || <UserRound size={19} />}
              </button>
            </div>
          </div>
        </header>

        <dialog ref={help} className="modal-card guide" aria-labelledby="guide-title">
          <div className="card-header">
            <h2 id="guide-title" className="card-title">
              How VeloFit Studio works
            </h2>
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Close guide"
              onClick={() => help.current?.close()}
            >
              <X size={16} />
            </button>
          </div>
          <p>
            <strong>1. Confirm your setup (~1 min)</strong>
            <br />
            Click <em>Confirm setup</em> in Fit Studio to verify your height, inseam, and bike
            contact points. This unlocks exact millimetre and torque steps.
          </p>
          <p>
            <strong>2. Capture a 15-second side clip (or explore simulation)</strong>
            <br />
            Record or upload a side-view pedaling video in <em>Capture</em>. You’ll return right to
            Fit Studio with your tracked skeleton and score.
          </p>
          <p>
            <strong>3. Preview tweaks &amp; follow the Wrench Plan</strong>
            <br />
            Test changes live on the skeleton, compare your before/after score, then switch to{' '}
            <em>Wrench Plan</em> for step-by-step torque guidance. Make one change at a time!
          </p>
        </dialog>

        <QuickSetupModal
          open={quickSetupOpen}
          onClose={() => setQuickSetupOpen(false)}
          rider={rider}
          bike={bike}
          bikes={bikes}
          onSelectBike={handleSelectGarageBike}
          onUpdateRider={handleUpdateRider}
          onUpdateBike={handleUpdateBike}
          onOpenFullGarage={() => navigate('profile', true)}
        />

        <main className="main-container">
          {storageError && (
            <div className="alert alert-warn" role="alert">
              A change could not be saved. Check browser storage and download any recordings before
              leaving.
            </div>
          )}

          {activeTab === 'lab' && (
            <FitLabView
              key={demo?.id ?? bike.id}
              bikes={bikes}
              onSelectBike={handleSelectGarageBike}
              onCapture={() => navigate('capture')}
              onOpenQuickSetup={() => setQuickSetupOpen(true)}
              activeScenarioId={demo?.id}
              onSelectScenario={setDemo}
              bike={fitBike}
              frames={frames}
              report={report}
              baselineScore={baselineScore}
              previewDiffs={previewDiffs}
              hasCapture={Boolean(capture)}
              justCapturedTitle={justCapturedTitle}
              onDismissJustCaptured={() => setJustCapturedTitle(null)}
              source={source}
              onUpdateBike={updatePreview}
              onResetScenario={() => {
                if (demo) setDemo(DEMO_SCENARIOS.find((s) => s.id === demo.id) ?? null);
                else setPreview(null);
              }}
              onSaveBike={!demo && previewDiffs.length > 0 ? handleSavePreviewToBike : undefined}
              onApplyTopFixes={handleApplyTopFixes}
            />
          )}

          {activeTab === 'capture' && (
            <CameraCaptureView
              bike={bike}
              onOpenQuickSetup={() => setQuickSetupOpen(true)}
              onCaptureAnalyzed={(p) => void handleCaptureAnalyzed(p)}
            />
          )}

          {activeTab === 'endurance' && (
            <EnduranceMonitorView
              bike={bike}
              sessions={enduranceSessions}
              onSaveEnduranceSession={handleSaveEnduranceSession}
            />
          )}

          {activeTab === 'profile' && (
            <RiderGarageView
              reviewMeasurements={reviewMeasurements}
              rider={rider}
              bike={bike}
              bikes={bikes}
              savedSessions={savedSessions}
              enduranceSessions={enduranceSessions}
              onUpdateRider={handleUpdateRider}
              onSelectBike={handleSelectGarageBike}
              onUpdateBike={handleUpdateBike}
              onAddBike={handleAddBike}
              onDeleteBike={handleDeleteBike}
              onDeleteSession={(id) =>
                void handleDeleteFitSession(id).catch(() => setStorageError(true))
              }
              onImportSyncBundle={handleImportSyncBundle}
            />
          )}
        </main>

        <footer className="footer-disclaimer">{report.wellnessDisclaimer}</footer>
      </div>

      {/* Material 3 Navigation Bar (Mobile < 1040px) */}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-btn ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => navigate(item.id)}
            >
              <span className="m3-nav-indicator">{item.icon}</span>
              <span className="m3-nav-label">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
