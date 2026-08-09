// Shared helper used by paystack-verify.js, paystack-webhook.js and
// paystack-recurring-charge.js so a successful charge is always recorded the
// same way, however it was discovered (the customer's browser redirecting
// back after checkout, an async Paystack webhook, or a scheduled recurring
// charge). Idempotent — every write uses the Paystack transaction reference
// as the doc ID, so processing the same charge twice (e.g. both the redirect
// verify AND the webhook firing for one payment) never creates a duplicate
// payment record.
//
// billing period: flat 30 days from payment date. Simple and predictable —
// good enough for a monthly subscription; doesn't try to align to calendar
// months.
const admin = require('firebase-admin');

async function processSuccessfulCharge(db, schoolId, charge) {
  if (!schoolId) throw new Error('processSuccessfulCharge: missing schoolId');
  const reference = charge.reference;
  if (!reference) throw new Error('processSuccessfulCharge: missing reference');

  const amountNaira = (charge.amount || 0) / 100;
  const paidAt = charge.paid_at || charge.paidAt || new Date().toISOString();
  const periodEnd = new Date();
  periodEnd.setDate(periodEnd.getDate() + 30);

  const schoolRef = db.collection('schools').doc(schoolId);
  const schoolSnap = await schoolRef.get();
  const schoolName = schoolSnap.exists ? (schoolSnap.data().name || 'Unknown school') : 'Unknown school';

  const updates = {
    subscriptionStatus: 'active',
    trialEndsAt: null,
    lastPaymentAt: paidAt,
    lastPaymentAmount: amountNaira,
    currentPeriodEnd: periodEnd.toISOString(),
  };
  if (charge.authorization && charge.authorization.authorization_code) {
    updates.paystackAuthorizationCode = charge.authorization.authorization_code;
  }
  if (charge.customer) {
    if (charge.customer.customer_code) updates.paystackCustomerCode = charge.customer.customer_code;
    if (charge.customer.email) updates.paystackEmail = charge.customer.email;
  }
  await schoolRef.update(updates);

  const paymentRecord = {
    schoolId, schoolName,
    reference,
    amount: amountNaira,
    paidAt,
    status: 'success',
    recordedAt: new Date().toISOString(),
  };
  // Dual-write: school-scoped copy (Principal's own billing history, read via
  // the existing isSchoolMember() rule pattern) + a top-level copy (Super
  // Admin console's cross-school payment feed, admin-only read). Same
  // denormalized-index pattern already used elsewhere in this app
  // (studentIdIndex/staffIdIndex) rather than a collectionGroup query.
  await Promise.all([
    schoolRef.collection('payments').doc(reference).set(paymentRecord, { merge: true }),
    db.collection('platformPayments').doc(reference).set(paymentRecord, { merge: true }),
  ]);

  return { schoolId, amountNaira, currentPeriodEnd: updates.currentPeriodEnd };
}

async function recordFailedCharge(db, schoolId, charge) {
  if (!schoolId) return;
  const schoolRef = db.collection('schools').doc(schoolId);
  try {
    await schoolRef.update({ subscriptionStatus: 'overdue', lastPaymentFailedAt: new Date().toISOString() });
  } catch (e) { /* best-effort */ }
}

module.exports = { processSuccessfulCharge, recordFailedCharge };
