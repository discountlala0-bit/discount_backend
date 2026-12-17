import { Redemption } from '../models/Redemption.js';
import { ScratchCard } from '../models/ScratchCard.js';
import { User } from '../models/User.js';
import { WalletTransaction } from '../models/WalletTransaction.js';
import { WithdrawRequest } from '../models/WithdrawRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const MIN_WITHDRAW = 100;
const MAX_MONTHLY_CASHBACK = 200;
const UPI_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

// Helper: calculate cashback as half (50%) of AdiBachat's earning from the shopkeeper
export function rollReward(billAmount, isFirst = false, monthlyEarned = 0, commissionFee = 5) {
  const fee = Math.max(0, Number(commissionFee) || 0);
  const halfShare = Math.floor(fee / 2);
  if (halfShare <= 0) {
    return { type: 'none', amount: 0 };
  }

  const budgetLeft = Math.max(0, MAX_MONTHLY_CASHBACK - (Number(monthlyEarned) || 0));
  if (budgetLeft <= 0) {
    return { type: 'none', amount: 0 };
  }

  const amount = Math.min(halfShare, budgetLeft);
  return amount > 0 ? { type: 'cash', amount } : { type: 'none', amount: 0 };
}

// GET /v1/rewards/cards (customer scratch cards)
export const getMyCards = asyncHandler(async (req, res) => {
  const cards = await ScratchCard.find({ user: req.userId }).sort({ createdAt: -1 });
  const unscratchedCount = cards.filter((c) => !c.scratched).length;
  res.json({ success: true, cards, unscratchedCount });
});

// POST /v1/rewards/cards/:id/scratch (reveal card & credit wallet)
export const scratchCard = asyncHandler(async (req, res) => {
  const card = await ScratchCard.findOne({
    $or: [{ cardId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
    user: req.userId,
  });

  if (!card) throw new ApiError(404, 'Scratch card not found');
  if (card.scratched) throw new ApiError(400, 'This card has already been scratched');

  card.scratched = true;
  card.scratchedAt = new Date();
  await card.save();

  let creditedAmount = 0;
  if (card.type === 'cash' && card.amount > 0) {
    creditedAmount = card.amount;
    await User.findByIdAndUpdate(req.userId, {
      $inc: { walletBalance: creditedAmount, totalCashbackEarned: creditedAmount },
    });

    const txnId = `TX-${Date.now().toString().slice(-6)}`;
    await WalletTransaction.create({
      txnId,
      user: req.userId,
      title: 'Scratch card cashback',
      subtitle: `${card.shopName} • ${card.couponCode}`,
      amount: creditedAmount,
      time: card.scratchedAt,
    });
  }

  const updatedUser = await User.findById(req.userId);

  res.json({
    success: true,
    message: creditedAmount > 0 ? `You won ₹${creditedAmount} cashback!` : 'Better luck next time!',
    card,
    walletBalance: updatedUser?.walletBalance || 0,
  });
});

// GET /v1/rewards/wallet
export const getWallet = asyncHandler(async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new ApiError(404, 'User not found');

  const [txns, withdrawals, cards] = await Promise.all([
    WalletTransaction.find({ user: req.userId }).sort({ time: -1 }),
    WithdrawRequest.find({ user: req.userId }).sort({ requestedAt: -1 }),
    ScratchCard.find({ user: req.userId }),
  ]);

  const totalEarned = txns
    .filter((t) => t.amount > 0 && !t.withdrawId)
    .reduce((sum, t) => sum + t.amount, 0);

  const totalWithdrawn = withdrawals
    .filter((w) => w.status === 'paid')
    .reduce((sum, w) => sum + w.amount, 0);

  const pendingWithdrawal = withdrawals
    .filter((w) => w.status === 'pending')
    .reduce((sum, w) => sum + w.amount, 0);

  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  const cashbackThisMonth = cards
    .filter(
      (c) =>
        c.type === 'cash' &&
        c.scratched &&
        c.scratchedAt &&
        new Date(c.scratchedAt).getMonth() === currentMonth &&
        new Date(c.scratchedAt).getFullYear() === currentYear,
    )
    .reduce((sum, c) => sum + c.amount, 0);

  const readyCardsCount = cards.filter((c) => !c.scratched).length;
  const balance = user.walletBalance || 0;
  const canWithdraw = balance >= MIN_WITHDRAW && pendingWithdrawal === 0;

  res.json({
    success: true,
    wallet: {
      balance,
      totalEarned,
      totalWithdrawn,
      pendingWithdrawal,
      cashbackThisMonth,
      readyCardsCount,
      canWithdraw,
      minWithdraw: MIN_WITHDRAW,
    },
    transactions: txns,
    withdrawals,
  });
});

// POST /v1/rewards/withdraw
export const requestWithdraw = asyncHandler(async (req, res) => {
  const { amount, upiId, name } = req.body;
  const withdrawAmount = Number(amount);

  const user = await User.findById(req.userId);
  if (!user) throw new ApiError(404, 'User not found');

  if (!withdrawAmount || isNaN(withdrawAmount)) {
    throw new ApiError(400, 'Please enter a valid withdrawal amount');
  }
  if (withdrawAmount < MIN_WITHDRAW) {
    throw new ApiError(400, `Minimum withdrawal amount is ₹${MIN_WITHDRAW}`);
  }
  if (withdrawAmount > (user.walletBalance || 0)) {
    throw new ApiError(400, `You can withdraw up to ₹${user.walletBalance || 0}`);
  }
  if (!upiId || !UPI_REGEX.test(upiId.trim())) {
    throw new ApiError(400, 'Please enter a valid UPI ID (e.g. name@okaxis)');
  }

  const existingPending = await WithdrawRequest.findOne({ user: user._id, status: 'pending' });
  if (existingPending) {
    throw new ApiError(409, 'You already have a withdrawal in progress');
  }

  const withdrawId = `WD-${Date.now().toString().slice(-6)}`;
  const withdrawal = await WithdrawRequest.create({
    withdrawId,
    user: user._id,
    amount: withdrawAmount,
    upiId: upiId.trim(),
    name: (name || user.name || 'User').trim(),
    status: 'pending',
  });

  // Deduct from wallet balance
  user.walletBalance -= withdrawAmount;
  await user.save();

  // Record debit transaction
  await WalletTransaction.create({
    txnId: `TX-${Date.now().toString().slice(-6)}`,
    user: user._id,
    title: 'Withdrawal to UPI',
    subtitle: upiId.trim(),
    amount: -withdrawAmount,
    withdrawId,
    time: new Date(),
  });

  res.status(201).json({
    success: true,
    message: 'Withdrawal request submitted! Amount will be credited to your UPI within 48 hours.',
    withdrawal,
    newBalance: user.walletBalance,
  });
});

// --- ADMIN ENDPOINTS ---

// GET /v1/admin/withdrawals
export const adminListWithdrawals = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = {};
  if (status && status !== 'all') filter.status = status;

  const withdrawals = await WithdrawRequest.find(filter).populate('user', 'phoneNumber name').sort({ requestedAt: -1 });
  res.json({ success: true, withdrawals });
});

