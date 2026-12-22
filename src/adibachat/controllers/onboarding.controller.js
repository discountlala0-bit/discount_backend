import { asyncHandler } from '../utils/asyncHandler.js';

// GET /v1/onboarding/data
export const getOnboardingData = asyncHandler(async (_req, res) => {
  const items = [
    {
      title: 'Save on Every Order',
      description: 'Get exclusive daily discounts and cashback from verified nearby stores in your city.',
      icon: 'tag',
    },
    {
      title: 'Instant QR Counter Pass',
      description: 'Show your redemption QR code at the checkout counter and get instant flat discounts on your bill.',
      icon: 'qr',
    },
    {
      title: 'Scratch & Win Cashback',
      description: 'Earn a scratch card on every shopping trip and transfer real cash directly to your UPI wallet.',
      icon: 'wallet',
    },
  ];

  res.json({
    success: true,
    items,
  });
});
