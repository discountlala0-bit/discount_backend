import express from 'express';
import { Coupon } from '../models/Coupon.js';
import { Shop } from '../models/Shop.js';

const router = express.Router();

const ANDROID_PACKAGE =
  process.env.ADIBACHAT_ANDROID_PACKAGE_NAME || 'com.user.adibachatuser';
const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildShareHtml({
  title,
  subtitle,
  badge,
  imageUrl,
  pageUrl,
  deepLinkPath,
  buttonLabel = 'Open in AdiBachat',
}) {
  const safeTitle = escapeHtml(title);
  const safeSub = escapeHtml(subtitle);
  const safeBadge = escapeHtml(badge);
  const safeUrl = escapeHtml(pageUrl);
  const safeImg = escapeHtml(
    imageUrl ||
      'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=900&fm=webp&q=80',
  );
  const schemeUrl = `adibachat://${deepLinkPath}`;
  const encodedFallback = encodeURIComponent(PLAY_STORE_URL);
  const intentUrl = `intent://${deepLinkPath}#Intent;scheme=adibachat;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodedFallback};end`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — AdiBachat</title>
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="${safeSub}" />
  <meta property="og:image" content="${safeImg}" />
  <meta property="og:url" content="${safeUrl}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${safeTitle}" />
  <meta name="twitter:description" content="${safeSub}" />
  <meta name="twitter:image" content="${safeImg}" />
  <style>
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; min-height: 100vh; background: #f4f7fc; display: flex; align-items: center; justify-content: center; padding: 20px; color: #111827; }
    .card { width: 100%; max-width: 400px; background: #fff; border-radius: 22px; overflow: hidden; box-shadow: 0 18px 45px rgba(8, 67, 135, 0.12); border: 1px solid #e5e7eb; }
    .hero { width: 100%; height: 210px; object-fit: cover; display: block; background: #eef4fc; }
    .body { padding: 20px; }
    .badge { display: inline-block; background: #e8effb; color: #084387; font-weight: 800; font-size: 13px; padding: 6px 12px; border-radius: 99px; margin-bottom: 10px; }
    h1 { margin: 0 0 6px; font-size: 21px; line-height: 1.25; }
    p { margin: 0 0 18px; color: #4b5563; font-size: 14px; line-height: 1.5; }
    .btn { display: block; width: 100%; text-align: center; text-decoration: none; font-weight: 700; font-size: 15px; padding: 14px 16px; border-radius: 14px; margin-bottom: 10px; }
    .primary { background: #084387; color: #fff; }
    .secondary { background: #eef4fc; color: #084387; }
    .foot { text-align: center; font-size: 12px; color: #6b7280; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="card">
    <img class="hero" src="${safeImg}" alt="${safeTitle}" />
    <div class="body">
      <div class="badge">${safeBadge}</div>
      <h1>${safeTitle}</h1>
      <p>${safeSub}</p>
      <a id="open-app" class="btn primary" href="${escapeHtml(intentUrl)}">${escapeHtml(buttonLabel)}</a>
      <a class="btn secondary" href="${escapeHtml(PLAY_STORE_URL)}">Get AdiBachat on Google Play</a>
      <div class="foot">Opening AdiBachat app... If not installed, redirecting to Play Store.</div>
    </div>
  </div>
  <script>
    (function () {
      var ua = navigator.userAgent || '';
      var isAndroid = /Android/i.test(ua);
      var isIOS = /iPhone|iPad|iPod/i.test(ua);
      var schemeUrl = ${JSON.stringify(schemeUrl)};
      var intentUrl = ${JSON.stringify(intentUrl)};
      var storeUrl = ${JSON.stringify(PLAY_STORE_URL)};

      setTimeout(function () {
        if (isAndroid) {
          window.location.href = intentUrl;
        } else if (isIOS) {
          window.location.href = schemeUrl;
          setTimeout(function () {
            if (!document.hidden) {
              window.location.href = storeUrl;
            }
          }, 1400);
        }
      }, 200);
    })();
  </script>
</body>
</html>`;
}

// Android App Links verification file
router.get('/.well-known/assetlinks.json', (_req, res) => {
  const fingerprints = String(process.env.ADIBACHAT_ANDROID_SHA256_FINGERPRINTS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]);
});

// Deep link landing page for Shared Shop / Offer
router.get('/share/shop/:shopId', async (req, res) => {
  const id = String(req.params.shopId || '').trim();
  const shop = await Shop.findOne({
    $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : null }],
  });

  if (!shop) {
    res.redirect(PLAY_STORE_URL);
    return;
  }

  const coupon = await Coupon.findOne({
    $or: [{ shop: shop._id }, { shopId: shop.shopId }],
    status: 'active',
    disabledByAdmin: { $ne: true },
    validTill: { $gte: new Date() },
  }).sort({ featured: -1, createdAt: -1 });

  const badge = coupon
    ? coupon.type === 'flat'
      ? `Flat ₹${coupon.value} OFF • Code ${coupon.code}`
      : `${coupon.value}% OFF • Code ${coupon.code}`
    : `${shop.category} • Verified Local Shop`;

  const subtitle = coupon
    ? `${coupon.title} — ${shop.address}. Claim your free QR pass on AdiBachat!`
    : `${shop.address} — Discover verified discounts on AdiBachat.`;

  const baseUrl = `${req.protocol}://${req.get('host')}${req.baseUrl || ''}`;
  const html = buildShareHtml({
    title: shop.name,
    subtitle,
    badge,
    imageUrl: shop.bannerUrl || shop.logoUrl,
    pageUrl: `${baseUrl}/share/shop/${shop.shopId || id}`,
    deepLinkPath: `shop/${encodeURIComponent(shop.shopId || id)}`,
    buttonLabel: 'Claim Free QR Pass in App',
  });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// Deep link landing page for Referral invites
router.get('/share/refer/:code', (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  const baseUrl = `${req.protocol}://${req.get('host')}${req.baseUrl || ''}`;
  const html = buildShareHtml({
    title: 'Join AdiBachat & Save Local',
    subtitle: `Use referral code ${code} before your first coupon redemption to unlock bonus cashback rewards at nearby local shops!`,
    badge: `Referral Code: ${code}`,
    imageUrl: '',
    pageUrl: `${baseUrl}/share/refer/${encodeURIComponent(code)}`,
    deepLinkPath: `refer/${encodeURIComponent(code)}`,
    buttonLabel: 'Accept Invite in AdiBachat',
  });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

export default router;