// PATCH /v1/admin/withdrawals/:id/resolve
export const adminResolveWithdrawal = asyncHandler(async (req, res) => {
  const { approved, note } = req.body;
  const isApproved = approved === true || approved === 'true';

  const withdrawal = await WithdrawRequest.findOne({
    $or: [{ withdrawId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!withdrawal) throw new ApiError(404, 'Withdrawal request not found');
  if (withdrawal.status !== 'pending') {
    throw new ApiError(409, `Request is already ${withdrawal.status}`);
  }

  withdrawal.status = isApproved ? 'paid' : 'rejected';
  withdrawal.resolvedAt = new Date();
  withdrawal.note = note || (isApproved ? 'Processed via UPI' : 'Rejected by admin');
  await withdrawal.save();

  // If rejected, refund the amount to the user's wallet
  if (!isApproved) {
    await User.findByIdAndUpdate(withdrawal.user, {
      $inc: { walletBalance: withdrawal.amount },
    });

    await WalletTransaction.create({
      txnId: `TX-${Date.now().toString().slice(-6)}`,
      user: withdrawal.user,
      title: 'Withdrawal refunded',
      subtitle: withdrawal.note,
      amount: withdrawal.amount,
      withdrawId: withdrawal.withdrawId,
      time: new Date(),
    });
  }

  res.json({
    success: true,
    message: `Withdrawal request ${withdrawal.status}`,
    withdrawal,
  });
});

// --- REFERRAL PROGRAM ---
const REFERRAL_BONUS = 5;

export async function ensureUserReferralCode(user) {
  if (user.referralCode) return user.referralCode;
  const suffix = user._id.toString().slice(-4).toUpperCase();
  const phoneTail = String(user.phoneNumber || '0000').slice(-2);
  let candidate = `ADI${phoneTail}${suffix}`;
  const conflict = await User.findOne({ referralCode: candidate, _id: { $ne: user._id } });
  if (conflict) {
    candidate = `ADI${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
  }
  user.referralCode = candidate;
  await user.save();
  return candidate;
}

// GET /v1/rewards/referral
export const getReferralInfo = asyncHandler(async (req, res) => {
  const user = await User.findById(req.userId).populate('referredBy', 'referralCode name');
  if (!user) throw new ApiError(404, 'User not found');

  const code = await ensureUserReferralCode(user);
  const [friendsJoined, completedCount] = await Promise.all([
    User.countDocuments({ referredBy: user._id }),
    Redemption.countDocuments({ user: user._id, status: 'completed' }),
  ]);

  res.json({
    success: true,
    referral: {
      code,
      rewardAmount: REFERRAL_BONUS,
      friendsJoined,
      rewardEarned: user.referralEarnings || 0,
      canApplyCode: !user.referredBy && completedCount === 0,
      appliedCode: user.referredBy?.referralCode || null,
    },
  });
});

// POST /v1/rewards/referral/apply  { code }
export const applyReferralCode = asyncHandler(async (req, res) => {
  const rawCode = String(req.body.code || '').trim().toUpperCase();
  if (!rawCode) throw new ApiError(400, 'Please enter a valid referral code');

  const user = await User.findById(req.userId);
  if (!user) throw new ApiError(404, 'User not found');
  if (user.referredBy) throw new ApiError(400, 'You have already applied a referral code');

  const completedCount = await Redemption.countDocuments({ user: user._id, status: 'completed' });
  if (completedCount > 0) {
    throw new ApiError(400, 'Referral codes can only be applied before your first coupon redemption');
  }

  const referrer = await User.findOne({ referralCode: rawCode });
  if (!referrer) throw new ApiError(404, 'Invalid referral code');
  if (String(referrer._id) === String(user._id)) {
    throw new ApiError(400, 'You cannot use your own referral code');
  }

  user.referredBy = referrer._id;
  await user.save();

  res.json({
    success: true,
    message: `Referral applied! Your friend will earn ₹${REFERRAL_BONUS} bonus when you redeem your first coupon.`,
  });
});
