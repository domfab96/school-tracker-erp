// ADMIN-APP.JS — Super Admin platform console (admin.html). Entirely
// separate from the school-scoped app (index.html + js/*.js): this page has
// its own Firebase init, its own auth flow (platformAdmins/{uid} membership,
// not the school PIN/staff system), and only ever talks to the top-level
// `schools`, `platformAdmins`, `platformSettings`, and `platformPayments`
// collections — never a school's students/staff/results subcollections.

const ADMIN_FIREBASE_CONFIG = {
  apiKey: "AIzaSyAuQ2t5dhArh7rXIJPlp-UZWEDZBbopZ3s",
  authDomain: "schooltracker-ad208.firebaseapp.com",
  projectId: "schooltracker-ad208",
  storageBucket: "schooltracker-ad208.firebasestorage.app",
  messagingSenderId: "811525123888",
  appId: "1:811525123888:web:3603b7d2e4c4a910ac22f5"
};

const adminFbApp = firebase.initializeApp(ADMIN_FIREBASE_CONFIG);
const adminAuth = firebase.auth();
const adminDb = firebase.firestore();

let _adminUser = null;
let _adminSchoolsCache = [];
let _adminMonthlyAmountKobo = 1500000; // ₦15,000 default, overwritten from platformSettings/billing

function showAdminToast(msg){
  const t = document.getElementById('toast');
  if(!t){ console.log(msg); return; }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._hideTimer);
  t._hideTimer = setTimeout(()=>t.classList.remove('show'), 3200);
}

