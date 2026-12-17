import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { Shop } from '../models/Shop.js';
import { Category } from '../models/Category.js';
import { Coupon } from '../models/Coupon.js';
import { Plan } from '../models/Plan.js';
import { Redemption } from '../models/Redemption.js';
import { DuePayment } from '../models/DuePayment.js';
import { Review } from '../models/Review.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { Banner } from '../models/Banner.js';
import { Notification } from '../models/Notification.js';
import { ScratchCard } from '../models/ScratchCard.js';
import { WalletTransaction } from '../models/WalletTransaction.js';

const CATEGORIES_DATA = [
  {
    slug: 'fashion',
    title: 'Fashion',
    tint: '#5B37B2',
    tagline: 'Up to 40% OFF at nearby boutiques',
    subCategories: ["Men's Wear", "Women's Wear", 'Kids Wear', 'Ethnic Wear', 'Footwear', 'Watches', 'Bags', 'Jewellery'],
    order: 1,
  },
  {
    slug: 'grocery',
    title: 'Grocery',
    tint: '#16A34A',
    tagline: 'Fresh savings on daily essentials',
    subCategories: ['Fruits & Veggies', 'Dairy & Bakery', 'Staples', 'Snacks', 'Beverages', 'Household', 'Personal Care'],
    order: 2,
  },
  {
    slug: 'restaurants',
    title: 'Restaurants',
    tint: '#EA580C',
    tagline: 'Flat deals on food near you',
    subCategories: ['Fast Food', 'North Indian', 'South Indian', 'Chinese', 'Pizza', 'Cafe', 'Desserts', 'Bakery'],
    order: 3,
  },
  {
    slug: 'electronics',
    title: 'Electronics',
    tint: '#2563EB',
    tagline: 'Best prices on gadgets & appliances',
    subCategories: ['Mobiles', 'Laptops', 'TV', 'Audio', 'Appliances', 'Cameras', 'Accessories', 'Repairs'],
    order: 4,
  },
  {
    slug: 'beauty',
    title: 'Beauty & Salon',
    tint: '#DB2777',
    tagline: 'Pamper yourself for less',
    subCategories: ['Salon', 'Spa', 'Makeup', 'Skincare', 'Haircare', 'Bridal', 'Nail Art'],
    order: 5,
  },
  {
    slug: 'healthcare',
    title: 'Healthcare',
    tint: '#0891B2',
    tagline: 'Save on medicines & checkups',
    subCategories: ['Pharmacy', 'Clinics', 'Diagnostics', 'Dental', 'Eye Care', 'Fitness'],
    order: 6,
  },
  {
    slug: 'home',
    title: 'Home & Living',
    tint: '#9333EA',
    tagline: 'Deals to upgrade your home',
    subCategories: ['Furniture', 'Decor', 'Kitchenware', 'Furnishing', 'Hardware', 'Plants'],
    order: 7,
  },
];

const PLANS_DATA = [
  {
    planId: 'free',
    name: 'Free Plan',
    isFree: true,
    price: 0,
    validityDays: 365,
    slots: 2,
    maxCouponDays: 15,
    cooldownDays: 15,
    commission: 5,
    radiusKm: 3,
    active: true,
    features: ['2 Active Coupon Slots', 'Basic Redemption Analytics', 'Standard Local Shop Listing'],
  },
  {
    planId: 'starter',
    name: 'Starter Plan',
    isFree: false,
    price: 199,
    validityDays: 30,
    slots: 5,
    maxCouponDays: 30,
    cooldownDays: 0,
    commission: 4,
    radiusKm: 5,
    active: true,
    features: ['5 Active Coupon Slots', 'Monthly Customer Analytics', 'Standard Local Boost'],
  },
  {
    planId: 'pro',
    name: 'Pro Plan',
    isFree: false,
    price: 499,
    validityDays: 30,
    slots: 15,
    maxCouponDays: 60,
    cooldownDays: 0,
    commission: 3,
    radiusKm: 10,
    active: true,
    popular: true,
    features: ['Up to 15 Active Coupons', 'Advanced Customer Analytics', 'Weekend Offer Push Boost'],
  },
  {
    planId: 'premium',
    name: 'Premium Plan',
    isFree: false,
    price: 999,
    validityDays: 30,
    slots: null, // unlimited
    maxCouponDays: 90,
    cooldownDays: 0,
    commission: 2,
    radiusKm: 25,
    active: true,
    features: ['Unlimited Active Coupons', 'Featured Home Banner Placement', 'Priority Merchant Support'],
  },
];

