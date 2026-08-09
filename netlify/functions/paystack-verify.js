// Called by js/billing.js right after Paystack redirects the Principal back
// to the app (?billing_ref=...). Verifies the transaction server-side with
// Paystack (never trust a client-supplied "it worked") and, if genuinely
// successful, updates Firestore via the same shared logic the webhook uses
// (netlify/functions/paystack-shared.js) — so billing works correctly even
// before the Paystack webhook URL has been registered/configured, which is
// often the last thing set up. The webhook (paystack-webhook.js) is still
// the source of truth for anything that happens outside a live browser
// session — recurring monthly charges, disputes, refunds, etc.

const admin = require('firebase-admin');
const { processSuccessfulCharge } = require('./paystack-shared');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)),
  });
}
const db = admin.firestore();

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }
  if (!process.env.PAYSTACK_SECRET_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Payments are not configured yet.' }) };
  }

  let reference;
  try {
    ({ reference } = JSON.parse(event.body || '{}'));
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
  }
  if (!reference) return { statusCode: 400, body: JSON.stringify({ error: 'reference is required' }) };

  try {
    const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
    });
    const data = await res.json();
    if (!res.ok || !data.status) {
      return { statusCode: 502, body: JSON.stringify({ error: data.message || 'Could not verify payment with Paystack' }) };
    }

    const charge = data.data;
    if (charge.status !== 'success') {
      return { statusCode: 200, body: JSON.stringify({ verified: false, status: charge.status }) };
    }

    const schoolId = charge.metadata && charge.metadata.schoolId;
    if (!schoolId) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Payment verified but no school was attached to it' }) };
    }

    const result = await processSuccessfulCharge(db, schoolId, charge);
    return { statusCode: 200, body: JSON.stringify({ verified: true, ...result }) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Server error: ' + e.message }) };
  }
};