function esc(s){
  return String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// ---------- Screen switching ----------

function hideAllAdminScreens(){
  ['admin-auth-screen','admin-dashboard-screen','admin-school-detail-screen'].forEach(id=>{
    const el = document.getElementById(id);
    if(el) el.style.display = 'none';
  });
}

function showAdminLogin(){
  document.getElementById('admin-login-form').style.display = '';
  document.getElementById('admin-register-form').style.display = 'none';
}

function showAdminRegister(){
  document.getElementById('admin-login-form').style.display = 'none';
  document.getElementById('admin-register-form').style.display = '';
}

async function showAdminAuthScreen(){
  hideAllAdminScreens();
  document.getElementById('admin-auth-screen').style.display = '';
  showAdminLogin();
  // Only surface the "register" link while the bootstrap flag allows it —
  // this doc is publicly readable by design (see firestore.rules comment).
  // IMPORTANT: if this read fails for any reason (rules not yet published,
  // offline, etc.) we fail OPEN and still show the link, rather than
  // silently hiding it — the real gate is the security rule on the
  // platformAdmins create itself (see adminRegister()), so hiding the link
  // on a read error only hides the door without actually locking it, and
  // makes a rules-not-published mistake look like "there's no register
  // option at all" instead of a clear, debuggable error.
  try{
    const snap = await adminDb.collection('platformSettings').doc('bootstrap').get();
    const open = !snap.exists || snap.data().adminRegistrationOpen === true;
    document.getElementById('admin-register-link').style.display = open ? '' : 'none';
  }catch(e){
    console.warn('Could not check bootstrap status — showing register link anyway:', e);
    document.getElementById('admin-register-link').style.display = '';
  }
}

function showAdminDashboard(){
  hideAllAdminScreens();
  document.getElementById('admin-dashboard-screen').style.display = '';
  loadAdminDashboard();
}

function showAdminSchoolDetail(schoolId){
  hideAllAdminScreens();
  document.getElementById('admin-school-detail-screen').style.display = '';
  renderAdminSchoolDetail(schoolId);
}

// ---------- Auth ----------

async function adminLogin(){
  const email = document.getElementById('admin-login-email').value.trim();
  const pass = document.getElementById('admin-login-pass').value;
  if(!email || !pass){ showAdminToast('Enter email and password.'); return; }
  try{
    const cred = await adminAuth.signInWithEmailAndPassword(email, pass);
    const adminSnap = await adminDb.collection('platformAdmins').doc(cred.user.uid).get();
    if(!adminSnap.exists){
      await adminAuth.signOut();
      showAdminToast('This account is not registered as a platform admin.');
      return;
    }
  }catch(e){
    showAdminToast(e.message.replace('Firebase: ','').replace(/\(auth\/.+\)/,'').trim() || 'Sign in failed.');
  }
}

async function adminRegister(){
  const name = document.getElementById('admin-reg-name').value.trim();
  const email = document.getElementById('admin-reg-email').value.trim();
  const pass = document.getElementById('admin-reg-pass').value;
  if(!name || !email || !pass){ showAdminToast('Fill in every field.'); return; }
  if(pass.length < 6){ showAdminToast('Password must be at least 6 characters.'); return; }

  try{
    const bootstrapSnap = await adminDb.collection('platformSettings').doc('bootstrap').get();
    if(bootstrapSnap.exists && bootstrapSnap.data().adminRegistrationOpen === false){
      showAdminToast('Admin registration is closed. Ask an existing admin to reopen it.');
      return;
    }
  }catch(e){ /* missing doc = open, per rules */ }

  let cred;
  try{
    cred = await adminAuth.createUserWithEmailAndPassword(email, pass);
  }catch(e){
    showAdminToast(e.message.replace('Firebase: ','').replace(/\(auth\/.+\)/,'').trim() || 'Could not create account.');
    return;
  }

  try{
    // These two writes MUST be sequential, not a batch: the platformAdmins
    // create is allowed because the bootstrap doc doesn't exist yet (or is
    // still open); closing the bootstrap doc requires isPlatformAdmin(),
    // which only becomes true once the platformAdmins doc above has actually
    // committed. A batch would evaluate both against pre-batch state and the
    // second write would be denied.
    await adminDb.collection('platformAdmins').doc(cred.user.uid).set({
      name, email, createdAt: new Date().toISOString(),
    });
    await adminDb.collection('platformSettings').doc('bootstrap').set({
      adminRegistrationOpen: false,
    }, { merge: true });
    showAdminToast('Admin account created ✓');
  }catch(e){
    showAdminToast('Account created but setup failed: ' + e.message + ' — contact support.');
  }
}

function adminSignOut(){
  adminAuth.signOut();
}

adminAuth.onAuthStateChanged(async (user) => {
  document.getElementById('admin-loading').style.display = 'none';
  document.getElementById('admin-shell').style.display = '';
  if(!user){
    _adminUser = null;
    showAdminAuthScreen();
    return;
  }
  try{
    const adminSnap = await adminDb.collection('platformAdmins').doc(user.uid).get();
    if(!adminSnap.exists){
      await adminAuth.signOut();
      return;
    }
    _adminUser = { uid: user.uid, ...adminSnap.data() };
    document.getElementById('admin-user-name').textContent = _adminUser.name || _adminUser.email || '';
    showAdminDashboard();
  }catch(e){
    showAdminToast('Could not verify admin access: ' + e.message);
    showAdminAuthScreen();
  }
});

// ---------- Dashboard ----------

const SUB_STATUS_STYLE = {
  trial:     { label: 'Trial',    color: '#b45309', bg: '#fef3c7' },
  active:    { label: 'Active',   color: '#15803d', bg: '#dcfce7' },
  overdue:   { label: 'Overdue',  color: '#dc2626', bg: '#fee2e2' },
  cancelled: { label: 'Cancelled',color: '#6b7280', bg: '#f1f5f9' },
};

function subStatusPill(status){
  const s = SUB_STATUS_STYLE[status] || { label: status || 'Unknown', color: '#6b7280', bg: '#f1f5f9' };
  return `<span class="status-pill" style="color:${s.color};background:${s.bg};">${esc(s.label)}</span>`;
}

async function loadAdminDashboard(){
  const grid = document.getElementById('admin-summary-grid');
  const tbody = document.getElementById('admin-schools-tbody');
  grid.innerHTML = '<div style="font-size:12px;color:var(--tx3);">Loading...</div>';
  tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--tx3);padding:20px;">Loading...</td></tr>';

  try{
    const [schoolsSnap, billingSnap] = await Promise.all([
      adminDb.collection('schools').get(),
      adminDb.collection('platformSettings').doc('billing').get(),
    ]);

    if(billingSnap.exists && billingSnap.data().monthlyAmountKobo){
      _adminMonthlyAmountKobo = billingSnap.data().monthlyAmountKobo;
    }
    document.getElementById('admin-monthly-amount').value = Math.round(_adminMonthlyAmountKobo/100);

    _adminSchoolsCache = schoolsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderAdminSummaryCards(_adminSchoolsCache);
    renderAdminSchoolsTable(_adminSchoolsCache);
    loadAdminRecentPayments();
  }catch(e){
    grid.innerHTML = `<div style="font-size:12px;color:var(--red);">Could not load schools: ${esc(e.message)}</div>`;
    tbody.innerHTML = '';
  }
}

