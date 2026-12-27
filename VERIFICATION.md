# Verification guide

How to run the product for checking a merged feature, in an environment of its own.
Riders use the web interface in a browser. The same server answers `/api/*`.

Run every command from the root of a fresh checkout.
[Bun](https://bun.sh/), Node.js, and `lsof` must be on PATH. No credential is needed.

Everything the run writes stays in `node_modules/`, `dist/`, and `.wrangler/` of this checkout, all ignored by Git, so a fresh checkout starts from a known state. Outside it, only Bun and Playwright fill their own download caches, which hold nothing of the product.

## Start

```bash
bun install --frozen-lockfile
bun run build
mkdir -p .wrangler/verify
bun -e 'const s = Bun.serve({ port: 0, fetch: () => new Response() }); console.log(s.port); s.stop(true)' > .wrangler/verify/port
nohup bunx vite preview --host 127.0.0.1 --port "$(cat .wrangler/verify/port)" --strictPort > .wrangler/verify/server.log 2>&1 &
echo $! > .wrangler/verify/pid
```

- The operating system picks a free port, and `--strictPort` makes the server fail instead of moving to another one. Never use port 4173, which the end-to-end tests use.
- The build warns that the `build` option of `wrangler.toml` is ignored. That is expected.

## Ready, and the instance you started

```bash
bun -e '
const url = `http://127.0.0.1:${(await Bun.file(".wrangler/verify/port").text()).trim()}`;
for (let i = 0; i < 60 && !(await fetch(url).catch(() => null))?.ok; i++) await Bun.sleep(500);
const same = (await (await fetch(url)).text()) === (await Bun.file("dist/client/index.html").text());
console.log("page from this build:", same);
// Without a query the API answers 400, which still shows that it runs.
console.log("API:", (await fetch(`${url}/api/places`)).headers.get("content-type"));
'
lsof -nP -t -iTCP:"$(cat .wrangler/verify/port)" -sTCP:LISTEN
cat .wrangler/verify/pid
```

The product is ready, and is the instance just started, when the output says `page from this build: true` and `API: application/json`, and the last two commands print the same process.
Otherwise read `.wrangler/verify/server.log`, tear down, and start again.

## Use

Open `http://127.0.0.1:<port>/` in a browser with a new, empty profile, because the interface keeps places and consent in the browser's storage.

The repository's Playwright starts such a browser with each new context. Install its Chromium once with `bunx playwright install chromium`, write a script such as this one to `.wrangler/verify/use.ts`, and run it with `bun .wrangler/verify/use.ts`:

```ts
import { chromium } from "@playwright/test";

const port = (await Bun.file(".wrangler/verify/port").text()).trim();
const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
await page.goto(`http://127.0.0.1:${port}/`);
console.log(await page.getByRole("heading", { level: 1 }).innerText());
await page.screenshot({ path: ".wrangler/verify/page.png" });
await browser.close();
```

The interface shows `読み込み中...` while it loads, so wait for the element you are checking before you judge the page or take a screenshot.

Place search and weather come live from the public Open-Meteo service, which is only read. The values change with the time, and a failure there is a failure of the environment, not of the product.

## Tear down

```bash
pkill -P "$(cat .wrangler/verify/pid)"
kill "$(cat .wrangler/verify/pid)"
lsof -nP -iTCP:"$(cat .wrangler/verify/port)" -sTCP:LISTEN
```

The last command prints nothing once the server is gone.
