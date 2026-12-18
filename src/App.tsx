import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Gauge,
  Timer,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { runFitAnalysis } from './engine/diagnostics';
import {
  buildDemoIronmanEnduranceSession,
  DEMO_SCENARIOS,
  runSimulatedDemoKinematics,
} from './engine/simulator';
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
  saveBikeGarage,
  saveEnduranceSession,
  saveFitSession,
  saveRiderProfile,
} from './services/storage';
import { DemoLabView } from './components/DemoLabView';
import { CameraCaptureView } from './components/CameraCaptureView';
import { EnduranceMonitorView } from './components/EnduranceMonitorView';
import { WrenchGuideView } from './components/WrenchGuideView';
import { RiderGarageView } from './components/RiderGarageView';

type TabId = 'demo' | 'capture' | 'endurance' | 'wrench' | 'profile';

const INITIAL_GARAGE: BikeConfig[] = [
  DEMO_SCENARIOS[0].bike, // TTT
  DEMO_SCENARIOS[2].bike, // Road
  DEMO_SCENARIOS[3].bike, // Gravel Commuter
];

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('demo');
  const [activeScenarioId, setActiveScenarioId] = useState<string>(DEMO_SCENARIOS[0].id);

  const [rider, setRider] = useState<RiderProfile>(DEMO_SCENARIOS[0].rider);
  const [bike, setBike] = useState<BikeConfig>(DEMO_SCENARIOS[0].bike);
  const [bikes, setBikes] = useState<BikeConfig[]>(INITIAL_GARAGE);

  // If user records/uploads real camera footage, override simulated frames until they switch scenario
  const [liveCaptureOverride, setLiveCaptureOverride] = useState<{
    frames: PoseFrame[];
    summary: DynamicKinematicsSummary;
  } | null>(null);

  const [savedSessions, setSavedSessions] = useState<SavedFitSession[]>([]);
  const [enduranceSessions, setEnduranceSessions] = useState<EnduranceSessionSummary[]>([
    buildDemoIronmanEnduranceSession(),
  ]);

  // Hydrate persisted IndexedDB state on mount
  useEffect(() => {
    void (async () => {
      const [storedSessions, storedEndurance, storedGarage] = await Promise.all([
        listFitSessions(),
        listEnduranceSessions(),
        loadBikeGarage(),
      ]);
      if (storedSessions.length) setSavedSessions(storedSessions);
      if (storedEndurance.length) {
        setEnduranceSessions([
          ...storedEndurance,
          buildDemoIronmanEnduranceSession(),
        ]);
      }
      if (storedGarage && storedGarage.length) {
        setBikes(storedGarage);
      }
      const storedProfile = await loadRiderProfile();
      if (storedProfile) {
        // Keep demo scenario active on first load unless user edits profile
      }
    })();
  }, []);

  // Run Layer 1 simulated kinematics whenever bike or rider changes (unless live capture override)
  const simulated = useMemo(
    () => runSimulatedDemoKinematics(rider, bike),
    [rider, bike]
  );

  const activeFrames = liveCaptureOverride ? liveCaptureOverride.frames : simulated.frames;
  const activeKinematics = liveCaptureOverride ? liveCaptureOverride.summary : simulated.summary;

  // Run Layers 2–5 full diagnostic, scoring, regulatory, and wrench playbook analysis
  const report = useMemo(
    () => runFitAnalysis(rider, bike, activeKinematics),
    [rider, bike, activeKinematics]
  );

  const handleSelectScenario = (scenarioId: string) => {
    const found = DEMO_SCENARIOS.find((s) => s.id === scenarioId);
    if (!found) return;
    setActiveScenarioId(scenarioId);
    setLiveCaptureOverride(null);
    setRider(found.rider);
    setBike(found.bike);
  };

  const handleUpdateBike = (patch: Partial<BikeConfig>) => {
    setLiveCaptureOverride(null);
    setBike((prev) => {
      const next = { ...prev, ...patch };
      setBikes((garage) => {
        const updated = garage.some((b) => b.id === next.id)
          ? garage.map((b) => (b.id === next.id ? next : b))
          : garage;
        void saveBikeGarage(updated);
        return updated;
      });
      return next;
    });
  };

  const handleUpdateRider = (next: RiderProfile) => {
    setRider(next);
    void saveRiderProfile(next);
  };

  const handleSelectGarageBike = (bikeId: string) => {
    const found = bikes.find((b) => b.id === bikeId);
    if (!found) return;
    setLiveCaptureOverride(null);
    setBike(found);
  };

  const handleApplyTopFixes = () => {
    let mergedPatch: Partial<BikeConfig> = {};
    for (const rec of report.recommendations) {
      if (rec.simulatedBikePatch) {
        mergedPatch = { ...mergedPatch, ...rec.simulatedBikePatch };
      }
    }
    if (Object.keys(mergedPatch).length > 0) {
      handleUpdateBike(mergedPatch);
    }
  };

  const handleSaveCurrentFitSnapshot = async () => {
    const session: SavedFitSession = {
      id: `fit_${Date.now()}`,
      title: `${bike.name} — Fit Snapshot`,
      bikeId: bike.id,
      bikeName: bike.name,
      discipline: bike.discipline,
      createdAtIso: new Date().toISOString(),
      overallScore: report.overallScore,
      report,
      hasLocalVideo: false,
      isDemo: !liveCaptureOverride,
    };
    await saveFitSession(session);
    setSavedSessions((prev) => [session, ...prev]);
  };

  const handleCaptureAnalyzed = async (params: {
    frames: PoseFrame[];
    summary: DynamicKinematicsSummary;
    videoBlob: Blob | null;
    durationSec: number;
    title: string;
  }) => {
    setLiveCaptureOverride({ frames: params.frames, summary: params.summary });
    const freshReport = runFitAnalysis(rider, bike, params.summary);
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
    await saveFitSession(session, params.videoBlob);
    setSavedSessions((prev) => [session, ...prev]);
    setActiveTab('wrench');
  };

  const handleSaveEnduranceSession = async (session: EnduranceSessionSummary) => {
    await saveEnduranceSession(session);
    setEnduranceSessions((prev) => [session, ...prev]);
  };

  const handleDeleteFitSession = async (id: string) => {
    await deleteFitSession(id);
    setSavedSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleImportSyncBundle = async (
    bundle: import('./services/syncBundle').VeloFitSyncBundle
  ) => {
    if (bundle.rider) {
      setRider(bundle.rider);
      await saveRiderProfile(bundle.rider);
    }
    if (bundle.bikes.length > 0) {
      setBikes(bundle.bikes);
      setBike(bundle.bikes[0]);
      await saveBikeGarage(bundle.bikes);
    }
    for (const s of bundle.fitSessions) {
      await saveFitSession(s);
    }
    if (bundle.fitSessions.length > 0) {
      setSavedSessions((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const merged = [...bundle.fitSessions.filter((s) => !existingIds.has(s.id)), ...prev];
        return merged.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      });
    }
    for (const e of bundle.enduranceSessions) {
      await saveEnduranceSession(e);
    }
    if (bundle.enduranceSessions.length > 0) {
      setEnduranceSessions((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const merged = [
          ...bundle.enduranceSessions.filter((e) => !existingIds.has(e.id)),
          ...prev,
        ];
        return merged;
      });
    }
  };

  const navItems: { id: TabId; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    { id: 'demo', label: 'Demo & Fit Lab', shortLabel: 'Demo Lab', icon: <Gauge size={16} /> },
    { id: 'capture', label: 'Camera Capture', shortLabel: 'Capture', icon: <Camera size={16} /> },
    { id: 'endurance', label: '6h Ironman Monitor', shortLabel: '6h Aero', icon: <Timer size={16} /> },
    { id: 'wrench', label: 'Wrench Playbook', shortLabel: 'Adjust', icon: <Wrench size={16} /> },
    { id: 'profile', label: 'Rider & Garage', shortLabel: 'Profile', icon: <UserCheck size={16} /> },
  ];

  const scoreTone =
    report.overallScore >= 85
      ? 'var(--status-optimal)'
      : report.overallScore >= 70
        ? 'var(--status-warn)'
        : 'var(--status-danger)';

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand-lockup">
            <div className="brand-mark">VF</div>
            <div>
              <div className="brand-title">VeloFit Studio</div>
              <div className="brand-subtitle">TTT · Road · Gravel Commuter Ergonomics</div>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="Primary navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-tab ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </nav>

          <div className="header-score-pill">
            <span>{bike.discipline.replace('_', ' ').toUpperCase()}</span>
            <span className="mono" style={{ color: scoreTone, fontWeight: 800 }}>
              {report.overallScore}/100
            </span>
          </div>
        </div>
      </header>

      <main className="main-container">
        {activeTab === 'demo' && (
          <DemoLabView
            activeScenarioId={activeScenarioId}
            onSelectScenario={handleSelectScenario}
            rider={rider}
            bike={bike}
            frames={activeFrames}
            report={report}
            onUpdateBike={handleUpdateBike}
            onResetScenario={() => handleSelectScenario(activeScenarioId)}
            onApplyTopFixes={handleApplyTopFixes}
            onSaveSession={() => void handleSaveCurrentFitSnapshot()}
            onGoToWrenchGuide={() => setActiveTab('wrench')}
          />
        )}

        {activeTab === 'capture' && (
          <CameraCaptureView bike={bike} onCaptureAnalyzed={(p) => void handleCaptureAnalyzed(p)} />
        )}

        {activeTab === 'endurance' && (
          <EnduranceMonitorView
            bike={bike}
            sessions={enduranceSessions}
            onSaveEnduranceSession={(s) => void handleSaveEnduranceSession(s)}
          />
        )}

        {activeTab === 'wrench' && (
          <WrenchGuideView
            bike={bike}
            report={report}
            onApplySimulatedPatch={(patch) => {
              handleUpdateBike(patch);
              setActiveTab('demo');
            }}
          />
        )}

        {activeTab === 'profile' && (
          <RiderGarageView
            rider={rider}
            bike={bike}
            bikes={bikes}
            savedSessions={savedSessions}
            enduranceSessions={enduranceSessions}
            onUpdateRider={handleUpdateRider}
            onSelectBike={handleSelectGarageBike}
            onUpdateBike={handleUpdateBike}
            onDeleteSession={(id) => void handleDeleteFitSession(id)}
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
            onClick={() => setActiveTab(item.id)}
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};
