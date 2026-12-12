import { useEffect } from 'react';
import { CircleMarker, MapContainer, Marker, Polyline, Tooltip, useMap } from 'react-leaflet';
import L from '../lib/leafletGlobal.js';
import { Basemap } from '../components/MapView.jsx';
import { priorityClass, typeGlyph } from '../incidents/labels.js';

const incidentIcon = (inc) =>
  L.divIcon({
    className: `inc-pin ${priorityClass(inc.prioritate)} ${inc.tip === 'medical' ? 'medical' : ''}`,
    html: `<i></i><b>${typeGlyph(inc.tip)}</b>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });

function Fit({ staffPos, incPos }) {
  const map = useMap();
  useEffect(() => {
    if (incPos) map.fitBounds(L.latLngBounds([staffPos, incPos]).pad(0.35), { animate: true, maxZoom: 18 });
    else map.setView(staffPos, 17, { animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, staffPos[0], staffPos[1], incPos?.[0], incPos?.[1]]);
  return null;
}

export default function StaffMap({ staff, incident }) {
  const staffPos = staff.pos;
  const incPos = incident ? [incident.lat, incident.lon] : null;

  return (
    <MapContainer center={staffPos} zoom={17} zoomControl={false} attributionControl className="staff-map">
      <Basemap />
      <Fit staffPos={staffPos} incPos={incPos} />
      {incPos && (
        <>
          <Polyline positions={[staffPos, incPos]} pathOptions={{ color: '#facc15', weight: 3, dashArray: '6 8' }} />
          <Marker position={incPos} icon={incidentIcon(incident)} />
        </>
      )}
      <CircleMarker center={staffPos} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#22d3ee', fillOpacity: 1 }}>
        <Tooltip permanent direction="top" offset={[0, -8]} className="staff-you">
          You
        </Tooltip>
      </CircleMarker>
    </MapContainer>
  );
}
