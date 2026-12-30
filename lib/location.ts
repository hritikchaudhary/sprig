export type CityMatch = { name: string; lat: number; lon: number };
export type CityChoice = CityMatch | { name: string; lat: null; lon: null };

// Location changes are atomic. A label alone explicitly clears both coordinates,
// so a new name can never keep the previous city's weather.
export function validLocation({
  homeCity,
  homeLat,
  homeLon,
}: {
  homeCity?: string | null;
  homeLat?: number | null;
  homeLon?: number | null;
}) {
  if (homeCity === undefined) return homeLat === undefined && homeLon === undefined;
  if (homeLat === null && homeLon === null) return true;
  return homeCity !== null && homeLat != null && homeLon != null;
}
