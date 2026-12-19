import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  calculateOrderTotals,
  estimateCampusFeastDemand,
  estimateEtaMinutes,
  evaluateGroupDealStatus,
  haversineDistanceKm,
  rankBudgetBiteItems,
} from '../src/lib/domain.ts';
import {
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
} from '../src/lib/razorpay.ts';
import {
  getIntegrationStatusReport,
  isOriginAllowed,
  normalizeOrigin,
  signCloudinaryUploadParams,
} from '../src/lib/integrations.ts';

test('calculateOrderTotals computes authoritative subtotal, discount, GST, and fee', () => {
  const result = calculateOrderTotals(
    [
      { unitPrice: 120, quantity: 2 },
      { unitPrice: 60, quantity: 1 },
    ],
    20,
    true,
  );
  assert.equal(result.subtotal, 300);
  assert.equal(result.discountAmount, 60);
  // taxable = 240 -> 5% GST = 12 -> fee = 18 (<249)
  assert.equal(result.taxAmount, 12);
  assert.equal(result.deliveryFee, 18);
  assert.equal(result.totalAmount, 270);
});

test('evaluateGroupDealStatus enforces restaurant approval before unlocking discount', () => {
  const future = new Date(Date.now() + 3600 * 1000);
  assert.equal(
    evaluateGroupDealStatus({
      currentParticipants: 10,
      minParticipants: 5,
      restaurantApproved: false,
      expiresAt: future,
      currentStatus: 'requested',
    }),
    'requested',
  );
  assert.equal(
    evaluateGroupDealStatus({
      currentParticipants: 5,
      minParticipants: 5,
      restaurantApproved: true,
      expiresAt: future,
      currentStatus: 'active',
    }),
    'threshold_reached',
  );
  assert.equal(
    evaluateGroupDealStatus({
      currentParticipants: 10,
      minParticipants: 5,
      restaurantApproved: true,
      expiresAt: new Date(Date.now() - 1000),
      currentStatus: 'threshold_reached',
    }),
    'expired',
  );
});

test('rankBudgetBiteItems filters by budget and dietary type accurately', () => {
  const items = [
    { id: 1, price: 65, discountedPrice: 55, rating: '4.7', prepTimeMins: 10, dietaryType: 'veg', isAvailable: true, offerLabel: 'Off' },
    { id: 2, price: 180, discountedPrice: null, rating: '4.8', prepTimeMins: 18, dietaryType: 'non_veg', isAvailable: true, offerLabel: null },
    { id: 3, price: 140, discountedPrice: null, rating: '4.5', prepTimeMins: 12, dietaryType: 'veg', isAvailable: false, offerLabel: null },
  ];
  const vegUnder100 = rankBudgetBiteItems(items, { budget: 100, dietaryType: 'veg', sortBy: 'price' });
  assert.equal(vegUnder100.length, 1);
  assert.equal(vegUnder100[0].id, 1);
  assert.equal(vegUnder100[0].effectivePrice, 55);
});

test('estimateCampusFeastDemand applies 10% buffer and dietary split', () => {
  const res = estimateCampusFeastDemand({
    expectedAttendance: 100,
    vegRatioPercent: 70,
    budgetPerStudent: 150,
    categories: ['Snacks & Chai', 'North Indian Meals'],
  });
  assert.equal(res.estimatedQuantityBreakdown['backupBufferPlates'], 10);
  assert.equal(res.estimatedQuantityBreakdown['vegMeals'], 77);
  assert.equal(res.estimatedQuantityBreakdown['nonVegMeals'], 33);
  assert.equal(res.estimatedQuantityBreakdown['beverageCups'], 125);
  assert.equal(res.estimatedTotalCost, 15750);
});

test('haversineDistanceKm and ETA compute realistic campus courier times', () => {
  const km = haversineDistanceKm(12.9915, 80.2337, 12.9873, 80.2408);
  assert.ok(km > 0.7 && km < 1.2);
  const eta = estimateEtaMinutes(km);
  assert.ok(eta >= 4 && eta <= 10);
});

