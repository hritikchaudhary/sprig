import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/location/route";
import { getOptionalUserId } from "@/lib/tenant";

vi.mock("@/lib/tenant", () => ({ getOptionalUserId: vi.fn(async () => "fixture") }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function request(query: unknown, site = "same-origin") {
  return new Request("http://127.0.0.1/api/location", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Sec-Fetch-Site": site },
    body: JSON.stringify({ query }),
  });
}

it("rejects other origins, signed-out users and invalid queries before search", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect((await POST(request("Test", "cross-site"))).status).toBe(403);
  vi.mocked(getOptionalUserId).mockResolvedValueOnce(null);
  expect((await POST(request("Test"))).status).toBe(401);
  for (const input of ["x", " ", "x".repeat(201), null, {}])
    expect((await POST(request(input))).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

it("returns distinct city choices with regions, preserves zero and drops invalid coordinates", async () => {
  const place = { name: "Spring", admin1: "West", country: "Test", latitude: 0, longitude: 1 };
  const fetch = vi.fn(async (_url: URL, _init: RequestInit) =>
    Response.json({
      results: [place, place, { ...place, admin1: "East", latitude: 1 }, { ...place, longitude: -181 }, null],
    }),
  );
  vi.stubGlobal("fetch", fetch);
  const response = await POST(request("   Spring & Fall "));
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({
    ok: true,
    data: [
      { name: "Spring, West, Test", lat: 0, lon: 1 },
      { name: "Spring, East, Test", lat: 1, lon: 1 },
    ],
  });
  const [url, init] = fetch.mock.calls[0];
  expect(url.origin).toBe("https://geocoding-api.open-meteo.com");
  expect(url.searchParams.get("name")).toBe("Spring & Fall");
  expect(Number(url.searchParams.get("count"))).toBeGreaterThan(1);
  expect(init).toMatchObject({ cache: "no-store", redirect: "error" });
});

it("distinguishes an empty search from an outage, never exposing upstream details", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({ results: [{ name: "Invalid" }] }))
      .mockResolvedValueOnce(new Response("internal detail", { status: 503 }))
      .mockRejectedValueOnce(new Error("internal detail")),
  );
  expect(await (await POST(request("Missing"))).json()).toEqual({ ok: true, data: [] });
  for (let n = 0; n < 3; n++) {
    const response = await POST(request("Missing"));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      ok: false,
      error: "City lookup unavailable. Check your connection and retry.",
    });
  }
});
