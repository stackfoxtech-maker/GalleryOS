const BASE36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function validPan(value: string): boolean {
  return PAN.test(value);
}

/** Format, state code and the GSTN check character (weights 1,2 alternating over base 36). */
export function validGstin(value: string): boolean {
  if (!GSTIN.test(value)) return false;
  const state = Number(value.slice(0, 2));
  if (state < 1 || (state > 38 && state !== 97 && state !== 99)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = BASE36.indexOf(value[i]!) * (i % 2 ? 2 : 1);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return BASE36[(36 - (sum % 36)) % 36] === value[14];
}
