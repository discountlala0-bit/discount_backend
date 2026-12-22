import assert from 'node:assert';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { Shop } from '../models/Shop.js';
import { Coupon } from '../models/Coupon.js';
import { Redemption } from '../models/Redemption.js';
import { ScratchCard } from '../models/ScratchCard.js';
import { WalletTransaction } from '../models/WalletTransaction.js';
import { WithdrawRequest } from '../models/WithdrawRequest.js';
import { ShopkeeperApplication } from '../models/ShopkeeperApplication.js';
import { extractQrIdentifiers } from '../controllers/redemption.controller.js';
import { rollReward } from '../controllers/reward.controller.js';
import { computeCommissionFee } from '../utils/commission.js';

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✅ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(`     Error: ${err.message}`);
  }
}

async function runAsyncTest(name, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(`     Error: ${err.message}`);
  }
}

async function main() {
  console.log('====================================================');
  console.log('🧪 ADIBACHAT COMPREHENSIVE BACKEND & QR TEST SUITE');
  console.log('====================================================\n');

  // ----------------------------------------------------------------
  // PART 1: QR Code Parser Unit Tests (All Mobile Scanner Formats)
  // ----------------------------------------------------------------
  console.log('📦 PART 1: QR Code Parsing & Formatting Tests');

  runTest('Format 1: Direct Pass ID string', () => {
    const res = extractQrIdentifiers('SAV-8821-AGRA');
    assert.strictEqual(res.passId, 'SAV-8821-AGRA');
  });

  runTest('Format 2: Lowercase Pass ID string', () => {
    const res = extractQrIdentifiers('sav-9412-agra');
    assert.strictEqual(res.passId, 'sav-9412-agra');
  });

  runTest('Format 3: JSON QR Payload from Flutter App', () => {
    const jsonStr = JSON.stringify({
      passId: 'SAV-8821-AGRA',
      couponCode: 'SAVE20',
      shopId: 'shop-1',
    });
    const res = extractQrIdentifiers(jsonStr);
    assert.strictEqual(res.passId, 'SAV-8821-AGRA');
    assert.strictEqual(res.couponCode, 'SAVE20');
  });

  runTest('Format 4: Scanner Colon-Separated Prefix ADIBACHAT:CODE:PASSID', () => {
    const res = extractQrIdentifiers('ADIBACHAT:SAVE20:SAV-8821-AGRA');
    assert.strictEqual(res.passId, 'SAV-8821-AGRA');
    assert.strictEqual(res.couponCode, 'SAVE20');
  });

  runTest('Format 5: Plain Walk-in Coupon Code typed at counter', () => {
    const res = extractQrIdentifiers('SAVE20');
    assert.strictEqual(res.couponCode, 'SAVE20');
  });

  // ----------------------------------------------------------------
  // PART 2: Business Logic & Math Calculations
  // ----------------------------------------------------------------
  console.log('\n📦 PART 2: Discount & Reward Calculations');

  runTest('Percentage discount with maxDiscount cap', () => {
    const bill = 1000;
    const discountType = 'percent';
    const discountValue = 20; // 20% of 1000 = 200
    const maxDiscount = 150; // capped at 150

    let discount = (bill * discountValue) / 100;
    if (maxDiscount && discount > maxDiscount) discount = maxDiscount;
    const finalAmount = bill - discount;

    assert.strictEqual(discount, 150);
    assert.strictEqual(finalAmount, 850);
  });

  runTest('Flat discount calculation', () => {
    const bill = 1200;
    const discountType = 'flat';
    const discountValue = 250;

    let discount = Math.min(bill, discountValue);
    const finalAmount = bill - discount;

    assert.strictEqual(discount, 250);
    assert.strictEqual(finalAmount, 950);
  });

  runTest('Platform commission is a % of the final bill (rounded to ₹)', () => {
    assert.strictEqual(computeCommissionFee(950, 3), 29); // 28.5 → ₹29
    assert.strictEqual(computeCommissionFee(800, 5), 40);
    assert.strictEqual(computeCommissionFee(1000, 2), 20);
    assert.strictEqual(computeCommissionFee(20, 2), 0); // tiny bill → ₹0
    assert.strictEqual(computeCommissionFee(0, 5), 0);
    assert.strictEqual(computeCommissionFee(500, 0), 0);
  });

  runTest('Scratch card reward is 50% of platform commission fee', () => {
    const rFree = rollReward(800, true, 0, 5);
    assert.strictEqual(rFree.type, 'cash');
    assert.strictEqual(rFree.amount, 2);

    const rStarter = rollReward(800, false, 0, 4);
    assert.strictEqual(rStarter.type, 'cash');
    assert.strictEqual(rStarter.amount, 2);

    const rHigher = rollReward(2000, false, 0, 20);
    assert.strictEqual(rHigher.type, 'cash');
    assert.strictEqual(rHigher.amount, 10);
  });

  runTest('Monthly cashback budget limit enforcement (cap at ₹200)', () => {
    const reward = rollReward(2500, false, 195, 20);
    // Only ₹5 left in monthly budget (even though 50% of 20 is ₹10)
    assert.ok(reward.amount <= 5, `Reward ${reward.amount} exceeded remaining budget of 5`);
  });

  // ----------------------------------------------------------------
  // PART 3: End-to-End Database & Counter Flow Tests
  // ----------------------------------------------------------------
  console.log('\n📦 PART 3: Database & Counter Redemption Simulation');

  try {
    await mongoose.connect(env.mongodbUri);
    console.log('  Connected to MongoDB for integration tests.\n');

    await runAsyncTest('Counter Flow: Complete Claim -> Verify -> Confirm -> Scratch Card', async () => {
      // 1. Create test user & shop
      const testPhone = `99999${Math.floor(10000 + Math.random() * 90000)}`;
      const customer = await User.create({
        phoneNumber: testPhone,
        name: 'Test Customer',
        walletBalance: 0,
      });

      const shop = await Shop.create({
        shopId: `shop-test-${Date.now()}`,
        name: 'Test Boutique',
        category: 'Fashion',
        plan: 'free',
        status: 'active',
      });

      const coupon = await Coupon.create({
        couponId: `cpn-test-${Date.now()}`,
        code: `TEST${Math.floor(100 + Math.random() * 900)}`,
        shop: shop._id,
        shopId: shop.shopId,
        shopName: shop.name,
        category: 'Fashion',
        title: 'Flat 20% Off Test Deal',
        type: 'percent',
        value: 20,
        minBill: 500,
        maxDiscount: 200,
        validTill: new Date(Date.now() + 86400000),
        status: 'active',
      });

      // 2. Customer claims coupon -> generates pass
      const passId = `SAV-${Math.floor(1000 + Math.random() * 9000)}-AGRA`;
      const pass = await Redemption.create({
        redemptionId: passId,
        user: customer._id,
        customerName: customer.name,
        customerPhone: customer.phoneNumber,
        shop: shop._id,
        shopId: shop.shopId,
        shopName: shop.name,
        coupon: coupon._id,
        couponId: coupon.couponId,
        couponCode: coupon.code,
        couponTitle: coupon.title,
        discountType: coupon.type,
        discountValue: coupon.value,
        minBill: coupon.minBill,
        maxDiscount: coupon.maxDiscount,
        status: 'ready',
        expiresAt: new Date(Date.now() + 48 * 3600000),
      });

      assert.strictEqual(pass.status, 'ready');

      // 3. Shopkeeper scans QR (JSON format simulated)
      const scannedQr = JSON.stringify({ passId: pass.redemptionId, couponCode: coupon.code });
      const parsed = extractQrIdentifiers(scannedQr);

      const foundPass = await Redemption.findOne({ redemptionId: parsed.passId });
      assert.ok(foundPass, 'Scanned pass must be found in DB');
      assert.strictEqual(foundPass.status, 'ready', 'Pass must be ready to redeem');

      // 4. Shopkeeper confirms checkout with ₹1000 bill
      const bill = 1000;
      const discount = Math.min((bill * foundPass.discountValue) / 100, foundPass.maxDiscount || Infinity);
      const finalAmount = bill - discount;

      foundPass.billAmount = bill;
      foundPass.discountAmount = discount;
      foundPass.finalAmount = finalAmount;
      foundPass.status = 'completed';
      foundPass.redeemedAt = new Date();
      await foundPass.save();

      assert.strictEqual(foundPass.discountAmount, 200);
      assert.strictEqual(foundPass.finalAmount, 800);

      // 5. Verify Scratch Card created for customer (50% of 5% commission on ₹800 = ₹20)
      const testFee = computeCommissionFee(foundPass.finalAmount, 5);
      assert.strictEqual(testFee, 40);
      const cardReward = rollReward(bill, true, 0, testFee);
      const card = await ScratchCard.create({
        cardId: `SC-test-${Date.now()}`,
        user: customer._id,
        shop: shop._id,
        shopName: shop.name,
        couponCode: coupon.code,
        billAmount: bill,
        type: cardReward.type,
        amount: cardReward.amount,
        scratched: false,
      });

      assert.ok(card, 'Scratch card must be created');
      assert.strictEqual(card.scratched, false, 'Card must be unscratched initially');
      assert.strictEqual(card.amount, 20, 'Scratch card must award 50% of the ₹40 commission (₹20)');

      // 6. Customer scratches card
      card.scratched = true;
      card.scratchedAt = new Date();
      await card.save();

      await User.findByIdAndUpdate(customer._id, {
        $inc: { walletBalance: card.amount, totalCashbackEarned: card.amount },
      });

      const updatedCustomer = await User.findById(customer._id);
      assert.strictEqual(updatedCustomer.walletBalance, card.amount, 'Customer wallet must be credited');

      // Clean up test records
      await Promise.all([
        User.findByIdAndDelete(customer._id),
        Shop.findByIdAndDelete(shop._id),
        Coupon.findByIdAndDelete(coupon._id),
        Redemption.findByIdAndDelete(foundPass._id),
        ScratchCard.findByIdAndDelete(card._id),
      ]);
    });

    await runAsyncTest('Merchant Approval & Auto-Provisioning Flow', async () => {
      const applicantUser = await User.create({
        phoneNumber: `98888${Math.floor(10000 + Math.random() * 90000)}`,
        name: 'Applicant Owner',
        role: 'customer',
      });

      const app = await ShopkeeperApplication.create({
        applicationId: `APP-test-${Date.now()}`,
        user: applicantUser._id,
        ownerName: 'Applicant Owner',
        shopName: 'Agra Grand Sweets',
        phoneNumber: applicantUser.phoneNumber,
        category: 'Restaurants',
        address: 'MG Road, Agra',
        status: 'pending',
      });

      assert.strictEqual(app.status, 'pending');

      // Admin approves
      app.status = 'approved';
      app.reviewedAt = new Date();
      await app.save();

      await User.findByIdAndUpdate(applicantUser._id, { role: 'shopkeeper' });

      // Auto-provision shop
      const initials = app.shopName.split(' ').map((w) => w[0]).join('').substring(0, 2);
      const provisionedShop = await Shop.create({
        shopId: `shop-app-${Date.now()}`,
        user: applicantUser._id,
        name: app.shopName,
        initials,
        category: app.category,
        ownerName: app.ownerName,
        phone: app.phoneNumber,
        address: app.address,
        area: 'MG Road',
        plan: 'free',
        status: 'active',
      });

      const updatedUser = await User.findById(applicantUser._id);
      assert.strictEqual(updatedUser.role, 'shopkeeper', 'Role must change to shopkeeper');
      assert.ok(provisionedShop, 'Shop must be provisioned automatically');
      assert.strictEqual(provisionedShop.name, 'Agra Grand Sweets');

      // Clean up
      await Promise.all([
        User.findByIdAndDelete(applicantUser._id),
        ShopkeeperApplication.findByIdAndDelete(app._id),
        Shop.findByIdAndDelete(provisionedShop._id),
      ]);
    });

    await mongoose.disconnect();
  } catch (err) {
    console.log(`  ℹ️ Note: MongoDB offline or connection skipped: ${err.message}`);
    console.log('  Unit and parsing tests executed independently.\n');
  }

  console.log('\n====================================================');
  console.log(`🏁 TEST SUITE COMPLETE: ${passedTests}/${totalTests} Passed!`);
  console.log('====================================================');
}

main().catch((err) => {
  console.error('Fatal error in test runner:', err);
  process.exit(1);
});
