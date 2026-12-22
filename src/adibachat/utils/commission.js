// AdiBachat commission is a percentage of the bill the customer actually pays
// (bill after the coupon discount). Plan.commission holds the percent (e.g. 5 = 5%).
// The fee is rounded to whole rupees so dues and Razorpay payments stay simple.
export function commissionPercentOf(plan, fallback = 5) {
  const pct = Number(plan?.commission);
  return Number.isFinite(pct) && pct >= 0 ? pct : fallback;
}

export function computeCommissionFee(paidAmount, percent) {
  const amount = Math.max(0, Number(paidAmount) || 0);
  const pct = Math.max(0, Number(percent) || 0);
  return Math.round((amount * pct) / 100);
}
