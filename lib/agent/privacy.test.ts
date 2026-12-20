import { describe, expect, it } from "vitest";
import { firstName, hideContactDetails } from "@/lib/agent/privacy";

describe("hideContactDetails", () => {
  it.each([
    ["Email me at jo.smith+sauna@example.co.nz.", "Email me at [email removed]."],
    ["Call 021 555 0100 after 4pm", "Call [phone number removed] after 4pm"],
    ["Call (07) 555-0100", "Call [phone number removed]"],
    ["Call +64 21 555 0100, thanks", "Call [phone number removed], thanks"],
    ["Text 0215550100", "Text [phone number removed]"],
    ["Move RR-12345 and rr-7K2M9QX4TD", "Move [booking reference removed] and [booking reference removed]"],
  ])("hides details in %j", (text, hidden) => {
    expect(hideContactDetails(text)).toBe(hidden);
  });

  it.each([
    "Can 4 of us come on 2026-12-03 at 5:30 pm?",
    "Is 03-12-2026 free?",
    "Is 03/12/2026 free?",
    "Is it $1000 for 8 seats, or $0.50?",
    "Kia ora, he pai te wera?",
  ])("leaves %j alone", (text) => {
    expect(hideContactDetails(text)).toBe(text);
  });
});

describe("firstName", () => {
  it.each([
    ["Pat Smith", "Pat"],
    ["  Wīremu Tāwhai ", "Wīremu"],
    ["Mary-Jane Smith", "Mary-Jane"],
    ["Dr. Ana Reid", "Ana"],
    ["ana@example.com", "there"],
    ["0215550100", "there"],
    ["", "there"],
  ])("%j becomes %j", (name, first) => {
    expect(firstName(name)).toBe(first);
  });
});
