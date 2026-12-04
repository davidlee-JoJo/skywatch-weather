import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import * as maplibregl from 'maplibre-gl';
import type { FeatureCollection, Polygon } from 'geojson';
import { createMap } from './map/createMap';
import { Weather3DLayer } from './map/weatherLayer';
import {
  fetchCurrentWeather,
  fetchPlacesWeather,
  formatTime,
  weatherInfo,
  weatherIntensity,
  windDirectionLabel,
  type CityWeather,
  type CurrentWeather,
} from './data/weather';
import {
  fetchRadarFrames,
  radarFrameLabel,
  radarTileUrl,
  type RadarData,
} from './data/radar';
import { distanceKm, nearestPlace, PLACES } from './data/places';
import { iconClass, weatherIconSvg, windArrowSvg } from './ui/icons';

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
};

const mapEl = $<HTMLDivElement>('map');
const statusEl = $<HTMLDivElement>('status');
const tempEl = $<HTMLSpanElement>('temp');
const feelsEl = $<HTMLElement>('feels');
const humidityEl = $<HTMLElement>('humidity');
const windEl = $<HTMLElement>('wind');
const precipEl = $<HTMLElement>('precip');
const conditionEl = $<HTMLParagraphElement>('condition');
const locationLabelEl = $<HTMLParagraphElement>('location-label');
const updatedEl = $<HTMLSpanElement>('updated');
const weatherIconEl = $<HTMLDivElement>('weather-icon');
const timelineEl = $<HTMLDivElement>('timeline');
const playBtn = $<HTMLButtonElement>('play-btn');
const timeSlider = $<HTMLInputElement>('time-slider');
const frameLabelEl = $<HTMLSpanElement>('frame-label');
const frameModeEl = $<HTMLSpanElement>('frame-mode');
const timelineTicksEl = $<HTMLDivElement>('timeline-ticks');
const searchInput = $<HTMLInputElement>('search-input');
const searchResultsEl = $<HTMLDivElement>('search-results');
const panelEl = $<HTMLElement>('panel');
const toggleRadar = $<HTMLInputElement>('toggle-radar');
const toggle3d = $<HTMLInputElement>('toggle-3d');
const toggleStations = $<HTMLInputElement>('toggle-stations');
const previewBtn = $<HTMLButtonElement>('preview-rain');
const previewLabel = $<HTMLSpanElement>('preview-label');

let map: maplibregl.Map;
try {
  map = createMap(mapEl);
} catch (error) {
  console.error(error);
  showStatus('這個瀏覽器不支援 WebGL2，無法顯示互動地圖。', true);
  throw error;
}

const weatherLayer = new Weather3DLayer();

let radarData: RadarData | null = null;
let radarLayerIds: string[] = [];
let activeRadarIndex = 0;
let radarVisible = toggleRadar.checked;
let playTimer: number | null = null;
let weatherAbort: AbortController | null = null;
let centerFetchTimer: number | null = null;
let refreshTimer: number | null = null;
let searchTimer: number | null = null;
let searchAbort: AbortController | null = null;
let overrideLabel: string | null = null;
let overrideAt = 0;
let markerEntries: MarkerEntry[] = [];
let previewTimer: number | null = null;
let statusHideTimer: number | null = null;
let lastCityFetch = 0;
let lastRadarFetch = 0;
let radarRefreshing = false;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ status */

function showStatus(message: string, isError = false): void {
  if (statusHideTimer) {
    window.clearTimeout(statusHideTimer);
    statusHideTimer = null;
  }
  statusEl.textContent = message;
  statusEl.classList.toggle('is-error', isError);
  statusEl.classList.remove('is-hidden');
}

/**
 * On phones, keep MapLibre's attribution as the compact "i" button so it
 * doesn't cover the radar legend. Tapping the button still expands the full
 * attribution text.
 */
function closeCompactAttribution(): void {
  if (!window.matchMedia('(max-width: 900px)').matches) return;
  const details = document.querySelector<HTMLDetailsElement>('.maplibregl-ctrl-attrib');
  if (details) {
    details.open = false;
    details.classList.remove('maplibregl-compact-show');
  }
}

function hideStatus(delay = 0): void {
  if (statusHideTimer) window.clearTimeout(statusHideTimer);
  statusHideTimer = window.setTimeout(() => {
    statusEl.classList.add('is-hidden');
  }, delay);
}

/* ------------------------------------------------------------------ radar */

