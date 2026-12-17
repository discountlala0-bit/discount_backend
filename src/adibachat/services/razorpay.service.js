import crypto from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Service to handle Razorpay Payments.
 * Operates in live mode if credentials are set in .env, otherwise
 * runs in a graceful development/sandbox mock mode.
 */
class RazorpayService {
  constructor() {
    this.keyId = env.razorpay.keyId;
    this.keySecret = env.razorpay.keySecret;
    this.isEnabled = env.razorpay.enabled;
  }

  /**
   * Create an order for subscription plans or dues
   * @param {Object} options
   * @param {number} options.amountInRupees
   * @param {string} options.receipt
   * @param {Object} [options.notes]
   */
  async createOrder({ amountInRupees, receipt, notes = {} }) {
    const amountInPaise = Math.round(amountInRupees * 100);

    // If live credentials are provided, invoke Razorpay API
    if (this.isEnabled) {
      try {
        const auth = Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64');
        const response = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountInPaise,
            currency: 'INR',
            receipt: receipt || `rcpt_${Date.now()}`,
            notes,
          }),
        });

        if (!response.ok) {
          const err = await response.json().catch(() => ({}));
          throw new Error(err.error?.description || `Razorpay order failed with status ${response.status}`);
        }

        const data = await response.json();
        return {
          id: data.id,
          amount: data.amount,
          currency: data.currency,
          receipt: data.receipt,
          status: data.status,
          keyId: this.keyId,
          isMock: false,
        };
      } catch (err) {
        console.warn('[Razorpay] Live order creation failed, falling back to mock:', err.message);
      }
    }

    // Fallback Mock Mode (when keys are not provided or dev preview)
    const mockOrderId = `order_mock_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    return {
      id: mockOrderId,
      amount: amountInPaise,
      currency: 'INR',
      receipt: receipt || `rcpt_mock_${Date.now()}`,
      status: 'created',
      keyId: this.keyId || 'rzp_test_adibachat_mock',
      isMock: true,
      message: 'Razorpay running in mock/demo mode. Provide RAZORPAY_KEY_ID in .env for live mode.',
    };
  }

  /**
   * Verify signature returned by Razorpay Checkout
   * @param {Object} params
   * @param {string} params.orderId
   * @param {string} params.paymentId
   * @param {string} params.signature
   */
  verifySignature({ orderId, paymentId, signature }) {
    if (!this.isEnabled || String(orderId || '').startsWith('order_mock_')) {
      return Boolean(paymentId || signature || !this.isEnabled);
    }

    if (!orderId || !paymentId || !signature) {
      return false;
    }

    const expectedSignature = crypto
      .createHmac('sha256', this.keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const a = Buffer.from(expectedSignature, 'utf8');
    const b = Buffer.from(String(signature), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}

export const razorpayService = new RazorpayService();
