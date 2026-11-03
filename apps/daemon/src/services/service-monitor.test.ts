import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DaemonEvent } from "@shared";
import { ConfigStore } from "./config-store";
import { EventBus } from "./event-bus";
import type { ListeningPort, ServiceMeta, ServiceProbes } from "./port-probe";
import { ServiceMonitor } from "./service-monitor";

let dir: string;
let store: ConfigStore;
let bus: EventBus;
let events: DaemonEvent[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-mon-"));
  store = new ConfigStore(dir);
  bus = new EventBus();
  events = [];
  bus.subscribe((e) => events.push(e));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A fake probing surface — no `lsof`, sockets, or HTTP. */
function fakeProbes(opts: {
  discovered?: ListeningPort[];
  online?: number[];
  meta?: Record<number, ServiceMeta>;
  onMeta?: (port: number) => void;
}): ServiceProbes {
  const online = new Set(opts.online ?? []);
  return {
    discover: async () => opts.discovered ?? [],
    probe: async (port) => online.has(port),
    meta: async (port) => {
      opts.onMeta?.(port);
      return opts.meta?.[port] ?? {};
    },
  };
}

test("name precedence: user override beats title beats command beats fallback", async () => {
  const discovered = [{ port: 3000, command: "node" }];

  // 1) No pin, has title → title wins over the lsof command.
  const withTitle = new ServiceMonitor(store, bus, {
    probes: fakeProbes({ discovered, online: [3000], meta: { 3000: { title: "Vite App" } } }),
  });
  expect((await withTitle.refresh())[0].name).toBe("Vite App");

  // 2) No pin, no title → falls back to the process command.
  const noTitle = new ServiceMonitor(store, bus, {
    probes: fakeProbes({ discovered, online: [3000] }),
  });
  expect((await noTitle.refresh())[0].name).toBe("node");

  // 3) Not discovered, no title → the `Port N` fallback.
  await store.upsertService({ port: 4321 });
  const bare = new ServiceMonitor(store, bus, { probes: fakeProbes({ online: [] }) });
  expect((await bare.refresh()).find((s) => s.port === 4321)?.name).toBe("Port 4321");

  // 4) User override beats everything, even a fetched title.
  await store.upsertService({ port: 3000, name: "My Override" });
  const overridden = new ServiceMonitor(store, bus, {
    probes: fakeProbes({ discovered, online: [3000], meta: { 3000: { title: "Vite App" } } }),
  });
  expect((await overridden.refresh()).find((s) => s.port === 3000)?.name).toBe("My Override");
});

test("a pin on a port that isn't listening is shown offline, not dropped", async () => {
  await store.upsertService({ port: 9999, name: "Future Server" });
  const monitor = new ServiceMonitor(store, bus, {
    probes: fakeProbes({ discovered: [{ port: 3000, command: "node" }], online: [3000] }),
  });

  const snapshot = await monitor.refresh();
  const pinned = snapshot.find((s) => s.port === 9999);
  expect(pinned).toMatchObject({ online: false, pinned: true, autoDiscovered: false });
  const discovered = snapshot.find((s) => s.port === 3000);
  expect(discovered).toMatchObject({ online: true, pinned: false, autoDiscovered: true });
});

test("pinned services sort ahead of discovered ones, then by port", async () => {
  await store.upsertService({ port: 8080, name: "Pinned" });
  const monitor = new ServiceMonitor(store, bus, {
    probes: fakeProbes({
      discovered: [
        { port: 3000, command: "a" },
        { port: 9000, command: "b" },
      ],
      online: [3000, 8080, 9000],
    }),
  });
  const ports = (await monitor.refresh()).map((s) => s.port);
  expect(ports).toEqual([8080, 3000, 9000]);
});

test("publishes only when the snapshot changes (debounced)", async () => {
  const monitor = new ServiceMonitor(store, bus, {
    probes: fakeProbes({ discovered: [{ port: 3000, command: "node" }], online: [3000] }),
  });

  await monitor.refresh();
  expect(events).toHaveLength(1);
  expect(events[0].type).toBe("services");

  // Identical inputs → no new event.
  await monitor.refresh();
  expect(events).toHaveLength(1);
});

test("a service flipping offline pushes exactly one update", async () => {
  const online = new Set([3000]);
  const probes: ServiceProbes = {
    discover: async () => [{ port: 3000, command: "node" }],
    probe: async (port) => online.has(port),
    meta: async () => ({}),
  };
  const monitor = new ServiceMonitor(store, bus, { probes, discoverIntervalMs: 0 });

  await monitor.refresh();
  expect(events).toHaveLength(1);

  online.delete(3000);
  await monitor.refresh();
  expect(events).toHaveLength(2);
  expect((events[1].data as { services: { online: boolean }[] }).services[0].online).toBe(false);
});

test("HTTP meta is fetched once per online port and re-fetched after it drops", async () => {
  const fetched: number[] = [];
  const online = new Set([3000]);
  const probes: ServiceProbes = {
    discover: async () => [{ port: 3000, command: "node" }],
    probe: async (port) => online.has(port),
    meta: async (port) => {
      fetched.push(port);
      return { title: "App" };
    },
  };
  const monitor = new ServiceMonitor(store, bus, { probes, discoverIntervalMs: 0 });

  await monitor.refresh();
  await monitor.refresh();
  expect(fetched).toEqual([3000]); // cached across scans

  online.delete(3000); // drops → cache cleared
  await monitor.refresh();
  online.add(3000); // back → re-fetched
  await monitor.refresh();
  expect(fetched).toEqual([3000, 3000]);
});

test("http is true only for a port that answered the HTTP request", async () => {
  const monitor = new ServiceMonitor(store, bus, {
    probes: fakeProbes({
      discovered: [
        { port: 3000, command: "node" },
        { port: 5432, command: "postgres" },
      ],
      online: [3000, 5432],
      meta: { 3000: { http: true, title: "App" } },
    }),
  });
  const services = await monitor.refresh();
  expect(services.find((s) => s.port === 3000)?.http).toBe(true);
  expect(services.find((s) => s.port === 5432)?.http).toBe(false);
});

test("lsof runs every 15 s while known and pinned ports are probed every scan", async () => {
  let clock = 1_000_000;
  const nowSpy = spyOn(Date, "now").mockImplementation(() => clock);
  try {
    let discovers = 0;
    let probes = 0;
    let listening: ListeningPort[] = [{ port: 3000, command: "node" }];
    const probeSurface: ServiceProbes = {
      discover: async () => {
        discovers++;
        return listening;
      },
      probe: async () => {
        probes++;
        return true;
      },
      meta: async () => ({}),
    };
    const monitor = new ServiceMonitor(store, bus, { probes: probeSurface, intervalMs: 5000 });
    await monitor.refresh(); // t=0
    listening = [...listening, { port: 4000, command: "vite" }];
    for (const t of [5000, 10000]) {
      clock = 1_000_000 + t;
      const services = await monitor.refresh();
      expect(services.map((s) => s.port)).toEqual([3000]); // 4000 not seen yet
    }
    expect(discovers).toBe(1);
    expect(probes).toBe(3); // the known port is still probed every scan
    clock = 1_000_000 + 15000;
    expect((await monitor.refresh()).map((s) => s.port)).toEqual([3000, 4000]);
    expect(discovers).toBe(2);
  } finally {
    nowSpy.mockRestore();
  }
});

test("an empty meta result is retried on later scans until the server answers", async () => {
  let answers = false;
  const probes: ServiceProbes = {
    discover: async () => [{ port: 3000, command: "node" }],
    probe: async () => true,
    meta: async () => (answers ? { http: true, title: "Vite App" } : {}),
  };
  const monitor = new ServiceMonitor(store, bus, { probes, discoverIntervalMs: 0 });
  const first = await monitor.refresh();
  expect(first[0].http).toBe(false);
  await monitor.refresh();
  answers = true;
  const later = await monitor.refresh();
  expect(later[0].http).toBe(true);
  expect(later[0].name).toBe("Vite App");
});

test("a port that never answers HTTP stops being retried", async () => {
  let metaCalls = 0;
  const probes: ServiceProbes = {
    discover: async () => [{ port: 5432, command: "postgres" }],
    probe: async () => true,
    meta: async () => {
      metaCalls++;
      return {};
    },
  };
  const monitor = new ServiceMonitor(store, bus, { probes, discoverIntervalMs: 0 });
  for (let i = 0; i < 12; i++) await monitor.refresh();
  expect(metaCalls).toBeLessThan(12);
  expect(metaCalls).toBeGreaterThan(1);
});

test("the daemon's own port is not listed, pinned or not", async () => {
  await store.upsertService({ port: 7777, name: "Self" });
  const monitor = new ServiceMonitor(store, bus, {
    probes: fakeProbes({
      discovered: [
        { port: 7777, command: "bun" },
        { port: 3000, command: "node" },
      ],
      online: [7777, 3000],
    }),
    ownPort: () => 7777,
  });
  const services = await monitor.refresh();
  expect(services.map((s) => s.port)).toEqual([3000]);
});
