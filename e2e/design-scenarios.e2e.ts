import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * The browser runs the built application served the way production serves it.
 * The weather source is the only thing replaced: the API answers are fixed so
 * the run never depends on Open-Meteo.
 */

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

function index(overrides: Record<string, unknown> = {}) {
  return {
    place,
    target: { type: "moment", date: "2026-11-21", hour: 10 },
    score: 100,
    rating: { label: "最高", color: "green" },
    factors: FACTORS.map(([key, max]) => ({ key, points: max, max })),
    missingFactors: [],
    confidence: "high",
    source: "Open-Meteo",
    freshness: "2026-11-20T02:30:00.000Z",
    ...overrides,
  };
}

async function stubApi(page: Page, handlers: Record<string, () => unknown>) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const handler = handlers[path];
    return handler
      ? route.fulfill({ json: handler() })
      : route.fulfill({ status: 404, json: { error: "not stubbed" } });
  });
}

test("a rider decides whether to ride now: complete coverage", async ({
  page,
}) => {
  await stubApi(page, { "/api/index": () => index() });

  await page.goto("/");

  await expect(page.getByLabel("ツーリング指数")).toHaveText("100");
  await expect(page.getByText("最高", { exact: true })).toBeVisible();
  await expect(page.getByText("信頼度 高")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "要素別の点数" }).getByRole("listitem"),
  ).toHaveCount(8);
  await expect(page.getByText("取得時刻 2026/11/20 11:30")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open-Meteo" }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: "取得できなかった要素" }),
  ).toHaveCount(0);
});

test("a rider decides whether to ride now: incomplete coverage", async ({
  page,
}) => {
  await stubApi(page, {
    "/api/index": () =>
      index({
        score: 71,
        rating: { label: "良好", color: "lime" },
        factors: FACTORS.filter(
          ([key]) => key !== "airQuality" && key !== "uvIndex",
        ).map(([key, max]) => ({ key, points: Math.round(max * 0.7), max })),
        missingFactors: ["uvIndex", "airQuality"],
        confidence: "medium",
      }),
  });

  await page.goto("/");

  await expect(page.getByLabel("ツーリング指数")).toHaveText("71");
  const missing = page.getByRole("list", { name: "取得できなかった要素" });
  await expect(missing.getByRole("listitem")).toHaveText(["UV指数", "大気質"]);
  await expect(page.getByText("信頼度 中")).toBeVisible();
  await expect(page.getByRole("note")).toContainText(
    "取得できた要素だけで算出しています",
  );
});

test("a rider plans the coming week", async ({ page }) => {
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 10, 20 + i));
    return d.toISOString().slice(0, 10);
  });
  await stubApi(page, {
    "/api/horizon": () => ({
      place,
      days: dates.map((date, i) =>
        index({
          target: { type: "day", date },
          score: 90 - i * 10,
          rating:
            i === 0
              ? { label: "最高", color: "green" }
              : { label: "良好", color: "lime" },
        }),
      ),
    }),
  });

  await page.goto("/calendar");

  const week = page.getByRole("list", { name: "1週間の指数" });
  await expect(week.getByRole("button")).toHaveCount(7);
  await expect(week.getByRole("button").first()).toContainText("90");
  await expect(week.getByRole("button").last()).toContainText("30");

  await week.getByRole("button").nth(3).click();
  const selected = page.getByRole("region", { name: "選択した日の指数" });
  await expect(selected.getByLabel("ツーリング指数")).toHaveText("60");
  await expect(
    selected.getByRole("link", { name: "この日の内訳を見る" }),
  ).toHaveAttribute("href", `/details/${dates[3]}`);
});

