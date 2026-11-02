import { expect, test } from "bun:test";
import { autoDetectLocationAtStartup, detectLocationByIp, IP_LOOKUP_URL } from "./geo-detect";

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

function startupDeps(location: { lat: number; lon: number; auto?: boolean }) {
  const calls = { detect: 0, patch: 0, publish: 0 };
  return {
    calls,
    deps: {
      store: {
        read: async () => ({ settings: { location } }),
        patchSettings: async () => {
          calls.patch++;
          return {} as never;
        },
      },
      publish: () => {
        calls.publish++;
      },
      detect: async () => {
        calls.detect++;
        return { lat: 50, lon: 14, label: "Prague" };
      },
    },
  };
}

test("startup auto-detect runs when location.auto is true", async () => {
  const { calls, deps } = startupDeps({ lat: 1, lon: 2, auto: true });
  await autoDetectLocationAtStartup(deps);
  expect(calls).toEqual({ detect: 1, patch: 1, publish: 1 });
});

test("startup auto-detect skips the London default when auto is off or unset", async () => {
  for (const auto of [false, undefined]) {
    const { calls, deps } = startupDeps({ lat: 51.5074, lon: -0.1278, auto });
    await autoDetectLocationAtStartup(deps);
    expect(calls).toEqual({ detect: 0, patch: 0, publish: 0 });
  }
});

test("the IP lookup rounds coordinates to 2 decimals", async () => {
  const found = await detectLocationByIp(
    fakeFetch({ success: true, city: "Lisbon", latitude: 38.725091, longitude: -9.149803 }),
  );
  expect(found).toEqual({ lat: 38.73, lon: -9.15, label: "Lisbon" });
});