async function setupRadar(): Promise<void> {
  try {
    const next = await fetchRadarFrames();
    if (!next.frames.length) {
      frameLabelEl.textContent = '暫無資料';
      frameModeEl.textContent = '雷達回波';
      timeSlider.disabled = true;
      return;
    }
    radarData = next;
    buildRadarLayers();
    lastRadarFetch = Date.now();
  } catch (error) {
    if ((error as Error).name !== 'AbortError') {
      console.warn('[SkyWatch] radar unavailable', error);
      frameLabelEl.textContent = '暫無資料';
      frameModeEl.textContent = '雷達回波';
      timeSlider.disabled = true;
    }
  }
}

function buildRadarLayers(): void {
  if (!radarData || !radarData.frames.length) return;

  const firstSymbol = map
    .getStyle()
    ?.layers?.find((layer: { type: string; id: string }) => layer.type === 'symbol')?.id;
  const beforeId = firstSymbol ?? (map.getLayer('weather-3d') ? 'weather-3d' : undefined);

  radarData.frames.forEach((frame, index) => {
    const sourceId = `radar-source-${index}`;
    const layerId = `radar-layer-${index}`;
    map.addSource(sourceId, {
      type: 'raster',
      tiles: [radarTileUrl(radarData!.host, frame)],
      tileSize: 256,
      minzoom: 0,
      // RainViewer radar tiles stop at z=7; asking for z=8 returns a
      // "Zoom Level Not Supported" placeholder tile. Overzoom z=7 instead.
      maxzoom: 7,
      attribution: 'Radar © RainViewer',
    });
    map.addLayer(
      {
        id: layerId,
        type: 'raster',
        source: sourceId,
        layout: { visibility: 'none' },
        paint: {
          'raster-opacity': 0.68,
          'raster-fade-duration': 0,
        },
      },
      beforeId,
    );
    radarLayerIds.push(layerId);
  });

  activeRadarIndex = radarData.frames.length - 1;
  timeSlider.max = String(radarData.frames.length - 1);
  timeSlider.disabled = radarData.frames.length < 2;
  applyRadarFrame(activeRadarIndex);
  buildTimelineTicks();
}

function clearRadar(): void {
  stopPlay();
  for (const layerId of radarLayerIds) {
    if (map.getLayer(layerId)) map.removeLayer(layerId);
  }
  radarLayerIds.forEach((_layerId, index) => {
    const sourceId = `radar-source-${index}`;
    if (map.getSource(sourceId)) map.removeSource(sourceId);
  });
  radarLayerIds = [];
  radarData = null;
}

async function refreshRadar(): Promise<void> {
  if (radarRefreshing) return;
  radarRefreshing = true;
  try {
    const next = await fetchRadarFrames();
    if (!next.frames.length) return;
    clearRadar();
    radarData = next;
    buildRadarLayers();
    lastRadarFetch = Date.now();
  } catch (error) {
    if ((error as Error).name !== 'AbortError') {
      console.warn('[SkyWatch] radar refresh failed', error);
    }
  } finally {
    radarRefreshing = false;
  }
}

function applyRadarFrame(index: number): void {
  if (!radarData || !radarData.frames.length) return;
  activeRadarIndex = Math.max(0, Math.min(index, radarData.frames.length - 1));
  const frame = radarData.frames[activeRadarIndex];

  radarLayerIds.forEach((layerId, layerIndex) => {
    map.setLayoutProperty(
      layerId,
      'visibility',
      radarVisible && layerIndex === activeRadarIndex ? 'visible' : 'none',
    );
  });

  timeSlider.value = String(activeRadarIndex);
  frameLabelEl.textContent = radarFrameLabel(frame);
  frameModeEl.textContent = frame.kind === 'nowcast' ? '即時預報 NOWCAST' : '過去 2 小時';
}

function setRadarVisible(value: boolean): void {
  radarVisible = value;
  if (!value) stopPlay();
  if (radarData) applyRadarFrame(activeRadarIndex);
}

function buildTimelineTicks(): void {
  if (!radarData) return;
  const frames = radarData.frames;
  const count = Math.min(5, frames.length);
  const indices = Array.from({ length: count }, (_, index) =>
    Math.round((index / Math.max(1, count - 1)) * (frames.length - 1)),
  );
  timelineTicksEl.replaceChildren(
    ...indices.map((index) => {
      const span = document.createElement('span');
      span.textContent = radarFrameLabel(frames[index]);
      return span;
    }),
  );
}

