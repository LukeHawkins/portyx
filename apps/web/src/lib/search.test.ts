import { expect, test } from "bun:test";
import { resolveSearch } from "./search";

test("passes through inputs that already carry a scheme", () => {
  expect(resolveSearch("https://example.com/x")).toEqual({
    kind: "url",
    url: "https://example.com/x",
  });
  expect(resolveSearch("http://localhost:5050").kind).toBe("url");
});

test("treats bare hosts as URLs and prefixes https", () => {
  expect(resolveSearch("github.com")).toEqual({ kind: "url", url: "https://github.com" });
  expect(resolveSearch("example.co.uk/pricing").url).toBe("https://example.co.uk/pricing");
  expect(resolveSearch("localhost:3000").url).toBe("https://localhost:3000");
  expect(resolveSearch("192.168.1.10:8080/admin").url).toBe("https://192.168.1.10:8080/admin");
});

test("treats word-like input as a Google query", () => {
  expect(resolveSearch("weather")).toEqual({
    kind: "query",
    url: "https://www.google.com/search?q=weather",
  });
  expect(resolveSearch("how to center a div").kind).toBe("query");
  // A dotted token with a space is still a query, not a host.
  expect(resolveSearch("claude 3.5 sonnet").kind).toBe("query");
});

test("trims and URL-encodes query input", () => {
  expect(resolveSearch("  c++ tutorial  ").url).toBe(
    "https://www.google.com/search?q=c%2B%2B%20tutorial",
  );
});
