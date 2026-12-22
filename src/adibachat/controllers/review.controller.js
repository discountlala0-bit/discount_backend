import { Review } from '../models/Review.js';
import { Shop } from '../models/Shop.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// GET /v1/shops/:id/reviews
export const listShopReviews = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({
    $or: [{ shopId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!shop) throw new ApiError(404, 'Shop not found');

  const reviews = await Review.find({
    $or: [{ shop: shop._id }, { shopId: shop.shopId }],
    status: 'published',
  }).sort({ createdAt: -1 });

  res.json({ success: true, reviews });
});

// POST /v1/shops/:id/reviews  (Customer review)
export const createShopReview = asyncHandler(async (req, res) => {
  const { rating, text } = req.body;
  if (!rating || !text) throw new ApiError(400, 'Rating and review text are required');

  const shop = await Shop.findOne({
    $or: [{ shopId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!shop) throw new ApiError(404, 'Shop not found');

  const reviewId = `REV-${Date.now().toString().slice(-4)}`;
  const review = await Review.create({
    reviewId,
    shop: shop._id,
    shopId: shop.shopId,
    user: req.userId,
    rating: Math.min(5, Math.max(1, Number(rating))),
    text: text.trim(),
    status: 'published',
  });

  // Recalculate shop average rating
  const allReviews = await Review.find({ shop: shop._id, status: 'published' });
  const avg = allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length;
  shop.rating = Math.round(avg * 10) / 10;
  shop.reviewsCount = allReviews.length;
  await shop.save();

  res.status(201).json({ success: true, message: 'Review submitted', review });
});

// PATCH /v1/shopkeeper/reviews/:id/reply
export const replyToReview = asyncHandler(async (req, res) => {
  const { reply } = req.body;
  if (!reply) throw new ApiError(400, 'Reply text is required');

  const review = await Review.findOne({
    $or: [{ reviewId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!review) throw new ApiError(404, 'Review not found');

  review.reply = reply.trim();
  review.repliedAt = new Date();
  await review.save();

  res.json({ success: true, message: 'Reply added', review });
});

// GET /v1/admin/reviews
export const adminListReviews = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = {};
  if (status && status !== 'all') filter.status = status;

  const reviews = await Review.find(filter).sort({ createdAt: -1 }).limit(100);
  res.json({ success: true, reviews });
});

// PATCH /v1/admin/reviews/:id/status
export const adminModerateReview = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!['published', 'flagged', 'hidden'].includes(status)) {
    throw new ApiError(400, 'Invalid status');
  }

  const review = await Review.findOneAndUpdate(
    { $or: [{ reviewId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }] },
    { status },
    { new: true },
  );

  if (!review) throw new ApiError(404, 'Review not found');
  res.json({ success: true, message: `Review status changed to ${status}`, review });
});

// DELETE /v1/admin/reviews/:id
export const adminDeleteReview = asyncHandler(async (req, res) => {
  const review = await Review.findOneAndDelete({
    $or: [{ reviewId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });
  if (!review) throw new ApiError(404, 'Review not found');
  res.json({ success: true, message: 'Review deleted' });
});
