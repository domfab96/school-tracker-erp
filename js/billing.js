// BILLING — Principal-facing subscription screen. Talks to the
// netlify/functions/paystack-*.js server functions; never touches the
// Paystack secret key directly (only the public checkout redirect URL).

async function renderBillingScreen(){
  const el = document.getElementById('billing-content');
  if(!el) return;
  el.innerHTML = '<div class="empty-state"><div class="empty-icon">💳</div><div class="empty-title">Loading...</div></div>';
  let school;
  try{
    const snap = await db.collection('schools').doc(currentProfile.schoolId).get();
    school = snap.exists ? snap.data() : {};
    schoolData.settings = school;
  }catch(e){ school = schoolData.settings || {}; }

  const status = school.subscriptionStatus || 'trial';
  const statusStyle = {
    trial:     { label: 'Free Trial',       color: '#b45309', bg: '#fef3c7' },
    active:    { label: 'Active',           color: '#15803d', bg: '#dcfce7' },
    overdue:   { label: 'Payment Overdue',  color: '#dc2626', bg: '#fee2e2' },
    cancelled: { label: 'Cancelled',        color: '#6b7280', bg: '#f1f5f9' },
  }[status] || { label: status, color: '#6b7280', bg: '#f1f5f9' };

  const trialDaysLeft = school.trialEndsAt
    ? Math.max(0, Math.ceil((new Date(school.trialEndsAt) - new Date()) / 86400000))
    : null;

  el.innerHTML = `
    <div class="card">
      <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:14px;">
        <div>
          <div style="font-size:12px;color:var(--tx3);margin-bottom:6px;">Subscription status</div>
          <span style="background:${statusStyle.bg};color:${statusStyle.color};font-weight:700;font-size:13px;padding:5px 14px;border-radius:20px;">${statusStyle.label}</span>
          ${status==='trial' && trialDaysLeft!==null ? `<div style="font-size:12px;color:var(--tx3);margin-top:10px;">${trialDaysLeft} day${trialDaysLeft===1?'':'s'} left in your free trial.</div>` : ''}
          ${status==='overdue' ? `<div style="font-size:12px;color:var(--red);margin-top:10px;">Your last payment attempt failed. Renew below to stay active.</div>` : ''}
          ${school.currentPeriodEnd ? `<div style="font-size:12px;color:var(--tx3);margin-top:6px;">Current period ends ${new Date(school.currentPeriodEnd).toLocaleDateString('en-NG',{day:'numeric',month:'long',year:'numeric'})}.</div>` : ''}
          ${school.lastPaymentAmount ? `<div style="font-size:12px;color:var(--tx3);margin-top:6px;">Last payment: ₦${school.lastPaymentAmount.toLocaleString()} on ${new Date(school.lastPaymentAt).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'})}</div>` : ''}
        </div>
        <button class="btn-sm btn-navy" style="color:#fff;" onclick="startSubscriptionCheckout()" id="billing-subscribe-btn">${status==='active' ? 'Renew Early' : 'Subscribe Now'}</button>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">🧾 Payment history</span></div>
      <div class="card-body" id="billing-history"><div style="font-size:12px;color:var(--tx3);">Loading...</div></div>
    </div>
  `;
  renderBillingHistory();
}

async function renderBillingHistory(){
  const el = document.getElementById('billing-history');
  if(!el) return;
  try{
    const snap = await db.collection('schools').doc(currentProfile.schoolId)
      .collection('payments').orderBy('paidAt','desc').limit(20).get();
    if(snap.empty){ el.innerHTML = '<div style="font-size:12px;color:var(--tx3);">No payments yet.</div>'; return; }
    el.innerHTML = `<div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>Date</th><th>Amount</th><th>Reference</th></tr></thead><tbody>
      ${snap.docs.map(d=>{
        const p = d.data();
        return `<tr><td>${new Date(p.paidAt).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'})}</td><td>₦${(p.amount||0).toLocaleString()}</td><td style="font-size:11px;color:var(--tx3);">${p.reference}</td></tr>`;
      }).join('')}
    </tbody></table></div>`;
  }catch(e){
    el.innerHTML = '<div style="font-size:12px;color:var(--red);">Could not load payment history.</div>';
  }
}

async function startSubscriptionCheckout(){
  const btn = document.getElementById('billing-subscribe-btn');
  if(btn){ btn.disabled = true; btn.textContent = 'Starting checkout...'; }
  try{
    const res = await fetch('/.netlify/functions/paystack-init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolId: currentProfile.schoolId,
        email: currentProfile.email || schoolData.settings?.principalEmail,
        // Paystack appends its own ?reference=...&trxref=... to whatever we
        // send here — we just need to land back on the app, no placeholder needed.
        callbackUrl: window.location.origin + window.location.pathname,
      }),
    });
    const data = await res.json();
    if(!res.ok || !data.authorizationUrl){
      showToast(data.error || 'Could not start checkout — try again shortly.');
      if(btn){ btn.disabled = false; btn.textContent = 'Subscribe Now'; }
      return;
    }
    window.location.href = data.authorizationUrl;
  }catch(e){
    showToast('Error: ' + e.message);
    if(btn){ btn.disabled = false; btn.textContent = 'Subscribe Now'; }
  }
}

// Detects a Paystack checkout redirect landing back on the app
// (?reference=... / ?trxref=...) and verifies it server-side. Called once at
// login/session-restore (see showMainApp() in auth.js) regardless of which
// screen is currently open, so a Principal who gets redirected back doesn't
// need to already be on the Billing screen for this to work.
function checkBillingReturnFromUrl(){
  const params = new URLSearchParams(window.location.search);
  const reference = params.get('reference') || params.get('trxref');
  if(!reference) return;
  // Strip the params so a page refresh doesn't re-trigger verification.
  window.history.replaceState({}, '', window.location.pathname);
  showToast('Verifying your payment...');
  fetch('/.netlify/functions/paystack-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reference }),
  }).then(r => r.json()).then(data => {
    if(data.verified){
      showToast('Payment received — subscription active ✓');
      switchScreen('billing', document.getElementById('snav-billing'));
      renderBillingScreen();
    } else {
      showToast('Payment could not be confirmed yet. If you were charged, check Billing in a minute or contact support.');
    }
  }).catch(() => {
    showToast('Could not verify payment — check your connection, then check Billing.');
  });
}