test("a rider plans the week of a searched place", async ({ page }) => {
  const hakone = {
    name: "箱根町",
    latitude: 35.2326,
    longitude: 139.1069,
    region: "神奈川県 足柄下郡",
  };
  const placeOf = (url: string) => {
    const query = new URL(url).searchParams;
    return {
      name: query.get("name") ?? "",
      latitude: Number(query.get("lat")),
      longitude: Number(query.get("lon")),
    };
  };
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const requested = placeOf(route.request().url());
    if (pathname === "/api/places")
      return route.fulfill({ json: { places: [hakone] } });
    if (pathname === "/api/horizon") {
      return route.fulfill({
        json: {
          place: requested,
          days: Array.from({ length: 7 }, (_, i) =>
            index({
              place: requested,
              target: {
                type: "day",
                date: new Date(Date.UTC(2026, 10, 20 + i))
                  .toISOString()
                  .slice(0, 10),
              },
            }),
          ),
        },
      });
    }
    if (pathname === "/api/index") {
      return route.fulfill({ json: index({ place: requested }) });
    }
    return route.fulfill({ status: 404, json: { error: "not stubbed" } });
  });

  await page.goto("/search");
  await page.getByRole("searchbox", { name: "地名" }).fill("箱根");
  await page.getByRole("button", { name: "検索" }).click();
  await page.getByRole("button", { name: /箱根町/ }).click();
  await page
    .getByRole("navigation", { name: "メイン" })
    .getByRole("link", { name: "カレンダー" })
    .click();

  await expect(
    page.getByText("箱根町の今日から1週間の予報です。"),
  ).toBeVisible();

  await page.reload();
  await page
    .getByRole("navigation", { name: "メイン" })
    .getByRole("link", { name: "ホーム" })
    .click();
  await expect(page.getByRole("heading", { name: "箱根町" })).toBeVisible();
});

test("a client route opens directly and an unknown one says so", async ({
  page,
}) => {
  await page.goto("/privacy");
  await expect(
    page.getByRole("heading", { level: 1, name: "プライバシーポリシー" }),
  ).toBeVisible();

  await page.goto("/no-such-page");
  await expect(
    page.getByRole("heading", { name: "ページが見つかりません" }),
  ).toBeVisible();
});

test("every screen has its own title ending in the service name", async ({
  page,
}) => {
  await stubApi(page, {
    "/api/index": () => index(),
    "/api/horizon": () => ({ place, days: [] }),
  });
  const today = new Date().toISOString().slice(0, 10);

  const titles: string[] = [];
  for (const path of [
    "/",
    "/search",
    "/calendar",
    `/details/${today}`,
    "/settings",
    "/privacy",
    "/terms",
    "/no-such-page",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const title = await page.title();
    expect(title).toMatch(/ \| ツーリング日和指数$/);
    titles.push(title);
  }

  expect(new Set(titles).size).toBe(titles.length);
});

test("following a navigation link moves focus to the heading, a first load does not", async ({
  page,
}) => {
  await stubApi(page, { "/api/index": () => index() });
  const heading = page.getByRole("heading", { level: 1 });

  await page.goto("/");
  await expect(heading).toBeVisible();
  await expect(heading).not.toBeFocused();

  await page
    .getByRole("navigation", { name: "メイン" })
    .getByRole("link", { name: "設定" })
    .click();

  await expect(heading).toHaveText("現在地の設定");
  await expect(heading).toBeFocused();
});

test("choosing a candidate on a phone shows the chosen place's index", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const candidates = Array.from({ length: 10 }, (_, i) => ({
    name: `候補${i + 1}`,
    latitude: 35 + i / 10,
    longitude: 139,
    region: "東京都",
  }));
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/places")
      return route.fulfill({ json: { places: candidates } });
    if (pathname === "/api/index") return route.fulfill({ json: index() });
    return route.fulfill({ status: 404, json: { error: "not stubbed" } });
  });

  await page.goto("/search");
  await page.getByRole("searchbox", { name: "地名" }).fill("候補");
  await page.getByRole("button", { name: "検索" }).click();
  await page.getByRole("button", { name: /^候補1東京都$/ }).click();

  await expect(page.getByLabel("日付")).toBeInViewport();
  await expect(
    page.getByRole("heading", { name: "候補1の指数" }),
  ).toBeFocused();
  await expect(page.getByRole("button", { pressed: true })).toHaveText(/候補1/);
});

/** WCAG 1.4.11 asks 3:1 of a control's boundary and of a state indicator. */
const MIN_BOUNDARY_CONTRAST = 3;

