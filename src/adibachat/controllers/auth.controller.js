import { env } from '../config/env.js';
import { Otp } from '../models/Otp.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { signToken } from '../utils/token.js';

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function assertPhone(phoneNumber) {
  if (!/^\d{10}$/.test(phoneNumber || '')) {
    throw new ApiError(400, 'Please enter a valid 10-digit mobile number');
  }
}

// POST /v1/auth/send-otp  { phoneNumber }
export const sendOtp = asyncHandler(async (req, res) => {
  const cleanPhone = String(req.body.phoneNumber || '')
    .replace(/\D/g, '')
    .slice(-10);
  assertPhone(cleanPhone);

  const isTestAccount = cleanPhone === '9999999999';
  const code =
    isTestAccount || env.isDev
      ? String(env.devOtp || '1234')
      : String(Math.floor(1000 + Math.random() * 9000));

  await Otp.deleteMany({ phoneNumber: cleanPhone });
  await Otp.create({
    phoneNumber: cleanPhone,
    code,
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });

  console.log(`[OTP] Generated OTP for ${cleanPhone}: ${code}`);

  res.json({
    success: true,
    message: `OTP sent successfully to ${cleanPhone}`,
    ...(isTestAccount || env.isDev ? { devOtp: code } : {}),
  });
});

// POST /v1/auth/verify-otp  { phoneNumber, otp }
export const verifyOtp = asyncHandler(async (req, res) => {
  const cleanPhone = String(req.body.phoneNumber || '')
    .replace(/\D/g, '')
    .slice(-10);
  const { otp } = req.body;
  assertPhone(cleanPhone);

  const record = await Otp.findOne({ phoneNumber: cleanPhone });
  if (!record || record.expiresAt < new Date()) {
    throw new ApiError(400, 'OTP expired. Please request a new one.');
  }
  if (record.attempts >= MAX_ATTEMPTS) {
    await record.deleteOne();
    throw new ApiError(429, 'Too many attempts. Please request a new OTP.');
  }
  if (record.code !== String(otp).trim()) {
    record.attempts += 1;
    await record.save();
    throw new ApiError(400, 'Incorrect OTP');
  }
  await record.deleteOne();

  const user = await User.findOneAndUpdate(
    { phoneNumber: cleanPhone },
    { $setOnInsert: { phoneNumber: cleanPhone } },
    { new: true, upsert: true },
  );

  const token = signToken({ sub: user.id, type: 'user' });
  res.json({ success: true, message: 'Logged in successfully', token, user });
});
