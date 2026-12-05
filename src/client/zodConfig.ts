import { z } from "zod";

// Zod compiles object schemas with `new Function`, and the Content Security
// Policy forbids that. It must run before any schema is built, so main.tsx
// imports this module first.
z.config({ jitless: true });
