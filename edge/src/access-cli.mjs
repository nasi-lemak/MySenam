import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { accessConfig, accessAuthorizer, dispatchAccess } from "./access.mjs";

export async function readRequest(stream) {
  const chunks = [];
  let size = 0;
  const timeout = setTimeout(() => stream.destroy(Error("input-timeout")), 2000);
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > 2048) throw Error("input-size");
      chunks.push(bytes);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { clearTimeout(timeout); }
}
export async function main(args = process.argv.slice(2)) {
  // Exactly one decision per process, never a credential on argv or in logs.
  if (args.length !== 1 || process.stdin.isTTY) throw Error("entry-usage");
  const config = accessConfig(JSON.parse(await readFile(args[0], "utf8")));
  const input = await readRequest(process.stdin);
  const result = await dispatchAccess(accessAuthorizer(config), input);
  process.stdout.write(JSON.stringify(result) + "\n");
  // Anything but a grant (or an accepted exit report) is a failure to the caller too, so a shell integration fails secure.
  if (result.allow !== true && result.reported !== true) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    process.stdout.write('{"allow":false,"reason":"unavailable"}\n');
    process.exitCode = 1;
  });
}
