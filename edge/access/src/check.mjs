import { readFile } from "node:fs/promises";
import { createReviewer } from "./client.mjs";

// Local one-shot adapter. No HTTP listener or interactive echo. Credentials are
// accepted only through a private pipe, never argv or config.
async function main() {
  if (process.argv.length !== 3 || process.stdin.isTTY) throw Error("access-usage");
  const raw = JSON.parse(await readFile(process.argv[2], "utf8"));
  const review = createReviewer(raw, process.env);
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 1024) throw Error("access-input-limit");
    chunks.push(chunk);
  }
  const result = await review(Buffer.concat(chunks).toString("utf8"));
  console.log(JSON.stringify(result));
  if (result.decision !== "eligible") process.exitCode = 1;
}
main().catch(() => {
  console.error("Access preview unavailable; refer to staff. No credentials printed.");
  process.exitCode = 1;
});
