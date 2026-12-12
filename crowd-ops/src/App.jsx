import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TopBar from './components/TopBar.jsx';
import MapView, { DensityLegend } from './components/MapView.jsx';
import TimeSlider from './components/TimeSlider.jsx';
import SidePanel from './components/SidePanel.jsx';
import DemoPanel from './components/DemoPanel.jsx';
import { createDataSource } from './data/source.js';
import { useLiveData } from './hooks/useLiveData.js';
import { analyzeCameras } from './lib/coverage.js';
import { DEFAULT_LAYER_CONFIDENCE, clockAt } from './lib/format.js';
import { useChat } from './chat/ChatContext.jsx';
import { landmarkName } from './data/venue.js';
import { PERIMETER } from './data/venue.js';
import { useIncidents } from './incidents/IncidentsContext.jsx';

const source = createDataSource();

export default function App() {
  const { tick, cameras, blindZones, dangerAlerts, status } = useLiveData(source);
  const { post } = useChat();
  const [acks, setAcks] = useState({}); // danger alert id -> confirmed clock 'HH:MM'
  const [layerKey, setLayerKey] = useState('acum');
  const [show, setShow] = useState({ heat: true, confidence: true, cameras: true, blind: true, incidents: true });
  const [focusedHotspot, setFocusedHotspot] = useState(null);
  const [tab, setTab] = useState('alerts'); // right sidebar: 'alerts' | 'incidents' | 'chat'
  const [sheet, setSheet] = useState('peek'); // phone layout: sidebar is a bottom sheet, 'peek' | 'full'
  const [incidentFocus, setIncidentFocus] = useState(null); // { kind: 'incident', id, nonce }
  const { triggerMedical } = useIncidents();

  const pickIncident = useCallback((inc) => {
    setShow((s) => ({ ...s, incidents: true }));
    setIncidentFocus({ kind: 'incident', id: inc.incident_id, nonce: Date.now() });
  }, []);

  // Demo: spawn an urgent medical incident near Main Stage, auto-dispatch it,
  // then show it in the Incidents tab and pop its pin on the map.
  const tsRef = useRef(null);
  tsRef.current = tick?.ts;
  const triggerIncident = useCallback(() => {
    const id = triggerMedical(tsRef.current, 'Main Stage');
    setTab('incidents');
    setShow((s) => ({ ...s, incidents: true }));
    // wait one frame so the new pin exists before focusing it
    requestAnimationFrame(() => setIncidentFocus({ kind: 'incident', id, nonce: Date.now() }));
  }, [triggerMedical]);

  const offlineIds = tick?.camere_offline || [];
  const offlineKey = offlineIds.join(',');
  const analysis = useMemo(
    () => analyzeCameras(PERIMETER, cameras, offlineIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cameras, offlineKey],
  );

  // Confidence = forecast horizon confidence × camera health (coverage now vs. all cameras online).
  const baselineCoverage = useMemo(() => analyzeCameras(PERIMETER, cameras, []).coverage, [cameras]);
  const cameraFactor = baselineCoverage ? Math.min(1, analysis.coverage / baselineCoverage) : 1;
  const layerConfidence = tick?.incredere_straturi?.[layerKey] ?? DEFAULT_LAYER_CONFIDENCE[layerKey] ?? 1;
  const confidence = layerConfidence * cameraFactor;

  // Instant danger alerts: post a notice in the zone chat (once per alert).
  const posted = useRef(new Set());
  useEffect(() => {
    const zoneChannel = { 'Main Stage': 'zone-main-stage', 'North Gate': 'zone-north-gate', 'Food Court': 'zone-food-court' };
    for (const a of dangerAlerts) {
      if (posted.current.has(a.id)) continue;
      posted.current.add(a.id);
      const metrics = [
        a.densitate != null && `density ${a.densitate}/m²`,
        a.presiune_max != null && `pressure ${a.presiune_max.toFixed(2)}`,
        a.contraflux && 'counterflow detected',
      ].filter(Boolean).join(', ');
      post(zoneChannel[landmarkName(a.reper)] || 'broadcast', 'SYSTEM', `⚠ INSTANT DANGER at ${landmarkName(a.reper)}: ${metrics}. Waiting for coordinator confirmation.`);
    }
  }, [dangerAlerts, post]);
  const ack = useCallback((id) => setAcks((m) => ({ ...m, [id]: clockAt(tsRef.current) })), []);
  useEffect(() => {
    if (dangerAlerts[0] && !acks[dangerAlerts[0].id]) setTab('alerts');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dangerAlerts[0]?.id]);
  // Fade forecasts by confidence, but keep them readable.
  const layerOpacity = 0.35 + 0.65 * confidence;

  return (
    <div className={`app sheet-${sheet}`}>
      <TopBar
        tick={tick}
        status={status}
        coverage={analysis.coverage}
        onlineCount={analysis.onlineCount}
        cameraCount={cameras.length}
      />
      <main>
        <div className="map-wrap">
          <MapView
            tick={tick}
            layerKey={layerKey}
            layerOpacity={layerOpacity}
            cameras={cameras}
            blindZones={blindZones}
            analysis={analysis}
            show={show}
            focusedHotspot={focusedHotspot}
            onFocusHotspot={setFocusedHotspot}
            incidentFocus={incidentFocus}
            dangerAlerts={dangerAlerts}
            acks={acks}
          />
          <DensityLegend />
          <TimeSlider ts={tick?.ts} value={layerKey} onChange={setLayerKey} confidence={confidence} degraded={cameraFactor < 0.99} />
          {source.controls && <DemoPanel controls={source.controls} offlineIds={offlineIds} onTriggerIncident={triggerIncident} />}
          {!tick && <div className="loading">Waiting for the first data message…</div>}
        </div>
        <SidePanel
          tick={tick}
          layerKey={layerKey}
          onPickLayer={setLayerKey}
          focusedHotspot={focusedHotspot}
          onFocusHotspot={setFocusedHotspot}
          tab={tab}
          onTab={setTab}
          focusedIncidentId={incidentFocus?.id}
          onPickIncident={pickIncident}
          cameras={cameras}
          blindZones={blindZones}
          analysis={analysis}
          show={show}
          onToggle={(k) => setShow((s) => ({ ...s, [k]: !s[k] }))}
          dangerAlerts={dangerAlerts}
          acks={acks}
          onAck={ack}
          sheet={sheet}
          onSheet={setSheet}
        />
      </main>
    </div>
  );
}
