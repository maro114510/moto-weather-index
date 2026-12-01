# AGENTS

This file defines the minimum working rules for coding agents in this repository.

## Scope
- This is the single source of truth for agent behavior in this repo.
- `CLAUDE.md` only imports this file (`@AGENTS.md`). Put every instruction here, not in `CLAUDE.md`.

## Project
- Moto Weather Index API: calculates motorcycle touring comfort indices (0-100) from real-time weather data. It runs on Cloudflare Workers with D1 (SQLite) and a KV cache.
- Stack: Hono (`OpenAPIHono` with `@hono/zod-openapi`), Bun, Biome 2 (`.biomerc.json`), and Zod at all boundaries (request params, API responses).
- All tasks are defined in `Taskfile.yaml`; run `task -l` to list them.

## Workflow
- Make focused, minimal changes that solve the requested task.
- Do not restate architecture or code behavior that is already clear from source.
- Prefer existing patterns in `src/domain`, `src/usecase`, `src/infra`, and `src/interface`.
- Dependencies point only from outer to inner layers (`interface` / `infra` → `usecase` → `domain`). Put new domain logic in `src/domain` and external integrations in `src/infra`.
- `src/di/` holds the factory functions that wire the Cloudflare environment bindings to the layers.
- Errors are converted to one consistent JSON format by the global error handler (`src/interface/errorHandler.ts`). Do not return custom error responses from individual handlers.
- Place tests next to the source as `*.test.ts`, or under `tests/`.

## Validation
- Run `task lint` after changes.
- Run `task test` after changes.
- `task lint:fix` applies lint fixes. `task ci:post-check` runs the CI-equivalent checks: lint, plus tests only when `WEATHERAPI_KEY` is set.
- If tests require external credentials, set `WEATHERAPI_KEY` before running.

## Safety
- Never commit or log secrets.
- Avoid destructive Git operations unless explicitly requested.

## Completion
- A task is done only when `task lint` and `task test` pass locally, or when blocked by missing required secrets and that blocker is reported.
