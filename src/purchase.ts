import {
  copperToCurrency, currencyKeys, currencyToCopper, currencyValueInCopper, emptyCurrency, sameCurrency,
  type CurrencyPouch,
} from "./currency";

export type PaymentOption = {
  id: "exact" | "large" | "small";
  paid: CurrencyPouch;
  change: CurrencyPouch;
};

export type PurchaseQuote = { rate: number; price: number; wallet: CurrencyPouch };

export function purchasePriceInCopper(unitValueGp: number | null, quantity: number, multiplier: number): number {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new Error("Gib eine ganze Kaufmenge größer als 0 ein.");
  const unitCopper = Math.round((unitValueGp ?? 0) * 100);
  if (!Number.isSafeInteger(unitCopper) || unitCopper <= 0 || unitCopper / 100 !== unitValueGp) {
    throw new Error("Gib einen Stückwert in GP mit höchstens zwei Nachkommastellen ein (mindestens 0,01 GP).");
  }
  const rate = Math.round(multiplier * 10000);
  if (!Number.isSafeInteger(rate) || rate <= 0) throw new Error("Der Kaufkurs ist ungültig.");
  const total = (BigInt(unitCopper) * BigInt(quantity) * BigInt(rate) + 5000n) / 10000n;
  if (total === 0n) throw new Error("Der Gesamtpreis liegt unter einer Kupfermünze.");
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Der Gesamtpreis ist zu hoch.");
  return Number(total);
}

export function readPurchaseWallet(value: unknown): CurrencyPouch {
  if (value !== undefined && (!value || typeof value !== "object" || Array.isArray(value))) {
    throw new Error("Der Münzbestand ist ungültig.");
  }
  const stored = value as Partial<CurrencyPouch> | undefined;
  const wallet = emptyCurrency();
  for (const key of currencyKeys) {
    const count = stored?.[key];
    if (count === undefined) continue;
    if (!Number.isSafeInteger(count) || count < 0) throw new Error("Der Münzbestand ist ungültig.");
    wallet[key] = count;
  }
  if (!Number.isSafeInteger(currencyToCopper(wallet))) throw new Error("Der Münzbestand ist zu groß.");
  return wallet;
}

function closestPayment(wallet: CurrencyPouch, price: number): CurrencyPouch {
  const paid = emptyCurrency();
  let remainder = price;
  let best = wallet;
  let bestValue = Infinity;
  // Keep the larger coins already chosen and test rounding up at each denomination.
  // The denominations form a divisibility chain, so larger coins can replace their
  // value in smaller coins without changing the amount paid.
  for (const key of currencyKeys) {
    const value = currencyValueInCopper[key];
    paid[key] = Math.min(wallet[key], Math.floor(remainder / value));
    remainder -= paid[key] * value;
    if (remainder === 0) return paid;
    if (paid[key] < wallet[key]) {
      const paidValue = price - remainder + value;
      if (paidValue < bestValue) {
        best = { ...paid, [key]: paid[key] + 1 };
        bestValue = paidValue;
      }
    }
  }
  return best;
}

function preferredPayment(wallet: CurrencyPouch, price: number, smallFirst: boolean): CurrencyPouch {
  const order = smallFirst ? [...currencyKeys].reverse() : currencyKeys;
  const paid = emptyCurrency();
  let remainder = price;
  for (const key of order) {
    const value = currencyValueInCopper[key];
    const count = smallFirst ? Math.floor(remainder / value) : Math.ceil(remainder / value);
    paid[key] = Math.min(wallet[key], count);
    remainder -= paid[key] * value;
    if (remainder <= 0) return paid;
  }
  // With the smaller coins already taken, every remaining denomination exceeds the remainder.
  const next = order.find((key) => wallet[key] > paid[key]);
  if (next) paid[next] += 1;
  return paid;
}

export function purchasePaymentOptions(wallet: CurrencyPouch, price: number): PaymentOption[] {
  if (!Number.isSafeInteger(price) || price <= 0 || currencyToCopper(wallet) < price) return [];
  const candidates: [PaymentOption["id"], CurrencyPouch][] = [
    ["exact", closestPayment(wallet, price)],
    ["large", preferredPayment(wallet, price, false)],
    ["small", preferredPayment(wallet, price, true)],
  ];
  const options: PaymentOption[] = [];
  for (const [id, paid] of candidates) {
    if (options.some((option) => sameCurrency(option.paid, paid))) continue;
    options.push({ id, paid, change: copperToCurrency(currencyToCopper(paid) - price) });
  }
  return options;
}

export function settlePurchaseQuote(quote: PurchaseQuote, option: PaymentOption, liveRate: number, storedCurrency: unknown) {
  const before = readPurchaseWallet(storedCurrency);
  if (liveRate !== quote.rate || !sameCurrency(before, quote.wallet)) {
    throw new Error("Kaufkurs oder Münzbestand haben sich geändert. Bitte schließe die Vorschau und prüfe den Kauf erneut.");
  }
  return { before, after: settlePayment(before, quote.price, option) };
}

function settlePayment(wallet: CurrencyPouch, price: number, option: PaymentOption): CurrencyPouch {
  const next = emptyCurrency();
  for (const key of currencyKeys) {
    if (!Number.isSafeInteger(option.paid[key]) || option.paid[key] < 0 || option.paid[key] > wallet[key]
      || !Number.isSafeInteger(option.change[key]) || option.change[key] < 0) {
      throw new Error("Diese Zahlung ist mit dem aktuellen Münzbestand nicht möglich.");
    }
    next[key] = wallet[key] - option.paid[key] + option.change[key];
  }
  if (currencyToCopper(option.paid) - currencyToCopper(option.change) !== price) {
    throw new Error("Die Zahlung entspricht nicht dem Kaufpreis.");
  }
  return next;
}
