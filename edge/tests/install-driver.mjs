// Runs the update installer in its own process for tests/update-install.test.mjs and ends the process
// abruptly (no cleanup, as a power cut or SIGKILL would) at the named point: locked, staging,
// staged, state-temp or recorded. Not a test file and not part of a release.
import { main } from "../update/install.mjs";
const [root, crashAt, ...args] = process.argv.slice(2);
await main(args, { root, owner: process.getuid(), at: point => { if (point === crashAt) process.exit(70); } })
  .catch(e => { console.error(e.message); process.exitCode = 1; });
