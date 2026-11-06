import { describe, expect, test } from "bun:test";
import { assetName, assetUrl, parseTag, renderFormula, sha256Hex } from "./update-formula.ts";

const TEMPLATE = `class Portyx < Formula
  url "https://example.com/old.tar.gz"
  # note
  sha256 "${"0".repeat(64)}"
  license "MIT"
end
`;

describe("update-formula", () => {
  test("parseTag accepts vX.Y.Z and X.Y.Z, rejects junk", () => {
    expect(parseTag("v0.1.0")).toBe("0.1.0");
    expect(parseTag("1.2.3")).toBe("1.2.3");
    expect(() => parseTag("latest")).toThrow();
    expect(() => parseTag("v1")).toThrow();
  });

  test("asset name and url", () => {
    expect(assetName("0.1.0")).toBe("portyx-0.1.0-darwin-arm64.tar.gz");
    expect(assetUrl("0.1.0")).toBe(
      "https://github.com/LukeHawkins/portyx/releases/download/v0.1.0/portyx-0.1.0-darwin-arm64.tar.gz",
    );
  });

  test("sha256Hex matches a known digest", () => {
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  test("renderFormula replaces url and sha256 only", () => {
    const sha = "a".repeat(64);
    const out = renderFormula(TEMPLATE, assetUrl("0.2.0"), sha);
    expect(out).toContain(`url "${assetUrl("0.2.0")}"`);
    expect(out).toContain(`sha256 "${sha}"`);
    expect(out).toContain("# note");
    expect(out).toContain('license "MIT"');
    expect(out).not.toContain("old.tar.gz");
  });

  test("renderFormula rejects a bad checksum or a template without lines", () => {
    expect(() => renderFormula(TEMPLATE, "u", "xyz")).toThrow();
    expect(() => renderFormula("class X; end", "u", "a".repeat(64))).toThrow();
  });
});
