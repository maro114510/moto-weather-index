import { expect, type Page, test } from "@playwright/test";

/**
 * A phone-sized viewport and an index answer that arrives late show how far
 * the page moves while an index loads.
 */

test.use({ viewport: { width: 390, height: 844 } });

const ANSWER_DELAY_MS = 800;

const FACTORS = [
  ["weather", 30],
  ["temperature", 20],
  ["wind", 15],
  ["humidity", 10],
  ["visibility", 5],
  ["precipitationProbability", 10],
  ["uvIndex", 5],
  ["airQuality", 5],
] as const;

const place = { name: "東京", latitude: 35.6812, longitude: 139.7671 };

function indexFor(hour: number) {
  return {
    place,
    target: { type: "moment", date: "2026-11-21", hour },
    score: 50 + hour,
    rating: { label: "良好", color: "lime" },
    factors: FACTORS.map(([key, max]) => ({ key, points: max, max })),
    missingFactors: [],
    confidence: "high",
    source: "Open-Meteo",
    freshness: "2026-11-20T02:30:00.000Z",
  };
}

/** Answers every index request after a delay, with a score that names its hour. */
async function stubSlowIndex(page: Page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/places") {
      return route.fulfill({ json: { places: [place] } });
    }
    await new Promise((resolve) => setTimeout(resolve, ANSWER_DELAY_MS));
    return route.fulfill({
      json: indexFor(Number(url.searchParams.get("hour") ?? 10)),
    });
  });
}

async function trackLayoutShift(page: Page) {
  await page.addInitScript(() => {
    const shifts = { total: 0 };
    Object.assign(window, { shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        };
        if (!shift.hadRecentInput) shifts.total += shift.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

async function layoutShiftSoFar(page: Page) {
  return page.evaluate(async () => {
    // Shifts reach the observer a frame or two after the layout changes.
    for (let frame = 0; frame < 3; frame++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return (window as unknown as { shifts: { total: number } }).shifts.total;
  });
}

/** Picks an hour other than the selected one, so the request key changes at any run time. */
async function selectAnotherHour(page: Page) {
  const selector = page.getByLabel("時刻");
  const hour = (await selector.inputValue()) === "3" ? 4 : 3;
  await selector.selectOption(String(hour));
  return String(indexFor(hour).score);
}

async function forgetLayoutShift(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { shifts: { total: number } }).shifts.total = 0;
  });
}

test("the home page does not shift while its index loads", async ({ page }) => {
  await trackLayoutShift(page);
  await stubSlowIndex(page);

  await page.goto("/");
  await expect(page.getByLabel("ツーリング指数")).toBeVisible();

  expect(await layoutShiftSoFar(page)).toBe(0);
});

test("the search page does not shift while a new hour loads", async ({
  page,
}) => {
  await trackLayoutShift(page);
  await stubSlowIndex(page);
  await page.goto("/search");
  await page.getByLabel("地名").fill("東京");
  await page.getByRole("button", { name: "検索", exact: true }).click();
  await page.getByRole("button", { name: /東京/ }).click();
  await expect(page.getByLabel("ツーリング指数")).toBeVisible();
  await forgetLayoutShift(page);

  const score = await selectAnotherHour(page);
  await expect(page.getByLabel("ツーリング指数")).toHaveText(score);

  expect(await layoutShiftSoFar(page)).toBe(0);
});

test("changing the hour on details keeps the scroll position", async ({
  page,
}) => {
  await stubSlowIndex(page);
  await page.goto("/");
  await page.getByRole("link", { name: "内訳を見る" }).click();
  await expect(page.getByLabel("ツーリング指数")).toBeVisible();
  const scrolled = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    return window.scrollY;
  });
  expect(scrolled).toBeGreaterThan(0);

  const score = await selectAnotherHour(page);
  await expect(page.getByLabel("ツーリング指数")).toHaveText(score);

  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
});
