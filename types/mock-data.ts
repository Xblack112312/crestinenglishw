/**
 * FRONTEND DEMO DATA — NOT CONNECTED TO PAYMOB.
 *
 * Every value in this file is hardcoded for UI demonstration purposes.
 * Nothing here is fetched from, or sent to, Paymob or any other service.
 * Replace this file with real server-provided data when the backend
 * integration is implemented in a future task.
 */

import type {
    BankDestination,
    PayoutBalanceSummary,
    WithdrawalMethodOption,
    WithdrawalRecord,
} from "./types";

export const MOCK_BANK_DESTINATIONS: BankDestination[] = [
    {
        id: "dest_001",
        bankName: "CIB — Commercial International Bank",
        accountHolderName: "CrestInEnglish Learning FZ-LLC",
        maskedAccountNumber: "•••• •••• •••• 4821",
        supportedMethods: ["bank_card", "instant_bank"],
        isVerified: true,
    },
];

export const MOCK_WITHDRAWAL_METHODS: WithdrawalMethodOption[] = [
    {
        id: "bank_card",
        name: "Bank Card",
        description: "Lower-cost transfer to your bank account.",
        processingTime: "Up to 3 working days",
        minimumAmount: 5,
        isAvailable: true,
        unavailableReason: null,
    },
    {
        id: "instant_bank",
        name: "Instant Bank",
        description: "Faster transfer, typically settled within hours.",
        processingTime: "Usually within a few hours",
        minimumAmount: 112,
        isAvailable: true,
        unavailableReason: null,
    },
];

export const MOCK_BALANCE_SUMMARY: PayoutBalanceSummary = {
    connectionStatus: "connected",
    availableBudget: 84250.5,
    acceptBalance: 112300,
    currency: "EGP",
    lastUpdatedAt: "2026-12-16T08:42:00.000Z",
};

