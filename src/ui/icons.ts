import type { WeatherIconName } from '../data/weather';

const stroke = 'stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"';

function sun(cx = 32, cy = 30, r = 9): string {
  const rays = Array.from({ length: 8 }, (_, index) => {
    const angle = (index * Math.PI) / 4;
    const x1 = cx + Math.cos(angle) * (r + 5);
    const y1 = cy + Math.sin(angle) * (r + 5);
    const x2 = cx + Math.cos(angle) * (r + 10);
    const y2 = cy + Math.sin(angle) * (r + 10);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" ${stroke} />`;
  }).join('');
  return `<circle cx="${cx}" cy="${cy}" r="${r}" ${stroke} />${rays}`;
}

function moon(cx = 34, cy = 30, r = 12): string {
  return `<path d="M${cx + r * 0.55} ${cy - r}a${r} ${r} 0 1 0 ${r * 0.75} ${r * 1.35} ${r * 0.82} ${r * 0.82} 0 0 1-${r * 0.75}-${r * 1.35}Z" ${stroke} />`;
}

function cloud(dx = 0, dy = 0, scale = 1): string {
  return `<path transform="translate(${dx} ${dy}) scale(${scale})" d="M18 45h27a8 8 0 0 0 1.2-15.9A12.5 12.5 0 0 0 23 27.4 7.5 7.5 0 0 0 18 45Z" ${stroke} />`;
}

function drops(count: number, snow = false): string {
  if (snow) {
    return Array.from({ length: count }, (_, index) => {
      const x = 24 + index * 8;
      return `<g transform="translate(${x} 50)" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
        <line x1="-3" y1="0" x2="3" y2="0" />
        <line x1="0" y1="-3" x2="0" y2="3" />
        <line x1="-2.2" y1="-2.2" x2="2.2" y2="2.2" />
        <line x1="-2.2" y1="2.2" x2="2.2" y2="-2.2" />
      </g>`;
    }).join('');
  }
  return Array.from({ length: count }, (_, index) => {
    const x = 25 + index * 7;
    return `<line x1="${x}" y1="49" x2="${x - 2}" y2="56" ${stroke} opacity="${0.55 + index * 0.12}" />`;
  }).join('');
}

export function weatherIconSvg(name: WeatherIconName): string {
  const open = '<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">';
  const close = '</svg>';

  switch (name) {
    case 'sun':
      return open + sun(32, 32, 10) + close;
    case 'moon':
      return open + moon(32, 32, 13) + close;
    case 'partly':
      return open + sun(23, 23, 7) + cloud(8, 6, 0.9) + close;
    case 'partly-night':
      return open + moon(23, 21, 9) + cloud(8, 6, 0.9) + close;
    case 'cloud':
      return open + cloud(2, 2, 1.08) + close;
    case 'fog':
      return open +
        cloud(2, -4, 1) +
        `<line x1="18" y1="52" x2="46" y2="52" ${stroke} opacity=".8" />` +
        `<line x1="22" y1="58" x2="42" y2="58" ${stroke} opacity=".5" />` +
        close;
    case 'drizzle':
      return open + cloud(2, -2, 1) + drops(2) + close;
    case 'rain':
      return open + cloud(2, -2, 1) + drops(3) + close;
    case 'snow':
      return open + cloud(2, -2, 1) + drops(3, true) + close;
    case 'thunder':
      return open +
        cloud(2, -3, 1) +
        `<path d="M33 44l-5 9h6l-3 8 10-12h-6l4-5Z" fill="currentColor" opacity=".9" />` +
        close;
    default:
      return open + cloud(2, 2, 1.08) + close;
  }
}

export function iconClass(name: WeatherIconName): string {
  if (name === 'sun' || name === 'partly') return 'is-sun';
  if (name === 'snow') return 'is-snow';
  if (name === 'thunder') return 'is-thunder';
  if (name === 'rain' || name === 'drizzle' || name === 'partly-night') return 'is-rain';
  return '';
}

export function windArrowSvg(degrees: number): string {
  // Wind direction is where the wind comes from; rotate the arrow so it points
  // in the direction the wind is blowing towards.
  const rotation = (degrees + 180) % 360;
  return `<svg class="wind-arrow" viewBox="0 0 24 24" fill="none" style="transform:rotate(${rotation}deg)" aria-hidden="true">
    <path d="M12 20V4m0 0-5 5m5-5 5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>`;
}