const SHOPS_SEED = [
  {
    shopId: 'shop-1',
    name: 'Taj Threads & Ethnic Wear',
    initials: 'TT',
    category: 'Fashion',
    ownerName: 'Rahul Verma',
    phone: '9412288910',
    address: 'Shop 14, Sadar Bazaar Main Road, Agra',
    area: 'Sadar Bazaar',
    distance: '0.6 km',
    rating: 4.8,
    reviewsCount: 214,
    plan: 'free',
    description: 'Curated ethnic wear, festive kurtas, and daily fashion essentials with verified local discounts.',
    businessHours: '10:30 AM – 9:30 PM',
    logoUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116691/adibachat/shops/shop_taj_threads.jpg',
    bannerUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116691/adibachat/shops/shop_taj_threads.jpg',
    totalRedemptions: 242,
    totalSalesDriven: 210000,
    totalDiscountGiven: 42800,
    uniqueCustomersCount: 184,
  },
  {
    shopId: 'shop-2',
    name: 'FreshBasket Supermart',
    initials: 'FB',
    category: 'Grocery',
    ownerName: 'Suresh Agarwal',
    phone: '9897123456',
    address: 'Plot 22, Sanjay Place, Agra',
    area: 'Sanjay Place',
    distance: '1.2 km',
    rating: 4.6,
    reviewsCount: 189,
    plan: 'pro',
    description: 'Fresh vegetables, fruits, daily dairy, and FMCG staples at direct wholesale rates.',
    businessHours: '8:00 AM – 10:00 PM',
    logoUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116692/adibachat/shops/shop_freshbasket.jpg',
    bannerUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116692/adibachat/shops/shop_freshbasket.jpg',
    totalRedemptions: 312,
    totalSalesDriven: 285000,
    totalDiscountGiven: 39000,
    uniqueCustomersCount: 220,
  },
  {
    shopId: 'shop-3',
    name: 'MedPlus Care Pharmacy',
    initials: 'MP',
    category: 'Healthcare',
    ownerName: 'Neha Jain',
    phone: '9760123987',
    address: 'Opp. District Hospital, Dayal Bagh, Agra',
    area: 'Dayal Bagh',
    distance: '2.4 km',
    rating: 4.8,
    reviewsCount: 205,
    plan: 'pro',
    description: 'Genuine allopathic medicines, wellness supplements, and free home delivery in Agra.',
    businessHours: '9:00 AM – 11:00 PM',
    logoUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116693/adibachat/shops/shop_medplus.jpg',
    bannerUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116693/adibachat/shops/shop_medplus.jpg',
    totalRedemptions: 195,
    totalSalesDriven: 140000,
    totalDiscountGiven: 22000,
    uniqueCustomersCount: 160,
  },
  {
    shopId: 'shop-4',
    name: 'Spice Route Kitchen',
    initials: 'SR',
    category: 'Restaurants',
    ownerName: 'Imran Qureshi',
    phone: '9456789123',
    address: 'Fatehabad Road, Near TDI Mall, Tajganj, Agra',
    area: 'Tajganj',
    distance: '3.1 km',
    rating: 4.7,
    reviewsCount: 342,
    plan: 'premium',
    description: 'Authentic Mughlai curries, fragrant biryanis, and tandoori sizzlers.',
    businessHours: '12:00 PM – 11:30 PM',
    logoUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116693/adibachat/shops/shop_spice_route.jpg',
    bannerUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116693/adibachat/shops/shop_spice_route.jpg',
    totalRedemptions: 540,
    totalSalesDriven: 490000,
    totalDiscountGiven: 75000,
    uniqueCustomersCount: 410,
  },
  {
    shopId: 'shop-5',
    name: 'VoltTech Mobile & Gadgets',
    initials: 'VT',
    category: 'Electronics',
    ownerName: 'Rohit Bansal',
    phone: '9837112233',
    address: 'Near Nehru Nagar, Kamla Nagar, Agra',
    area: 'Kamla Nagar',
    distance: '1.8 km',
    rating: 4.9,
    reviewsCount: 280,
    plan: 'pro',
    description: 'Authorized accessories, latest smartphones, screen protectors, and certified repair.',
    businessHours: '10:00 AM – 9:00 PM',
    logoUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116694/adibachat/shops/shop_volttech.jpg',
    bannerUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116694/adibachat/shops/shop_volttech.jpg',
    totalRedemptions: 180,
    totalSalesDriven: 320000,
    totalDiscountGiven: 31000,
    uniqueCustomersCount: 155,
  },
];

