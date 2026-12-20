import { describe, expect, it } from "vitest";
import { adminReturnPath } from "@/lib/utils";

describe("adminReturnPath", () => {
  it.each(["/admin", "/admin?tab=queue", "/admin/sessions"])("keeps %s", (path) => {
    expect(adminReturnPath(path)).toBe(path);
  });

  it.each([null, "", "//evil.test", "/\\evil.test", "https://evil.test", "/admin.evil.test", "/book"])(
    "sends %s to the dashboard",
    (path) => {
      expect(adminReturnPath(path)).toBe("/admin");
    },
  );
});