test('verifyRazorpaySignature validates genuine HMAC-SHA256 signatures and rejects tampering', () => {
  const secret = 'rzp_test_secret_unit';
  const orderId = 'order_ABC123';
  const paymentId = 'pay_XYZ789';
  const validSig = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  assert.equal(
    verifyRazorpaySignature({ razorpayOrderId: orderId, razorpayPaymentId: paymentId, signature: validSig, secret }),
    true,
  );
  assert.equal(
    verifyRazorpaySignature({ razorpayOrderId: orderId, razorpayPaymentId: paymentId, signature: `${validSig.slice(0, -1)}0`, secret }),
    false,
  );

  const rawBody = JSON.stringify({ event: 'payment.captured' });
  const whSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  assert.equal(
    verifyRazorpayWebhookSignature({ rawBody, signature: whSig, webhookSecret: secret }),
    true,
  );
  assert.equal(
    verifyRazorpayWebhookSignature({ rawBody: rawBody + ' ', signature: whSig, webhookSecret: secret }),
    false,
  );
});

test('signCloudinaryUploadParams signs sorted parameters with SHA-1', () => {
  const secret = 'cloudinary_test_secret_123';
  const expected = crypto
    .createHash('sha1')
    .update(`folder=campussphere/dishes&timestamp=1700000000${secret}`)
    .digest('hex');
  assert.equal(
    signCloudinaryUploadParams({ timestamp: 1700000000, folder: 'campussphere/dishes' }, secret),
    expected,
  );
});

test('normalizeOrigin and isOriginAllowed enforce strict production CORS', () => {
  assert.equal(normalizeOrigin('*'), '');
  assert.equal(normalizeOrigin('https://app.example.com/'), 'https://app.example.com');
  assert.equal(normalizeOrigin('javascript:alert(1)'), '');

  const allow = new Set(['https://ais-dev.example.run.app']);
  assert.equal(isOriginAllowed('https://ais-dev.example.run.app/', allow, true), true);
  assert.equal(isOriginAllowed('https://evil.example.com', allow, true), false);
  assert.equal(isOriginAllowed('*', allow, true), false);
  assert.equal(isOriginAllowed('http://localhost:5173', allow, true), false);
  assert.equal(isOriginAllowed('http://localhost:5173', allow, false), true);
  assert.equal(isOriginAllowed(undefined, allow, true), true);
});

test('getIntegrationStatusReport never exposes secret values and tracks RAYPAY_ID accurately', () => {
  const trackedKeys = [
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
    'RAYPAY_ID',
  ];
  const saved: Record<string, string | undefined> = {};
  for (const k of trackedKeys) saved[k] = process.env[k];

  try {
    process.env['RAZORPAY_KEY_ID'] = 'rzp_test_SUPERSECRET_ID';
    process.env['RAZORPAY_KEY_SECRET'] = 'SUPERSECRET_RZP_SECRET';
    process.env['RAZORPAY_WEBHOOK_SECRET'] = 'SUPERSECRET_WEBHOOK';
    process.env['RESEND_API_KEY'] = 're_SUPERSECRET_KEY';
    process.env['RESEND_FROM_EMAIL'] = 'noreply@campussphere.test';
    process.env['CLOUDINARY_CLOUD_NAME'] = 'demo-cloud';
    process.env['CLOUDINARY_API_KEY'] = 'SUPERSECRET_CLD_KEY';
    process.env['CLOUDINARY_API_SECRET'] = 'SUPERSECRET_CLD_SECRET';
    process.env['RAYPAY_ID'] = 'unexpected_val';

    const report = getIntegrationStatusReport();
    assert.equal(report.razorpay.configured, true);
    assert.equal(report.razorpay.mode, 'test');
    assert.equal(report.razorpay.webhookConfigured, true);
    assert.equal(report.resend.configured, true);
    assert.equal(report.cloudinary.configured, true);
    assert.equal(report.unrecognizedVars.raypayIdPresent, true);

    const serialized = JSON.stringify(report);
    for (const needle of [
      'SUPERSECRET_ID',
      'SUPERSECRET_RZP_SECRET',
      'SUPERSECRET_WEBHOOK',
      're_SUPERSECRET_KEY',
      'SUPERSECRET_CLD_KEY',
      'SUPERSECRET_CLD_SECRET',
      'unexpected_val',
    ]) {
      assert.equal(serialized.includes(needle), false, `Secret leaked in report: ${needle}`);
    }
  } finally {
    for (const k of trackedKeys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});
