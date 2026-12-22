import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

const mocks = vi.hoisted(() => ({
  findOne: vi.fn(),
  findOneAndUpdate: vi.fn(),
}));

vi.mock("@/models/PayoutBalance", () => ({
  default: mocks,
}));

import { ensurePayoutBalance } from "./payout-service";

function queryReturning<T>(value: T) {
  return {
    lean: () => ({
      exec: vi.fn().mockResolvedValue(value),
    }),
  };
}

function queryRejecting(error: unknown) {
  return {
    lean: () => ({
      exec: vi.fn().mockRejectedValue(error),
    }),
  };
}

const userId = new Types.ObjectId();

describe("ensurePayoutBalance", () => {
  beforeEach(() => {
    mocks.findOne.mockReset();
    mocks.findOneAndUpdate.mockReset();
  });

  it("creates a zero balance with an atomic set-on-insert upsert", async () => {
    const balance = {
      _id: new Types.ObjectId(),
      userId,
      currency: "EGP" as const,
      earnedBalanceMinor: 0,
      reservedBalanceMinor: 0,
      paidBalanceMinor: 0,
    };
    mocks.findOneAndUpdate.mockReturnValue(queryReturning(balance));

    await expect(ensurePayoutBalance(userId)).resolves.toEqual(balance);

    expect(mocks.findOneAndUpdate).toHaveBeenCalledWith(
      { userId },
      {
        $setOnInsert: {
          userId,
          currency: "EGP",
          earnedBalanceMinor: 0,
          reservedBalanceMinor: 0,
          paidBalanceMinor: 0,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
        runValidators: true,
      },
    );
  });

  it("does not overwrite an existing balance", async () => {
    const existingBalance = {
      _id: new Types.ObjectId(),
      userId,
      currency: "EGP" as const,
      earnedBalanceMinor: 125_000,
      reservedBalanceMinor: 5_000,
      paidBalanceMinor: 20_000,
    };
    mocks.findOneAndUpdate.mockReturnValue(queryReturning(existingBalance));

    await expect(ensurePayoutBalance(userId)).resolves.toEqual(
      existingBalance,
    );
    expect(mocks.findOne).not.toHaveBeenCalled();
  });

  it("recovers the document created by a concurrent initializer", async () => {
    const existingBalance = {
      _id: new Types.ObjectId(),
      userId,
      currency: "EGP" as const,
      earnedBalanceMinor: 80_000,
      reservedBalanceMinor: 0,
      paidBalanceMinor: 10_000,
    };
    mocks.findOneAndUpdate.mockReturnValue(
      queryRejecting({ code: 11000, keyPattern: { userId: 1 } }),
    );
    mocks.findOne.mockReturnValue(queryReturning(existingBalance));

    await expect(ensurePayoutBalance(userId)).resolves.toEqual(
      existingBalance,
    );
    expect(mocks.findOne).toHaveBeenCalledWith({ userId });
  });

  it("throws a meaningful error when a duplicate cannot be recovered", async () => {
    mocks.findOneAndUpdate.mockReturnValue(queryRejecting({ code: 11000 }));
    mocks.findOne.mockReturnValue(queryReturning(null));

    await expect(ensurePayoutBalance(userId)).rejects.toThrow(
      "Payout balance initialization conflicted",
    );
  });
});