async function seed() {
  console.log('Connecting to MongoDB...');
  await mongoose.connect(env.mongoUri);
  console.log('Connected!');

  // Clear existing collections
  console.log('Resetting collections for clean seed...');
  await Promise.all([
    Category.deleteMany({}),
    Plan.deleteMany({}),
    Shop.deleteMany({}),
    Coupon.deleteMany({}),
    Redemption.deleteMany({}),
    DuePayment.deleteMany({}),
    Review.deleteMany({}),
    SupportTicket.deleteMany({}),
  ]);

  // 1. Seed Categories
  console.log('Seeding categories...');
  await Category.insertMany(CATEGORIES_DATA);

  // 2. Seed Plans
  console.log('Seeding subscription plans...');
  await Plan.insertMany(PLANS_DATA);

  // 3. Create or find default shopkeeper user
  let shopkeeperUser = await User.findOne({ phoneNumber: '9412288910' });
  if (!shopkeeperUser) {
    shopkeeperUser = await User.create({
      phoneNumber: '9412288910',
      name: 'Rahul Verma',
      city: 'Agra',
      role: 'shopkeeper',
    });
  }

  let customerUser = await User.findOne({ phoneNumber: '9876543210' });
  if (!customerUser) {
    customerUser = await User.create({
      phoneNumber: '9876543210',
      name: 'Aman Sharma',
      city: 'Agra',
      role: 'customer',
    });
  }

  // 4. Seed Shops
  console.log('Seeding shops...');
  const createdShops = [];
  for (let i = 0; i < SHOPS_SEED.length; i++) {
    const s = SHOPS_SEED[i];
    const shop = await Shop.create({
      ...s,
      user: i === 0 ? shopkeeperUser._id : null,
    });
    createdShops.push(shop);
  }

  const tajShop = createdShops[0];
  const freshShop = createdShops[1];
  const medShop = createdShops[2];
  const spiceShop = createdShops[3];
  const voltShop = createdShops[4];

  // 5. Seed Coupons
  console.log('Seeding active coupons...');
  const validTill = new Date(Date.now() + 30 * 86400000);

  const couponsData = [
    {
      couponId: 'cpn-101',
      code: 'SAVE20',
      shop: tajShop._id,
      shopId: tajShop.shopId,
      shopName: tajShop.name,
      category: 'Fashion',
      title: 'Flat 20% Off on Apparel & Ethnic Wear',
      type: 'percent',
      value: 20,
      minBill: 500,
      maxDiscount: 200,
      validTill,
      featured: true,
      claimedCount: 94,
      usedCount: 78,
    },
    {
      couponId: 'cpn-102',
      code: 'TAJ250',
      shop: tajShop._id,
      shopId: tajShop.shopId,
      shopName: tajShop.name,
      category: 'Fashion',
      title: 'Flat ₹250 Off on Festive Sarees & Kurtas',
      type: 'flat',
      value: 250,
      minBill: 1200,
      maxDiscount: 250,
      validTill,
      featured: false,
      claimedCount: 48,
      usedCount: 36,
    },
    {
      couponId: 'cpn-103',
      code: 'FRESH15',
      shop: freshShop._id,
      shopId: freshShop.shopId,
      shopName: freshShop.name,
      category: 'Grocery',
      title: '15% Off on Fresh Fruits & Daily Veggies',
      type: 'percent',
      value: 15,
      minBill: 300,
      maxDiscount: 120,
      validTill,
      featured: true,
      claimedCount: 110,
      usedCount: 92,
    },
    {
      couponId: 'cpn-104',
      code: 'SPICE300',
      shop: spiceShop._id,
      shopId: spiceShop.shopId,
      shopName: spiceShop.name,
      category: 'Restaurants',
      title: 'Flat ₹300 Off on Family Dining Bills',
      type: 'flat',
      value: 300,
      minBill: 1500,
      maxDiscount: 300,
      validTill,
      featured: true,
      claimedCount: 165,
      usedCount: 130,
    },
    {
      couponId: 'cpn-105',
      code: 'MED18',
      shop: medShop._id,
      shopId: medShop.shopId,
      shopName: medShop.name,
      category: 'Healthcare',
      title: '18% Off on Prescribed Medicines & Care',
      type: 'percent',
      value: 18,
      minBill: 400,
      maxDiscount: 250,
      validTill,
      featured: false,
      claimedCount: 72,
      usedCount: 54,
    },
    {
      couponId: 'cpn-106',
      code: 'VOLT30',
      shop: voltShop._id,
      shopId: voltShop.shopId,
      shopName: voltShop.name,
      category: 'Electronics',
      title: '30% Off on Mobile Accessories & Audio',
      type: 'percent',
      value: 30,
      minBill: 1000,
      maxDiscount: 500,
      validTill,
      featured: true,
      claimedCount: 84,
      usedCount: 62,
    },
  ];

  await Coupon.insertMany(couponsData);

  // 6. Seed Sample Redemptions
  console.log('Seeding sample redemptions...');
  await Redemption.create([
    {
      redemptionId: 'SAV-8821-AGRA',
      user: customerUser._id,
      customerName: customerUser.name,
      customerPhone: customerUser.phoneNumber,
      shop: tajShop._id,
      shopId: tajShop.shopId,
      shopName: tajShop.name,
      coupon: (await Coupon.findOne({ couponId: 'cpn-101' }))._id,
      couponCode: 'SAVE20',
      couponTitle: 'Flat 20% Off on Apparel & Ethnic Wear',
      discountType: 'percent',
      discountValue: 20,
      minBill: 500,
      maxDiscount: 200,
      billAmount: 1000,
      discountAmount: 200,
      finalAmount: 800,
      commissionFee: 40,
      status: 'completed',
      redeemedAt: new Date(Date.now() - 3600000),
      expiresAt: validTill,
      qrData: JSON.stringify({ passId: 'SAV-8821-AGRA', couponCode: 'SAVE20' }),
    },
    {
      redemptionId: 'SAV-9412-AGRA',
      user: customerUser._id,
      customerName: customerUser.name,
      customerPhone: customerUser.phoneNumber,
      shop: tajShop._id,
      shopId: tajShop.shopId,
      shopName: tajShop.name,
      coupon: (await Coupon.findOne({ couponId: 'cpn-101' }))._id,
      couponCode: 'SAVE20',
      couponTitle: 'Flat 20% Off on Apparel & Ethnic Wear',
      discountType: 'percent',
      discountValue: 20,
      minBill: 500,
      maxDiscount: 200,
      status: 'ready',
      expiresAt: new Date(Date.now() + 48 * 3600000),
      qrData: JSON.stringify({ passId: 'SAV-9412-AGRA', couponCode: 'SAVE20' }),
    },
  ]);

  // 7. Seed Sample Dues
  console.log('Seeding dues...');
  await DuePayment.create([
    {
      paymentId: 'DUE-101',
      shop: tajShop._id,
      shopName: tajShop.name,
      amount: 480,
      period: 'November 2026',
      status: 'pending',
      dueDate: new Date(Date.now() + 10 * 86400000),
    },
    {
      paymentId: 'DUE-102',
      shop: freshShop._id,
      shopName: freshShop.name,
      amount: 850,
      period: 'October 2026',
      status: 'paid',
      paidAt: new Date(Date.now() - 15 * 86400000),
      dueDate: new Date(Date.now() - 15 * 86400000),
    },
  ]);

  // 8. Seed Banners (Cloudinary URLs)
  console.log('Seeding banners...');
  await Banner.deleteMany({});
  await Banner.create([
    {
      bannerId: 'BNR-01',
      title: 'Agra Festive Mega Savings',
      subtitle: 'Flat 20% to 50% OFF at top Sadar Bazaar boutiques',
      imageUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116665/adibachat/banners/banner_festive_savings.jpg',
      targetType: 'category',
      targetId: 'fashion',
      active: true,
      order: 1,
    },
    {
      bannerId: 'BNR-02',
      title: 'Dine & Save in Tajganj',
      subtitle: 'Save up to ₹300 on family dinner bills at Spice Route',
      imageUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116690/adibachat/banners/banner_dine_save.jpg',
      targetType: 'shop',
      targetId: 'shop-4',
      active: true,
      order: 2,
    },
    {

      
      bannerId: 'BNR-03',
      title: 'Gadget & Tech Weekend Deals',
      subtitle: 'Up to 30% OFF on accessories at VoltTech Mobile',
      imageUrl: 'https://res.cloudinary.com/fyv0gvhe/image/upload/v1796116690/adibachat/banners/banner_electronics_deals.jpg',
      targetType: 'shop',
      targetId: 'shop-5',
      active: true,
      order: 3,
    },
  ]);

  // 9. Seed Notifications
  console.log('Seeding notifications...');
  await Notification.deleteMany({});
  await Notification.create([
    {
      notificationId: 'NOTIF-1',
      title: 'Welcome to AdiBachat! 🎉',
      description: 'Start exploring nearby stores in Agra and save up to ₹500 on your first weekend shopping trip.',
      icon: 'tag',
      type: 'system',
    },
    {
      notificationId: 'NOTIF-2',
      title: 'New Weekend Offer Unlocked!',
      description: 'Taj Threads & Ethnic Wear just launched FLAT ₹250 OFF on festive collections.',
      icon: 'percent',
      type: 'coupon',
    },
  ]);

  // 10. Seed Scratch Cards & Wallet
  console.log('Seeding scratch cards & wallet...');
  await ScratchCard.deleteMany({});
  await WalletTransaction.deleteMany({});

  await ScratchCard.create([
    {
      cardId: 'SC-seed-1',
      user: customerUser._id,
      shop: tajShop._id,
      shopName: tajShop.name,
      couponCode: 'SAVE20',
      billAmount: 1450,
      type: 'cash',
      amount: 2,
      scratched: true,
      scratchedAt: new Date(Date.now() - 86400000),
    },
    {
      cardId: 'SC-seed-2',
      user: customerUser._id,
      shop: freshShop._id,
      shopName: freshShop.name,
      couponCode: 'FRESH15',
      billAmount: 820,
      type: 'cash',
      amount: 2,
      scratched: false,
    },
  ]);

  await User.findByIdAndUpdate(customerUser._id, {
    walletBalance: 2,
    totalCashbackEarned: 2,
  });

  await WalletTransaction.create({
    txnId: 'TX-seed-1',
    user: customerUser._id,
    title: 'Scratch card cashback',
    subtitle: `${tajShop.name} • SAVE20`,
    amount: 2,
    time: new Date(Date.now() - 86400000),
  });

  console.log('✅ AdiBachat database seeded successfully!');
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed error:', err);
  process.exit(1);
});
