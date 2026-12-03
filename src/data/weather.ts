import type { Place } from './places';

export interface CurrentWeather {
  time: string;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  precipitation: number;
  weatherCode: number;
  cloudCover: number;
  windSpeed: number;
  windDirection: number;
  isDay: boolean;
}

export interface CityWeather extends CurrentWeather {
  place: Place;
}

export type WeatherIconName =
  | 'sun'
  | 'moon'
  | 'partly'
  | 'partly-night'
  | 'cloud'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder';

export interface WeatherInfo {
  label: string;
  icon: WeatherIconName;
  rainy: boolean;
  snowy: boolean;
  intensity: number;
}

interface OpenMeteoCurrent {
  time: string;
  temperature_2m: number;
  apparent_temperature: number;
  relative_humidity_2m: number;
  precipitation: number;
  weather_code: number;
  cloud_cover: number;
  wind_speed_10m: number;
  wind_direction_10m: number;
  is_day: number;
}

interface OpenMeteoResponse {
  current: OpenMeteoCurrent;
}

const CURRENT_FIELDS = [
  'temperature_2m',
  'relative_humidity_2m',
  'apparent_temperature',
  'is_day',
  'precipitation',
  'weather_code',
  'cloud_cover',
  'wind_speed_10m',
  'wind_direction_10m',
].join(',');

const API = 'https://api.open-meteo.com/v1/forecast';

function normalizeCurrent(current: OpenMeteoCurrent): CurrentWeather {
  return {
    time: current.time,
    temperature: current.temperature_2m,
    apparentTemperature: current.apparent_temperature,
    humidity: current.relative_humidity_2m,
    precipitation: current.precipitation,
    weatherCode: current.weather_code,
    cloudCover: current.cloud_cover,
    windSpeed: current.wind_speed_10m,
    windDirection: current.wind_direction_10m,
    isDay: current.is_day === 1,
  };
}

export async function fetchCurrentWeather(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<CurrentWeather> {
  const url = new URL(API);
  url.searchParams.set('latitude', lat.toFixed(4));
  url.searchParams.set('longitude', lon.toFixed(4));
  url.searchParams.set('current', CURRENT_FIELDS);
  url.searchParams.set('timezone', 'auto');

  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
  const data = (await response.json()) as OpenMeteoResponse;
  return normalizeCurrent(data.current);
}

export async function fetchPlacesWeather(
  places: Place[],
  signal?: AbortSignal,
): Promise<CityWeather[]> {
  const url = new URL(API);
  url.searchParams.set('latitude', places.map((p) => p.lat.toFixed(4)).join(','));
  url.searchParams.set('longitude', places.map((p) => p.lon.toFixed(4)).join(','));
  url.searchParams.set('current', CURRENT_FIELDS);
  url.searchParams.set('timezone', 'auto');

  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
  const data = (await response.json()) as OpenMeteoResponse | OpenMeteoResponse[];
  const rows = Array.isArray(data) ? data : [data];

  return rows.map((row, index) => ({
    place: places[index],
    ...normalizeCurrent(row.current),
  }));
}

const WEATHER_LABELS: Record<number, string> = {
  0: '晴朗',
  1: '大致晴朗',
  2: '局部多雲',
  3: '陰天',
  45: '有霧',
  48: '霧凇',
  51: '毛毛雨',
  53: '細雨',
  55: '較強毛毛雨',
  56: '凍毛毛雨',
  57: '較強凍毛毛雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  66: '凍雨',
  67: '較強凍雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  77: '雪粒',
  80: '陣雨',
  81: '較強陣雨',
  82: '強陣雨',
  85: '陣雪',
  86: '較強陣雪',
  95: '雷雨',
  96: '雷雨伴冰雹',
  99: '強雷雨伴冰雹',
};

export function weatherInfo(code: number, isDay: boolean): WeatherInfo {
  const label = WEATHER_LABELS[code] ?? '多雲時晴';
  const rainyCodes = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99];
  const snowyCodes = [71, 73, 75, 77, 85, 86];
  const rainy = rainyCodes.includes(code);
  const snowy = snowyCodes.includes(code);

  let icon: WeatherIconName;
  if (code === 0) icon = isDay ? 'sun' : 'moon';
  else if (code === 1 || code === 2) icon = isDay ? 'partly' : 'partly-night';
  else if (code === 3) icon = 'cloud';
  else if (code === 45 || code === 48) icon = 'fog';
  else if ([51, 53, 55, 56, 57].includes(code)) icon = 'drizzle';
  else if (snowy) icon = 'snow';
  else if ([95, 96, 99].includes(code)) icon = 'thunder';
  else icon = 'rain';

  return { label, icon, rainy, snowy, intensity: 1 };
}

export function weatherIntensity(weather: CurrentWeather): number {
  const info = weatherInfo(weather.weatherCode, weather.isDay);
  if (!info.rainy && !info.snowy && weather.precipitation <= 0) return 0;
  const base = info.rainy || info.snowy ? 0.35 : 0;
  const byPrecip = Math.min(1, weather.precipitation / 4);
  return Math.max(base, byPrecip);
}

export function windDirectionLabel(degrees: number): string {
  const directions = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
  const index = Math.round(((degrees % 360) / 45)) % 8;
  return directions[index];
}

export function formatTime(iso: string): string {
  // Open-Meteo returns local time without a timezone suffix, e.g. 2026-12-03T20:45.
  const match = /T(\d{2}:\d{2})/.exec(iso);
  return match ? match[1] : iso;
}
