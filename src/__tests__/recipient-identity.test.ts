import { describe, expect, it } from "vitest";
import * as promptparse from "promptparse";
import { parseThaiPromptPayQr } from "../lib/promptpay";
import {
  maskPromptPayIdentifier,
  matchRememberedNickname,
  resolveRecipientIdentity,
} from "../lib/recipient-identity";
import {
  getSessionActivity,
  resetActivityCacheForTest,
  saveSessionActivity,
} from "../lib/activity-store";

describe("resolveRecipientIdentity privacy & matching rules", () => {
  it("masks raw mobile and national IDs and hashes matchKey", () => {
    const qr = promptparse.generate.anyId({
      type: "MSISDN",
      target: "0812345678",
      amount: 50,
    });
    const parsed = parseThaiPromptPayQr(qr);
    const id = resolveRecipientIdentity({
      parsed,
      providerBeneficiaryName: "SOMCHAI JAIDEE",
    });

    expect(id.providerRecipientName).toBe("SOMCHAI JAIDEE");
    expect(id.rememberEligible).toBe(true);
    expect(id.identifierLabel).toBe("PromptPay Mobile · ••••5678");
    expect(id.identifierLabel).not.toContain("0066812345678");
    expect(id.matchKey).toMatch(/^tag29:MOBILE:[0-9a-f]{16}$/);
    expect(id.matchKey).not.toContain("0066812345678");
    expect(maskPromptPayIdentifier("0105561012345")).toBe("••••2345");
  });

  it("disables automatic matching for both dynamic and static Tag 30 QRs", () => {
    const dynamicQr = promptparse.generate.billPayment({
      billerId: "010555600000101",
      ref1: "SHOPA01",
      amount: 50,
    });
    const staticQr = promptparse.generate.billPayment({
      billerId: "010555600000101",
      ref1: "STALL01",
    });

    const idDyn = resolveRecipientIdentity({ parsed: parseThaiPromptPayQr(dynamicQr) });
    const idStat = resolveRecipientIdentity({ parsed: parseThaiPromptPayQr(staticQr) });

    expect(idDyn.rememberEligible).toBe(false);
    expect(idDyn.matchKey).toBeNull();
    expect(idStat.rememberEligible).toBe(false);
    expect(idStat.matchKey).toBeNull();
  });

  it("blocks silent nickname reuse when official recipient name changes for the same Tag 29 ID", () => {
    const qr = promptparse.generate.anyId({
      type: "NATID",
      target: "0105561012345",
    });
    const parsed = parseThaiPromptPayQr(qr);
    const idChanged = resolveRecipientIdentity({
      parsed,
      providerBeneficiaryName: "NEW OWNER CO., LTD.",
    });

    const rules = {
      [idChanged.matchKey!]: {
        nickname: "Silom Fruit Stall",
        expectedOfficialName: "SOMCHAI JAIDEE",
        maskedIdentifier: "••••2345",
        updatedAt: Date.now(),
      },
    };

    const res = matchRememberedNickname({ identity: idChanged, rules });
    expect(res.nickname).toBeNull();
    expect(res.identityChanged).toBe(true);
    expect(res.previousOfficialName).toBe("SOMCHAI JAIDEE");
  });

  it("isolates Smart Activity records, persists across restarts, and handles concurrent writes", async () => {
    const sidA = `test-sid-a-${Date.now()}`;
    const sidB = `test-sid-b-${Date.now()}`;

    await Promise.all([
      Promise.resolve().then(() => {
        const sA = getSessionActivity(sidA);
        sA.annotations.notesByTxId["stx-1"] = "Persisted A note";
        saveSessionActivity(sidA, sA);
      }),
      Promise.resolve().then(() => {
        const sB = getSessionActivity(sidB);
        sB.annotations.notesByTxId["stx-1"] = "Persisted B note";
        saveSessionActivity(sidB, sB);
      }),
    ]);

    // Simulate server restart by clearing in-memory cache and re-reading from disk
    resetActivityCacheForTest();

    expect(getSessionActivity(sidA).annotations.notesByTxId["stx-1"]).toBe("Persisted A note");
    expect(getSessionActivity(sidB).annotations.notesByTxId["stx-1"]).toBe("Persisted B note");
  });
});
