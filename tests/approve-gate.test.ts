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
      "Approve is off: the burner EVM address does not match the buyer in your signed mandate.",
    );
  });

  it("ditolak kalau window EVM tertutup", () => {
    expect(approveBlock({ ...OK, windowLive: false })).toBe("Open the EVM window in step 3 first.");
  });

  it("ditolak kalau burner belum dibuat, atau status belum dibaca", () => {
    expect(approveBlock({ ...OK, hasBurner: false })).toBe("Create the burner wallet in step 3 first.");
    expect(approveBlock({ ...OK, burnerEvm: null })).toBe("Check the burner status first.");
  });

  it("ditolak kalau mandat belum ditandatangani atau jumlahnya 0", () => {
    expect(approveBlock({ ...OK, signedBuyer: null })).toBe("Sign the mandate first.");
    expect(approveBlock({ ...OK, amount: 0n })).toBe("Nothing to approve: the signed total is 0.");
  });
});
