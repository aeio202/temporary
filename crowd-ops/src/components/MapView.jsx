import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Polygon, Circle, Marker, Tooltip, LayerGroup, useMap, useMapEvents } from 'react-leaflet';
import L from '../lib/leafletGlobal.js';
import HeatLayer from './HeatLayer.jsx';
import CameraLayer from './CameraLayer.jsx';
import IncidentLayer from './IncidentLayer.jsx';
import { DENSITY_SCALE } from './HeatLayer.jsx';
import { metersPerDegLon } from '../lib/geo.js';
import { PERIMETER, LANDMARKS, landmarkName, landmarkPosition } from '../data/venue.js';
import { alertLabel, hotspotKey, layerByKey, clockAt } from '../lib/format.js';

// Basemaps, both free and keyless. Esri Dark Gray is dark out of the box;
// if its tiles fail, we switch to OpenStreetMap darkened with a CSS filter (.tiles-dark-fallback).
const BASEMAPS = {
  primary: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
    maxNativeZoom: 16,
    className: '',
  },
  fallback: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxNativeZoom: 19,
    className: 'tiles-dark-fallback',
  },
};
const TILE_ERRORS_BEFORE_FALLBACK = 4;

const landmarkIcon = (name) =>
  L.divIcon({ className: 'landmark', html: `<span>${name}</span>`, iconSize: null });

