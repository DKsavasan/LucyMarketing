import type { PlatformDefinition } from "../base/index.ts";
import { config } from "./config.ts";
import { errorResponse, idFormat, readError, readStatus, readStep, sampleAccount, setStatus, statusCalls, stepResponse, updateEntity, writeStatus } from "./objects.ts";
import { pageRequest, readReport, reportCalls, writeReport } from "./report.ts";
import { buildRequests, checkRequest } from "./requests.ts";

export const tiktok: PlatformDefinition = {
  config, idFormat, sampleAccount, buildRequests, checkRequest, stepResponse, readStep, setStatus, updateEntity, statusCalls, writeStatus, readStatus,
  reportCalls, pageRequest, writeReport, readReport, errorResponse, readError,
};
