import { useEffect, useMemo } from 'react';
import { MapContainer, ImageOverlay, Polygon, Circle, Marker, Tooltip, LayerGroup, useMap, useMapEvents } from 'react-leaflet';
import L from '../lib/leafletGlobal.js';
import HeatLayer from './HeatLayer.jsx';
import CameraLayer from './CameraLayer.jsx';
import IncidentLayer from './IncidentLayer.jsx';
import { DENSITY_SCALE } from './HeatLayer.jsx';
import { metersPerDegLon } from '../lib/geo.js';
import { PERIMETER, LANDMARKS, MAP_IMAGE, landmarkName, landmarkPosition } from '../data/venue.js';
import { alertLabel, hotspotKey, layerByKey, clockAt } from '../lib/format.js';
import { isPhone as phoneNow, PHONE_QUERY, panToVisible } from '../lib/device.js';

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

// Official NIBIRU festival map as the basemap: one image, no tile server, works offline.
// 'night' is recolored for the dark dashboard so the heatmap stays readable; 'day' keeps the original colors.
export function Basemap({ variant = 'night' }) {
  return (
    <ImageOverlay
      url={MAP_IMAGE[variant]}
      bounds={MAP_IMAGE.bounds}
      attribution={MAP_IMAGE.attribution}
      className={`venue-map ${variant}`}
      interactive={false}
    />
  );
}

// Phone layout: once the container has its final size, fit the venue into the strip
// between the Demo pill and the time slider + bottom sheet.
function PhoneFit({ bounds }) {
  const map = useMap();
  useEffect(() => {
    if (!window.matchMedia(PHONE_QUERY).matches) return;
    const t = setTimeout(() => {
      map.invalidateSize();
      const slider = document.querySelector('.timeslider')?.getBoundingClientRect();
      const box = map.getContainer().getBoundingClientRect();
      const bottom = slider ? Math.max(0, box.bottom - slider.top) + 8 : Math.round(box.height * 0.45);
      map.fitBounds(bounds, { paddingTopLeft: [6, 48], paddingBottomRight: [6, bottom], animate: false });
    }, 60);
    return () => clearTimeout(t);
  }, [map, bounds]);
  return null;
}

// Marks the container with `zoomed-out` while the whole venue is in view, so CSS can declutter
// (smaller labels, no incident ID chips) on small screens.
function ZoomClass({ threshold = 16.25 }) {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    const update = () => el.classList.toggle('zoomed-out', map.getZoom() < threshold);
    update();
    map.on('zoomend', update);
    return () => map.off('zoomend', update);
  }, [map, threshold]);
  return null;
}

// Pans to the focused hotspot and clears focus when the empty map is clicked.
function FocusController({ focusedPos, onClear }) {
  const map = useMap();
  useEffect(() => {
    if (focusedPos) panToVisible(map, focusedPos);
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
  const bounds = useMemo(() => L.latLngBounds(PERIMETER).pad(0.04), []);
  // Phone layout: fit the venue into the strip between the Demo pill and the time slider + bottom sheet,
  // and let the view go past the map's south edge (that part sits under the sheet).
  const isPhone = phoneNow();
  const maxBounds = useMemo(() => L.latLngBounds(MAP_IMAGE.bounds).pad(isPhone ? 3 : 0.03), [isPhone]);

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
    <MapContainer
      bounds={bounds}
      maxBounds={maxBounds}
      maxBoundsViscosity={1}
      minZoom={14.5}
      maxZoom={19}
      zoomSnap={0.25}
      preferCanvas
      zoomControl={false}
      className="map"
      attributionControl
    >
      <Basemap variant="day" />
      <PhoneFit bounds={bounds} />
      <ZoomClass />
      <FocusController focusedPos={focusedPos} onClear={() => onFocusHotspot(null)} />

      <Polygon positions={PERIMETER} interactive={false} pathOptions={{ color: '#4A5565', weight: 1.5, opacity: 0.6, dashArray: '2 7', fill: false }} />

      {show.heat && <HeatLayer points={dimmedPoints} opacity={layerOpacity} />}

      {show.confidence &&
        (tick?.incredere_scazuta || []).map((p, i) => (
          <Circle
            key={`lc-${i}-${p.lat}-${p.lon}`}
            center={[p.lat, p.lon]}
            radius={35}
            pathOptions={{ color: '#4A5565', weight: 1, dashArray: '3 4', fillColor: '#8A94A6', fillOpacity: (1 - p.incredere) * 0.5 }}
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
            <Tooltip permanent={isFocused} direction={isPhone ? 'top' : 'right'} offset={isPhone ? [0, -14] : [14, 0]} className={`hotspot-tip ${isFocused ? 'focused' : ''}`}>
              <AlertCard h={h} ts={tick?.ts} />
            </Tooltip>
          </Marker>
        );
      })}
    </MapContainer>
  );
}
