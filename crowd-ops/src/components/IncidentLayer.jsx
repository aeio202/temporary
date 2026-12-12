import { useEffect, useRef } from 'react';
import { CircleMarker, LayerGroup, Marker, Polyline, Popup, Tooltip, useMap } from 'react-leaflet';
import L from '../lib/leafletGlobal.js';
import { useIncidents } from '../incidents/IncidentsContext.jsx';
import { isResolved } from '../incidents/incidentLogic.js';
import { typeLabel, priorityLabel, priorityClass, typeGlyph } from '../incidents/labels.js';
import { landmarkName } from '../data/venue.js';
import IncidentDetails from './IncidentDetails.jsx';
import { isPhone, panToVisible } from '../lib/device.js';

// Report warning marker: pulsing ring by priority + warning badge + ID chip, anchored at (lat, lon).
const icon = (inc, focused) =>
  L.divIcon({
    className: `inc-warn ${priorityClass(inc.prioritate)} ${inc.in_coada ? 'queued' : ''} ${focused ? 'focused' : ''}`,
    html: `<i class="ring"></i><i class="ring r2"></i><b>${typeGlyph(inc.tip)}</b><em>⚠</em><span class="chip">${inc.incident_id}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
    tooltipAnchor: [0, -18],
  });

function IncidentMarker({ inc, staffById, focused, focusNonce }) {
  const map = useMap();
  const ref = useRef(null);

  useEffect(() => {
    if (!focused || !ref.current) return;
    panToVisible(map, [inc.lat, inc.lon]);
    // On a phone the bottom sheet already shows this incident; a popup would cover the whole map.
    if (!isPhone()) ref.current.openPopup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, focusNonce]);

  return (
    <Marker ref={ref} position={[inc.lat, inc.lon]} icon={icon(inc, focused)} zIndexOffset={1200} keyboard>
      <Tooltip direction="top" className="inc-tip">
        ⚠ {typeLabel(inc.tip)} · {priorityLabel(inc.prioritate)} · {landmarkName(inc.reper)}
      </Tooltip>
      <Popup className="inc-popup" autoPan maxWidth={320} minWidth={isPhone() ? 240 : 280} maxHeight={isPhone() ? 260 : undefined}>
        <IncidentDetails incident={inc} staffById={staffById} />
      </Popup>
    </Marker>
  );
}

export default function IncidentLayer({ focus }) {
  const { incidents, staffById } = useIncidents();
  const active = incidents.filter((i) => !isResolved(i));

  return (
    <LayerGroup>
      {/* Assigned staff (simulated positions) and their dispatch line */}
      {active.flatMap((inc) =>
        (inc.atribuit_la || []).map((sid) => {
          const s = staffById[sid];
          if (!s) return null;
          return (
            <LayerGroup key={`${inc.incident_id}-${sid}`}>
              <Polyline
                positions={[s.pos, [inc.lat, inc.lon]]}
                interactive={false}
                pathOptions={{ color: '#0E1520', weight: 1.5, opacity: 0.7, dashArray: '4 6' }}
              />
              <CircleMarker center={s.pos} radius={5} pathOptions={{ color: '#FFFFFF', weight: 1.5, fillColor: '#0E1520', fillOpacity: 1 }}>
                <Tooltip direction="top" offset={[0, -4]}>
                  {s.name} → {inc.incident_id}
                </Tooltip>
              </CircleMarker>
            </LayerGroup>
          );
        }),
      )}

      {active.map((inc) => (
        <IncidentMarker
          key={inc.incident_id}
          inc={inc}
          staffById={staffById}
          focused={focus?.kind === 'incident' && focus.id === inc.incident_id}
          focusNonce={focus?.nonce}
        />
      ))}
    </LayerGroup>
  );
}