/** The border against the first opaque background at or above the element. */
async function borderContrast(target: Locator): Promise<number> {
  return target.evaluate((element) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("no 2d canvas");
    // The canvas turns any CSS color syntax into 8-bit sRGB.
    const rgba = (css: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return { r, g, b, a: a / 255 };
    };
    let background = { r: 255, g: 255, b: 255, a: 1 };
    for (let node: Element | null = element; node; node = node.parentElement) {
      const color = rgba(getComputedStyle(node).backgroundColor);
      if (color.a === 1) {
        background = color;
        break;
      }
    }
    const border = rgba(getComputedStyle(element).borderTopColor);
    const over = (top: number, bottom: number) =>
      top * border.a + bottom * (1 - border.a);
    const luminance = (c: { r: number; g: number; b: number }) => {
      const linear = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
    };
    const drawn = luminance({
      r: over(border.r, background.r),
      g: over(border.g, background.g),
      b: over(border.b, background.b),
    });
    const base = luminance(background);
    return (Math.max(drawn, base) + 0.05) / (Math.min(drawn, base) + 0.05);
  });
}

test("the search input's border stands out from its background", async ({
  page,
}) => {
  await page.goto("/search");

  const contrast = await borderContrast(
    page.getByRole("searchbox", { name: "地名" }),
  );

  expect(contrast).toBeGreaterThanOrEqual(MIN_BOUNDARY_CONTRAST);
});

test("the date and hour selects' borders stand out from their background", async ({
  page,
}) => {
  const hakone = { name: "箱根町", latitude: 35.2326, longitude: 139.1069 };
  await stubApi(page, {
    "/api/places": () => ({ places: [hakone] }),
    "/api/index": () => index({ place: hakone }),
  });
  await page.goto("/search");
  await page.getByRole("searchbox", { name: "地名" }).fill("箱根");
  await page.getByRole("button", { name: "検索" }).click();
  await page.getByRole("button", { name: /箱根町/ }).click();

  const date = await borderContrast(page.getByLabel("日付"));
  const hour = await borderContrast(page.getByLabel("時刻"));

  expect(date).toBeGreaterThanOrEqual(MIN_BOUNDARY_CONTRAST);
  expect(hour).toBeGreaterThanOrEqual(MIN_BOUNDARY_CONTRAST);
});

test("the selected calendar day's border stands out from its background", async ({
  page,
}) => {
  await stubApi(page, {
    "/api/horizon": () => ({
      place,
      days: Array.from({ length: 7 }, (_, i) =>
        index({
          target: {
            type: "day",
            date: new Date(Date.UTC(2026, 10, 20 + i))
              .toISOString()
              .slice(0, 10),
          },
        }),
      ),
    }),
  });
  await page.goto("/calendar");

  const contrast = await borderContrast(
    page
      .getByRole("list", { name: "1週間の指数" })
      .getByRole("button", { pressed: true }),
  );

  expect(contrast).toBeGreaterThanOrEqual(MIN_BOUNDARY_CONTRAST);
});

const ROUTES = [
  "/",
  "/search",
  "/calendar",
  "/details/2026-11-20",
  "/settings",
  "/privacy",
  "/terms",
  "/no-such-page",
];

const WEEK = Array.from({ length: 7 }, (_, i) =>
  index({
    target: {
      type: "day",
      date: new Date(Date.UTC(2026, 10, 20 + i)).toISOString().slice(0, 10),
    },
  }),
);

async function stubWeek(page: Page) {
  await stubApi(page, {
    "/api/index": () => index(),
    "/api/horizon": () => ({ place, days: WEEK }),
  });
}

async function enlargeText(page: Page, percent: number) {
  await page.addInitScript((size) => {
    // Set before the application's deferred script runs, so it starts at this size.
    document.addEventListener("readystatechange", () => {
      document.documentElement.style.fontSize = `${size}%`;
    });
  }, percent);
}

