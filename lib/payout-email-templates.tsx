import * as React from "react";
import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import { render } from "@react-email/render";
import type { PayoutRequestDto } from "@/lib/payouts/types";
import { formatMinor } from "@/lib/payouts/money";
import {
  PAYOUT_DEDUCTION_RATE_BPS,
  PAYOUT_EARNINGS_TAX_RATE_BPS,
} from "@/lib/payouts/constants";

export type PayoutEmailEvent = "created" | "processing" | "requires_review" | "successful" | "failed" | "reversed";

export interface PayoutEmailContent {
  html: string;
  text: string;
}

const colors = {
  ink: "#1c1917",
  muted: "#78716c",
  line: "#e7e5e4",
  background: "#f5f5f4",
  panel: "#ffffff",
  accent: "#065f46",
  warning: "#92400e",
  danger: "#9f1239",
};

function destinationLabel(request: PayoutRequestDto): string {
  if (request.destination.type === "wallet") {
    return request.destination.walletProvider
      ? `${request.destination.walletProvider} mobile wallet`
      : "Mobile wallet";
  }

  return request.destination.bankName
    ? `${request.destination.bankName} bank card`
    : "Bank card";
}

function destinationChannel(request: PayoutRequestDto): string {
  if (request.destination.type === "wallet") {
    return request.destination.walletProvider ?? "Mobile wallet";
  }

  if (request.destination.cardBrand && request.destination.cardBrand !== "unknown") {
    return `${request.destination.cardBrand} bank card`;
  }

  return "Bank card";
}

function statusColor(event: PayoutEmailEvent): string {
  if (event === "successful") {
    return colors.accent;
  }

  if (event === "failed" || event === "reversed") {
    return colors.danger;
  }

  return colors.warning;
}

function eventTitle(event: PayoutEmailEvent): string {
  if (event === "created") {
    return "Withdrawal request received";
  }

  if (event === "processing") {
    return "Withdrawal processing update";
  }

  if (event === "requires_review") {
    return "Withdrawal requires review";
  }

  if (event === "successful") {
    return "Withdrawal completed";
  }

  if (event === "reversed") {
    return "Withdrawal reversed";
  }

  return "Withdrawal failed";
}

function eventMessage(event: PayoutEmailEvent): string {
  if (event === "created") {
    return "Your withdrawal request has been received and is pending processing. Please allow an estimated 3–5 business days for the transfer to be completed.";
  }

  if (event === "processing") {
    return "Your withdrawal request is being processed by Paymob. The request remains subject to the provider's final status.";
  }

  if (event === "requires_review") {
    return "Paymob did not confirm the final submission outcome. This request is under reconciliation and will not be submitted again automatically.";
  }

  if (event === "successful") {
    return "Paymob confirmed this withdrawal as successful. Please retain this reference for your records.";
  }

  if (event === "reversed") {
    return "Paymob reported that this withdrawal was reversed. Please contact support if you need assistance.";
  }

  return "Paymob reported that this withdrawal could not be completed. Please contact support if you need assistance.";
}

