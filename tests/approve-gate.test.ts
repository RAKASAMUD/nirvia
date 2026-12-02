import { describe, expect, it } from "vitest";
import { approveBlock, type ApproveGateInput } from "@/lib/chain/approve-gate";

const BUYER = "0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0";
const OK: ApproveGateInput = {
  hasBurner: true,
  burnerEvm: BUYER,
  signedBuyer: BUYER,
  windowLive: true,
  hasToken: true,
  amount: 3000000n,
};

describe("approveBlock (gerbang Approve di langkah 4)", () => {
  it("boleh jalan kalau burner = buyer di mandat dan window terbuka", () => {
    expect(approveBlock(OK)).toBeNull();
  });

  it("alamat dibandingkan tanpa peduli huruf besar-kecil", () => {
    expect(approveBlock({ ...OK, burnerEvm: BUYER.toUpperCase().replace("0X", "0x") })).toBeNull();
  });

  it("ditolak kalau burner bukan buyer di mandat yang ditandatangani", () => {
    const other = "0xc0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0";
    expect(approveBlock({ ...OK, burnerEvm: other })).toBe(
      "This wallet is not the one you signed for. Press Use this wallet, then sign again.",
    );
  });

  it("ditolak kalau window EVM tertutup", () => {
    expect(approveBlock({ ...OK, windowLive: false })).toBe("Press Allow payments in the wallet box first.");
  });

  it("ditolak kalau burner belum dibuat, atau status belum dibaca", () => {
    expect(approveBlock({ ...OK, hasBurner: false })).toBe("Set up your wallet first (step 3).");
    expect(approveBlock({ ...OK, burnerEvm: null })).toBe("Press Check status in the wallet box first.");
  });

  it("ditolak kalau mandat belum ditandatangani atau jumlahnya 0", () => {
    expect(approveBlock({ ...OK, signedBuyer: null })).toBe("Sign the mandate first.");
    expect(approveBlock({ ...OK, amount: 0n })).toBe("Nothing to approve: the signed total is 0.");
  });
});
