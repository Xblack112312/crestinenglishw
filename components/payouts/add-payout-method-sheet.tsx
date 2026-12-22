"use client";

import * as React from "react";
import { ArrowLeft, Banknote, Check, CreditCard, Loader2, Smartphone } from "lucide-react";

import { ResponsivePayoutOverlay } from "@/components/payouts/responsive-payout-overlay";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  detectPayoutCardBrand,
  formatCardDigits,
  isFuturePayoutCardExpiry,
  normalizeCardDigits,
  passesLuhnCheck,
} from "@/lib/payouts/card-validation";
import type { PayoutDestinationDto, PayoutWalletProvider } from "@/lib/payouts/types";
import { payoutWalletProviderLabel } from "@/lib/payouts/types";

type AddStep = "select" | "wallet" | "bank_card" | "success";

const WALLET_OPTIONS: Array<{ id: PayoutWalletProvider; name: string; prefix: string }> = [
  { id: "vodafone", name: "Vodafone Cash", prefix: "010" },
  { id: "etisalat", name: "Etisalat Cash", prefix: "011" },
  { id: "orange", name: "Orange Cash", prefix: "012" },
];

function cardBrandLabel(cardNumber: string): string {
  const brand = detectPayoutCardBrand(cardNumber);
  if (brand === "visa") {
    return "Visa";
  }
  if (brand === "mastercard") {
    return "Mastercard";
  }
  if (brand === "meeza") {
    return "Meeza";
  }
  return "Supported card";
}

