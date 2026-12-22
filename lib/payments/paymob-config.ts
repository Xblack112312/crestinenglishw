export type PaymobPaymentContext = {
  kind: "initial" | "renewal";
  billingType: "recurring" | "manual";
  paymentMethod: "card" | "wallet";
};

export function getExpectedPaymobIntegrationId(
  payment: PaymobPaymentContext,
): number {
  let environmentVariable: string;

  if (payment.billingType === "manual" && payment.paymentMethod === "card") {
    environmentVariable = "PAYMOB_CARD_3DS_INTEGRATION_ID";
  } else if (
    payment.kind === "initial" &&
    payment.billingType === "recurring" &&
    payment.paymentMethod === "card"
  ) {
    environmentVariable = "PAYMOB_CARD_3DS_INTEGRATION_ID";
  } else if (
    payment.kind === "renewal" &&
    payment.billingType === "recurring" &&
    payment.paymentMethod === "card"
  ) {
    environmentVariable = "PAYMOB_CARD_MOTO_INTEGRATION_ID";
  } else if (
    payment.paymentMethod === "wallet" &&
    payment.billingType === "manual"
  ) {
    environmentVariable = "PAYMOB_WALLET_INTEGRATION_ID";
  } else {
    throw new Error("Unsupported Paymob payment configuration.");
  }

  const rawIntegrationId = process.env[environmentVariable]?.trim();
  const integrationId = Number(rawIntegrationId);

  if (
    !rawIntegrationId ||
    !Number.isSafeInteger(integrationId) ||
    integrationId <= 0
  ) {
    throw new Error(`Invalid or missing ${environmentVariable}.`);
  }

  return integrationId;
}
