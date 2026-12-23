import { Router } from 'express';
import * as admin from '../controllers/admin.controller.js';
import * as appConfig from '../controllers/app.controller.js';
import * as applications from '../controllers/application.controller.js';
import * as auth from '../controllers/auth.controller.js';
import * as banner from '../controllers/banner.controller.js';
import * as category from '../controllers/category.controller.js';
import * as coupon from '../controllers/coupon.controller.js';
import * as due from '../controllers/due.controller.js';
import * as home from '../controllers/home.controller.js';
import * as notification from '../controllers/notification.controller.js';
import * as onboarding from '../controllers/onboarding.controller.js';
import * as plan from '../controllers/plan.controller.js';
import * as redemption from '../controllers/redemption.controller.js';
import * as review from '../controllers/review.controller.js';
import * as reward from '../controllers/reward.controller.js';
import * as shop from '../controllers/shop.controller.js';
import * as support from '../controllers/support.controller.js';
import * as upload from '../controllers/upload.controller.js';
import * as user from '../controllers/user.controller.js';
import { optionalUser, requireAdmin, requireUser } from '../middleware/auth.js';

const router = Router();

// ============================================================================
// 1. APP ENTRY & ONBOARDING (Mobile App)
// ============================================================================
router.get('/onboarding/data', onboarding.getOnboardingData);
router.get('/app/version', appConfig.getAppVersion);
router.get('/home/feed', optionalUser, home.getHomeFeed);
router.get('/banners', banner.listBanners);

// ============================================================================
// 2. AUTHENTICATION (Mobile App)
// ============================================================================
router.post('/auth/send-otp', auth.sendOtp);
router.post('/auth/verify-otp', auth.verifyOtp);

// ============================================================================
// 3. USER PROFILE & SAVINGS (Mobile App)
// ============================================================================
router.get('/user/profile', requireUser, user.getProfile);
router.patch('/user/profile', requireUser, user.updateProfile);
router.post('/user/fcm-token', requireUser, user.registerFcmToken);
router.delete('/user/fcm-token', requireUser, user.unregisterFcmToken);
router.get('/user/coupons', requireUser, redemption.getMyPasses);
router.get('/user/savings', requireUser, redemption.getMySavingsAndHistory);

// ============================================================================
// 4. REWARDS, SCRATCH CARDS & WALLET CASHBACK (Mobile App)
// ============================================================================
router.get('/rewards/cards', requireUser, reward.getMyCards);
router.post('/rewards/cards/:id/scratch', requireUser, reward.scratchCard);
router.get('/rewards/wallet', requireUser, reward.getWallet);
router.post('/rewards/withdraw', requireUser, reward.requestWithdraw);
router.get('/rewards/referral', requireUser, reward.getReferralInfo);
router.post('/rewards/referral/apply', requireUser, reward.applyReferralCode);

// ============================================================================
// 5. NOTIFICATIONS (Mobile App)
// ============================================================================
router.get('/notifications', optionalUser, notification.getMyNotifications);
router.patch('/notifications/read-all', optionalUser, notification.markAllAsRead);
router.patch('/notifications/:id/read', optionalUser, notification.markAsRead);

// ============================================================================
// 6. PUBLIC DISCOVERY (Home, Explore, Search, Details)
// ============================================================================
router.get('/shops', shop.listShops);
router.get('/shops/nearby-map', shop.getNearbyMapShops);
router.get('/shops/featured', shop.getFeaturedShops);
router.get('/shops/:id', shop.getShopById);
router.get('/shops/:id/reviews', review.listShopReviews);

router.get('/categories', category.listCategories);
router.get('/categories/:slug', category.getCategoryBySlug);

router.get('/coupons', coupon.listTrendingCoupons);
router.get('/coupons/:id', coupon.getCouponDetails);

router.get('/plans', plan.listPlans);

// ============================================================================
// 7. CUSTOMER ACTIONS (Claim Coupon, Write Review, Support)
// ============================================================================
router.post('/coupons/:id/claim', requireUser, redemption.claimCoupon);
router.get('/coupons/pass/:id/status', requireUser, redemption.getPassStatus);
router.post('/shops/:id/reviews', requireUser, review.createShopReview);
router.post('/support/tickets', requireUser, support.createTicket);
router.get('/support/tickets/me', requireUser, support.getMyTickets);

// ============================================================================
// 8. SHOPKEEPER ONBOARDING & APPLICATION
// ============================================================================
router.post('/shopkeeper/applications', requireUser, applications.createApplication);
router.get('/shopkeeper/applications/me', requireUser, applications.getMyApplication);

// ============================================================================
// 9. SHOPKEEPER DASHBOARD & OPERATIONS
// ============================================================================
router.get('/shopkeeper/me/shop', requireUser, shop.getMyShop);
router.patch('/shopkeeper/me/shop', requireUser, shop.updateMyShop);
router.get('/shopkeeper/dashboard', requireUser, shop.getShopDashboardStats);
router.get('/shopkeeper/redemptions', requireUser, shop.getShopRedemptions);
router.get('/shopkeeper/customers', requireUser, shop.getShopCustomers);
router.get('/shopkeeper/analytics', requireUser, shop.getShopAnalytics);

// Shopkeeper Coupons
router.get('/shopkeeper/coupons', requireUser, coupon.getMyShopCoupons);
router.post('/shopkeeper/coupons', requireUser, coupon.createShopCoupon);
router.patch('/shopkeeper/coupons/:id', requireUser, coupon.updateShopCoupon);
router.patch('/shopkeeper/coupons/:id/toggle', requireUser, coupon.toggleCouponStatus);
router.delete('/shopkeeper/coupons/:id', requireUser, coupon.deleteShopCoupon);

