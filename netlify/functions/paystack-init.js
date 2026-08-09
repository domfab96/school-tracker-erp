// Starts a Paystack checkout for a school's subscription. Called by
// js/billing.js when the Principal clicks "Subscribe" / "Pay Now". Runs
// server-side (not in the browser) so the Paystack SECRET key never reaches
// the client — only the returned authorization_url is used, which the
// browser redirects to.
//
// Setup required in Netlify (Site settings → Environment variables):
//   PAYSTACK_SECRET_KEY   — from Paystack Dashboard → Settings → API Keys & Webhooks
//
// The monthly amount is read from platformSettings/billing (editable in the
// Super Admin console, admin.html) rather than hardcoded, so the platform
// owner can change pricing without a code deploy. Falls back to ₦15,000/month
// if that doc doesn't exist yet.

const admin = require('firebase-admin');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)),
  });
}
const db = admin.firestore();

const DEFAULT_MONTHLY_KOBO = 1500000; // ₦15,000 — placeholder default, change in Super Admin → Settings

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }
  if (!process.env.PAYSTACK_SECRET_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Payments are not configured yet. Ask the SchoolTrack team to finish Paystack setup.' }) };
  }

  let schoolId, email, callbackUrl;
  try {
    ({ schoolId, email, callbackUrl } = JSON.parse(event.body || '{}'));
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
  }
  if (!schoolId || !email) {
    return { statusCode: 400, body: JSON.stringify({ error: 'schoolId and email are required' }) };
  }

  try {
    const schoolSnap = await db.collection('schools').doc(schoolId).get();
    if (!schoolSnap.exists) {
      return { statusCode: 404, body: JSON.stringify({ error: 'School not found' }) };
    }

    let amountKobo = DEFAULT_MONTHLY_KOBO;
    try {
      const billingSettingsSnap = await db.collection('platformSettings').doc('billing').get();
      if (billingSettingsSnap.exists && billingSettingsSnap.data().monthlyAmountKobo) {
        amountKobo = billingSettingsSnap.data().monthlyAmountKobo;
      }
    } catch (e) { /* fall back to default */ }

    const res = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        amount: amountKobo,
        currency: 'NGN',
        callback_url: callbackUrl,
        channels: ['card', 'bank', 'bank_transfer'],
        metadata: { schoolId, purpose: 'schooltrack_subscription' },
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.status) {
      return { statusCode: 502, body: JSON.stringify({ error: data.message || 'Paystack could not start the transaction' }) };
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        authorizationUrl: data.data.authorization_url,
        reference: data.data.reference,
      }),
    };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Server error: ' + e.message }) };
  }
};
