import { CircleMarker, Polygon, Rectangle, Tooltip, LayerGroup } from 'react-leaflet';
import { suggestPlacement } from '../lib/placement.js';

const ONLINE = '#22d3ee';
const OFFLINE = '#ef4444';
const TAKEOVER = '#facc15';

export default function CameraLayer({ cameras, offlineIds, analysis, showFov, showBlind, blindZones }) {
  const offline = new Set(offlineIds);
  const helpers = new Map();
  Object.entries(analysis.takeover).forEach(([down, ids]) => ids.forEach((id) => helpers.set(id, down)));

  return (
    <LayerGroup>
      {showBlind &&
        blindZones.map((z) => (
          <Polygon
            key={z.id}
            positions={z.poligon}
            pathOptions={{ color: '#a78bfa', weight: 1.5, dashArray: '4 4', fillColor: '#a78bfa', fillOpacity: 0.28 }}
          >
            <Tooltip sticky className="blind-tip">
              <b>Blind zone {z.id}</b> · {Math.round(z.suprafata_m2).toLocaleString('en-US')} m²
              <br />
              {z.motiv}
              <br />
              <span className="suggest">
                Suggested placement: {suggestPlacement(z).text} · recovers ~{suggestPlacement(z).recovers} m² (+
                {suggestPlacement(z).pct.toFixed(1)}% coverage)
              </span>
            </Tooltip>
          </Polygon>
        ))}

      {showBlind &&
        analysis.newBlindCells.map((b, i) => (
          <Rectangle
            key={`nb-${i}`}
            bounds={b}
            interactive={false}
            pathOptions={{ stroke: false, fillColor: OFFLINE, fillOpacity: 0.32 }}
          />
        ))}

      {showFov &&
        cameras.map((c) => {
          const isOff = offline.has(c.camera_id);
          const isHelper = helpers.has(c.camera_id);
          const color = isOff ? OFFLINE : isHelper ? TAKEOVER : ONLINE;
          return (
            <Polygon
              key={`fov-${c.camera_id}`}
              positions={c.camp_vizual}
              interactive={false}
              pathOptions={{
                color,
                weight: isOff || isHelper ? 2 : 0.8,
                opacity: isOff || isHelper ? 1 : 0.45,
                dashArray: isOff ? '6 6' : null,
                fillColor: color,
                fillOpacity: isOff ? 0.05 : 0.04,
              }}
            />
          );
        })}

      {cameras.map((c) => {
        const isOff = offline.has(c.camera_id);
        const helping = helpers.get(c.camera_id);
        const color = isOff ? OFFLINE : helping ? TAKEOVER : ONLINE;
        return (
          <CircleMarker
            key={`cam-${c.camera_id}-${isOff}-${helping || ''}`}
            center={[c.pozitie.lat, c.pozitie.lon]}
            radius={7}
            pathOptions={{ color: '#0b1020', weight: 2, fillColor: color, fillOpacity: 1 }}
          >
            <Tooltip direction="top" offset={[0, -6]} permanent={isOff || !!helping} className={`cam-tip ${isOff ? 'off' : helping ? 'help' : ''}`}>
              {c.camera_id}
              {isOff && ' · OFFLINE'}
              {helping && ` · covering ${helping}`}
            </Tooltip>
          </CircleMarker>
        );
      })}
    </LayerGroup>
  );
}
