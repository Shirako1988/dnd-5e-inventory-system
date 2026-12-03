import { useEffect, useRef, useState } from "react";
import { Coins } from "lucide-react";
import { currencyText, currencyToCopper, type CurrencyPouch } from "./currency";
import type { PaymentOption } from "./purchase";

type Props = {
  itemName: string;
  quantity: number;
  bagName: string;
  price: number;
  rateName: string;
  rate: number;
  wallet: CurrencyPouch;
  options: PaymentOption[];
  busy: boolean;
  error: string | null;
  panelClass: string;
  primaryButton: string;
  secondaryButton: string;
  onCancel: () => void;
  onConfirm: (option: PaymentOption) => void;
};

const optionLabels: Record<PaymentOption["id"], string> = {
  exact: "Passend",
  large: "Große Münzen zuerst",
  small: "Kleingeld zuerst",
};
const goldNumber = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const rateNumber = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 4 });

export default function PurchaseDialog({
  itemName, quantity, bagName, price, rateName, rate, wallet, options, busy, error,
  panelClass, primaryButton, secondaryButton, onCancel, onConfirm,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState<PaymentOption["id"]>("exact");
  const selected = options.find((option) => option.id === active);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="purchase-heading"
      className={`m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-3xl border p-5 shadow-2xl backdrop:bg-black/80 ${panelClass}`}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h3 id="purchase-heading" className="flex items-center gap-2 text-xl font-black"><Coins className="h-5 w-5" /> Kauf prüfen</h3>
      <p className="mt-1 break-words text-sm">{quantity}× {itemName} · {bagName}</p>
      <dl className="my-4 space-y-1 rounded-xl border border-current/20 p-3 text-sm">
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt>Gesamtpreis</dt>
          <dd className="font-black">{goldNumber.format(price / 100)} GP</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt>Kaufkurs</dt>
          <dd>{rateName} · ×{rateNumber.format(rate)}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt>Münzbestand</dt>
          <dd>{currencyText(wallet)}</dd>
        </div>
      </dl>
      {options.length ? (
        <fieldset className="space-y-2" disabled={busy}>
          <legend className="mb-1 text-sm font-bold">Zahlungsart</legend>
          {options.map((option) => (
            <label key={option.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${active === option.id ? "border-current bg-current/5" : "border-current/20"}`}>
              <input className="mt-1 accent-amber-700" type="radio" name="payment-option" value={option.id} checked={active === option.id} onChange={() => setActive(option.id)} />
              <span className="min-w-0">
                <span className="block font-bold">{option.id === "exact" && currencyToCopper(option.change) > 0 ? "Wenigstes Rückgeld" : optionLabels[option.id]}</span>
                <span className="block">Abzug {currencyText(option.paid)}</span>
                <span className="block">Rückgeld {currencyText(option.change)}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <p role="status" className="rounded-xl border border-current/20 p-3 text-sm">
          Zu wenig Münzen. Es fehlen {goldNumber.format((price - currencyToCopper(wallet)) / 100)} GP.
        </p>
      )}
      {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/60 bg-red-950 p-3 text-sm text-red-100">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={secondaryButton} disabled={busy} onClick={onCancel}>Abbrechen</button>
        <button type="button" className={primaryButton} disabled={busy || !selected} onClick={() => selected && onConfirm(selected)}>
          {busy ? "Kauf wird gespeichert…" : "Kauf bestätigen"}
        </button>
      </div>
    </dialog>
  );
}
