import { Otp } from '../models/Otp.js';
import { User } from '../models/User.js';
import { sendSmsOtp } from '../services/sms.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { signToken } from '../utils/token.js';

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const TEST_LOGIN_PHONE = '9999999999';
const TEST_LOGIN_OTP = '1234';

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

  const isTestAccount = cleanPhone === TEST_LOGIN_PHONE;
  const code = isTestAccount
    ? TEST_LOGIN_OTP
    : String(Math.floor(1000 + Math.random() * 9000));

  await Otp.deleteMany({ phoneNumber: cleanPhone });
  const created = await Otp.create({
    phoneNumber: cleanPhone,
    code,
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });

  if (!isTestAccount) {
    try {
      await sendSmsOtp({ mobile: cleanPhone, otp: code });
    } catch (err) {
      if (created?._id) {
        await Otp.deleteOne({ _id: created._id }).catch(() => {});
      }
      throw err;
    }
    console.log(`[OTP] Sent SMS OTP to ${cleanPhone}`);
  } else {
    console.log(`[OTP] Static test OTP ready for ${cleanPhone}`);
  }

  res.json({
    success: true,
    message: `OTP sent successfully to ${cleanPhone}`,
  });
});

// POST /v1/auth/verify-otp  { phoneNumber, otp }
export const verifyOtp = asyncHandler(async (req, res) => {
  const cleanPhone = String(req.body.phoneNumber || '')
    .replace(/\D/g, '')
    .slice(-10);
  const { otp } = req.body;
  assertPhone(cleanPhone);

  const cleanOtp = String(otp ?? '').trim();
  const isTestValid =
    cleanPhone === TEST_LOGIN_PHONE && cleanOtp === TEST_LOGIN_OTP;

  if (isTestValid) {
    await Otp.deleteMany({ phoneNumber: cleanPhone });
  } else {
    const record = await Otp.findOne({ phoneNumber: cleanPhone });
    if (!record || record.expiresAt < new Date()) {
      throw new ApiError(400, 'OTP expired. Please request a new one.');
    }
    if (record.attempts >= MAX_ATTEMPTS) {
      await record.deleteOne();
      throw new ApiError(429, 'Too many attempts. Please request a new OTP.');
    }
    if (record.code !== cleanOtp) {
      record.attempts += 1;
      await record.save();
      throw new ApiError(400, 'Incorrect OTP');
    }
    await record.deleteOne();
  }

  const user = await User.findOneAndUpdate(
    { phoneNumber: cleanPhone },
    { $setOnInsert: { phoneNumber: cleanPhone } },
    { new: true, upsert: true },
  );

  const token = signToken({ sub: user.id, type: 'user' });
  res.json({ success: true, message: 'Logged in successfully', token, user });
});
