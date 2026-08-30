function boot(){
  const ls = document.getElementById('loading-screen');
  // Config is hardcoded — firebase-setup screen is never needed
  try{app=firebase.app();}catch(e){app=firebase.initializeApp(FIREBASE_CONFIG);}
  auth=firebase.auth();db=firebase.firestore();
  // Storage requires the Blaze (pay-as-you-go) plan — schools staying on the
  // free Spark plan won't have a bucket provisioned yet. PHOTOS_ENABLED (see
  // permissions.js) is what actually gates the upload UI; this try/catch just
  // makes sure a missing bucket can never crash the whole app boot.
  try{storage=firebase.storage();}catch(e){storage=null;}
  auth.onAuthStateChanged(u=>{
    if(ls)ls.style.display='none';
    if(u){currentUser=u;loadAndLaunch();}
    else{showAuth('login');}
  });
}
function saveFirebaseConfig(){
  const raw=document.getElementById('fbs-config').value.trim();
  try{const c=JSON.parse(raw);if(!c.apiKey||!c.projectId){showToast('Invalid config');return;}
  safeStorage.setItem('st_firebase_config',JSON.stringify(c));showToast('Saved — loading...');setTimeout(()=>location.reload(),800);}
  catch(e){showToast('Invalid JSON');}
}
function showAuth(v){
  document.getElementById('firebase-setup').style.display='none';
  const aw=document.getElementById('auth-wrapper');
  aw.style.display='block';
  document.getElementById('main-app').style.display='none';
  ['login','register','forgot'].forEach(x=>document.getElementById('auth-'+x).style.display=x===v?'block':'none');
  initAuthAnimations();
  if(v==='login')setTimeout(initTypingEffect,50);

  // Diagnostic safety net: if the auth screen ends up with zero rendered height
  // (a sign of the mobile viewport-height clipping bug), force a fallback fixed height
  // so the user always sees something instead of a blank screen.
  setTimeout(() => {
    const rect = aw.getBoundingClientRect();
    if (rect.height < 50 || rect.width < 50) {
      aw.style.height = window.innerHeight + 'px';
      aw.style.width = window.innerWidth + 'px';
      const wrap = document.querySelector('.auth-wrap');
      if (wrap) { wrap.style.minHeight = window.innerHeight + 'px'; }
      const right = document.querySelector('.auth-right');
      if (right) { right.style.minHeight = window.innerHeight + 'px'; }
    }
  }, 100);
}
function selectRole(r){_role=r;['principal','lga','state'].forEach(x=>document.getElementById('role-'+x).classList.toggle('selected',x===r));}
function regStep(s){[1,2,3].forEach(x=>document.getElementById('reg-step'+x).style.display='none');document.getElementById('reg-step'+s).style.display='block';document.getElementById('reg-progress').style.width=(s/3*100)+'%';}

async function loginUser(){
  const e=document.getElementById('login-email').value.trim(),p=document.getElementById('login-pass').value;
  if(!e||!p){showToast('Fill in all fields');return;}
  if(!auth){showToast('Firebase not initialised — check your config');return;}
  const btn=document.querySelector('#auth-login .btn-primary');
  if(btn){btn.textContent='Signing in...';btn.disabled=true;}
  const startTime = Date.now();
  const tickInterval = setInterval(() => {
    if(btn) btn.textContent = 'Signing in... (' + Math.round((Date.now()-startTime)/1000) + 's)';
  }, 1000);
  try{
    await withTimeout(auth.signInWithEmailAndPassword(e,p), 15000, 'Sign in');
    clearInterval(tickInterval);
  }catch(err){
    clearInterval(tickInterval);
    const errorMsg = 'Login failed: ' + err.message;
    showToast(errorMsg);
    if(btn){btn.textContent='⚠️ '+err.message.slice(0,60);btn.disabled=false;}
    setTimeout(() => { if(btn) btn.textContent = 'Sign in →'; }, 6000);
  }
}
// Free email providers that are NOT accepted — schools must use a custom/institutional domain
const BLOCKED_EMAIL_DOMAINS = [
  'gmail.com','yahoo.com','yahoo.co.uk','hotmail.com','outlook.com','live.com',
  'aol.com','icloud.com','mail.com','protonmail.com','zoho.com','yandex.com',
  'gmx.com','rocketmail.com','ymail.com'
];

