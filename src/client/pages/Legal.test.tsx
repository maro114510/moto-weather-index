import { describe, expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import { renderApp } from "../testing/render";

describe("the privacy policy", () => {
  test("states that the position is sent to this service and the forecast provider, and never kept by the service", () => {
    renderApp("/privacy");

    const text = document.body.textContent ?? "";
    expect(text).toContain("Open-Meteo");
    expect(text).toContain("サーバーに保存しません");
  });

  test("states that a stored position is deleted on the first visit after 24 hours", () => {
    renderApp("/privacy");

    expect(document.body.textContent).toContain(
      "24時間を過ぎた後の最初の訪問時に削除されます",
    );
  });

  test("states that the chosen place stays on the device until the rider chooses another", () => {
    renderApp("/privacy");

    expect(document.body.textContent).toContain(
      "選択した地点は、別の地点を選ぶまでこの端末に保存されます",
    );
  });

  test("gives a contact address", () => {
    renderApp("/privacy");

    expect(screen.getByText(/atsuki\.nohira@stelzen\.dev/)).toBeTruthy();
  });
});

describe("the terms of use", () => {
  test("holds the disclaimer that the index is a reference, not a guarantee", () => {
    renderApp("/terms");

    expect(
      screen.getByText(/正確性・完全性を保証するものではありません/),
    ).toBeTruthy();
  });
});