function startPlay(): void {
  if (!radarData || radarData.frames.length < 2) return;
  if (!radarVisible) {
    toggleRadar.checked = true;
    setRadarVisible(true);
  }
  stopPlay();
  timelineEl.classList.add('is-playing');
  playBtn.setAttribute('aria-label', '暫停雷達動畫');
  playTimer = window.setInterval(() => {
    if (!radarData) return;
    applyRadarFrame((activeRadarIndex + 1) % radarData.frames.length);
  }, reduceMotion ? 1400 : 720);
}

function stopPlay(): void {
  if (playTimer) {
    window.clearInterval(playTimer);
    playTimer = null;
  }
  timelineEl.classList.remove('is-playing');
  playBtn.setAttribute('aria-label', '播放雷達動畫');
}

/* ------------------------------------------------------------------ cities */

async function loadCityWeather(): Promise<void> {
  try {
    const cities = await fetchPlacesWeather(PLACES);
    lastCityFetch = Date.now();
    renderCityMarkers(cities);
    renderCityColumns(cities);
  } catch (error) {
    if ((error as Error).name !== 'AbortError') {
      console.warn('[SkyWatch] city weather unavailable', error);
    }
  }
}

function temperatureColor(temperature: number): string {
  if (temperature < 12) return '#38bdf8';
  if (temperature < 20) return '#5eead4';
  if (temperature < 27) return '#fbbf24';
  return '#fb7185';
}

interface MarkerEntry {
  marker: maplibregl.Marker;
  element: HTMLButtonElement;
  city: CityWeather;
  priority: number;
}

const CITY_PRIORITY: Record<string, number> = {
  taipei: 100,
  kaohsiung: 96,
  taichung: 92,
  tainan: 88,
  hualien: 84,
  hsinchu: 80,
  chiayi: 76,
  yilan: 72,
  taitung: 68,
  changhua: 64,
  pingtung: 60,
  taoyuan: 56,
  'new-taipei': 52,
  penghu: 48,
  kinmen: 44,
  matsu: 40,
};

function renderCityMarkers(cities: CityWeather[]): void {
  for (const entry of markerEntries) entry.marker.remove();
  markerEntries = [];

  for (const city of cities) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'city-marker';
    button.setAttribute(
      'aria-label',
      `${city.place.name}，${Math.round(city.temperature)} 度，${weatherInfo(city.weatherCode, city.isDay).label}`,
    );

    const dot = document.createElement('span');
    dot.className = 'city-dot';
    dot.style.background = temperatureColor(city.temperature);

    const temperature = document.createElement('span');
    temperature.className = 'city-temp';
    temperature.textContent = `${Math.round(city.temperature)}°`;

    const name = document.createElement('span');
    name.className = 'city-name';
    name.textContent = city.place.name;

    button.append(dot, temperature, name);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      showCityPopup(city);
    });

    const marker = new maplibregl.Marker({ element: button, anchor: 'bottom' })
      .setLngLat([city.place.lon, city.place.lat])
      .addTo(map);
    markerEntries.push({
      marker,
      element: button,
      city,
      priority: CITY_PRIORITY[city.place.id] ?? 10,
    });
  }

  requestAnimationFrame(updateMarkerVisibility);
}

/**
 * HTML markers do not collide automatically. Keep the highest-priority
 * cities and hide any pill that would overlap an already-visible one.
 */
function updateMarkerVisibility(): void {
  if (!markerEntries.length) return;
  const kept: Array<{ left: number; right: number; top: number; bottom: number }> = [];
  const sorted = [...markerEntries].sort((a, b) => b.priority - a.priority);

  for (const entry of sorted) {
    entry.element.style.visibility = 'visible';
    const rect = entry.element.getBoundingClientRect();
    const padded = {
      left: rect.left - 6,
      right: rect.right + 6,
      top: rect.top - 3,
      bottom: rect.bottom + 3,
    };
    const overlaps = kept.some(
      (other) =>
        !(
          padded.right < other.left ||
          padded.left > other.right ||
          padded.bottom < other.top ||
          padded.top > other.bottom
        ),
    );
    if (overlaps) entry.element.style.visibility = 'hidden';
    else kept.push(padded);
  }
}