function isCustomSchoolEmail(email) {
  const domain = (email.split('@')[1] || '').toLowerCase().trim();
  if (!domain) return false;
  return !BLOCKED_EMAIL_DOMAINS.includes(domain);
}

function checkCustomEmail(email, warningElId) {
  const warnEl = document.getElementById(warningElId);
  if (!warnEl) return;
  const domain = (email.split('@')[1] || '').toLowerCase().trim();
  if (!domain) { warnEl.style.display = 'none'; return; }
  if (BLOCKED_EMAIL_DOMAINS.includes(domain)) {
    warnEl.style.display = 'block';
    warnEl.textContent = '⚠️ ' + domain + ' is a free email provider and is not accepted. Please use your school\'s own email domain (e.g. yourname@' + 'yourschool.edu.ng).';
  } else {
    warnEl.style.display = 'none';
  }
}

let _capturedGeo = null;

function captureSchoolLocation() {
  const btn = document.getElementById('geo-capture-btn');
  const status = document.getElementById('geo-status');
  if (!navigator.geolocation) {
    status.textContent = 'Location services are not available on this device.';
    return;
  }
  btn.textContent = '📍 Getting location...';
  btn.disabled = true;
  status.textContent = '';

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      _capturedGeo = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
      btn.textContent = '✓ Location captured';
      status.style.color = 'var(--green)';
      status.textContent = `Captured: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)} (±${Math.round(pos.coords.accuracy)}m). This will be saved with your school record.`;

      // Best-effort reverse geocode into the address field if it's empty
      const addrField = document.getElementById('reg-address');
      if (addrField && !addrField.value.trim()) {
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`);
          const data = await res.json();
          if (data && data.display_name) addrField.value = data.display_name;
        } catch(e) { /* reverse geocoding is best-effort; ignore failures */ }
      }
      setTimeout(() => { btn.disabled = false; }, 800);
    },
    (err) => {
      btn.textContent = '📍 Use my current location';
      btn.disabled = false;
      status.style.color = 'var(--red)';
      status.textContent = 'Could not get location — ' + (err.message || 'permission denied') + '. You can still type the address manually.';
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

async function registerUser(){
  const name=document.getElementById('reg-name').value.trim(),email=document.getElementById('reg-email').value.trim(),pass=document.getElementById('reg-pass').value;
  const school=document.getElementById('reg-school').value.trim(),motto=document.getElementById('reg-motto').value.trim();
  const lga=document.getElementById('reg-lga').value.trim(),state=document.getElementById('reg-state').value,type=document.getElementById('reg-type').value;
  const phone=document.getElementById('reg-phone').value.trim(),address=document.getElementById('reg-address').value.trim();
  if(!name||!email||!pass||!school||!lga||!state){showToast('Fill in all required fields');return;}
  if(!isCustomSchoolEmail(email)){
    showToast('Please use your school\'s own email domain — free providers like Gmail or Yahoo are not accepted.');
    regStep(1);
    return;
  }
  const btn=document.getElementById('reg-submit-btn');if(btn){btn.textContent='Creating...';btn.disabled=true;}
  try{
    const cred=await withTimeout(auth.createUserWithEmailAndPassword(email,pass), 15000, 'Account creation');
    const uid=cred.user.uid,sid='school_'+uid;
    await db.collection('users').doc(uid).set({name,email,role:_role,schoolId:sid,createdAt:new Date().toISOString()});
    const schoolRecord={
      name:school,motto,lga,state,type,phone,address,
      principalName:name,principalEmail:email,schoolId:sid,
      createdAt:new Date().toISOString(),
      // Subscription/billing (see js/billing.js + Super Admin console at
      // /admin.html) — every new school starts on a 14-day free trial so a
      // Principal can try the app before paying. studentCount/staffCount/
      // lastActiveAt are denormalized counters, refreshed each time the
      // Principal's dashboard loads (see updateSchoolUsageCounters() in
      // main.js) — this is what powers the admin console's per-school usage
      // view without needing new cross-tenant Firestore rules on every
      // school's subcollections.
      subscriptionStatus:'trial',
      trialEndsAt:new Date(Date.now()+14*24*60*60*1000).toISOString(),
      subscriptionPlan:'standard',
      currentPeriodEnd:null,
      lastPaymentAt:null,
      lastPaymentAmount:null,
      studentCount:0,
      staffCount:0,
      lastActiveAt:new Date().toISOString()
    };
    if(_capturedGeo) schoolRecord.location = _capturedGeo;
    await db.collection('schools').doc(sid).set(schoolRecord);
    showToast('Account created! Welcome ✓');
  }catch(e){showToast('Error: '+e.message);btn.textContent='Create account & get started →';btn.disabled=false;}
}
async function forgotPassword(){
  const e=document.getElementById('forgot-email').value.trim();if(!e){showToast('Enter your email');return;}
  try{await auth.sendPasswordResetEmail(e);showToast('Reset link sent!');}catch(e){showToast('Error: '+e.message);}
}
function signOutUser(){
  auth.signOut().then(()=>{currentUser=null;currentProfile=null;schoolData={students:{},teachers:{},attendance:{},fees:[],expenses:[],settings:{}};
  if(typeof _subjectPoolsCache!=='undefined')_subjectPoolsCache=null;
  if(typeof _subjectListsCache!=='undefined')_subjectListsCache=null;
  // Timetable data is cached per-session too (see loadTimetableData() in
  // timetable.js, guarded by _ttState.loaded) — without resetting it here,
  // switching accounts in the same browser tab (e.g. QA testing, or a
  // shared device) would keep showing the PREVIOUS account's cached
  // config/classes until a full page reload, same staleness risk the two
  // caches above already guard against.
  if(typeof _ttState!=='undefined'){_ttState.loaded=false;_ttState.configs={primary:null,jss:null,sss:null};_ttState.classes={};_ttState.sssSubjects=[];_ttState.selectedClass=null;_ttState.editingSlot=null;}
  document.getElementById('main-app').style.display='none';showAuth('login');});
}
async function loadAndLaunch(){
  const slowNotice = setTimeout(() => showToast('Still loading your school data... check your connection'), 5000);
  try{
    // Staff (Staff ID + PIN) sessions sign in via a custom token minted by
    // netlify/functions/staff-auth.js, which stamps role/schoolId/department/etc.
    // as custom claims. On reload, Firebase Auth restores that session from
    // IndexedDB — detect it here via claims instead of looking for a /users/{uid}
    // doc, since staff profiles live under schools/{schoolId}/staffAccounts instead.
    const tokenResult = await withTimeout(currentUser.getIdTokenResult(), 15000, 'Loading session');
    const claims = tokenResult.claims;

    if (claims.staffId) {
      currentProfile = {
        name: claims.name || 'Staff',
        role: claims.role,
        roles: Array.isArray(claims.roles) && claims.roles.length ? claims.roles : [claims.role || 'teacher'],
        schoolId: claims.schoolId,
        classAssigned: claims.classAssigned || '',
        department: claims.department || null,
        subjects: Array.isArray(claims.subjects) ? claims.subjects : [],
        subjectAssignments: Array.isArray(claims.subjectAssignments) ? claims.subjectAssignments : [],
        staffId: claims.staffId,
        isStaffLogin: true
      };
      const ss=await withTimeout(db.collection('schools').doc(currentProfile.schoolId).get(), 15000, 'Loading school');
      if(ss.exists)schoolData.settings=ss.data();
      await withTimeout(loadSchoolData(), 15000, 'Loading school data');
      await withTimeout(loadClassArms(), 15000, 'Loading classes');
      clearTimeout(slowNotice);
      showStaffApp();
      return;
    }

    // Principal / LGA / State — email+password session, profile lives in /users/{uid}
    const ps=await withTimeout(db.collection('users').doc(currentUser.uid).get(), 15000, 'Loading profile');
    if(!ps.exists){showAuth('register');return;}
    currentProfile=ps.data();
    const ss=await withTimeout(db.collection('schools').doc(currentProfile.schoolId).get(), 15000, 'Loading school');
    if(ss.exists)schoolData.settings=ss.data();
    await withTimeout(loadSchoolData(), 15000, 'Loading school data');
    await withTimeout(loadClassArms(), 15000, 'Loading classes');
    clearTimeout(slowNotice);
    showMainApp();
  }catch(e){
    clearTimeout(slowNotice);
    showToast('Error: '+e.message);
    showAuth('login');
  }
}
function showMainApp(){
  document.getElementById('firebase-setup').style.display='none';
  document.getElementById('auth-wrapper').style.display='none';
  document.getElementById('main-app').style.display='flex';
  // Principal/LGA/State are always single-role — normalize to a `roles` array
  // too so can()/applyRoleNav() (which support multi-role staff) work the
  // same way for every account type.
  if(!Array.isArray(currentProfile.roles)||!currentProfile.roles.length) currentProfile.roles=[currentProfile?.role||'principal'];
  const s=schoolData.settings;
  document.getElementById('snav-school-name').textContent=s?.name||'My School';
  document.getElementById('snav-school-meta').textContent=joinRoleLabels(currentProfile.roles)+' · '+(s?.lga||'')+', '+(s?.state||'');
  const n=currentProfile?.name||'U';
  const school=schoolData.settings;
  // Update topbar
  const av=document.getElementById('topbar-avatar');if(av)av.textContent=n.charAt(0).toUpperCase();
  const un=document.getElementById('topbar-user-name');if(un)un.textContent=n;
  const ur=document.getElementById('topbar-user-role');if(ur)ur.textContent=joinRoleLabels(currentProfile.roles);
  const sn=document.getElementById('topbar-school-name');if(sn)sn.textContent=school?.name||'My School';
  if(window.innerWidth<769){const ma=document.getElementById('main-area');ma.style.marginLeft='0';ma.style.width='100%';}
  applyRoleNav(currentProfile.roles);
  renderSubjects();render();startListener();
  if(typeof updateSchoolUsageCounters==='function') updateSchoolUsageCounters();
  if(currentProfile.roles.includes('principal') && typeof checkBillingReturnFromUrl==='function') checkBillingReturnFromUrl();
}
// ══ STUDENT / PARENT PORTAL ══
let _portalStudent = null;
let _portalSchoolId = null;

async function loginStudent() {
  const studentId = (document.getElementById('student-id-input').value || '').trim().toUpperCase();
  const pin = (document.getElementById('student-pin-input').value || '').trim();
  if (!studentId || !pin) { showToast('Enter the Student ID and PIN'); return; }

  const btn = document.querySelector('#student-login-form .btn-primary');
  if (btn) { btn.textContent = 'Checking...'; btn.disabled = true; }

  try {
    const idxSnap = await db.collection('studentIdIndex').doc(studentId).get();
    if (!idxSnap.exists) {
      showToast('Student ID not found. Check with the school.');
      if (btn) { btn.textContent = 'View Report →'; btn.disabled = false; }
      return;
    }
    const { schoolId, studentDocId } = idxSnap.data();

    const studentSnap = await db.collection('schools').doc(schoolId)
      .collection('students').doc(studentDocId).get();

    if (!studentSnap.exists) {
      showToast('Student record not found.');
      if (btn) { btn.textContent = 'View Report →'; btn.disabled = false; }
      return;
    }
    const studentData = studentSnap.data();

    if (studentData.studentPin !== pin) {
      showToast('Incorrect PIN. Check with the school.');
      if (btn) { btn.textContent = 'View Report →'; btn.disabled = false; }
      return;
    }

    // Success — load everything needed for the report card
    _portalStudent = { id: studentDocId, ...studentData };
    _portalSchoolId = schoolId;

    const schoolSnap = await db.collection('schools').doc(schoolId).get();
    _portalStudent.__school = schoolSnap.exists ? schoolSnap.data() : {};

    const [feesSnap, resultsSnap, feePaymentsSnap, structuresSnap] = await Promise.all([
      db.collection('schools').doc(schoolId).collection('fees').where('studentId','==',studentDocId).get(),
      db.collection('schools').doc(schoolId).collection('results').where('studentId','==',studentDocId).get(),
      db.collection('schools').doc(schoolId).collection('feePayments').where('studentId','==',studentDocId).get(),
      db.collection('schools').doc(schoolId).collection('classFeeStructures').get()
    ]);
    _portalStudent.__fees = [];
    feesSnap.forEach(d => _portalStudent.__fees.push(d.data()));
    _portalStudent.__results = [];
    resultsSnap.forEach(d => _portalStudent.__results.push(d.data()));
    _portalStudent.__feePayments = [];
    feePaymentsSnap.forEach(d => _portalStudent.__feePayments.push({id:d.id,...d.data()}));
    _portalStudent.__classFeeStructures = {};
    structuresSnap.forEach(d => _portalStudent.__classFeeStructures[d.id] = d.data());

    // Pull punctuality/regularity from per-class attendance records for this term
    const armKey = (studentData.class||'').replace(/ /g,'_');
    const attSnap = await db.collection('schools').doc(schoolId)
      .collection('classAttendance')
      .where(firebase.firestore.FieldPath.documentId(), '>=', armKey + '_')
      .where(firebase.firestore.FieldPath.documentId(), '<', armKey + '_')
      .get();
    let presentDays = 0, lateDays = 0, absentDays = 0, totalDays = 0;
    attSnap.forEach(doc => {
      const rec = doc.data();
      if (rec[studentDocId]) {
        totalDays++;
        if (rec[studentDocId] === 'present') presentDays++;
        else if (rec[studentDocId] === 'late') lateDays++;
        else if (rec[studentDocId] === 'absent') absentDays++;
      }
    });
    _portalStudent.__attendance = { presentDays, lateDays, absentDays, totalDays };

    document.getElementById('firebase-setup').style.display = 'none';
    document.getElementById('auth-wrapper').style.display = 'none';
    document.getElementById('main-app').style.display = 'none';
    document.getElementById('student-portal').style.display = 'block';

    renderStudentPortal();

  } catch (e) {
    showToast('Error: ' + e.message);
    if (btn) { btn.textContent = 'View Report →'; btn.disabled = false; }
  }
}

function signOutStudentPortal() {
  _portalStudent = null;
  _portalSchoolId = null;
  document.getElementById('student-portal').style.display = 'none';
  showAuth('login');
  setLoginType('student');
}

// -- PARTICLE SYSTEM --
function initParticles() {
  const container = document.getElementById('auth-particles');
  if (!container) return;
  const colors = [
    'rgba(37,99,168,.6)', 'rgba(232,160,32,.5)', 'rgba(15,118,110,.5)',
    'rgba(255,255,255,.3)', 'rgba(99,37,168,.4)', 'rgba(74,222,128,.4)'
  ];
  const shapes = ['circle', 'square', 'diamond'];
  for (let i = 0; i < 35; i++) {
    const p = document.createElement('div');
    const size = Math.random() * 12 + 4;
    const color = colors[Math.floor(Math.random() * colors.length)];
    const duration = Math.random() * 15 + 8;
    const delay = Math.random() * 15;
    const left = Math.random() * 100;
    const shape = shapes[Math.floor(Math.random() * shapes.length)];
    p.style.cssText = `
      position:absolute;
      width:${size}px;
      height:${size}px;
      left:${left}%;
      background:${color};
      border-radius:${shape === 'circle' ? '50%' : shape === 'square' ? '2px' : '0'};
      transform:${shape === 'diamond' ? 'rotate(45deg)' : 'none'};
      animation:particle-rise ${duration}s ${delay}s linear infinite;
      box-shadow:0 0 ${size * 2}px ${color};
    `;
    container.appendChild(p);
  }
}

// -- MOUSE PARALLAX --
function initParallax() {
  const bg = document.querySelector('.auth-bg');
  const blobs = document.querySelectorAll('.auth-blob');
  const geos = document.querySelectorAll('.geo-shape');
  if (!bg) return;
  document.addEventListener('mousemove', function(e) {
    if (!document.getElementById('auth-wrapper') || document.getElementById('auth-wrapper').style.display === 'none') return;
    const x = (e.clientX / window.innerWidth - 0.5) * 2;
    const y = (e.clientY / window.innerHeight - 0.5) * 2;
    blobs.forEach((b, i) => {
      const depth = (i + 1) * 8;
      b.style.transform = `translate(${x * depth}px, ${y * depth}px) scale(1)`;
    });
    geos.forEach((g, i) => {
      const depth = (i % 3 + 1) * 5;
      const rotation = (i * 30) + (x * 15);
      g.style.transform = `translate(${x * depth}px, ${y * depth}px) rotate(${rotation}deg)`;
    });
  });
}

// -- TYPING ANIMATION for hero text --
function initTypingEffect() {
  const hero = document.querySelector('.auth-hero');
  if (!hero) return;
  // Already set, just add entrance animation
  hero.style.opacity = '0';
  hero.style.transform = 'translateY(20px)';
  setTimeout(() => {
    hero.style.transition = 'all 0.8s cubic-bezier(.4,0,.2,1)';
    hero.style.opacity = '1';
    hero.style.transform = 'translateY(0)';
  }, 300);
  // Animate badges one by one
  const badges = document.querySelectorAll('.auth-badge');
  badges.forEach((b, i) => {
    b.style.opacity = '0';
    b.style.transform = 'translateY(10px)';
    setTimeout(() => {
      b.style.transition = 'all 0.4s ease';
      b.style.opacity = '1';
      b.style.transform = 'translateY(0)';
    }, 600 + i * 100);
  });
}

let _authAnimInit = false;
function initAuthAnimations() {
  if(_authAnimInit) return;
  _authAnimInit = true;
  initParticles();
  initParallax();
}

// ── TERM PIN MANAGEMENT ──
// ══ STAFF LOGIN SYSTEM ══

let _loginType = 'admin';

function setLoginType(type) {
  _loginType = type;
  document.getElementById('ltype-admin').classList.toggle('active', type === 'admin');
  document.getElementById('ltype-staff').classList.toggle('active', type === 'staff');
  document.getElementById('ltype-student').classList.toggle('active', type === 'student');
  document.getElementById('admin-login-form').style.display = type === 'admin' ? 'block' : 'none';
  document.getElementById('staff-login-form').style.display = type === 'staff' ? 'block' : 'none';
  document.getElementById('student-login-form').style.display = type === 'student' ? 'block' : 'none';
}

// ── STAFF LOGIN ──
// Staff ID + PIN are verified server-side (netlify/functions/staff-auth.js) using
// the Firebase Admin SDK, which returns a real Firebase Auth custom token carrying
// {role, schoolId, department, classAssigned} as custom claims. Signing in with that
// token means request.auth is no longer null for staff — Firestore security rules
// can now check request.auth.token.role/.schoolId/.department, matching how
// Principal/LGA/State accounts already work via email+password.
async function loginStaff() {
  const staffId = (document.getElementById('staff-id-input').value || '').trim().toUpperCase();
  const pin = (document.getElementById('staff-pin-input').value || '').trim();
  if (!staffId || !pin) { showToast('Enter your Staff ID and PIN'); return; }

  const btn = document.querySelector('#staff-login-form .btn-primary');
  if (btn) { btn.textContent = 'Signing in...'; btn.disabled = true; }

  try {
    const res = await withTimeout(
      fetch('/.netlify/functions/staff-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffId, pin })
      }),
      15000, 'Sign in'
    );
    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || 'Sign in failed. Check your Staff ID and PIN.');
      if (btn) { btn.textContent = 'Sign in →'; btn.disabled = false; }
      return;
    }

    await auth.signInWithCustomToken(data.customToken);

    currentProfile = { ...data.profile };
    if (!Array.isArray(currentProfile.roles) || !currentProfile.roles.length) currentProfile.roles = [currentProfile.role || 'teacher'];

    const schoolSnap = await db.collection('schools').doc(currentProfile.schoolId).get();
    if (schoolSnap.exists) schoolData.settings = schoolSnap.data();

    await loadSchoolData();
    await loadClassArms();
    // _activeTerm is a per-device view preference (see classes.js), left as
    // whatever this device last had in localStorage — the shared term-PIN
    // system that used to also encode "which term is active" was removed
    // along with the shared PIN, since it was a security risk.

    showStaffApp();

  } catch (e) {
    showToast('Error: ' + e.message);
    if (btn) { btn.textContent = 'Sign in →'; btn.disabled = false; }
  }
}

// ── SHOW STAFF APP ──
function showStaffApp() {
  document.getElementById('firebase-setup').style.display = 'none';
  document.getElementById('auth-wrapper').style.display = 'none';
  document.getElementById('main-app').style.display = 'flex';

  const name = currentProfile?.name || 'Staff';
  const roles = currentProfile?.roles || [currentProfile?.role || 'teacher'];
  const cls = currentProfile?.classAssigned || '';

  document.getElementById('snav-school-name').textContent = schoolData.settings?.name || 'My School';
  document.getElementById('snav-school-meta').textContent = joinRoleLabels(roles) + (cls ? ' · ' + cls : '');
  const av = document.getElementById('topbar-avatar');
  if (av) av.textContent = name.charAt(0).toUpperCase();
  const un = document.getElementById('topbar-user-name');
  if (un) un.textContent = name;
  const ur = document.getElementById('topbar-user-role');
  if (ur) ur.textContent = joinRoleLabels(roles);
  const sn = document.getElementById('topbar-school-name');
  if (sn) sn.textContent = schoolData.settings?.name || 'My School';

  applyRoleNav(roles);

  // Whoever holds a classAssigned (Class/Subject Teacher, Year Tutor, or a
  // combo like HOD+Class Teacher) lands straight on their class; everyone
  // else lands on their tailored Dashboard (see renderDashboard in main.js).
  const crossClassRoles = ['hod','vp-academics','vp-admin','exam-board'];
  const landsOnOwnClass = !!cls && !roles.some(r=>crossClassRoles.includes(r));
  if (landsOnOwnClass) {
    _currentClassLevel = cls.replace(/[ABC]$/, '').trim();
    _currentClassArm = cls;
    switchScreen('class-detail', null);
    renderClassDetail();
  } else if (roles.includes('bursar') && roles.length===1) {
    switchScreen('fees', document.getElementById('snav-fees'));
    renderFees();
  } else {
    switchScreen('dashboard', document.getElementById('snav-dashboard'));
    renderDashboard();
  }

  if (window.innerWidth < 769) {
    document.getElementById('main-area').style.marginLeft = '0';
  }

  startListener();
}