function renderAdminSummaryCards(schools){
  const total = schools.length;
  const active = schools.filter(s => s.subscriptionStatus === 'active').length;
  const trial = schools.filter(s => !s.subscriptionStatus || s.subscriptionStatus === 'trial').length;
  const overdue = schools.filter(s => s.subscriptionStatus === 'overdue').length;
  const mrr = active * (_adminMonthlyAmountKobo / 100);

  const cards = [
    { num: total, lbl: 'Total schools' },
    { num: active, lbl: 'Active subscriptions' },
    { num: trial, lbl: 'On free trial' },
    { num: overdue, lbl: 'Payment overdue' },
    { num: '₦' + mrr.toLocaleString(), lbl: 'Estimated MRR' },
  ];
  document.getElementById('admin-summary-grid').innerHTML = cards.map(c => `
    <div class="admin-summary-card">
      <div class="admin-summary-num">${c.num}</div>
      <div class="admin-summary-lbl">${c.lbl}</div>
    </div>
  `).join('');
}

function renderAdminSchoolsTable(schools){
  const tbody = document.getElementById('admin-schools-tbody');
  if(!schools.length){
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--tx3);padding:20px;">No schools registered yet.</td></tr>';
    return;
  }
  const sorted = [...schools].sort((a,b) => (b.createdAt||'').localeCompare(a.createdAt||''));
  tbody.innerHTML = sorted.map(s => `
    <tr style="cursor:pointer;" onclick="showAdminSchoolDetail('${s.id}')">
      <td style="font-weight:600;color:var(--navy);">${esc(s.name || 'Unnamed school')}</td>
      <td>${esc(s.lga || '—')}${s.state ? ', ' + esc(s.state) : ''}</td>
      <td>${s.createdAt ? new Date(s.createdAt).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'}) : '—'}</td>
      <td>${s.studentCount ?? '—'}</td>
      <td>${s.staffCount ?? '—'}</td>
      <td>${s.lastActiveAt ? new Date(s.lastActiveAt).toLocaleDateString('en-NG',{day:'numeric',month:'short'}) : '—'}</td>
      <td>${subStatusPill(s.subscriptionStatus || 'trial')}</td>
    </tr>
  `).join('');
}

