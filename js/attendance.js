// ATTENDANCE
// "Principal can view, not enter" — Principal and Year Tutor hold attendance:'view'
// in PERMISSIONS (permissions.js), matching the Firestore rule (isStaffOf(schoolId)
// && role in ['teacher','subject-teacher']). Previously the marking UI itself
// (present/late/absent buttons, "All present") was unguarded — a view-only role
// could click around freely and only get blocked with a generic error at Save
// time. canEditAttendance() below is now checked everywhere the UI lets someone
// change a mark, not just at the final write.
function canEditAttendance(){ return can(currentProfile?.roles||currentProfile?.role,'attendance','edit'); }

function renderAttendance(){
  document.getElementById('att-date-sub').textContent=new Date().toLocaleDateString('en-NG',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const students=Object.entries(schoolData.students).map(([id,s])=>({id,...s}));
  // A Class/Subject Teacher is assigned to exactly one class — restrict the
  // class filter chips to just that class so they can't mark/view attendance
  // for classes that aren't theirs (see isClassScopedRole in classes.js).
  if(typeof isClassScopedRole==='function' && isClassScopedRole()){
    const myClass=currentProfile.classAssigned;
    _attClass=myClass;
    document.getElementById('att-class-filter').innerHTML=`<div class="chip active">${myClass}</div>`;
  } else {
    const cls=[...new Set(students.map(s=>s.class).filter(Boolean))].sort();
    document.getElementById('att-class-filter').innerHTML=['all',...cls].map(c=>`<div class="chip ${_attClass===c?'active':''}" onclick="setAttClass('${c}')">${c==='all'?'All':c}</div>`).join('');
  }
  const filtered=_attClass==='all'?students:students.filter(s=>s.class===_attClass);
  filtered.forEach(s=>{if(!_attState[s.id])_attState[s.id]=(schoolData.attendance||{})[s.id]||null;});
  updateAttSummary(filtered);

  const canEdit=canEditAttendance();
  const badge=document.getElementById('att-viewonly-badge'),allBtn=document.getElementById('att-btn-allpresent'),saveBtn=document.getElementById('att-btn-save');
  if(badge)badge.style.display=canEdit?'none':'inline-block';
  if(allBtn)allBtn.style.display=canEdit?'':'none';
  if(saveBtn)saveBtn.style.display=canEdit?'':'none';

  const grid=document.getElementById('att-grid');
  if(!filtered.length){grid.innerHTML='<div class="empty-state"><div class="empty-icon">📋</div><div class="empty-title">No students in this class</div></div>';return;}
  grid.innerHTML=filtered.map(s=>{
    const st=_attState[s.id];
    const btns=canEdit
      ?`<button class="att-btn ${st==='present'?'p':''}" onclick="setAtt('${s.id}','present')" title="Present">✓</button><button class="att-btn ${st==='late'?'l':''}" onclick="setAtt('${s.id}','late')" title="Late">⏰</button><button class="att-btn ${st==='absent'?'a':''}" onclick="setAtt('${s.id}','absent')" title="Absent">✗</button>`
      :`<button class="att-btn ${st==='present'?'p':''}" disabled title="Present">✓</button><button class="att-btn ${st==='late'?'l':''}" disabled title="Late">⏰</button><button class="att-btn ${st==='absent'?'a':''}" disabled title="Absent">✗</button>`;
    return`<div class="att-card ${st==='present'?'mp':st==='absent'?'ma':st==='late'?'ml':''}" id="att-${s.id}"><div class="avatar sm">${initials(s.firstName,s.lastName)}</div><div style="flex:1;min-width:0;"><div class="att-name">${s.firstName} ${s.lastName}</div><div class="att-cls">${s.class}</div></div><div class="att-btns">${btns}</div></div>`;
  }).join('');
}
function setAttClass(c){
  if(typeof isClassScopedRole==='function' && isClassScopedRole())return; // no chip to switch to — only their class is rendered
  _attClass=c;renderAttendance();
}
function setAtt(id,status){
  if(!canEditAttendance()){showToast('Your role has view-only access to attendance.');return;}
  _attState[id]=_attState[id]===status?null:status;
  const card=document.getElementById('att-'+id);
  if(card){card.className='att-card'+(_attState[id]?(_attState[id]==='present'?' mp':_attState[id]==='absent'?' ma':' ml'):'');const b=card.querySelectorAll('.att-btn');b[0].className='att-btn'+(_attState[id]==='present'?' p':'');b[1].className='att-btn'+(_attState[id]==='late'?' l':'');b[2].className='att-btn'+(_attState[id]==='absent'?' a':'');}
  const students=Object.entries(schoolData.students).map(([id,s])=>({id,...s}));
  updateAttSummary(_attClass==='all'?students:students.filter(s=>s.class===_attClass));
}
function updateAttSummary(filtered){
  document.getElementById('att-total').textContent=filtered.length;
  document.getElementById('att-present-count').textContent=filtered.filter(s=>_attState[s.id]==='present').length;
  document.getElementById('att-absent-count').textContent=filtered.filter(s=>_attState[s.id]==='absent').length;
  document.getElementById('att-late-count').textContent=filtered.filter(s=>_attState[s.id]==='late').length;
}
function markAllPresent(){
  if(!canEditAttendance()){showToast('Your role has view-only access to attendance.');return;}
  const students=Object.entries(schoolData.students).map(([id,s])=>({id,...s}));
  const filtered=_attClass==='all'?students:students.filter(s=>s.class===_attClass);
  filtered.forEach(s=>_attState[s.id]='present');renderAttendance();showToast('All marked present');
}
async function saveAttendance(){
  if(!currentProfile?.schoolId)return;
  if(!canEditAttendance()){showToast('Your role has view-only access to attendance.');return;}
  try{await db.collection('schools').doc(currentProfile.schoolId).collection('attendance').doc(todayKey()).set(_attState,{merge:true});schoolData.attendance={...schoolData.attendance,..._attState};showToast('Attendance saved ✓');}
  catch(e){showToast('Error: '+e.message);}
}
function simulateGateScan(){
  const box=document.getElementById('gate-fp-box'),res=document.getElementById('gate-scan-result');
  box.className='fp-scanner scanning';box.querySelector('.fp-label').textContent='Scanning...';res.innerHTML='';
  setTimeout(()=>{
    const withFp=Object.entries(schoolData.students).map(([id,s])=>({id,...s})).filter(s=>s.fingerprints?.length);
    if(!withFp.length){box.className='fp-scanner';box.querySelector('.fp-label').textContent='No fingerprints registered yet';return;}
    const m=withFp[Math.floor(Math.random()*withFp.length)];
    _attState[m.id]='present';schoolData.attendance[m.id]='present';
    box.className='fp-scanner captured';box.querySelector('.fp-label').textContent='Match found!';
    res.innerHTML=`<div style="background:#f0fdf4;border:1.5px solid #4ade80;border-radius:12px;padding:14px;text-align:center;margin-top:10px;"><div style="font-size:22px;margin-bottom:6px;">✅</div><div style="font-size:15px;font-weight:800;color:var(--green);">${m.firstName} ${m.lastName}</div><div style="font-size:12px;color:var(--tx3);margin-top:2px;">${m.class} · ${new Date().toLocaleTimeString('en-NG',{hour:'2-digit',minute:'2-digit'})} — PRESENT</div></div>`;
    setTimeout(()=>{box.className='fp-scanner';box.querySelector('.fp-label').textContent='Waiting for fingerprint...';res.innerHTML='';},3000);
  },1400);
}

// -- CLASS ATTENDANCE TAB (sectioned per class arm) --
let _classAttCache = {}; // arm -> { studentId: status }

async function loadClassAttendanceToday(arm) {
  if (!currentProfile?.schoolId) return;
  try {
    const doc = await db.collection('schools').doc(currentProfile.schoolId)
      .collection('classAttendance').doc(arm.replace(/ /g,'_') + '_' + todayKey()).get();
    _classAttCache[arm] = doc.exists ? doc.data() : {};
  } catch(e) { _classAttCache[arm] = {}; }
}

function renderClassAttendanceTab(students) {
  const arm = _currentClassArm;
  const state = _classAttCache[arm] || {};
  const present = students.filter(s => state[s.id] === 'present').length;
  const absent  = students.filter(s => state[s.id] === 'absent').length;
  const late    = students.filter(s => state[s.id] === 'late').length;
  const canEdit = canEditAttendance();

  if (!students.length) {
    return '<div class="empty-state"><div class="empty-icon">📋</div><div class="empty-title">No students in this class</div></div>';
  }

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
      <div style="font-size:13px;color:var(--tx2);">${new Date().toLocaleDateString('en-NG',{weekday:'long',day:'numeric',month:'long'})} · ${arm} attendance</div>
      ${canEdit ? `<div style="display:flex;gap:8px;">
        <button class="btn-sm btn-green" style="color:#fff;" onclick="markClassAllPresent()">✓ All present</button>
        <button class="btn-sm btn-navy" style="color:#fff;" onclick="saveClassAttendance()">💾 Save</button>
      </div>` : `<span style="font-size:11px;font-weight:700;color:var(--tx3);background:var(--sur3);padding:6px 12px;border-radius:20px;">👁 View only — your role can't mark attendance</span>`}
    </div>
    <div class="att-summary" style="margin-bottom:14px;">
      <div class="att-sum-card"><div class="att-sum-num" style="color:var(--navy);">${students.length}</div><div class="att-sum-lbl">Total</div></div>
      <div class="att-sum-card"><div class="att-sum-num" style="color:var(--green);">${present}</div><div class="att-sum-lbl">Present</div></div>
      <div class="att-sum-card"><div class="att-sum-num" style="color:var(--red);">${absent}</div><div class="att-sum-lbl">Absent</div></div>
      <div class="att-sum-card"><div class="att-sum-num" style="color:var(--amber);">${late}</div><div class="att-sum-lbl">Late</div></div>
    </div>
    <div class="att-grid">
      ${students.map(s => {
        const st = state[s.id];
        const btns = canEdit
          ? `<button class="att-btn ${st==='present'?'p':''}" onclick="setClassAtt('${s.id}','present')" title="Present">✓</button>
            <button class="att-btn ${st==='late'?'l':''}" onclick="setClassAtt('${s.id}','late')" title="Late">⏰</button>
            <button class="att-btn ${st==='absent'?'a':''}" onclick="setClassAtt('${s.id}','absent')" title="Absent">✗</button>`
          : `<button class="att-btn ${st==='present'?'p':''}" disabled title="Present">✓</button>
            <button class="att-btn ${st==='late'?'l':''}" disabled title="Late">⏰</button>
            <button class="att-btn ${st==='absent'?'a':''}" disabled title="Absent">✗</button>`;
        return `<div class="att-card ${st==='present'?'mp':st==='absent'?'ma':st==='late'?'ml':''}" id="catt-${s.id}">
          <div class="avatar sm">${initials(s.firstName,s.lastName)}</div>
          <div style="flex:1;min-width:0;"><div class="att-name">${s.firstName} ${s.lastName}</div><div class="att-cls">${s.admNo}</div></div>
          <div class="att-btns">${btns}</div>
        </div>`;
      }).join('')}
    </div>`;
}

function setClassAtt(studentId, status) {
  if (!canEditAttendance()) { showToast('Your role has view-only access to attendance.'); return; }
  const arm = _currentClassArm;
  if (!_classAttCache[arm]) _classAttCache[arm] = {};
  _classAttCache[arm][studentId] = _classAttCache[arm][studentId] === status ? null : status;

  const card = document.getElementById('catt-' + studentId);
  const st = _classAttCache[arm][studentId];
  if (card) {
    card.className = 'att-card' + (st ? (st==='present'?' mp':st==='absent'?' ma':' ml') : '');
    const b = card.querySelectorAll('.att-btn');
    b[0].className = 'att-btn' + (st==='present'?' p':'');
    b[1].className = 'att-btn' + (st==='late'?' l':'');
    b[2].className = 'att-btn' + (st==='absent'?' a':'');
  }
  // Refresh summary counts
  const students = getStudentsInArm(arm);
  const tab = document.getElementById('class-tab-attendance');
  if (tab) tab.innerHTML = renderClassAttendanceTab(students);
}

function markClassAllPresent() {
  if (!canEditAttendance()) { showToast('Your role has view-only access to attendance.'); return; }
  const arm = _currentClassArm;
  const students = getStudentsInArm(arm);
  if (!_classAttCache[arm]) _classAttCache[arm] = {};
  students.forEach(s => _classAttCache[arm][s.id] = 'present');
  const tab = document.getElementById('class-tab-attendance');
  if (tab) tab.innerHTML = renderClassAttendanceTab(students);
  showToast('All marked present');
}

async function saveClassAttendance() {
  const arm = _currentClassArm;
  if (!currentProfile?.schoolId || !arm) return;
  // This check was previously missing entirely on the class-level Save (unlike
  // the global Attendance screen's saveAttendance()) — a view-only role could
  // reach here and get nothing but a raw Firestore permission-denied error.
  if (!canEditAttendance()) { showToast('Your role has view-only access to attendance.'); return; }
  try {
    const docId = arm.replace(/ /g,'_') + '_' + todayKey();
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('classAttendance').doc(docId).set(_classAttCache[arm] || {}, { merge: true });

    // Also roll into the school-wide attendance doc so dashboard/global Attendance screen stays accurate
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('attendance').doc(todayKey()).set(_classAttCache[arm] || {}, { merge: true });
    schoolData.attendance = { ...schoolData.attendance, ...(_classAttCache[arm]||{}) };

    showToast(arm + ' attendance saved ✓');
  } catch(e) { showToast('Error: ' + e.message); }
}

// ══ STAFF ATTENDANCE ══
let _staffAttState = {};

async function renderStaffAttendance() {
  if (!currentProfile?.schoolId) return;
  try {
    if (!schoolData.staffAccounts) await loadAndRenderStaffAccounts();
    const todaySnap = await db.collection('schools').doc(currentProfile.schoolId)
      .collection('staffAttendance').doc(todayKey()).get();
    schoolData.staffAttendanceToday = todaySnap.exists ? todaySnap.data() : {};
  } catch(e) { schoolData.staffAttendanceToday = {}; }

  const staff = schoolData.staffAccounts || [];
  staff.forEach(s => { if (!_staffAttState[s.id]) _staffAttState[s.id] = schoolData.staffAttendanceToday[s.id] || null; });
  updateStaffAttSummary(staff);

  const grid = document.getElementById('satt-grid');
  if (!grid) return;
  if (!staff.length) { grid.innerHTML = '<div class="empty-state"><div class="empty-icon">👩‍🏫</div><div class="empty-title">No staff accounts yet</div><div class="empty-sub">Create staff logins first, then track their daily attendance here.</div></div>'; return; }

  grid.innerHTML = staff.map(s => {
    const st = _staffAttState[s.id];
    return `<div class="att-card ${st==='present'?'mp':st==='absent'?'ma':st==='late'?'ml':''}" id="satt-${s.id}">
      <div class="avatar sm">${initials(s.name.split(' ')[0],s.name.split(' ')[1]||'')}</div>
      <div style="flex:1;min-width:0;"><div class="att-name">${s.name}</div><div class="att-cls">${s.id} · ${s.classAssigned||s.role}</div></div>
      <div class="att-btns">
        <button class="att-btn ${st==='present'?'p':''}" onclick="setStaffAtt('${s.id}','present')" title="Present">✓</button>
        <button class="att-btn ${st==='late'?'l':''}" onclick="setStaffAtt('${s.id}','late')" title="Late">⏰</button>
        <button class="att-btn ${st==='absent'?'a':''}" onclick="setStaffAtt('${s.id}','absent')" title="Absent">✗</button>
      </div>
    </div>`;
  }).join('');
}

function setStaffAtt(staffId, status) {
  _staffAttState[staffId] = _staffAttState[staffId] === status ? null : status;
  const card = document.getElementById('satt-' + staffId);
  if (card) {
    card.className = 'att-card' + (_staffAttState[staffId] ? (_staffAttState[staffId]==='present'?' mp':_staffAttState[staffId]==='absent'?' ma':' ml') : '');
    const b = card.querySelectorAll('.att-btn');
    b[0].className = 'att-btn' + (_staffAttState[staffId]==='present'?' p':'');
    b[1].className = 'att-btn' + (_staffAttState[staffId]==='late'?' l':'');
    b[2].className = 'att-btn' + (_staffAttState[staffId]==='absent'?' a':'');
  }
  updateStaffAttSummary(schoolData.staffAccounts || []);
}

function updateStaffAttSummary(staff) {
  document.getElementById('satt-total').textContent = staff.length;
  document.getElementById('satt-present-count').textContent = staff.filter(s=>_staffAttState[s.id]==='present').length;
  document.getElementById('satt-absent-count').textContent = staff.filter(s=>_staffAttState[s.id]==='absent').length;
  document.getElementById('satt-late-count').textContent = staff.filter(s=>_staffAttState[s.id]==='late').length;
}

function markAllStaffPresent() {
  (schoolData.staffAccounts || []).forEach(s => _staffAttState[s.id] = 'present');
  renderStaffAttendance();
  showToast('All staff marked present');
}

async function saveStaffAttendance() {
  if (!currentProfile?.schoolId) return;
  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('staffAttendance').doc(todayKey()).set(_staffAttState, { merge: true });
    schoolData.staffAttendanceToday = { ...schoolData.staffAttendanceToday, ..._staffAttState };
    showToast('Staff attendance saved ✓');
  } catch(e) { showToast('Error: ' + e.message); }
}
