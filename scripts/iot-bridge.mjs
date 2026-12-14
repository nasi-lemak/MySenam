#!/usr/bin/env node
// Legacy command; the separately deployable service now lives in edge/.
import { pathToFileURL } from "node:url";
import { main, reportFailure } from "../edge/src/main.mjs";
export { configOf, controller, desiredLights, jsonClient, readAll, snapshot } from "../edge/src/core.mjs";
export { homeAssistant } from "../edge/src/adapters/home-assistant.mjs";
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(reportFailure);