async function loadAdminRecentPayments(){
  const el = document.getElementById('admin-payments-list');
  try{
    const snap = await adminDb.collection('platformPayments').orderBy('paidAt','desc').limit(20).get();
    if(snap.empty){ el.innerHTML = '<div style="font-size:12px;color:var(--tx3);">No payments recorded yet.</div>'; return; }
    el.innerHTML = `<div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>Date</th><th>School</th><th>Amount</th><th>Reference</th></tr></thead><tbody>
      ${snap.docs.map(d => {
        const p = d.data();
        return `<tr><td>${new Date(p.paidAt).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'})}</td><td>${esc(p.schoolName||'—')}</td><td>₦${(p.amount||0).toLocaleString()}</td><td style="font-size:11px;color:var(--tx3);">${esc(p.reference)}</td></tr>`;
      }).join('')}
    </tbody></table></div>`;
  }catch(e){
    el.innerHTML = `<div style="font-size:12px;color:var(--red);">Could not load payments: ${esc(e.message)}</div>`;
  }
}

// ---------- Billing settings ----------

async function saveBillingAmount(){
  const naira = parseInt(document.getElementById('admin-monthly-amount').value, 10);
  if(!naira || naira <= 0){ showAdminToast('Enter a valid amount.'); return; }
  try{
    await adminDb.collection('platformSettings').doc('billing').set({
      monthlyAmountKobo: naira * 100,
    }, { merge: true });
    _adminMonthlyAmountKobo = naira * 100;
    showAdminToast('Billing amount saved ✓');
    renderAdminSummaryCards(_adminSchoolsCache);
  }catch(e){
    showAdminToast('Could not save: ' + e.message);
  }
}

async function runBillingCycleNow(){
  const btn = document.getElementById('admin-run-cycle-btn');
  const resultEl = document.getElementById('admin-cycle-result');
  btn.disabled = true;
  btn.textContent = 'Running...';
  resultEl.textContent = '';
  try{
    const token = await adminAuth.currentUser.getIdToken();
    const res = await fetch('/.netlify/functions/paystack-recurring-charge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: '{}',
    });
    const data = await res.json();
    if(!res.ok){
      resultEl.innerHTML = `<span style="color:var(--red);">${esc(data.error || 'Billing cycle failed.')}</span>`;
    } else {
      resultEl.innerHTML = `<span style="color:#15803d;">Done — charged ${data.charged||0}, failed ${data.failed||0}, skipped ${data.skipped||0}.</span>`;
      loadAdminDashboard();
    }
  }catch(e){
    resultEl.innerHTML = `<span style="color:var(--red);">Error: ${esc(e.message)}</span>`;
  }finally{
    btn.disabled = false;
    btn.textContent = 'Run billing cycle now';
  }
}

// ---------- School detail ----------

async function renderAdminSchoolDetail(schoolId){
  const el = document.getElementById('admin-school-detail-content');
  el.innerHTML = '<div class="empty-state"><div class="empty-icon">🏫</div><div class="empty-title">Loading...</div></div>';
  try{
    const [schoolSnap, paymentsSnap] = await Promise.all([
      adminDb.collection('schools').doc(schoolId).get(),
      adminDb.collection('schools').doc(schoolId).collection('payments').orderBy('paidAt','desc').limit(20).get(),
    ]);
    if(!schoolSnap.exists){
      el.innerHTML = '<div class="empty-state"><div class="empty-icon">❓</div><div class="empty-title">School not found</div></div>';
      return;
    }
    const s = schoolSnap.data();
    const status = s.subscriptionStatus || 'trial';

    el.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-body">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
            <div>
              <div style="font-size:18px;font-weight:800;color:var(--navy);">${esc(s.name || 'Unnamed school')}</div>
              <div style="font-size:12px;color:var(--tx3);margin-top:4px;">${esc(s.lga || '—')}${s.state ? ', ' + esc(s.state) : ''}</div>
            </div>
            ${subStatusPill(status)}
          </div>
          <div class="admin-summary-grid" style="margin-top:16px;margin-bottom:0;">
            <div class="admin-summary-card"><div class="admin-summary-num">${s.studentCount ?? '—'}</div><div class="admin-summary-lbl">Students</div></div>
            <div class="admin-summary-card"><div class="admin-summary-num">${s.staffCount ?? '—'}</div><div class="admin-summary-lbl">Staff</div></div>
            <div class="admin-summary-card"><div class="admin-summary-num">${s.createdAt ? new Date(s.createdAt).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'}) : '—'}</div><div class="admin-summary-lbl">Signed up</div></div>
            <div class="admin-summary-card"><div class="admin-summary-num">${s.lastActiveAt ? new Date(s.lastActiveAt).toLocaleDateString('en-NG',{day:'numeric',month:'short'}) : '—'}</div><div class="admin-summary-lbl">Last active</div></div>
          </div>
          ${s.currentPeriodEnd ? `<div style="font-size:12px;color:var(--tx3);margin-top:14px;">Current period ends ${new Date(s.currentPeriodEnd).toLocaleDateString('en-NG',{day:'numeric',month:'long',year:'numeric'})}.</div>` : ''}
          ${s.lastPaymentAmount ? `<div style="font-size:12px;color:var(--tx3);margin-top:4px;">Last payment: ₦${s.lastPaymentAmount.toLocaleString()} on ${new Date(s.lastPaymentAt).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'})}</div>` : ''}
          ${s.principalName ? `<div style="font-size:12px;color:var(--tx3);margin-top:10px;">Principal: ${esc(s.principalName)}${s.principalEmail ? ' · ' + esc(s.principalEmail) : ''}</div>` : ''}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><span class="card-title">🧾 Payment history</span></div>
        <div class="card-body">
          ${paymentsSnap.empty
            ? '<div style="font-size:12px;color:var(--tx3);">No payments yet.</div>'
            : `<div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>Date</th><th>Amount</th><th>Reference</th></tr></thead><tbody>
                ${paymentsSnap.docs.map(d => {
                  const p = d.data();
                  return `<tr><td>${new Date(p.paidAt).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'})}</td><td>₦${(p.amount||0).toLocaleString()}</td><td style="font-size:11px;color:var(--tx3);">${esc(p.reference)}</td></tr>`;
                }).join('')}
              </tbody></table></div>`
          }
        </div>
      </div>
    `;
  }catch(e){
    el.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><div class="empty-title">Could not load school</div><div style="font-size:12px;color:var(--tx3);">${esc(e.message)}</div></div>`;
  }
}
