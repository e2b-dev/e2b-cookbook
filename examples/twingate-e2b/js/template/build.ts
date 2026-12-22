import "dotenv/config";
import { Template, defaultBuildLogger } from "e2b";
import { TEMPLATE_NAME, twingateTemplate } from "./template";

// To update the Client, add `skipCache: true`. Otherwise, E2B reuses the cached install step.
const buildInfo = await Template.build(twingateTemplate, TEMPLATE_NAME, {
  onBuildLogs: defaultBuildLogger(),
});
console.log(`built template ${TEMPLATE_NAME}:`, buildInfo);
