export interface Place {
  id: string;
  name: string;
  en: string;
  lat: number;
  lon: number;
}

/**
 * A compact set of well-known Taiwanese cities used for the observation
 * markers and the "nearest place" label. Coordinates are city centres.
 */
export const PLACES: Place[] = [
  { id: 'taipei', name: '台北', en: 'Taipei', lat: 25.033, lon: 121.5654 },
  { id: 'new-taipei', name: '新北', en: 'New Taipei', lat: 25.0114, lon: 121.4618 },
  { id: 'taoyuan', name: '桃園', en: 'Taoyuan', lat: 24.9937, lon: 121.301 },
  { id: 'hsinchu', name: '新竹', en: 'Hsinchu', lat: 24.8138, lon: 120.9675 },
  { id: 'taichung', name: '台中', en: 'Taichung', lat: 24.1477, lon: 120.6736 },
  { id: 'changhua', name: '彰化', en: 'Changhua', lat: 24.0759, lon: 120.544 },
  { id: 'chiayi', name: '嘉義', en: 'Chiayi', lat: 23.4801, lon: 120.4491 },
  { id: 'tainan', name: '台南', en: 'Tainan', lat: 22.9999, lon: 120.227 },
  { id: 'kaohsiung', name: '高雄', en: 'Kaohsiung', lat: 22.6273, lon: 120.3014 },
  { id: 'pingtung', name: '屏東', en: 'Pingtung', lat: 22.6761, lon: 120.4942 },
  { id: 'yilan', name: '宜蘭', en: 'Yilan', lat: 24.7021, lon: 121.7378 },
  { id: 'hualien', name: '花蓮', en: 'Hualien', lat: 23.9911, lon: 121.6112 },
  { id: 'taitung', name: '台東', en: 'Taitung', lat: 22.7583, lon: 121.1444 },
  { id: 'penghu', name: '澎湖', en: 'Penghu', lat: 23.5711, lon: 119.5793 },
  { id: 'kinmen', name: '金門', en: 'Kinmen', lat: 24.4493, lon: 118.3767 },
  { id: 'matsu', name: '馬祖', en: 'Matsu', lat: 26.1605, lon: 119.9499 },
];

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const lat1 = (aLat * Math.PI) / 180;
  const lat2 = (bLat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function nearestPlace(lat: number, lon: number): { place: Place; distanceKm: number } {
  let best = PLACES[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const place of PLACES) {
    const d = distanceKm(lat, lon, place.lat, place.lon);
    if (d < bestDistance) {
      bestDistance = d;
      best = place;
    }
  }
  return { place: best, distanceKm: bestDistance };
}