function showCityPopup(city: CityWeather): void {
  const info = weatherInfo(city.weatherCode, city.isDay);
  new maplibregl.Popup({
    offset: 18,
    closeButton: true,
    className: 'weather-popup',
    maxWidth: '260px',
  })
    .setLngLat([city.place.lon, city.place.lat])
    .setHTML(
      `<div class="popup-head"><span class="popup-name">${city.place.name}</span><span class="popup-temp">${Math.round(city.temperature)}°</span></div>` +
        `<div class="popup-condition">${info.label} · 體感 ${Math.round(city.apparentTemperature)}°</div>` +
        `<div class="popup-grid">` +
        `<span>濕度 <b>${Math.round(city.humidity)}%</b></span>` +
        `<span>風 <b>${Math.round(city.windSpeed)} km/h</b></span>` +
        `<span>降雨 <b>${city.precipitation.toFixed(1)} mm</b></span>` +
        `<span>雲量 <b>${Math.round(city.cloudCover)}%</b></span>` +
        `</div>`,
    )
    .addTo(map);
}

function squareAround(lon: number, lat: number, sizeKm = 1.8): number[][] {
  const dLat = sizeKm / 111.32;
  const dLon = sizeKm / (111.32 * Math.cos((lat * Math.PI) / 180));
  return [
    [lon - dLon, lat - dLat],
    [lon + dLon, lat - dLat],
    [lon + dLon, lat + dLat],
    [lon - dLon, lat + dLat],
    [lon - dLon, lat - dLat],
  ];
}

function renderCityColumns(cities: CityWeather[]): void {
  const data: FeatureCollection<Polygon> = {
    type: 'FeatureCollection',
    features: cities.map((city) => ({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [squareAround(city.place.lon, city.place.lat)],
      },
      properties: {
        name: city.place.name,
        temp: city.temperature,
        wind: city.windSpeed,
      },
    })),
  };

  const existing = map.getSource('city-columns');
  if (existing) {
    (existing as maplibregl.GeoJSONSource).setData(data);
  } else {
    map.addSource('city-columns', { type: 'geojson', data });
    const beforeId = map.getLayer('weather-3d') ? 'weather-3d' : undefined;
    map.addLayer(
      {
        id: 'city-columns-3d',
        type: 'fill-extrusion',
        source: 'city-columns',
        paint: {
          'fill-extrusion-height': ['+', 350, ['*', ['get', 'wind'], 80]],
          'fill-extrusion-base': 0,
          'fill-extrusion-color': [
            'interpolate',
            ['linear'],
            ['get', 'temp'],
            5,
            '#38bdf8',
            15,
            '#5eead4',
            22,
            '#fbbf24',
            30,
            '#fb7185',
          ],
          'fill-extrusion-opacity': 0.45,
        },
      },
      beforeId,
    );
  }

  map.setLayoutProperty(
    'city-columns-3d',
    'visibility',
    toggleStations.checked ? 'visible' : 'none',
  );
}

/* ------------------------------------------------------------------ centre weather */

