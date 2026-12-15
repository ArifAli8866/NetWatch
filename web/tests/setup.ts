import { createRequire } from "node:module";

// Next.js's "server-only" package throws outside RSC bundlers; stub it once for Node tests.
const require = createRequire(import.meta.url);
const serverOnly = require.resolve("server-only");
require.cache[serverOnly] = {
  id: serverOnly,
  filename: serverOnly,
  loaded: true,
  exports: {},
} as NodeJS.Module;
