import { env } from '../config/env.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// GET /v1/app/version
export const getAppVersion = asyncHandler(async (_req, res) => {
  res.json({
    success: true,
    version: {
      latestVersion: env.appUpdate.latestVersion,
      latestBuildNumber: env.appUpdate.latestBuildNumber,
      minBuildNumber: env.appUpdate.minBuildNumber,
      forceUpdate: env.appUpdate.forceUpdate,
      storeUrl: env.appUpdate.playStoreUrl,
      releaseNotes: env.appUpdate.releaseNotes,
    },
  });
});
