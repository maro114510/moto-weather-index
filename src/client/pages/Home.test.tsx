import {
  afterEach,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  test,
} from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { completeIndex, incompleteIndex } from "../testing/fixtures";
import { stubGeolocation } from "../testing/geolocation";
import { installFakeApi, json } from "../testing/network";
import { renderApp } from "../testing/render";

const fake = installFakeApi();
const user = userEvent.setup({ delay: null });

beforeEach(() => {
  setSystemTime(new Date("2026-11-20T02:30:00Z"));
  fake.answer(() => json(completeIndex()));
});
afterEach(() => setSystemTime());

describe("the home screen", () => {
  test("shows the index for Tokyo now when no place was ever chosen", async () => {
    renderApp("/");

    expect(await screen.findByLabelText("ツーリング指数")).toBeTruthy();
    const url = fake.requests[0];
    expect(url.pathname).toBe("/api/index");
    expect(url.searchParams.get("lat")).toBe("35.6812");
    expect(url.searchParams.get("lon")).toBe("139.7671");
    expect(url.searchParams.has("date")).toBe(false);
  });

  test("describes the index by weather conditions only, without road safety", () => {
    renderApp("/");

    const description = screen.getByText(/ツーリングの快適さを0から100/);
    expect(description.textContent).toContain("天気");
    expect(description.textContent).not.toContain("道路");
  });

  test("shows loading before the index arrives", () => {
    renderApp("/");

    expect(screen.getByRole("status").textContent).toContain("読み込み中");
  });

  test("names the factors the source did not return and the lower confidence", async () => {
    fake.answer(() => json(incompleteIndex()));
    renderApp("/");

    const missing = await screen.findByRole("list", {
      name: "取得できなかった要素",
    });
    expect(missing.textContent).toContain("UV指数");
    expect(missing.textContent).toContain("大気質");
    expect(screen.getByText("信頼度 中")).toBeTruthy();
  });

  test("shows the Japanese message and loads again on retry after a failure", async () => {
    fake.answer(() => json({ error: "Weather data is unavailable" }, 404));
    renderApp("/");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "この場所の天気情報を取得できませんでした",
    );

    fake.answer(() => json(completeIndex()));
    await user.click(screen.getByRole("button", { name: "再読み込み" }));

    expect(await screen.findByLabelText("ツーリング指数")).toBeTruthy();
  });

  test("keeps focus inside the page while retrying a failure and after the index arrives", async () => {
    fake.answer(() => json({ error: "Weather data is unavailable" }, 404));
    renderApp("/");
    await screen.findByRole("alert");

    fake.answer(() => json(completeIndex()));
    await user.click(screen.getByRole("button", { name: "再読み込み" }));
    expect(document.activeElement).not.toBe(document.body);

    await screen.findByLabelText("ツーリング指数");
    expect(document.activeElement).not.toBe(document.body);
  });

  test("links to the search, the week, and today's details", async () => {
    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    const hrefs = (name: string) =>
      screen.getAllByRole("link", { name }).map((a) => a.getAttribute("href"));
    expect(hrefs("指定して見る")).toEqual(["/search"]);
    expect(hrefs("週間をチェック")).toEqual(["/calendar"]);
    expect(hrefs("内訳を見る")).toEqual(["/details/2026-11-20"]);
  });
});