function formatDateTime(value: string | null): string {
  if (!value) {
    return "Not available";
  }

  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function DetailRow({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <Section style={{ borderBottom: `1px solid ${colors.line}`, padding: "10px 0" }}>
      <Text style={{ color: colors.muted, fontSize: "12px", margin: "0 0 3px" }}>{label}</Text>
      <Text style={{ color: colors.ink, fontSize: "14px", margin: 0 }}>{value}</Text>
    </Section>
  );
}

function PayoutEmail({
  request,
  event,
  detailed,
  recipientName,
}: {
  request: PayoutRequestDto;
  event: PayoutEmailEvent;
  detailed: boolean;
  recipientName: string;
}): React.JSX.Element {
  const appUrl = process.env.NEXTAUTH_URL ?? process.env.APP_URL ?? "";
  const requestUrl = appUrl
    ? `${appUrl.replace(/\/$/, "")}/dashboard/enrollments/payouts?request=${encodeURIComponent(request.id)}`
    : null;
  const title = eventTitle(event);
  const statusLabel = request.status.replace(/_/g, " ");

  return (
    <Html lang="en">
      <Head />
      <Preview>{title} — {request.reference}</Preview>
      <Body style={{ backgroundColor: colors.background, color: colors.ink, fontFamily: "Arial, sans-serif", margin: 0, padding: "32px 12px" }}>
        <Container style={{ backgroundColor: colors.panel, margin: "0 auto", maxWidth: "600px", padding: "36px 32px" }}>
          <Text style={{ color: colors.muted, fontSize: "11px", fontWeight: 700, letterSpacing: "2px", margin: "0 0 28px", textTransform: "uppercase" }}>CrestInEnglish</Text>
          <Text style={{ color: statusColor(event), fontSize: "12px", fontWeight: 700, letterSpacing: "1.5px", margin: "0 0 10px", textTransform: "uppercase" }}>{statusLabel}</Text>
          <Heading style={{ color: colors.ink, fontSize: "28px", fontWeight: 600, lineHeight: 1.2, margin: "0 0 16px" }}>{title}</Heading>
          <Text style={{ color: colors.muted, fontSize: "15px", lineHeight: 1.7, margin: "0 0 18px" }}>Hello {recipientName || "there"},</Text>
          <Text style={{ color: colors.muted, fontSize: "15px", lineHeight: 1.7, margin: "0 0 24px" }}>{eventMessage(event)}</Text>

          <Section style={{ backgroundColor: colors.background, padding: "18px 20px" }}>
            <DetailRow label="Reference" value={request.reference} />
            <DetailRow label="Currency" value={request.currency} />
            <DetailRow label="Gross withdrawal" value={formatMinor(request.grossAmountMinor)} />
            <DetailRow label={`Processing and platform deduction (${PAYOUT_DEDUCTION_RATE_BPS / 100}%)`} value={formatMinor(request.deductionAmountMinor)} />
            <DetailRow label="Net payout" value={formatMinor(request.netPayoutAmountMinor)} />
            <DetailRow label="Destination" value={`${destinationLabel(request)} · ${request.destination.maskedValue}`} />
            <DetailRow label="Current status" value={statusLabel} />
            <DetailRow label="Expected processing" value={request.expectedProcessingWindow} />
          </Section>

          <Text style={{ color: colors.muted, fontSize: "13px", lineHeight: 1.7, margin: "22px 0 0" }}>The available payout balance already reflects the {PAYOUT_EARNINGS_TAX_RATE_BPS / 100}% tax calculated from paid enrollment revenue. No additional withdrawal deduction applies, so the net payout matches the requested withdrawal amount.</Text>

          {detailed ? (
            <Section style={{ borderTop: `1px solid ${colors.line}`, marginTop: "24px", paddingTop: "20px" }}>
              <Text style={{ color: colors.ink, fontSize: "14px", fontWeight: 700, margin: "0 0 10px" }}>Operational details</Text>
              <DetailRow label="Requester" value={`${request.requesterName} · ${request.requesterEmail}`} />
              <DetailRow label="User ID" value={request.requesterUserId} />
              <DetailRow label="Created" value={formatDateTime(request.createdAt)} />
              <DetailRow label="Destination type" value={request.destination.type === "wallet" ? "Mobile wallet" : "Bank card"} />
              <DetailRow label="Destination channel" value={destinationChannel(request)} />
              <DetailRow label="Safe destination ID" value={request.destination.id} />
              <DetailRow label="Provider transaction" value={request.providerTransactionId ?? "Not assigned"} />
              <DetailRow label="Provider reference" value={request.providerReference ?? "Not assigned"} />
              <DetailRow label="Provider status" value={request.providerStatusDescription ?? request.statusDescription} />
              <DetailRow label="Actual provider fee" value={request.actualProviderFeeMinor === null ? "Not returned" : formatMinor(request.actualProviderFeeMinor)} />
              <DetailRow label="Submitted" value={formatDateTime(request.submittedAt)} />
              <DetailRow label="Completed" value={formatDateTime(request.completedAt)} />
            </Section>
          ) : null}

          {requestUrl ? (
            <Link href={requestUrl} style={{ backgroundColor: colors.ink, color: "#ffffff", display: "inline-block", fontSize: "13px", fontWeight: 700, marginTop: "28px", padding: "12px 16px", textDecoration: "none" }}>View payout request</Link>
          ) : null}
          <Hr style={{ borderColor: colors.line, margin: "32px 0 20px" }} />
          <Text style={{ color: colors.muted, fontSize: "12px", lineHeight: 1.6, margin: 0 }}>CrestInEnglish<br />Think in English. Speak with Confidence. Get High Grades.</Text>
        </Container>
      </Body>
    </Html>
  );
}

export async function renderPayoutEmail(input: {
  request: PayoutRequestDto;
  event: PayoutEmailEvent;
  detailed: boolean;
  recipientName: string;
}): Promise<PayoutEmailContent> {
  const element = <PayoutEmail {...input} />;
  const html = await render(element);
  const text = await render(element, { plainText: true });
  return { html, text };
}
