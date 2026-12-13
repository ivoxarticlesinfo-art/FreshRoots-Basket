export interface DeliveryZone {
  id: string
  region: string
  name: string
  baseFee: number
  radiusKm: number
  landmarks: string[]
}

export interface FeeBreakdown {
  zoneFee: number
  distanceFee: number
  heavyFee: number
  peakFee: number
  rainFee: number
  discount: number
  total: number
}

export const deliveryZones: DeliveryZone[] = [
  { id: 'east-legon', region: 'Accra', name: 'East Legon', baseFee: 12, radiusKm: 5, landmarks: ['American House', 'A&C Mall', 'Legon Hills'] },
  { id: 'madina', region: 'Accra', name: 'Madina', baseFee: 10, radiusKm: 4, landmarks: ['Madina Market', 'Zongo Junction', 'Social Welfare'] },
  { id: 'osu', region: 'Accra', name: 'Osu', baseFee: 14, radiusKm: 5, landmarks: ['Osu Oxford Street', 'Danquah Circle', 'Koala'] },
  { id: 'spintex', region: 'Accra', name: 'Spintex', baseFee: 16, radiusKm: 6, landmarks: ['Coca-Cola Roundabout', 'Manet Junction', 'Tetteh Quarshie'] },
  { id: 'tema', region: 'Greater Accra', name: 'Tema', baseFee: 24, radiusKm: 8, landmarks: ['Tema Community 1', 'Tema Station', 'Community 25'] },
  { id: 'dansoman', region: 'Accra', name: 'Dansoman', baseFee: 13, radiusKm: 5, landmarks: ['Dansoman Roundabout', 'SSNIT Flats', 'Exhibition'] },
  { id: 'kasoa', region: 'Central Region', name: 'Kasoa', baseFee: 20, radiusKm: 7, landmarks: ['Kasoa Market', 'Old Tollbooth', 'Millennium City'] },
]

export function calculateDeliveryFee(
  zoneName: string,
  distanceKm: number,
  options: { heavy?: boolean; peak?: boolean; rain?: boolean; promo?: boolean } = {},
): FeeBreakdown {
  const zone = deliveryZones.find((item) => item.name === zoneName) || deliveryZones[0]
  const excessDistance = Math.max(0, distanceKm - zone.radiusKm)
  const distanceFee = excessDistance > 0 ? Math.ceil(excessDistance) * 2 : 0
  const heavyFee = options.heavy ? 8 : 0
  const peakFee = options.peak ? 5 : 0
  const rainFee = options.rain ? 7 : 0
  const discount = options.promo ? 10 : 0
  const total = Math.max(0, zone.baseFee + distanceFee + heavyFee + peakFee + rainFee - discount)
  return { zoneFee: zone.baseFee, distanceFee, heavyFee, peakFee, rainFee, discount, total }
}
