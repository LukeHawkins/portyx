import { expect, test } from "bun:test";
import { detectLocationByIp, IP_LOOKUP_URL } from "./geo-detect";

function fakeFetch(body: unknown, seen: string[] = []): typeof fetch {
  return (async (url: string | URL | Request) => {
    seen.push(String(url));
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
}

test("the IP lookup uses an HTTPS URL and maps the fields", async () => {
  const seen: string[] = [];
  const loc = await detectLocationByIp(
    fakeFetch({ success: true, city: "Prague", latitude: 50.08, longitude: 14.42 }, seen),
  );
  expect(loc).toEqual({ lat: 50.08, lon: 14.42, label: "Prague" });
  expect(new URL(seen[0] ?? "").protocol).toBe("https:");
  expect(IP_LOOKUP_URL.startsWith("https://")).toBe(true);
});

test("a failed or incomplete lookup returns null", async () => {
  expect(await detectLocationByIp(fakeFetch({ success: false }))).toBeNull();
  expect(await detectLocationByIp(fakeFetch({ success: true, city: "X" }))).toBeNull();
  const boom = (async () => {
    throw new Error("down");
  }) as unknown as typeof fetch;
  expect(await detectLocationByIp(boom)).toBeNull();
});
