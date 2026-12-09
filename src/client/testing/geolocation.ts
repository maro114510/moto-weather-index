/**
 * Replaces the browser's geolocation with one that answers as the test says,
 * and counts how often the application asked.
 */
export function stubGeolocation(
  answer: { latitude: number; longitude: number } | { code: number },
) {
  const calls = { count: 0 };
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition(
        ok: (p: { coords: object }) => void,
        fail: (e: { code: number }) => void,
      ) {
        calls.count += 1;
        if ("code" in answer) fail({ code: answer.code });
        else ok({ coords: answer });
      },
    },
  });
  return calls;
}
