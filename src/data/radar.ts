export interface RadarFrame {
  time: number;
  path: string;
  kind: 'past' | 'nowcast';
}

export interface RadarData {
  host: string;
  frames: RadarFrame[];
}

interface RainViewerResponse {
  host: string;
  radar?: {
    past?: Array<{ time: number; path: string }>;
    nowcast?: Array<{ time: number; path: string }>;
  };
}

export async function fetchRadarFrames(signal?: AbortSignal): Promise<RadarData> {
  const response = await fetch('https://api.rainviewer.com/public/weather-maps.json', { signal });
  if (!response.ok) throw new Error(`RainViewer ${response.status}`);
  const data = (await response.json()) as RainViewerResponse;

  const past = (data.radar?.past ?? []).map((frame) => ({ ...frame, kind: 'past' as const }));
  const nowcast = (data.radar?.nowcast ?? []).map((frame) => ({
    ...frame,
    kind: 'nowcast' as const,
  }));

  return {
    host: data.host || 'https://tilecache.rainviewer.com',
    frames: [...past, ...nowcast],
  };
}

/**
 * RainViewer raster tiles. Color scheme 2 (universal blue), smooth + snow.
 * The {z}/{x}/{y} placeholders are filled in by MapLibre.
 */
export function radarTileUrl(host: string, frame: RadarFrame): string {
  return `${host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
}

export function radarFrameLabel(frame: RadarFrame): string {
  return new Date(frame.time * 1000).toLocaleTimeString('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