const hotspotIcon = (focused) =>
  L.divIcon({
    className: `hotspot ${focused ? 'focused' : ''}`,
    html: '<i></i><b>!</b>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });

function hotspotPosition(h) {
  if (h.lat != null && h.lon != null) return [h.lat, h.lon];
  return landmarkPosition(h.reper);
}

export function Basemap() {
  const [mode, setMode] = useState('primary');
  const errors = useRef(0);
  const cfg = BASEMAPS[mode];
  return (
    <TileLayer
      key={mode}
      url={cfg.url}
      attribution={cfg.attribution}
      maxNativeZoom={cfg.maxNativeZoom}
      maxZoom={20}
      className={cfg.className}
      eventHandlers={{
        tileerror: () => {
          if (mode !== 'primary') return;
          errors.current += 1;
          if (errors.current >= TILE_ERRORS_BEFORE_FALLBACK) setMode('fallback');
        },
      }}
    />
  );
}

// Pans to the focused hotspot and clears focus when the empty map is clicked.
function FocusController({ focusedPos, onClear }) {
  const map = useMap();
  useEffect(() => {
    if (focusedPos) map.panTo(focusedPos, { animate: true });
  }, [map, focusedPos?.[0], focusedPos?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  useMapEvents({ click: () => onClear() });
  return null;
}

function AlertCard({ h, ts }) {
  const layer = layerByKey(h.cand);
  return (
    <>
      <div className="ht-top">
        <b>{landmarkName(h.reper)}</b>
        <span>{h.cand === 'acum' ? 'NOW' : `${layer.label} · ${clockAt(ts, layer.minutes)}`}</span>
      </div>
      <div className="ht-type">{alertLabel(h.alerta)}</div>
      <div className="ht-why">
        <span className="ai-tag">AI</span>
        {h.motiv}
      </div>
    </>
  );
}

const dangerIcon = (acked) =>
  L.divIcon({
    className: `danger-marker ${acked ? 'acked' : ''}`,
    html: '<i></i><i class="r2"></i><b>⚠</b>',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });

export function DensityLegend() {
  return (
    <div className="density-legend" aria-label="Density legend">
      <div className="dl-title">Density · spacing</div>
      {DENSITY_SCALE.slice().reverse().map((s) => (
        <div key={s.name} className="dl-row">
          <i style={{ background: s.color }} />
          <span className="dl-d">{s.density}</span>
          <span className="dl-s">{s.spacing}</span>
        </div>
      ))}
    </div>
  );
}

export default function MapView({ tick, layerKey, layerOpacity, cameras, blindZones, analysis, show, focusedHotspot, onFocusHotspot, incidentFocus, dangerAlerts = [], acks = {} }) {
  const bounds = useMemo(() => L.latLngBounds(PERIMETER).pad(0.08), []);
  const points = tick?.straturi?.[layerKey];
  // Areas only seen by backup cameras / phone estimates (incredere_scazuta < 0.55) are drawn dimmer.
  const dimmedPoints = useMemo(() => {
    const weak = (tick?.incredere_scazuta || []).filter((p) => p.incredere < 0.55);
    if (!points || !weak.length) return points;
    const kx = metersPerDegLon(weak[0].lat);
    return points.map(([lat, lon, w]) => {
      let f = 1;
      for (const p of weak) {
        const d = Math.hypot((lat - p.lat) * 111320, (lon - p.lon) * kx);
        if (d < 80) f = Math.min(f, 0.4 + 0.6 * p.incredere);
      }
      return f < 1 ? [lat, lon, w * f] : [lat, lon, w];
    });
  }, [points, tick?.incredere_scazuta]);
  const hotspots = (tick?.hotspots || []).filter((h) => h.cand === layerKey);
  const focused = hotspots.find((h) => hotspotKey(h) === focusedHotspot);
  const focusedPos = focused ? hotspotPosition(focused) : null;

  return (
    <MapContainer bounds={bounds} preferCanvas zoomControl={false} className="map" attributionControl>
      <Basemap />
      <FocusController focusedPos={focusedPos} onClear={() => onFocusHotspot(null)} />

      <Polygon positions={PERIMETER} interactive={false} pathOptions={{ color: '#94a3b8', weight: 1.5, dashArray: '2 6', fill: false }} />

      {show.heat && <HeatLayer points={dimmedPoints} opacity={layerOpacity} />}

      {show.confidence &&
        (tick?.incredere_scazuta || []).map((p, i) => (
          <Circle
            key={`lc-${i}-${p.lat}-${p.lon}`}
            center={[p.lat, p.lon]}
            radius={35}
            pathOptions={{ color: '#e2e8f0', weight: 1, dashArray: '3 4', fillColor: '#cbd5e1', fillOpacity: (1 - p.incredere) * 0.55 }}
          >
            <Tooltip>Low confidence: {Math.round(p.incredere * 100)}%</Tooltip>
          </Circle>
        ))}

      {(show.cameras || show.blind) && (
        <CameraLayer
          cameras={cameras}
          offlineIds={tick?.camere_offline || []}
          analysis={analysis}
          showFov={show.cameras}
          showBlind={show.blind}
          blindZones={blindZones}
        />
      )}

      <LayerGroup>
        {Object.entries(LANDMARKS).map(([name, pos]) => (
          <Marker key={name} position={pos} icon={landmarkIcon(name)} interactive={false} />
        ))}
      </LayerGroup>

      {show.incidents && <IncidentLayer focus={incidentFocus} />}

      {dangerAlerts
        .filter((a) => a.pos)
        .map((a) => (
          <Marker key={a.id} position={a.pos} icon={dangerIcon(!!acks[a.id])} zIndexOffset={1500}>
            <Tooltip direction="top" offset={[0, -16]} className="danger-tip" permanent={!acks[a.id]}>
              ⚠ {landmarkName(a.reper)}: {a.contraflux ? 'counterflow' : 'pressure'} {a.presiune_max != null ? `· p ${a.presiune_max.toFixed(2)}` : ''}
              {acks[a.id] ? ' · confirmed' : ' · UNCONFIRMED'}
            </Tooltip>
          </Marker>
        ))}

      {hotspots.map((h) => {
        const pos = hotspotPosition(h);
        if (!pos) return null;
        const key = hotspotKey(h);
        const isFocused = key === focusedHotspot;
        return (
          <Marker
            // remount when focus changes so the tooltip switches between hover and pinned
            key={`${key}-${isFocused}`}
            position={pos}
            icon={hotspotIcon(isFocused)}
            zIndexOffset={1000}
            keyboard
            title={`${landmarkName(h.reper)}: ${alertLabel(h.alerta)}`}
            eventHandlers={{
              click: (e) => {
                L.DomEvent.stopPropagation(e);
                onFocusHotspot(isFocused ? null : key);
              },
            }}
          >
            <Tooltip permanent={isFocused} direction="right" offset={[14, 0]} className={`hotspot-tip ${isFocused ? 'focused' : ''}`}>
              <AlertCard h={h} ts={tick?.ts} />
            </Tooltip>
          </Marker>
        );
      })}
    </MapContainer>
  );
}