// Counter QR Verification & Redemption
router.post('/shopkeeper/redemptions/verify-pass', requireUser, redemption.verifyPass);
router.post('/shopkeeper/redemptions/confirm', requireUser, redemption.confirmRedemption);

// Subscriptions & Razorpay Payment Integration
router.post('/shopkeeper/plans/upgrade-order', requireUser, plan.createUpgradeOrder);
router.post('/shopkeeper/plans/verify-payment', requireUser, plan.verifyUpgradePayment);

// Dues & Commission Settlements
router.get('/shopkeeper/dues', requireUser, due.getShopDues);
router.post('/shopkeeper/dues/pay-order', requireUser, due.createShopDuePayOrder);
router.post('/shopkeeper/dues/confirm-payment', requireUser, due.confirmShopDuePayment);
router.post('/shopkeeper/dues/:id/pay-order', requireUser, due.createDuePayOrder);
router.post('/shopkeeper/dues/:id/confirm-payment', requireUser, due.confirmDuePayment);

// Review Reply
router.patch('/shopkeeper/reviews/:id/reply', requireUser, review.replyToReview);

// ============================================================================
// 10. FILE & IMAGE UPLOAD (Cloudinary / Local Fallback)
// ============================================================================
router.post('/upload', upload.uploadImage);

// ============================================================================
// 11. ADMIN OPERATIONS PORTAL (Web Portal)
// ============================================================================
router.post('/admin/login', admin.adminLogin);
router.get('/admin/me', requireAdmin, admin.getMe);
router.get('/admin/stats', requireAdmin, admin.getStats);

// Applications
router.get('/admin/applications', requireAdmin, admin.listApplications);
router.get('/admin/applications/:id', requireAdmin, admin.getApplication);
router.patch('/admin/applications/:id/approve', requireAdmin, admin.approveApplication);
router.patch('/admin/applications/:id/reject', requireAdmin, admin.rejectApplication);

// Shops
router.get('/admin/shops', requireAdmin, shop.adminListShops);
router.post('/admin/shops', requireAdmin, shop.adminCreateShop);
router.patch('/admin/shops/:id/status', requireAdmin, shop.adminUpdateShopStatus);
router.patch('/admin/shops/:id/plan', requireAdmin, shop.adminUpdateShopPlan);
router.patch('/admin/shops/:id/trending-rank', requireAdmin, shop.adminUpdateShopTrendingRank);

// Customers
router.get('/admin/customers', requireAdmin, admin.listCustomers);
router.patch('/admin/customers/:id/status', requireAdmin, admin.updateCustomerStatus);

// Plans & Packages
router.get('/admin/plans', requireAdmin, plan.adminListPlans);
router.post('/admin/plans', requireAdmin, plan.adminCreatePlan);
router.patch('/admin/plans/:id', requireAdmin, plan.adminUpdatePlan);
router.delete('/admin/plans/:id', requireAdmin, plan.adminDeletePlan);
router.get('/admin/invoices', requireAdmin, plan.adminListInvoices);

// Categories
router.get('/admin/categories', requireAdmin, category.adminListCategories);
router.post('/admin/categories', requireAdmin, category.adminCreateCategory);
router.patch('/admin/categories/:id', requireAdmin, category.adminUpdateCategory);
router.delete('/admin/categories/:id', requireAdmin, category.adminDeleteCategory);

// Banners
router.get('/admin/banners', requireAdmin, banner.adminListBanners);
router.post('/admin/banners', requireAdmin, banner.adminCreateBanner);
router.patch('/admin/banners/:id', requireAdmin, banner.adminUpdateBanner);
router.delete('/admin/banners/:id', requireAdmin, banner.adminDeleteBanner);

// Coupons
router.get('/admin/coupons', requireAdmin, coupon.adminListCoupons);
router.patch('/admin/coupons/:id/toggle-disabled', requireAdmin, coupon.adminToggleCouponDisabled);
router.patch('/admin/coupons/:id/toggle-featured', requireAdmin, coupon.adminToggleCouponFeatured);

// Redemptions
router.get('/admin/redemptions', requireAdmin, redemption.adminListRedemptions);

// Dues
router.get('/admin/dues', requireAdmin, due.adminListDues);
router.post('/admin/dues/record', requireAdmin, due.adminRecordDuePayment);

// Reviews Moderation
router.get('/admin/reviews', requireAdmin, review.adminListReviews);
router.patch('/admin/reviews/:id/status', requireAdmin, review.adminModerateReview);
router.delete('/admin/reviews/:id', requireAdmin, review.adminDeleteReview);

// Support
router.get('/admin/tickets', requireAdmin, support.adminListTickets);
router.post('/admin/tickets/:id/reply', requireAdmin, support.adminReplyTicket);
router.patch('/admin/tickets/:id', requireAdmin, support.adminUpdateTicket);

// Customer Wallet Withdrawals Moderation
router.get('/admin/withdrawals', requireAdmin, reward.adminListWithdrawals);
router.patch('/admin/withdrawals/:id/resolve', requireAdmin, reward.adminResolveWithdrawal);

// Push / System Notifications
router.get('/admin/notifications', requireAdmin, notification.adminListNotifications);
router.post('/admin/notifications/broadcast', requireAdmin, notification.adminBroadcastNotification);

export default router;
