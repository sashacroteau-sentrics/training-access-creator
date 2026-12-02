import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
process.env.NEXT_TELEMETRY_DISABLED ??= "1";
try {
  writeFileSync(".dev.vars",
    "PORTAL_OWNER_EMAIL=seedy@sites.test\nLMS_VAULT_KEY=" + randomBytes(32).toString("base64") + "\n",
    { flag: "wx", mode: 0o600 });
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}
const args = process.argv.slice(2);
const port = args.some(arg => arg === "--port" || arg.startsWith("--port=")) ? [] : ["--port","4190"];
process.argv = [process.execPath, fileURLToPath(new URL("./run-framework.mjs", import.meta.url)),
  "dev", "--hostname", "127.0.0.1", ...port, ...args];
await import("./run-framework.mjs");
