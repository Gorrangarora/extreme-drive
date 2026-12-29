/** Where the player's car has been hit, in car space (-1..1; x sideways, z forward). */
export const damageHits: Array<{ x: number; z: number }> = [];

export function addDamageHit(x: number, z: number) {
  const k = 1 / Math.max(Math.abs(x), Math.abs(z), 1e-6);
  damageHits.push({ x: x * k, z: z * k });
  if (damageHits.length > 8) damageHits.shift();
}
