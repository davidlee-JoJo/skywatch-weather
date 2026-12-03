import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

// MapLibre locates its web worker relative to its own bundle. Vite does not
// emit that worker automatically, so import it as an asset and point MapLibre
// at the hashed URL. This works both in dev and on GitHub Pages.
maplibregl.setWorkerUrl(workerUrl);

export const MAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

const ATTRIBUTION =
  '天氣 © <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> · ' +
  '雷達 © <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a> · ' +
  '地圖 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors © ' +
  '<a href="https://carto.com/" target="_blank" rel="noopener">CARTO</a>';

export function createMap(container: HTMLElement): maplibregl.Map {
  const map = new maplibregl.Map({
    container,
    style: MAP_STYLE,
    center: [121.5654, 25.033],
    zoom: 8.2,
    pitch: 42,
    bearing: -14,
    maxPitch: 80,
    minZoom: 3,
    maxZoom: 16,
    canvasContextAttributes: { antialias: true },
    attributionControl: false,
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(
    new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: false },
      trackUserLocation: false,
      showAccuracyCircle: false,
    }),
    'top-right',
  );
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 100 }), 'bottom-left');
  map.addControl(
    new maplibregl.AttributionControl({ compact: true, customAttribution: ATTRIBUTION }),
    'bottom-right',
  );

  return map;
}