export const MOCK_WITHDRAWALS: WithdrawalRecord[] = [
    {
        id: "wd_1091",
        clientReferenceId: "CIE-WD-1091",
        paymobTransactionId: "PMB-998213771",
        createdAt: "2026-12-14T09:12:00.000Z",
        updatedAt: "2026-12-14T09:14:21.000Z",
        completedAt: null,
        destination: MOCK_BANK_DESTINATIONS[0],
        method: "instant_bank",
        currency: "EGP",
        status: "processing",
        statusDescription: "Submitted to the receiving bank.",
        feeBreakdown: {
            requestedAmount: 15000,
            paymobFee: 18.5,
            vat: 2.59,
            totalDeducted: 15021.09,
            amountToDestination: 15000,
        },
        statusHistory: [
            {
                id: "h1",
                label: "Withdrawal created",
                description: "Requested from CrestInEnglish admin dashboard.",
                timestamp: "2026-12-14T09:12:00.000Z",
            },
            {
                id: "h2",
                label: "Submitted to Paymob",
                description: null,
                timestamp: "2026-12-14T09:12:04.000Z",
            },
            {
                id: "h3",
                label: "Processing",
                description: "Submitted to the receiving bank.",
                timestamp: "2026-12-14T09:14:21.000Z",
            },
        ],
        estimatedArrival: "Expected within a few hours",
    },
    {
        id: "wd_1088",
        clientReferenceId: "CIE-WD-1088",
        paymobTransactionId: "PMB-998209442",
        createdAt: "2026-12-10T14:03:00.000Z",
        updatedAt: "2026-12-11T10:22:00.000Z",
        completedAt: "2026-12-11T10:22:00.000Z",
        destination: MOCK_BANK_DESTINATIONS[0],
        method: "bank_card",
        currency: "EGP",
        status: "successful",
        statusDescription: "Funds confirmed received by the bank.",
        feeBreakdown: {
            requestedAmount: 32000,
            paymobFee: 12,
            vat: 1.68,
            totalDeducted: 32013.68,
            amountToDestination: 32000,
        },
        statusHistory: [
            {
                id: "h1",
                label: "Withdrawal created",
                description: null,
                timestamp: "2026-12-10T14:03:00.000Z",
            },
            {
                id: "h2",
                label: "Submitted to Paymob",
                description: null,
                timestamp: "2026-12-10T14:03:05.000Z",
            },
            {
                id: "h3",
                label: "Processing",
                description: null,
                timestamp: "2026-12-10T16:40:00.000Z",
            },
            {
                id: "h4",
                label: "Successfully completed",
                description: "Funds confirmed received by the bank.",
                timestamp: "2026-12-11T10:22:00.000Z",
            },
        ],
        estimatedArrival: "Arrived",
    },
    {
        id: "wd_1081",
        clientReferenceId: "CIE-WD-1081",
        paymobTransactionId: "PMB-998194410",
        createdAt: "2026-12-05T11:47:00.000Z",
        updatedAt: "2026-12-05T11:51:00.000Z",
        completedAt: null,
        destination: MOCK_BANK_DESTINATIONS[0],
        method: "bank_card",
        currency: "EGP",
        status: "failed",
        statusDescription: "Rejected by the issuing bank — invalid account state.",
        feeBreakdown: {
            requestedAmount: 5000,
            paymobFee: null,
            vat: null,
            totalDeducted: 0,
            amountToDestination: 0,
        },
        statusHistory: [
            {
                id: "h1",
                label: "Withdrawal created",
                description: null,
                timestamp: "2026-12-05T11:47:00.000Z",
            },
            {
                id: "h2",
                label: "Submitted to Paymob",
                description: null,
                timestamp: "2026-12-05T11:47:03.000Z",
            },
            {
                id: "h3",
                label: "Failed",
                description: "Rejected by the issuing bank — invalid account state.",
                timestamp: "2026-12-05T11:51:00.000Z",
            },
        ],
        estimatedArrival: "Not applicable",
    },
    {
        id: "wd_1076",
        clientReferenceId: "CIE-WD-1076",
        paymobTransactionId: "PMB-998180119",
        createdAt: "2026-11-29T08:30:00.000Z",
        updatedAt: "2026-11-29T08:30:00.000Z",
        completedAt: null,
        destination: MOCK_BANK_DESTINATIONS[0],
        method: "instant_bank",
        currency: "EGP",
        status: "pending",
        statusDescription: "Queued for submission.",
        feeBreakdown: {
            requestedAmount: 2000,
            paymobFee: null,
            vat: null,
            totalDeducted: 2000,
            amountToDestination: 2000,
        },
        statusHistory: [
            {
                id: "h1",
                label: "Withdrawal created",
                description: null,
                timestamp: "2026-11-29T08:30:00.000Z",
            },
        ],
        estimatedArrival: "Pending submission",
    },
    {
        id: "wd_1059",
        clientReferenceId: "CIE-WD-1059",
        paymobTransactionId: "PMB-998142207",
        createdAt: "2026-11-18T13:05:00.000Z",
        updatedAt: "2026-11-19T09:00:00.000Z",
        completedAt: "2026-11-19T09:00:00.000Z",
        destination: MOCK_BANK_DESTINATIONS[0],
        method: "bank_card",
        currency: "EGP",
        status: "successful",
        statusDescription: "Funds confirmed received by the bank.",
        feeBreakdown: {
            requestedAmount: 48500,
            paymobFee: 12,
            vat: 1.68,
            totalDeducted: 48513.68,
            amountToDestination: 48500,
        },
        statusHistory: [
            {
                id: "h1",
                label: "Withdrawal created",
                description: null,
                timestamp: "2026-11-18T13:05:00.000Z",
            },
            {
                id: "h2",
                label: "Successfully completed",
                description: null,
                timestamp: "2026-11-19T09:00:00.000Z",
            },
        ],
        estimatedArrival: "Arrived",
    },
];