describe("the current-location consent on the home screen", () => {
  test("offers the choice while consent is unset and shows the index for the position once granted", async () => {
    stubGeolocation({ latitude: 35.6812361234, longitude: 139.7671254567 });
    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    await user.click(
      screen.getByRole("button", { name: "同意して現在地を利用" }),
    );

    await waitFor(() =>
      expect(fake.requests.at(-1)?.searchParams.get("lat")).toBe("35.68"),
    );
    expect(fake.requests.at(-1)?.searchParams.get("lon")).toBe("139.77");
    expect(fake.requests.at(-1)?.searchParams.get("name")).toBe("現在地");
  });

  test("offers no choice once the rider declined", async () => {
    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    await user.click(screen.getByRole("button", { name: "同意しない" }));

    expect(
      screen.queryByRole("button", { name: "同意して現在地を利用" }),
    ).toBeNull();
  });

  test("moves focus to the page heading when granting removes the focused button", async () => {
    stubGeolocation({ latitude: 34.6937, longitude: 135.5023 });
    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    await user.click(
      screen.getByRole("button", { name: "同意して現在地を利用" }),
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "同意して現在地を利用" }),
      ).toBeNull(),
    );
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "ツーリング日和指数" }),
    );
  });

  test("keeps focus on the grant button when the location could not be used", async () => {
    stubGeolocation({ code: 1 });
    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    await user.click(
      screen.getByRole("button", { name: "同意して現在地を利用" }),
    );

    await screen.findByRole("alert");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "同意して現在地を利用" }),
    );
  });

  test("moves focus to the page heading when declining removes the focused button", async () => {
    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    await user.click(screen.getByRole("button", { name: "同意しない" }));

    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "ツーリング日和指数" }),
    );
  });
});

describe("opening home after the stored position expired", () => {
  const expiredLocation = () => {
    window.localStorage.setItem("mwi.consent", JSON.stringify("granted"));
    window.localStorage.setItem("mwi.source", JSON.stringify("current"));
    window.localStorage.setItem(
      "mwi.location",
      JSON.stringify({
        latitude: 34.6937,
        longitude: 135.5023,
        savedAt: Date.now() - 25 * 60 * 60 * 1000,
      }),
    );
  };

  test("acquires the position once without a click and shows the index for it", async () => {
    expiredLocation();
    const calls = stubGeolocation({ latitude: 43.0618, longitude: 141.3545 });

    renderApp("/");

    await waitFor(() =>
      expect(fake.requests.at(-1)?.searchParams.get("lat")).toBe("43.06"),
    );
    expect(fake.requests.at(-1)?.searchParams.get("name")).toBe("現在地");
    expect(calls.count).toBe(1);
  });

  test("shows the reason and a button that acquires the position again when the acquisition fails", async () => {
    expiredLocation();
    stubGeolocation({ code: 1 });
    renderApp("/");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("位置情報の利用が許可されませんでした");
    const update = screen.getByRole("button", { name: "現在地を更新" });

    stubGeolocation({ latitude: 43.0618, longitude: 141.3545 });
    await user.click(update);

    await waitFor(() =>
      expect(fake.requests.at(-1)?.searchParams.get("lat")).toBe("43.06"),
    );
    expect(screen.queryByRole("button", { name: "現在地を更新" })).toBeNull();
  });

  test("shows no reason and no update button while the position is still valid", async () => {
    expiredLocation();
    window.localStorage.setItem(
      "mwi.location",
      JSON.stringify({
        latitude: 34.6937,
        longitude: 135.5023,
        savedAt: Date.now() - 60 * 60 * 1000,
      }),
    );
    stubGeolocation({ code: 1 });
    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    expect(screen.queryByRole("button", { name: "現在地を更新" })).toBeNull();
  });

  test("acquires nothing for a rider who chose a searched place last", async () => {
    window.localStorage.setItem("mwi.consent", JSON.stringify("granted"));
    window.localStorage.setItem(
      "mwi.place",
      JSON.stringify({
        name: "箱根町",
        latitude: 35.2326,
        longitude: 139.1069,
      }),
    );
    const calls = stubGeolocation({ latitude: 43.0618, longitude: 141.3545 });

    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    expect(calls.count).toBe(0);
    expect(fake.requests.at(-1)?.searchParams.get("lat")).toBe("35.2326");
  });

  test("acquires nothing while consent is unset or declined", async () => {
    const calls = stubGeolocation({ latitude: 43.0618, longitude: 141.3545 });
    window.localStorage.setItem("mwi.source", JSON.stringify("current"));
    window.localStorage.setItem("mwi.consent", JSON.stringify("declined"));

    renderApp("/");
    await screen.findByLabelText("ツーリング指数");

    expect(calls.count).toBe(0);
  });
});
