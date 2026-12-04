import { describe, expect, test } from "bun:test";
import { ERROR_CODES } from "../constants/errorCodes";
import { HttpError } from "../domain/HttpError";
import hakoneCho from "./fixtures/openMeteo/geocoding-hakone-cho.json";
import shibuya from "./fixtures/openMeteo/geocoding-shibuya.json";
import tokyoTo from "./fixtures/openMeteo/geocoding-tokyo-to.json";
import { OpenMeteoGeocodingClient } from "./OpenMeteoGeocodingClient";

const GEOCODING_HOST = "geocoding-api.open-meteo.com";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const NOTHING_FOUND = { generationtime_ms: 0.1 };

function clientAnswering(respond: (url: URL) => Response) {
  const urls: URL[] = [];
  const fetchFake = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    urls.push(url);
    return respond(url);
  }) as typeof fetch;
  return { client: new OpenMeteoGeocodingClient({ fetch: fetchFake }), urls };
}

/** Answers each recorded name with its response and every other name with nothing found. */
function clientKnowing(known: Record<string, unknown>) {
  return clientAnswering((url) =>
    json(known[url.searchParams.get("name") ?? ""] ?? NOTHING_FOUND),
  );
}

function candidate(name: string, latitude: number, longitude: number) {
  return { name, latitude, longitude };
}