for (const percent of [150, 200]) {
  test(`at 375 pixels wide with text at ${percent} percent, no screen scrolls sideways and the header holds its content`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await enlargeText(page, percent);
    await stubWeek(page);

    for (const path of ROUTES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      const scrollWidth = await page.evaluate(
        () => document.documentElement.scrollWidth,
      );
      expect(scrollWidth, `${path} scroll width`).toBe(375);

      const header = await page.getByRole("banner").evaluate((el) => {
        const box = el.getBoundingClientRect();
        const content = el.firstElementChild?.getBoundingClientRect();
        return {
          fontSize: getComputedStyle(document.documentElement).fontSize,
          headerHeight: box.height,
          contentBottom: content?.bottom ?? 0,
          headerBottom: box.bottom,
          overflowing: el.scrollHeight > el.clientHeight,
        };
      });
      expect(header.fontSize, `${path} root font size`).toBe(
        `${(16 * percent) / 100}px`,
      );
      expect(header.overflowing, `${path} header overflow`).toBe(false);
      expect(
        header.contentBottom,
        `${path} header content`,
      ).toBeLessThanOrEqual(header.headerBottom);
    }
  });

  test(`on the calendar with text at ${percent} percent, Shift+Tab never leaves the focused day under the header`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await enlargeText(page, percent);
    await stubWeek(page);
    await page.goto("/calendar");

    const week = page.getByRole("list", { name: "1週間の指数" });
    expect(
      await page.evaluate(
        () => getComputedStyle(document.documentElement).fontSize,
      ),
    ).toBe(`${(16 * percent) / 100}px`);
    await expect(week.getByRole("button")).toHaveCount(7);
    const afterWeek = page
      .getByRole("region", { name: "選択した日の指数" })
      .getByRole("link", { name: "Open-Meteo" });
    const lastDay = week.getByRole("button").last();
    // The browser scrolls only when the target is out of view, so park the day
    // at the very top of the viewport, where the sticky header covers it.
    await lastDay.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await afterWeek.evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.press("Shift+Tab");

    await expect(lastDay).toBeFocused();
    const top = await lastDay.evaluate((el) => el.getBoundingClientRect().top);
    const headerBottom = await page
      .getByRole("banner")
      .evaluate((el) => el.getBoundingClientRect().bottom);
    expect(top).toBeGreaterThanOrEqual(headerBottom);
  });
}

test("in forced colors mode the selected day and the current page keep an outline", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.UTC(2026, 10, 20 + i)).toISOString().slice(0, 10),
  );
  await stubApi(page, {
    "/api/horizon": () => ({
      place,
      days: dates.map((date) => index({ target: { type: "day", date } })),
    }),
  });

  await page.goto("/calendar");

  const outlineStyle = (locator: ReturnType<Page["locator"]>) =>
    locator.evaluate((el) => getComputedStyle(el).outlineStyle);
  await expect(
    page.getByRole("list", { name: "1週間の指数" }).getByRole("button"),
  ).toHaveCount(7);
  expect(
    await outlineStyle(page.locator('button[aria-pressed="true"]')),
  ).not.toBe("none");
  expect(await outlineStyle(page.locator('a[aria-current="page"]'))).not.toBe(
    "none",
  );
});

test("the interface document and the single-page fallback carry the security headers", async ({
  request,
}) => {
  const today = new Date().toISOString().slice(0, 10);

  for (const path of ["/", `/details/${today}`, "/no-such-page"]) {
    const headers = (await request.get(path)).headers();

    expect(headers["content-security-policy"], path).toBe(
      "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
    );
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headers["permissions-policy"], path).toBe("geolocation=(self)");
  }
});

test("no screen or the consent flow triggers a Content Security Policy violation", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 35.6812, longitude: 139.7671 });
  await stubApi(page, {
    "/api/index": () => index(),
    "/api/horizon": () => ({ place, days: [] }),
    "/api/places": () => ({ places: [] }),
  });
  const violations: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`CSP ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  page.on("console", (message) => {
    if (/Content Security Policy|^CSP /.test(message.text())) {
      violations.push(message.text());
    }
  });
  const today = new Date().toISOString().slice(0, 10);

  for (const path of [
    "/",
    "/search",
    "/calendar",
    `/details/${today}`,
    "/settings",
    "/privacy",
    "/terms",
    "/no-such-page",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }

  await page.goto("/settings");
  await page.getByRole("button", { name: "同意して現在地を利用" }).click();
  await expect(page.getByRole("button", { name: "同意を撤回" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "同意を撤回" }).click();
  await page.getByRole("button", { name: "同意しない" }).click();
  await expect(page.getByText("現在地を使用しない設定です。")).toBeVisible();

  expect(violations).toEqual([]);
});
