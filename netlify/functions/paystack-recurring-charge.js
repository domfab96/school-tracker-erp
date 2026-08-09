// Runs the monthly billing cycle: finds every school whose subscription is
// active, whose currentPeriodEnd has passed, and who has a saved Paystack
// authorization from their first payment — then charges them again via
// Paystack's charge_authorization endpoint (no checkout page, no re-entering
// card details).
//
// This is NOT wired to run automatically by itself. Two ways to trigger it:
//   1. Manually — the "Run billing cycle now" button in the Super Admin
//      console (admin.html) calls this function directly.
//   2. On a schedule — set CRON_SECRET in Netlify env vars, then point an
//      external scheduler (e.g. a free cron-job.org monthly job, or Netlify's
//      own Scheduled Functions if your plan supports them) at:
//        POST https://<your-site>/.netlify/functions/paystack-recurring-charge
//        Header: x-cron-secret: <CRON_SECRET>
//      Netlify's native `schedule` export (below, commented out) only takes
//      effect on plans that support Scheduled Functions — check your plan
//      before relying on it; the manual button + external cron both work
//      regardless of plan.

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
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }
  if (!process.env.PAYSTACK_SECRET_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Payments are not configured yet.' }) };
  }

  // Manual trigger (admin console) sends the caller's own Firebase ID token
  // instead of the cron secret — verified against platformAdmins below. An
  // external scheduler sends x-cron-secret instead, since it has no Firebase
  // session at all.
  const cronSecret = event.headers['x-cron-secret'] || event.headers['X-Cron-Secret'];
  const idToken = (event.headers['authorization'] || event.headers['Authorization'] || '').replace(/^Bearer /, '');
  let authorized = false;
  if (process.env.CRON_SECRET && cronSecret === process.env.CRON_SECRET) {
    authorized = true;
  } else if (idToken) {
    try {
      const decoded = await admin.auth().verifyIdToken(idToken);
      const adminSnap = await db.collection('platformAdmins').doc(decoded.uid).get();
      authorized = adminSnap.exists;
    } catch (e) { authorized = false; }
  }
  if (!authorized) {
    return { statusCode: 401, body: JSON.stringify({ error: 'Not authorized to run the billing cycle' }) };
  }

  try {
    let amountKobo = 1500000;
    try {
      const billingSettingsSnap = await db.collection('platformSettings').doc('billing').get();
      if (billingSettingsSnap.exists && billingSettingsSnap.data().monthlyAmountKobo) {
        amountKobo = billingSettingsSnap.data().monthlyAmountKobo;
      }
    } catch (e) { /* fall back to default */ }

    const nowIso = new Date().toISOString();
    const dueSnap = await db.collection('schools')
      .where('subscriptionStatus', '==', 'active')
      .where('currentPeriodEnd', '<=', nowIso)
      .get();

    const results = { charged: 0, failed: 0, skipped: 0, details: [] };

    for (const doc of dueSnap.docs) {
      const school = doc.data();
      const schoolId = doc.id;
      if (!school.paystackAuthorizationCode || !school.paystackEmail) {
        results.skipped++;
        results.details.push({ schoolId, outcome: 'skipped — no saved authorization' });
        continue;
      }
      try {
        const res = await fetch('https://api.paystack.co/transaction/charge_authorization', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            authorization_code: school.paystackAuthorizationCode,
            email: school.paystackEmail,
            amount: amountKobo,
            metadata: { schoolId, purpose: 'schooltrack_subscription_renewal' },
          }),
        });
        const data = await res.json();
        const charge = data && data.data;
        if (res.ok && data.status && charge && charge.status === 'success') {
          await processSuccessfulCharge(db, schoolId, charge);
          results.charged++;
          results.details.push({ schoolId, outcome: 'charged' });
        } else {
          await recordFailedCharge(db, schoolId, charge || {});
          results.failed++;
          results.details.push({ schoolId, outcome: 'failed — ' + ((data && data.message) || 'unknown error') });
        }
      } catch (e) {
        await recordFailedCharge(db, schoolId, {});
        results.failed++;
        results.details.push({ schoolId, outcome: 'failed — ' + e.message });
      }
    }

    return { statusCode: 200, body: JSON.stringify(results) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Server error: ' + e.message }) };
  }
};

// Netlify's own Scheduled Functions (exports.config = { schedule: '...' })
// aren't wired up here on purpose — a scheduled invocation comes from
// Netlify itself with no way to attach the x-cron-secret header used above,
// so it would just get rejected by the authorization check. The supported
// ways to automate this are: (1) an external scheduler (cron-job.org, etc.)
// calling this URL with the x-cron-secret header monthly, or (2) the
// "Run billing cycle now" button in the Super Admin console, called manually.
// If you want true Netlify-native scheduling later, that needs a small
// follow-up change here to recognize a scheduled invocation and skip the
// auth check for that path specifically.
