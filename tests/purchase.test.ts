import { test } from "node:test";
import assert from "node:assert/strict";
import { currencyKeys, currencyToCopper, currencyValueInCopper, emptyCurrency } from "../src/currency";
import { purchasePaymentOptions, purchasePriceInCopper, readPurchaseWallet, settlePurchaseQuote } from "../src/purchase";

test("the complete quantity uses the buy rate and rounds once to copper", () => {
  assert.equal(purchasePriceInCopper(0.35, 3, 1.5), 158);
  assert.equal(purchasePriceInCopper(0.01, 3, 0.5), 2);
  assert.equal(purchasePriceInCopper(1, 1, 1.0125), 101);
  assert.throws(() => purchasePriceInCopper(null, 1, 1), /Stückwert/);
  assert.throws(() => purchasePriceInCopper(0.001, 1, 1), /Stückwert/);
  assert.throws(() => purchasePriceInCopper(1, 1.5, 1), /Kaufmenge/);
  assert.throws(() => purchasePriceInCopper(1, 1, 0), /Kaufkurs/);
  assert.throws(() => purchasePriceInCopper(1, Number.MAX_SAFE_INTEGER, 1), /Gesamtpreis/);
});

test("one gold can be paid with platinum and change or with existing copper", () => {
  const platinum = { ...emptyCurrency(), pp: 10 };
  const copper = { ...emptyCurrency(), cp: 10000 };
  const [fromPlatinum] = purchasePaymentOptions(platinum, 100);
  assert.deepEqual(fromPlatinum.paid, { ...emptyCurrency(), pp: 1 });
  assert.deepEqual(fromPlatinum.change, { ...emptyCurrency(), gp: 9 });
  assert.deepEqual(settlePurchaseQuote({ wallet: platinum, price: 100, rate: 1 }, fromPlatinum, 1, platinum).after,
    { ...emptyCurrency(), pp: 9, gp: 9 });
  const [fromCopper] = purchasePaymentOptions(copper, 100);
  assert.deepEqual(fromCopper.paid, { ...emptyCurrency(), cp: 100 });
  assert.deepEqual(fromCopper.change, emptyCurrency());
  assert.deepEqual(purchasePaymentOptions({ ...emptyCurrency(), sp: 4, cp: 1 }, 100), []);
});

test("mixed wallets expose distinct options and preserve unspent denominations", () => {
  const wallet = { pp: 1, gp: 2, ep: 3, sp: 4, cp: 10000 };
  const options = purchasePaymentOptions(wallet, 100);
  assert.deepEqual(options.map((option) => option.id), ["exact", "large", "small"]);
  assert.deepEqual(options[0].paid, { ...emptyCurrency(), gp: 1 });
  assert.deepEqual(options[1].paid, { ...emptyCurrency(), pp: 1 });
  assert.deepEqual(options[2].paid, { ...emptyCurrency(), cp: 100 });
  for (const option of options) {
    const { after } = settlePurchaseQuote({ rate: 1, price: 100, wallet }, option, 1, wallet);
    assert.equal(currencyToCopper(after), currencyToCopper(wallet) - 100);
  }
  assert.deepEqual(readPurchaseWallet({ gp: 2 }), { ...emptyCurrency(), gp: 2 });
  assert.throws(() => readPurchaseWallet({ cp: -1 }), /Münzbestand/);
  assert.throws(() => readPurchaseWallet({ cp: 1.5 }), /Münzbestand/);
  assert.throws(() => readPurchaseWallet({ pp: Number.MAX_SAFE_INTEGER }), /Münzbestand/);
});

test("the default offers the smallest possible amount of change", () => {
  for (let gp = 0; gp <= 2; gp++) {
    for (let ep = 0; ep <= 2; ep++) {
      for (let sp = 0; sp <= 2; sp++) {
        const wallet = { pp: 1, gp, ep, sp, cp: 3 };
        let payable = [0];
        for (const key of currencyKeys) {
          const totals: number[] = [];
          for (let count = 0; count <= wallet[key]; count++) {
            totals.push(...payable.map((subtotal) => subtotal + count * currencyValueInCopper[key]));
          }
          payable = totals;
        }
        payable.sort((left, right) => left - right);
        let index = 0;
        for (let price = 1; price <= currencyToCopper(wallet); price++) {
          while (payable[index] < price) index++;
          const options = purchasePaymentOptions(wallet, price);
          assert.equal(currencyToCopper(options[0].paid), payable[index]);
          for (const option of options) {
            const { after } = settlePurchaseQuote({ price, rate: 1, wallet }, option, 1, wallet);
            assert.equal(currencyToCopper(after), currencyToCopper(wallet) - price);
          }
        }
      }
    }
  }
});

test("a stale balance or buy rate invalidates the displayed payment", () => {
  const wallet = { ...emptyCurrency(), pp: 1, gp: 1 };
  const quote = { wallet, price: 100, rate: 1 };
  const [option] = purchasePaymentOptions(wallet, quote.price);
  assert.throws(() => settlePurchaseQuote(quote, option, 1.5, wallet), /geändert/);
  assert.throws(() => settlePurchaseQuote(quote, option, 1, { ...wallet, gp: 2 }), /geändert/);
});