describe("OpenMeteoGeocodingClient.search", () => {
  test("returns each recorded candidate with its name, coordinates and region", async () => {
    const { client } = clientAnswering(() => json(structuredClone(shibuya)));

    const places = await client.search("渋谷");

    expect(places).toHaveLength(3);
    expect(places[0]).toEqual({
      name: "渋谷",
      latitude: 35.6589,
      longitude: 139.70665,
      region: "東京都 渋谷区",
    });
    expect(places[1].region).toBe("大阪府 池田市");
  });

  test("asks the geocoding host for Japan only, in Japanese, with no key", async () => {
    const { client, urls } = clientAnswering(() => json(shibuya));

    await client.search("渋谷");

    expect(urls).toHaveLength(1);
    expect(urls[0].host).toBe(GEOCODING_HOST);
    expect(urls[0].searchParams.get("name")).toBe("渋谷");
    expect(urls[0].searchParams.get("countryCode")).toBe("JP");
    expect(urls[0].searchParams.get("language")).toBe("ja");
    expect(urls[0].searchParams.get("count")).toBe("10");
    expect(urls[0].searchParams.has("apikey")).toBe(false);
  });

  test("returns no candidates when Open-Meteo finds nothing, as the response then has no results", async () => {
    const { client } = clientAnswering(() =>
      json({ generationtime_ms: 0.07402897 }),
    );

    expect(await client.search("zzzzqqqxx")).toEqual([]);
  });

  test("names a candidate by its name alone when the response has no region", async () => {
    const { client } = clientAnswering(() =>
      json({
        results: [{ name: "東京", latitude: 35.6895, longitude: 139.69171 }],
      }),
    );

    expect(await client.search("東京")).toEqual([
      { name: "東京", latitude: 35.6895, longitude: 139.69171 },
    ]);
  });

  test("fails with an invalid-response code when a coordinate is outside the range", async () => {
    const { client } = clientAnswering(() =>
      json({ results: [{ name: "x", latitude: 135, longitude: 139 }] }),
    );

    const error = await client.search("x").catch((e) => e);

    expect(error).toBeInstanceOf(HttpError);
    expect(error.status).toBe(502);
    expect(error.code).toBe(ERROR_CODES.WEATHER_UPSTREAM_INVALID_RESPONSE);
  });

  test("fails with 503 and an unavailable code when Open-Meteo answers 500", async () => {
    const { client } = clientAnswering(() => json({}, 500));

    const error = await client.search("渋谷").catch((e) => e);

    expect(error.status).toBe(503);
    expect(error.code).toBe(ERROR_CODES.WEATHER_UPSTREAM_UNAVAILABLE);
  });

  test("finds 箱根町 for 箱根, which Open-Meteo alone does not find", async () => {
    const { client } = clientKnowing({ 箱根町: hakoneCho });

    const places = await client.search("箱根");

    expect(places).toEqual([
      {
        name: "箱根町",
        latitude: 35.18945,
        longitude: 139.02649,
        region: "神奈川県 足柄下郡",
      },
    ]);
  });

  test("finds 東京都 for 東京, which Open-Meteo alone does not find", async () => {
    const { client } = clientKnowing({ 東京都: tokyoTo });

    const places = await client.search("東京");

    expect(places).toEqual([
      {
        name: "東京都",
        latitude: 35.6895,
        longitude: 139.69171,
        region: "東京都",
      },
    ]);
  });

  test("asks once for a query that already has results", async () => {
    const { client, urls } = clientKnowing({ 渋谷: shibuya });

    await client.search("渋谷");

    expect(urls.map((u) => u.searchParams.get("name"))).toEqual(["渋谷"]);
  });

  test("retries a query with no result with each of 市 町 村 都 府 県 appended", async () => {
    const { client, urls } = clientKnowing({});

    const places = await client.search("箱根");

    expect(places).toEqual([]);
    expect(urls.map((u) => u.searchParams.get("name"))).toEqual([
      "箱根",
      "箱根市",
      "箱根町",
      "箱根村",
      "箱根都",
      "箱根府",
      "箱根県",
    ]);
  });

  test("keeps the Japan-only, Japanese, ten-candidate request on every retry", async () => {
    const { client, urls } = clientKnowing({});

    await client.search("箱根");

    for (const url of urls) {
      expect(url.host).toBe(GEOCODING_HOST);
      expect(url.searchParams.get("countryCode")).toBe("JP");
      expect(url.searchParams.get("language")).toBe("ja");
      expect(url.searchParams.get("count")).toBe("10");
    }
  });

  test("lists a candidate once when more than one retry finds it", async () => {
    const same = candidate("緑村", 35.1, 139.1);
    const { client } = clientKnowing({
      緑町: { results: [same, candidate("緑町", 35.2, 139.2)] },
      緑村: { results: [same] },
    });

    const places = await client.search("緑");

    expect(places.map((p) => p.name)).toEqual(["緑村", "緑町"]);
  });

  test("keeps namesakes at different coordinates from different retries", async () => {
    const { client } = clientKnowing({
      緑市: { results: [candidate("緑", 35.1, 139.1)] },
      緑町: { results: [candidate("緑", 36.1, 140.1)] },
    });

    const places = await client.search("緑");

    expect(places).toHaveLength(2);
  });

  test("returns at most ten candidates when the retries together find more", async () => {
    const many = (prefix: string, lat: number) => ({
      results: Array.from({ length: 10 }, (_, i) =>
        candidate(`${prefix}${i}`, lat + i / 100, 139),
      ),
    });
    const { client } = clientKnowing({
      緑市: many("市", 35),
      緑町: many("町", 36),
    });

    const places = await client.search("緑");

    expect(places).toHaveLength(10);
    expect(places[0].name).toBe("市0");
  });

  test("still lists what a retry found when another retry is answered with 500", async () => {
    const { client } = clientAnswering((url) => {
      const name = url.searchParams.get("name");
      if (name === "箱根町") return json(hakoneCho);
      return name === "箱根" ? json(NOTHING_FOUND) : json({}, 500);
    });

    const places = await client.search("箱根");

    expect(places.map((p) => p.name)).toEqual(["箱根町"]);
  });

  test("fails with 503 when no retry found a candidate and one was answered with 500", async () => {
    const { client } = clientAnswering((url) =>
      url.searchParams.get("name") === "箱根村"
        ? json({}, 500)
        : json(NOTHING_FOUND),
    );

    const error = await client.search("箱根").catch((e) => e);

    expect(error.status).toBe(503);
    expect(error.code).toBe(ERROR_CODES.WEATHER_UPSTREAM_UNAVAILABLE);
  });

  test("fails with 503 when every retry is answered with 500", async () => {
    const { client } = clientAnswering((url) =>
      url.searchParams.get("name") === "箱根"
        ? json(NOTHING_FOUND)
        : json({}, 500),
    );

    const error = await client.search("箱根").catch((e) => e);

    expect(error.status).toBe(503);
    expect(error.code).toBe(ERROR_CODES.WEATHER_UPSTREAM_UNAVAILABLE);
  });
});