export function AddPayoutMethodSheet({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (destination: PayoutDestinationDto) => void;
}): React.JSX.Element {
  const [step, setStep] = React.useState<AddStep>("select");
  const [walletProvider, setWalletProvider] = React.useState<PayoutWalletProvider>("vodafone");
  const [walletPhone, setWalletPhone] = React.useState("");
  const [cardNumber, setCardNumber] = React.useState("");
  const [expiry, setExpiry] = React.useState("");
  const [accountHolderName, setAccountHolderName] = React.useState("");
  const [bankCode, setBankCode] = React.useState("");
  const [bankName, setBankName] = React.useState("");
  const [label, setLabel] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [savedDestination, setSavedDestination] = React.useState<PayoutDestinationDto | null>(null);

  function selectStep(nextStep: "wallet" | "bank_card"): void {
    setStep(nextStep);
    setError(null);
  }

  function validateWallet(): string | null {
    const normalized = walletPhone.replace(/[\s()-]/g, "");
    if (!/^(?:\+?20|0)?1(?:0|1|2|5)\d{8}$/.test(normalized)) {
      return "Enter a valid Egyptian mobile-wallet number.";
    }
    return null;
  }

  function validateCard(): string | null {
    const digits = normalizeCardDigits(cardNumber);
    if (digits.length < 12 || !passesLuhnCheck(digits)) {
      return "Enter a valid Visa, Mastercard, or Meeza card number.";
    }
    if (!isFuturePayoutCardExpiry(expiry)) {
      return "Enter a future expiry date in MM/YY format.";
    }
    if (!accountHolderName.trim() || !bankCode.trim() || !bankName.trim()) {
      return "Enter the cardholder name, bank code, and bank name.";
    }
    return null;
  }

  async function saveMethod(): Promise<void> {
    const validationError = step === "wallet" ? validateWallet() : validateCard();
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSaving(true);
    setError(null);
    const body = step === "wallet"
      ? {
          type: "wallet",
          provider: walletProvider,
          phone: walletPhone,
          label: label.trim() || undefined,
        }
      : {
          type: "bank_card",
          cardNumber,
          expiry,
          accountHolderName: accountHolderName.trim(),
          bankCode: bankCode.trim(),
          bankName: bankName.trim(),
          label: label.trim() || undefined,
        };

    try {
      const response = await fetch("/api/payouts/methods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as {
        method?: PayoutDestinationDto;
        error?: string;
      };

      if (!response.ok || !payload.method) {
        throw new Error(payload.error ?? "Unable to save payout method.");
      }

      setSavedDestination(payload.method);
      onSaved(payload.method);
      setStep("success");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save payout method.");
    } finally {
      setIsSaving(false);
    }
  }

  const saveFooter = (
    <div className="flex gap-2">
      <Button variant="outline" size="lg" className="flex-1" onClick={() => setStep("select")}>
        <ArrowLeft aria-hidden="true" />
        Back
      </Button>
      <Button size="lg" className="flex-1" disabled={isSaving} onClick={saveMethod}>
        {isSaving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        Save method
      </Button>
    </div>
  );

  const footer = step === "success"
    ? <Button className="w-full" size="lg" onClick={() => onOpenChange(false)}>Done</Button>
    : step === "wallet" || step === "bank_card"
      ? saveFooter
      : null;

  return (
    <ResponsivePayoutOverlay
      open={open}
      onOpenChange={onOpenChange}
      title={step === "success" ? "Payout method saved" : "Add payout method"}
      description={step === "success" ? undefined : "Save a mobile wallet or bank card for future withdrawals."}
      footer={footer}
    >
      {step === "select" ? (
        <div className="space-y-3">
          <button type="button" className="flex w-full items-start gap-4 rounded-md border border-stone-200 p-4 text-left hover:border-emerald-700" onClick={() => selectStep("wallet")}>
            <Smartphone className="mt-0.5 h-5 w-5 text-stone-500" aria-hidden="true" />
            <span>
              <span className="block text-sm font-medium text-stone-900">Mobile wallet</span>
              <span className="mt-1 block text-xs leading-5 text-stone-500">Vodafone Cash, Etisalat Cash, or Orange Cash.</span>
            </span>
          </button>
          <button type="button" className="flex w-full items-start gap-4 rounded-md border border-stone-200 p-4 text-left hover:border-emerald-700" onClick={() => selectStep("bank_card")}>
            <CreditCard className="mt-0.5 h-5 w-5 text-stone-500" aria-hidden="true" />
            <span>
              <span className="block text-sm font-medium text-stone-900">Bank card</span>
              <span className="mt-1 block text-xs leading-5 text-stone-500">Save a supported Visa, Mastercard, or Meeza card.</span>
            </span>
          </button>
          <p className="flex items-start gap-2 pt-4 text-xs leading-5 text-stone-500">
            <Banknote className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            Card numbers are encrypted for provider submission and are never returned to the browser after saving.
          </p>
        </div>
      ) : null}

      {step === "wallet" ? (
        <div className="space-y-5">
          <div>
            <p className="text-sm font-medium text-stone-900">Mobile wallet details</p>
            <p className="mt-1 text-xs leading-5 text-stone-500">Use the Egyptian number registered to the selected wallet.</p>
          </div>
          <div className="space-y-2">
            <Label>Wallet provider</Label>
            <div className="grid gap-2">
              {WALLET_OPTIONS.map((option) => (
                <button key={option.id} type="button" className={`flex items-center justify-between rounded-md border p-3 text-left ${walletProvider === option.id ? "border-emerald-700 bg-emerald-50" : "border-stone-200"}`} onClick={() => setWalletProvider(option.id)}>
                  <span>
                    <span className="block text-sm font-medium text-stone-900">{option.name}</span>
                    <span className="text-xs text-stone-500">Egyptian mobile wallet · {option.prefix}…</span>
                  </span>
                  {walletProvider === option.id ? <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="payout-wallet-phone">Wallet phone number</Label>
            <Input id="payout-wallet-phone" value={walletPhone} onChange={(event) => setWalletPhone(event.target.value.replace(/[^0-9+\s()-]/g, ""))} placeholder="01XXXXXXXXX" inputMode="tel" autoComplete="tel" />
          </div>
          <OptionalLabelInput value={label} onChange={setLabel} />
        </div>
      ) : null}

      {step === "bank_card" ? (
        <div className="space-y-5">
          <div>
            <p className="text-sm font-medium text-stone-900">Bank card details</p>
            <p className="mt-1 text-xs leading-5 text-stone-500">The full card number is only used to create the encrypted provider destination.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="payout-card-number">Card number</Label>
            <Input id="payout-card-number" value={formatCardDigits(cardNumber)} onChange={(event) => setCardNumber(normalizeCardDigits(event.target.value))} placeholder="0000 0000 0000 0000" inputMode="numeric" autoComplete="cc-number" />
            {cardNumber.length >= 4 ? <p className="text-xs text-stone-500">Detected: {cardBrandLabel(cardNumber)}</p> : null}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="payout-card-expiry">Expiry</Label>
              <Input id="payout-card-expiry" value={expiry} onChange={(event) => setExpiry(formatExpiry(event.target.value))} placeholder="MM/YY" inputMode="numeric" autoComplete="cc-exp" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="payout-bank-code">Bank code</Label>
              <Input id="payout-bank-code" value={bankCode} onChange={(event) => setBankCode(event.target.value.replace(/[^a-zA-Z0-9_-]/g, ""))} placeholder="Bank code" />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="payout-bank-name">Bank name</Label>
            <Input id="payout-bank-name" value={bankName} onChange={(event) => setBankName(event.target.value)} placeholder="Bank name" autoComplete="organization" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="payout-cardholder-name">Cardholder name</Label>
            <Input id="payout-cardholder-name" value={accountHolderName} onChange={(event) => setAccountHolderName(event.target.value)} placeholder="Full name on card" autoComplete="cc-name" />
          </div>
          <OptionalLabelInput value={label} onChange={setLabel} />
        </div>
      ) : null}

      {step === "success" && savedDestination ? (
        <div className="flex flex-col items-center gap-4 py-12 text-center">
          <Check className="h-12 w-12 rounded-full bg-emerald-100 p-2 text-emerald-700" aria-hidden="true" />
          <div>
            <p className="text-base font-medium text-stone-900">Payout method saved successfully.</p>
            <p className="mt-2 text-sm text-stone-500">It is ready to use in the withdrawal flow.</p>
          </div>
          <div className="w-full rounded-md border border-stone-200 p-4 text-left">
            <p className="text-sm font-medium text-stone-900">
              {savedDestination.type === "wallet" && savedDestination.walletProvider
                ? payoutWalletProviderLabel(savedDestination.walletProvider)
                : savedDestination.bankName ?? "Bank card"}
            </p>
            <p className="mt-1 font-mono text-xs text-stone-500">{savedDestination.maskedValue}</p>
          </div>
        </div>
      ) : null}

      {error ? <p role="alert" className="mt-5 rounded-md border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-800">{error}</p> : null}
    </ResponsivePayoutOverlay>
  );
}

function OptionalLabelInput({ value, onChange }: { value: string; onChange: (value: string) => void }): React.JSX.Element {
  return (
    <div className="space-y-2">
      <Label htmlFor="payout-method-label">Label <span className="font-normal text-stone-500">(optional)</span></Label>
      <Input id="payout-method-label" value={value} onChange={(event) => onChange(event.target.value)} placeholder="e.g. Main payout card" maxLength={60} />
    </div>
  );
}

function formatExpiry(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  if (digits.length <= 2) {
    return digits;
  }
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}