function labelForCenter(lat: number, lon: number): string {
  if (overrideLabel && performance.now() - overrideAt < 15000) return overrideLabel;
  const nearest = nearestPlace(lat, lon);
  if (nearest.distanceKm <= 45) return nearest.place.name;
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `地圖中心 ${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
}

async function refreshCenterWeather(): Promise<void> {
  weatherAbort?.abort();
  weatherAbort = new AbortController();

  const center = map.getCenter();
  locationLabelEl.textContent = labelForCenter(center.lat, center.lng);

  try {
    const weather = await fetchCurrentWeather(center.lat, center.lng, weatherAbort.signal);
    renderCurrentWeather(weather);
    update3DWeather(weather);
    hideStatus();
  } catch (error) {
    if ((error as Error).name === 'AbortError') return;
    console.warn('[SkyWatch] current weather unavailable', error);
    showStatus('天氣資料暫時無法取得，請稍後再試。', true);
    hideStatus(6000);
  }
}

function renderCurrentWeather(weather: CurrentWeather): void {
  const info = weatherInfo(weather.weatherCode, weather.isDay);

  tempEl.textContent = String(Math.round(weather.temperature));
  feelsEl.textContent = `${Math.round(weather.apparentTemperature)}°`;
  humidityEl.textContent = `${Math.round(weather.humidity)}%`;
  windEl.innerHTML = `${windArrowSvg(weather.windDirection)}<span>${Math.round(weather.windSpeed)} km/h ${windDirectionLabel(weather.windDirection)}</span>`;
  precipEl.textContent = `${weather.precipitation.toFixed(1)} mm`;
  conditionEl.textContent = `${info.label} · 雲量 ${Math.round(weather.cloudCover)}%`;
  updatedEl.textContent = `更新時間 ${formatTime(weather.time)}`;
  weatherIconEl.className = `weather-icon ${iconClass(info.icon)}`;
  weatherIconEl.innerHTML = weatherIconSvg(info.icon);
}

function update3DWeather(weather: CurrentWeather): void {
  const info = weatherInfo(weather.weatherCode, weather.isDay);
  weatherLayer.setWeather({
    precipitation: weather.precipitation,
    weatherCode: weather.weatherCode,
    cloudCover: weather.cloudCover,
    windSpeed: weather.windSpeed,
    windDirection: weather.windDirection,
    rainy: info.rainy,
    snowy: info.snowy,
    intensity: weatherIntensity(weather),
  });
}

/* ------------------------------------------------------------------ search */

interface GeocodingResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  country_code?: string;
  admin1?: string;
  admin2?: string;
  timezone?: string;
  population?: number;
  local?: boolean;
}

function localSearch(query: string): GeocodingResult[] {
  const text = query.trim();
  const normalized = text.replace(/[市縣區鄉鎮]$/, '');
  const lower = normalized.toLowerCase();
  return PLACES.filter(
    (place) =>
      place.name.includes(normalized) ||
      place.en.toLowerCase().includes(lower) ||
      place.id.includes(lower),
  ).map((place) => ({
    id: -1,
    name: place.name,
    latitude: place.lat,
    longitude: place.lon,
    country: '台灣',
    country_code: 'TW',
    population: 0,
    local: true,
  }));
}

function positionSearchResults(): void {
  const wrap = searchInput.closest('.search-wrap');
  if (!wrap) return;
  const rect = wrap.getBoundingClientRect();
  searchResultsEl.style.top = `${rect.bottom + 8}px`;
  searchResultsEl.style.left = `${rect.left}px`;
  searchResultsEl.style.width = `${rect.width}px`;
}

function hideSearchResults(): void {
  searchResultsEl.hidden = true;
  searchResultsEl.replaceChildren();
}

function renderSearchResults(results: GeocodingResult[]): void {
  searchResultsEl.replaceChildren();
  positionSearchResults();

  if (!results.length) {
    const empty = document.createElement('div');
    empty.className = 'search-empty';
    empty.textContent = '找不到符合的地點，換個關鍵字試試。';
    searchResultsEl.append(empty);
    searchResultsEl.hidden = false;
    return;
  }

  for (const result of results) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'search-result';

    const strong = document.createElement('strong');
    strong.textContent = result.name;

    const small = document.createElement('small');
    small.textContent = [result.admin1, result.admin2, result.country]
      .filter(Boolean)
      .join(' · ');

    button.append(strong, small);
    button.addEventListener('click', () => selectSearchResult(result));
    searchResultsEl.append(button);
  }

  searchResultsEl.hidden = false;
}

function selectSearchResult(result: GeocodingResult): void {
  searchInput.value = result.name;
  hideSearchResults();
  overrideLabel = result.name;
  overrideAt = performance.now();
  map.flyTo({
    center: [result.longitude, result.latitude],
    zoom: 10.2,
    pitch: 48,
    bearing: -14,
    duration: 1800,
    essential: true,
  });
}

async function searchPlaces(query: string): Promise<void> {
  searchAbort?.abort();
  searchAbort = new AbortController();

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', query);
  url.searchParams.set('count', '8');
  url.searchParams.set('language', 'zh');
  url.searchParams.set('format', 'json');

  try {
    const response = await fetch(url, { signal: searchAbort.signal });
    if (!response.ok) throw new Error(`Geocoding ${response.status}`);
    const data = (await response.json()) as { results?: GeocodingResult[] };

    const local = localSearch(query);
    const apiResults = data.results ?? [];
    const filtered = apiResults.filter((result) => {
      const sameName = local.some(
        (item) => item.name === result.name && result.country_code === 'TW',
      );
      const nearby = local.some(
        (item) =>
          distanceKm(item.latitude, item.longitude, result.latitude, result.longitude) < 8,
      );
      return !sameName && !nearby;
    });

    const merged = [...local, ...filtered];
    merged.sort((a, b) => {
      if (Boolean(a.local) !== Boolean(b.local)) return a.local ? -1 : 1;
      const aTw = a.country_code === 'TW' ? 1 : 0;
      const bTw = b.country_code === 'TW' ? 1 : 0;
      if (aTw !== bTw) return bTw - aTw;
      return (b.population ?? 0) - (a.population ?? 0);
    });

    // This is a Taiwan-focused weather map. When there is a Taiwan match,
    // hide same-named places in other countries to avoid confusing results
    // (for example 高雄 in Sichuan, China).
    const hasTaiwanMatch = merged.some((result) => result.local || result.country_code === 'TW');
    const candidates = hasTaiwanMatch
      ? merged.filter((result) => result.local || result.country_code === 'TW')
      : merged;

    renderSearchResults(candidates.slice(0, 8));
  } catch (error) {
    if ((error as Error).name !== 'AbortError') {
      console.warn('[SkyWatch] geocoding unavailable', error);
    }
  }
}

/* ------------------------------------------------------------------ wiring */

map.on('load', async () => {
  map.addLayer(weatherLayer);
  weatherLayer.setVisible(toggle3d.checked);

  showStatus('正在載入雷達與測站資料…');
  await Promise.allSettled([setupRadar(), loadCityWeather(), refreshCenterWeather()]);
  closeCompactAttribution();
  hideStatus(500);
  startAutoRefresh();
});

map.on('moveend', () => {
  requestAnimationFrame(updateMarkerVisibility);
  if (centerFetchTimer) window.clearTimeout(centerFetchTimer);
  centerFetchTimer = window.setTimeout(() => {
    void refreshCenterWeather();
  }, 380);
});

map.on('resize', closeCompactAttribution);

map.on('dragstart', () => {
  overrideLabel = null;
});

map.on('error', (event: maplibregl.ErrorEvent) => {
  console.warn('[SkyWatch] map error', event.error);
});

toggleRadar.addEventListener('change', () => {
  setRadarVisible(toggleRadar.checked);
});

toggle3d.addEventListener('change', () => {
  weatherLayer.setVisible(toggle3d.checked);
});

toggleStations.addEventListener('change', () => {
  if (map.getLayer('city-columns-3d')) {
    map.setLayoutProperty(
      'city-columns-3d',
      'visibility',
      toggleStations.checked ? 'visible' : 'none',
    );
  }
});

previewBtn.addEventListener('click', () => {
  weatherLayer.previewRain(9000);
  previewBtn.classList.add('is-active');
  previewLabel.textContent = '正在預覽降雨…';
  if (previewTimer) window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => {
    previewBtn.classList.remove('is-active');
    previewLabel.textContent = '預覽降雨效果';
  }, 9000);
});

playBtn.addEventListener('click', () => {
  if (playTimer) stopPlay();
  else startPlay();
});

timeSlider.addEventListener('input', () => {
  stopPlay();
  applyRadarFrame(Number(timeSlider.value));
});

searchInput.addEventListener('input', () => {
  if (searchTimer) window.clearTimeout(searchTimer);
  const query = searchInput.value.trim();
  if (query.length < 2) {
    hideSearchResults();
    return;
  }
  searchTimer = window.setTimeout(() => {
    void searchPlaces(query);
  }, 320);
});

searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    hideSearchResults();
    searchInput.blur();
  }
  if (event.key === 'Enter') {
    const first = searchResultsEl.querySelector<HTMLButtonElement>('.search-result');
    if (first) {
      event.preventDefault();
      first.click();
    }
  }
});

document.addEventListener('click', (event) => {
  const target = event.target as Node;
  if (
    !searchInput.closest('.search-wrap')?.contains(target) &&
    !searchResultsEl.contains(target)
  ) {
    hideSearchResults();
  }
});

panelEl.addEventListener('scroll', hideSearchResults, { passive: true });

function startAutoRefresh(): void {
  stopAutoRefresh();
  refreshTimer = window.setInterval(() => {
    if (document.hidden) return;
    void refreshCenterWeather();
    if (Date.now() - lastCityFetch > 5 * 60 * 1000) void loadCityWeather();
    if (Date.now() - lastRadarFetch > 5 * 60 * 1000) void refreshRadar();
  }, 10 * 60 * 1000);
}

function stopAutoRefresh(): void {
  if (refreshTimer) {
    window.clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopPlay();
    return;
  }
  if (!map.isStyleLoaded()) return;
  void refreshCenterWeather();
  if (Date.now() - lastCityFetch > 5 * 60 * 1000) void loadCityWeather();
  if (Date.now() - lastRadarFetch > 5 * 60 * 1000) void refreshRadar();
});
