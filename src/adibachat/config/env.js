import { getDecodedSecrets } from './secrets.js';

// Isolated AdiBachat configuration.
// Uses ADIBACHAT_* environment variables if present, otherwise decodes bundled module config at runtime.
const secrets = getDecodedSecrets();

const razorpayKeyId = process.env.ADIBACHAT_RAZORPAY_KEY_ID || secrets.razorpay?.keyId || '';
const razorpayKeySecret =
  process.env.ADIBACHAT_RAZORPAY_KEY_SECRET || secrets.razorpay?.keySecret || '';

const apitxtUrl = (
  process.env.APITXT_URL ||
  process.env.ADIBACHAT_APITXT_URL ||
  secrets.apitxt?.url ||
  ''
).trim();
const apitxtAuthKey = (
  process.env.APITXT_AUTH_KEY ||
  process.env.ADIBACHAT_APITXT_AUTH_KEY ||
  secrets.apitxt?.authKey ||
  ''
).trim();

const cloudinaryCloudName =
  process.env.ADIBACHAT_CLOUDINARY_CLOUD_NAME || secrets.cloudinary?.cloudName || '';
const cloudinaryApiKey =
  process.env.ADIBACHAT_CLOUDINARY_API_KEY || secrets.cloudinary?.apiKey || '';
const cloudinaryApiSecret =
  process.env.ADIBACHAT_CLOUDINARY_API_SECRET || secrets.cloudinary?.apiSecret || '';

export const env = {
  port: Number(process.env.ADIBACHAT_PORT) || 5000,
  nodeEnv: process.env.ADIBACHAT_NODE_ENV || 'development',
  isDev: (process.env.ADIBACHAT_NODE_ENV || 'development') === 'development',
  mongoUri: process.env.ADIBACHAT_MONGODB_URI || secrets.mongoUri,
  jwtSecret: process.env.ADIBACHAT_JWT_SECRET || secrets.jwtSecret,
  jwtExpiresIn: process.env.ADIBACHAT_JWT_EXPIRES_IN || secrets.jwtExpiresIn || '1825d',
  adminEmail: String(
    process.env.ADIBACHAT_ADMIN_EMAIL || secrets.adminEmail || 'admin@adibachat.com',
  ).trim(),
  adminPassword: String(
    process.env.ADIBACHAT_ADMIN_PASSWORD || secrets.adminPassword || 'change-me',
  ),
  corsOrigins: (process.env.ADIBACHAT_CORS_ORIGINS || secrets.corsOrigins || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  devOtp: process.env.ADIBACHAT_DEV_OTP || secrets.devOtp || '1234',
  adminAuthDisabled: false,
  razorpay: {
    keyId: razorpayKeyId,
    keySecret: razorpayKeySecret,
    webhookSecret:
      process.env.ADIBACHAT_RAZORPAY_WEBHOOK_SECRET || secrets.razorpay?.webhookSecret || '',
    enabled: Boolean(razorpayKeyId && razorpayKeySecret),
  },
  cloudinary: {
    cloudName: cloudinaryCloudName,
    folder: process.env.ADIBACHAT_CLOUDINARY_FOLDER || secrets.cloudinary?.folder || 'adibachat',
    apiKey: cloudinaryApiKey,
    apiSecret: cloudinaryApiSecret,
    enabled: Boolean(cloudinaryCloudName && cloudinaryApiKey && cloudinaryApiSecret),
  },
  appUpdate: {
    latestVersion: process.env.ADIBACHAT_APP_LATEST_VERSION || '1.0.0',
    latestBuildNumber: Number(process.env.ADIBACHAT_APP_LATEST_BUILD) || 1,
    minBuildNumber: Number(process.env.ADIBACHAT_APP_MIN_BUILD) || 1,
    forceUpdate: process.env.ADIBACHAT_APP_FORCE_UPDATE === 'true',
    playStoreUrl:
      process.env.ADIBACHAT_APP_PLAY_STORE_URL ||
      'https://play.google.com/store/apps/details?id=com.user.adibachatuser',
    releaseNotes:
      process.env.ADIBACHAT_APP_RELEASE_NOTES ||
      'Performance improvements, bug fixes, and new offers!',
  },
  apitxt: {
    url: apitxtUrl,
    authKey: apitxtAuthKey,
    enabled: Boolean(apitxtUrl && apitxtAuthKey),
  },
};
