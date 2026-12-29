import React, { useEffect, useMemo, useState } from 'react';
import { Camera, ScanLine, CircleHelp, X, UserRound, Activity, Bike, Wrench } from 'lucide-react';
import { runFitAnalysis } from './engine/diagnostics';
import { DEMO_SCENARIOS, type DemoScenario } from './demo/scenarios';
import { runSimulatedKinematics } from './engine/simulator';
import { STARTER_GARAGE, STARTER_RIDER } from './services/defaults';
import type { VeloFitSyncBundle } from './services/syncBundle';
import type {
  BikeConfig,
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
import { FitLabView } from './components/FitLabView';
import { CameraCaptureView } from './components/CameraCaptureView';
import { EnduranceMonitorView } from './components/EnduranceMonitorView';
import { WrenchGuideView } from './components/WrenchGuideView';
import { RiderGarageView } from './components/RiderGarageView';

type TabId = 'lab' | 'capture' | 'endurance' | 'wrench' | 'profile';

export const App: React.FC = () => {
  const [reviewMeasurements, setReviewMeasurements] = useState(false);
  const help = React.useRef<HTMLDialogElement>(null);
  const [activeTab, setActiveTab] = useState<TabId>('lab');
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [rider, setRider] = useState(STARTER_RIDER);
  const [bikes, setBikes] = useState(STARTER_GARAGE);
  const [selectedBikeId, setSelectedBikeId] = useState(STARTER_GARAGE[0].id);
  const bike = bikes.find((b) => b.id === selectedBikeId) ?? bikes[0];
  const [savedSessions, setSavedSessions] = useState<SavedFitSession[]>([]);
  const [enduranceSessions, setEnduranceSessions] = useState<EnduranceSessionSummary[]>([]);
  const [capture, setCapture] = useState<{
    frames: PoseFrame[];
    summary: DynamicKinematicsSummary;
  } | null>(null);

  // Only the lab and its playbook use these temporary values. Capture, telemetry,
  // garage and sync always receive the personal profile and saved bike above.
  const [demo, setDemo] = useState<DemoScenario | null>(null);
  const [preview, setPreview] = useState<BikeConfig | null>(null);
  const fitBike = demo?.bike ?? preview ?? bike;
  const fitRider = demo?.rider ?? rider;
  const measured = !demo && !preview ? capture : null;
  const source = demo ? 'Demo' : measured ? 'Capture' : 'Simulation';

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

  const navigate = (tab: TabId, review = false) => {
    setReviewMeasurements(review);
    if (tab !== 'lab' && tab !== 'wrench') {
      setDemo(null);
      setPreview(null);
    }
    setActiveTab(tab);
    window.scrollTo(0, 0);
  };

  const updatePreview = (patch: Partial<BikeConfig>) => {
    const next = { ...fitBike, ...patch, measurementsConfirmed: false };
    if (demo) setDemo({ ...demo, bike: next });
    else setPreview(next);
  };

  const handleUpdateBike = (patch: Partial<BikeConfig>) => {
    const updated = bikes.map((b) =>
      b.id === bike.id ? { ...b, measurementsConfirmed: false, ...patch } : b
    );
    setBikes(updated);
    if (Object.keys(patch).some((key) => key !== 'measurementsConfirmed' && key !== 'name')) {
      setCapture(null);
    }
    setPreview(null);
    void saveBikeGarage(updated, bike.id).catch(() => setStorageError(true));
  };

  const handleUpdateRider = (next: RiderProfile) => {
    const bodyChanged =
      (Object.keys(next) as (keyof RiderProfile)[]).some(
        (key) => typeof next[key] === 'number' && next[key] !== rider[key]
      ) || next.previousWeightKg !== rider.previousWeightKg;
    if (bodyChanged) {
      next = { ...next, measurementsConfirmed: false };
    }
    setRider(next);
    void saveRiderProfile(next).catch(() => setStorageError(true));
  };

  const handleSelectGarageBike = (bikeId: string) => {
    if (bikeId === bike.id) return;
    setCapture(null);
    setPreview(null);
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
      navigate('wrench');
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
    { id: 'lab', label: 'Fit Lab', shortLabel: 'Fit Lab', icon: <ScanLine size={18} /> },
    { id: 'capture', label: 'Capture', shortLabel: 'Capture', icon: <Camera size={16} /> },
    { id: 'endurance', label: 'Endurance', shortLabel: 'Endurance', icon: <Activity size={18} /> },
    { id: 'wrench', label: 'Adjustments', shortLabel: 'Adjust', icon: <Wrench size={16} /> },
    { id: 'profile', label: 'Rider & Garage', shortLabel: 'Garage', icon: <Bike size={18} /> },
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
      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand-lockup">
            <img width="38" height="34" src={import.meta.env.BASE_URL + 'mark.svg'} alt="" />
            <div className="brand-title">
              VeloFit <span>Studio</span>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="Primary navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-tab ${activeTab === item.id ? 'active' : ''}`}
                aria-current={activeTab === item.id ? 'page' : undefined}
                onClick={() => navigate(item.id)}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </nav>

          <div className="account">
            <button type="button" aria-label="Studio guide" onClick={() => help.current?.showModal()}>
              <CircleHelp size={20} />
            </button>
            <button
              type="button"
              className="avatar"
              aria-label="Open rider profile"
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
            Using VeloFit Studio
          </h2>
          <button className="btn btn-sm" aria-label="Close guide" onClick={() => help.current?.close()}>
            <X size={16} />
          </button>
        </div>
        <p>
          <strong>1. Check your setup</strong>
          <br />
          In Rider &amp; Garage, select your bike and confirm your measurements and components.
        </p>
        <p>
          <strong>2. Inspect your position</strong>
          <br />
          Fit Lab starts with a simulation. Drag the timeline or jump to top or bottom dead center.
          Moving a joint pin lets you check angles without changing the report.
        </p>
        <p>
          <strong>3. Capture a ride</strong>
          <br />
          Record or import a side view in Capture. Review the result in Fit Lab and check Adjustments for
          guidance. Demo data stays separate from your rides.
        </p>
      </dialog>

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
            onReview={() => navigate('profile', true)}
            activeScenarioId={demo?.id}
            onSelectScenario={setDemo}
            bike={fitBike}
            frames={frames}
            report={report}
            source={source}
            onUpdateBike={updatePreview}
            onResetScenario={() => {
              if (demo) setDemo(DEMO_SCENARIOS.find((s) => s.id === demo.id) ?? null);
              else setPreview(null);
            }}
            onSaveBike={!demo && preview ? () => handleUpdateBike(preview) : undefined}
            onApplyTopFixes={handleApplyTopFixes}
            onGoToWrenchGuide={() => navigate('wrench')}
          />
        )}

        {activeTab === 'capture' && (
          <CameraCaptureView bike={bike} onCaptureAnalyzed={(p) => void handleCaptureAnalyzed(p)} />
        )}

        {activeTab === 'endurance' && (
          <EnduranceMonitorView
            bike={bike}
            sessions={enduranceSessions}
            onSaveEnduranceSession={handleSaveEnduranceSession}
          />
        )}

        {activeTab === 'wrench' && (
          <WrenchGuideView
            onReview={() => navigate('profile', true)}
            bike={fitBike}
            report={report}
            source={source}
            onApplySimulatedPatch={(patch) => {
              updatePreview(patch);
              navigate('lab');
            }}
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
            onDeleteSession={(id) => void handleDeleteFitSession(id).catch(() => setStorageError(true))}
            onImportSyncBundle={handleImportSyncBundle}
          />
        )}
      </main>

      <footer className="footer-disclaimer">{report.wellnessDisclaimer}</footer>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mobile-nav-btn ${activeTab === item.id ? 'active' : ''}`}
            aria-current={activeTab === item.id ? 'page' : undefined}
            onClick={() => navigate(item.id)}
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};
