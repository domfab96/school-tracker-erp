// Receives Paystack webhook events. This is the source of truth for
// anything that happens outside a live browser session — recurring monthly
// charges (see paystack-recurring-charge.js), failed charges, disputes —
// where there's no Principal sitting at the app to trigger paystack-verify.js.
//
// Setup required in Paystack Dashboard → Settings → API Keys & Webhooks:
//   Webhook URL: https://<your-netlify-site>/.netlify/functions/paystack-webhook
//
// Every request's signature is verified against PAYSTACK_SECRET_KEY before
// anything is trusted — an unsigned/forged request is rejected outright.

const crypto = require('crypto');
const admin = require('firebase-admin');
const { processSuccessfulCharge, recordFailedCharge } = require('./paystack-shared');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)),
  });
}
const db = admin.firestore();

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }
  if (!process.env.PAYSTACK_SECRET_KEY) {
    return { statusCode: 500, body: 'Payments are not configured yet.' };
  }

  const rawBody = event.body || '';
  const signature = event.headers['x-paystack-signature'] || event.headers['X-Paystack-Signature'];
  const expected = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(rawBody).digest('hex');
  if (!signature || signature !== expected) {
    return { statusCode: 401, body: 'Invalid signature' };
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch (e) {
    return { statusCode: 400, body: 'Invalid JSON' };
  }

  const eventType = payload.event;
  const charge = payload.data || {};
  const schoolId = charge.metadata && charge.metadata.schoolId;

  try {
    if (eventType === 'charge.success' && schoolId) {
      await processSuccessfulCharge(db, schoolId, charge);
    } else if (eventType === 'charge.failed' && schoolId) {
      await recordFailedCharge(db, schoolId, charge);
    }
    // Other event types (refund.processed, subscription.disable, etc.) are
    // logged-and-ignored for now — visibility-only enforcement means nothing
    // downstream needs to react to them yet.
  } catch (e) {
    // Still return 200 so Paystack doesn't endlessly retry a request we
    // understood but failed to fully process (e.g. school already deleted) —
    // log-worthy but not something the webhook sender should keep retrying.
  }

  return { statusCode: 200, body: 'ok' };
};
