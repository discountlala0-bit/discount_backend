import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Sends an OTP SMS via the APITXT gateway (`APITXT_URL` / `APITXT_AUTH_KEY`).
 * @param {Object} params
 * @param {string} params.mobile - 10-digit Indian mobile number or `91...`
 * @param {string} params.otp - Numeric OTP code
 */
export async function sendSmsOtp({ mobile, otp }) {
  const url = env.apitxt.url;
  const authkey = env.apitxt.authKey;

  if (!url || !authkey) {
    throw new ApiError(
      500,
      'SMS Gateway configuration missing (APITXT_URL or APITXT_AUTH_KEY missing in .env)',
    );
  }

  let cleanMobile = String(mobile || '').replace(/\D/g, '');
  if (cleanMobile.length === 10) {
    cleanMobile = `91${cleanMobile}`;
  }

  const params = new URLSearchParams();
  params.append('authkey', authkey);
  params.append('mobile', cleanMobile);
  params.append('otp', String(otp));

  let response;
  let data = null;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const text = await response.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
  } catch (err) {
    console.error('APITXT sendOTP network failure:', err.message);
    throw new ApiError(500, `Failed to send SMS OTP: ${err.message}`);
  }

  if (
    response.ok &&
    data &&
    (data.status === 'success' || data.status === 200 || data.type === 'success')
  ) {
    return data;
  }

  const errorMessage =
    data?.message || data?.error || `Failed to send OTP via SMS provider (${response.status})`;
  console.error('APITXT API returned failure response:', response.status, data);
  throw new ApiError(500, `SMS Gateway Error: ${errorMessage}`);
}
