export const currencyKeys = ["pp", "gp", "ep", "sp", "cp"] as const;
export type CurrencyKey = (typeof currencyKeys)[number];
export type CurrencyPouch = Record<CurrencyKey, number>;

export const currencyValueInCopper: CurrencyPouch = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };

export function emptyCurrency(): CurrencyPouch {
  return { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };
}

export function currencyToCopper(currency: CurrencyPouch): number {
  return currencyKeys.reduce((sum, key) => sum + currency[key] * currencyValueInCopper[key], 0);
}

export function copperToCurrency(totalCopper: number): CurrencyPouch {
  let remaining = Math.max(0, Math.round(totalCopper));
  const result = emptyCurrency();
  for (const key of currencyKeys) {
    const value = currencyValueInCopper[key];
    result[key] = Math.floor(remaining / value);
    remaining -= result[key] * value;
  }
  return result;
}

export function currencyText(currency: CurrencyPouch): string {
  const parts = currencyKeys.filter((key) => currency[key] > 0).map((key) => `${currency[key]} ${key.toUpperCase()}`);
  return parts.length ? parts.join(" · ") : "0 Münzen";
}

export function sameCurrency(left: CurrencyPouch, right: CurrencyPouch): boolean {
  return currencyKeys.every((key) => left[key] === right[key]);
}
