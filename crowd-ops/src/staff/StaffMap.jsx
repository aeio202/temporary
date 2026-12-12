import { useEffect, useMemo } from 'react';
import { AttributionControl, CircleMarker, MapContainer, Marker, Polyline, Tooltip, useMap } from 'react-leaflet';
import L from '../lib/leafletGlobal.js';
import { Basemap } from '../components/MapView.jsx';
import { MAP_IMAGE } from '../data/venue.js';
import { priorityClass, typeGlyph } from '../incidents/labels.js';

// Phone route map on the official NIBIRU map (day colors, readable outdoors).
// Positions are simulated: no real GPS.

const incidentIcon = (inc) =>
  L.divIcon({
    className: `inc-pin staff-target ${priorityClass(inc.prioritate)} ${inc.tip === 'medical' ? 'medical' : ''}`,
    html: `<i></i><b>${typeGlyph(inc.tip)}</b>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

function Fit({ staffPos, incPos }) {
  const map = useMap();
  useEffect(() => {
    // The task sheet covers the lower part of the map, so keep extra room at the bottom.
    const opts = { animate: true, maxZoom: 18, paddingTopLeft: [40, 40], paddingBottomRight: [40, 70] };
    if (incPos) map.fitBounds(L.latLngBounds([staffPos, incPos]), opts);
    else map.setView(staffPos, 17.25, { animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, staffPos[0], staffPos[1], incPos?.[0], incPos?.[1]]);
  return null;
}

export default function StaffMap({ staff, incident }) {
  const staffPos = staff.pos;
  const incPos = incident ? [incident.lat, incident.lon] : null;
  const maxBounds = useMemo(() => L.latLngBounds(MAP_IMAGE.bounds).pad(0.05), []);

  return (
    <MapContainer
      center={staffPos}
      zoom={17}
      minZoom={15.5}
      maxZoom={19}
      zoomSnap={0.25}
      maxBounds={maxBounds}
      maxBoundsViscosity={1}
      zoomControl={false}
      attributionControl={false}
      className="staff-map"
    >
      {/* top-right: the task sheet covers the bottom edge of the map */}
      <AttributionControl position="topright" prefix={false} />
      <Basemap variant="day" />
      <Fit staffPos={staffPos} incPos={incPos} />
      {incPos && (
        <>
          {/* dark casing under the bright dashed route so it reads on the light festival map */}
          <Polyline positions={[staffPos, incPos]} interactive={false} pathOptions={{ color: '#160818', weight: 10, opacity: 0.88, lineCap: 'round' }} />
          <Polyline positions={[staffPos, incPos]} interactive={false} pathOptions={{ color: '#ff8fcb', weight: 4, opacity: 1, dashArray: '1 10', lineCap: 'round' }} />
          <Marker position={incPos} icon={incidentIcon(incident)} />
        </>
      )}
      <CircleMarker center={staffPos} radius={18} interactive={false} pathOptions={{ stroke: false, fillColor: '#3aa0e8', fillOpacity: 0.22 }} />
      <CircleMarker center={staffPos} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#1f8fe0', fillOpacity: 1 }}>
        <Tooltip permanent direction="top" offset={[0, -10]} className="staff-you">
          You
        </Tooltip>
      </CircleMarker>
    </MapContainer>
  );
}
