import { describe, expect, spyOn, test } from "bun:test";
import { Hono } from "hono";
import { requestId } from "hono/request-id";
import type { AppEnv } from "../../types/env";
import { errorHandler } from "../errorHandler";
import { loggingMiddleware } from "./logging";

const CLIENT_IP = "203.0.113.7";
const FORWARDED_IP = "198.51.100.23";
const USER_AGENT = "PrivacyProbe/9.9";

type LogEntry = { message: string; context: Record<string, unknown> };

function createTestApp() {
  const app = new Hono<AppEnv>();
  app.use("*", requestId());
  app.use("*", loggingMiddleware);
  app.onError(errorHandler);
  app.get("/ok", (c) => c.json({ ok: true }));
  app.get("/boom", () => {
    throw new Error("boom");
  });
  return app;
}

async function requestAndCaptureLogs(path: string) {
  const lines: string[] = [];
  const record = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  const spies = (["error", "warn", "info", "log"] as const).map((level) =>
    spyOn(console, level).mockImplementation(record),
  );

  try {
    const res = await createTestApp().request(`http://localhost${path}`, {
      headers: {
        "cf-connecting-ip": CLIENT_IP,
        "x-forwarded-for": FORWARDED_IP,
        "user-agent": USER_AGENT,
      },
    });
    return {
      status: res.status,
      lines,
      entries: lines.map((line) => JSON.parse(line) as LogEntry),
    };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

describe("loggingMiddleware", () => {
  test("writes no ip or userAgent field to the request and response logs of a successful call", async () => {
    const { status, lines, entries } = await requestAndCaptureLogs("/ok");

    expect(status).toBe(200);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    for (const entry of entries) {
      expect(Object.keys(entry.context)).not.toContain("ip");
      expect(Object.keys(entry.context)).not.toContain("userAgent");
    }
    const emitted = lines.join("\n");
    expect(emitted).not.toContain(CLIENT_IP);
    expect(emitted).not.toContain(FORWARDED_IP);
    expect(emitted).not.toContain(USER_AGENT);
  });

  test("writes no ip or userAgent field to any log of a call that fails", async () => {
    const { status, lines, entries } = await requestAndCaptureLogs("/boom");

    expect(status).toBe(500);
    expect(entries.length).toBeGreaterThanOrEqual(3);
    for (const entry of entries) {
      expect(Object.keys(entry.context)).not.toContain("ip");
      expect(Object.keys(entry.context)).not.toContain("userAgent");
    }
    const emitted = lines.join("\n");
    expect(emitted).not.toContain(CLIENT_IP);
    expect(emitted).not.toContain(FORWARDED_IP);
    expect(emitted).not.toContain(USER_AGENT);
  });

  test("keeps the request ID, method, path, status code, and duration in the logs", async () => {
    const { entries } = await requestAndCaptureLogs("/ok");

    const request = entries.find(
      (entry) => entry.context.operation === "api_request",
    );
    const response = entries.find(
      (entry) => entry.context.operation === "api_response",
    );

    expect(request?.context).toMatchObject({
      requestId: expect.any(String),
      method: "GET",
      path: "/ok",
    });
    expect(response?.context).toMatchObject({
      requestId: expect.any(String),
      method: "GET",
      path: "/ok",
      statusCode: 200,
      duration: expect.any(Number),
      responseSize: expect.any(String),
    });
  });
});
