# Verification guide

How to run the product for checking a merged feature, in an environment of its own.
Riders use the web interface in a browser. The same server answers `/api/*`.

Run everything in one shell session, from the root of a fresh checkout.
[Bun](https://bun.sh/), Node.js, `curl`, and `lsof` must be on PATH. No credential is needed.

## Start

```bash
bun install --frozen-lockfile
bun run build
work="$(mktemp -d)"
port="$(bun -e 'const s = Bun.serve({ port: 0, fetch: () => new Response() }); console.log(s.port); s.stop(true)')"
bunx vite preview --host 127.0.0.1 --port "$port" --strictPort > "$work/server.log" 2>&1 &
server=$!
echo "$server $port $work"
```

- The operating system picks a free port, and `--strictPort` makes the server fail instead of moving to another one. Never use port 4173, which the end-to-end tests use.
- The server keeps its state only under `.wrangler/` in this checkout, so a fresh checkout starts from a known state.
- Note the three printed values. A later shell session needs them to stop the server.

## Ready, and the instance you started

```bash
for _ in $(seq 1 60); do curl -fsS -o "$work/index.html" "http://127.0.0.1:$port/" 2>/dev/null && break; sleep 0.5; done
cmp "$work/index.html" dist/client/index.html
lsof -nP -t -iTCP:"$port" -sTCP:LISTEN
curl -fsS "http://127.0.0.1:$port/healthcheck"
```

The product is ready, and is the instance just started, when `cmp` prints nothing, `lsof` prints the noted server process, and the last command succeeds.
Otherwise read `$work/server.log`, stop the server, and start again.

## Use

Open `http://127.0.0.1:<port>/` in a browser with a new, empty profile, because the interface keeps places and consent in the browser's storage.

The repository's Playwright starts such a browser with each new context. Install its Chromium once with `bunx playwright install chromium`, keep the script in `$work`, and run it with Bun:

```ts
import { chromium } from "<checkout>/node_modules/@playwright/test/index.mjs";

const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
await page.goto("http://127.0.0.1:<port>/");
console.log(await page.title());
await browser.close();
```

Place search and weather come live from the public Open-Meteo service, which is only read. The values change with the time, and a failure there is a failure of the environment, not of the product.

## Tear down

```bash
pkill -P "$server"
kill "$server"
rm -rf "$work"
lsof -nP -iTCP:"$port" -sTCP:LISTEN
```

The last command prints nothing once the server is gone. `node_modules/`, `dist/`, and `.wrangler/` stay inside the checkout and go away with it.
