// STUDENTS
function studentFeeStatus(s){
  const structure=structureFor(studentClassLevel(s));
  const expected=structure?.totalAmount||0;
  const paid=studentPaidTotal(s.id);
  return expected===0?'owing':paid>=expected?'paid':paid>0?'partial':'owing';
}
function renderStudents(q=''){
  const el=document.getElementById('students-list');
  // Graduated/transferred/withdrawn students are kept in Firestore for their
  // historical records but excluded from the active roster by default — see
  // isActiveStudent() and the Promotion feature further down this file. The
  // "Former students" chip flips this filter to show only inactive ones.
  const allStudents=Object.entries(schoolData.students).map(([id,s])=>({id,...s}))
    .filter(s => typeof _showingFormerStudents!=='undefined' && _showingFormerStudents ? !isActiveStudent(s) : isActiveStudent(s));
  const promoteBtn=document.getElementById('btn-promote-students');
  if(promoteBtn) promoteBtn.style.display = currentProfile?.role==='principal' ? '' : 'none';
  let students=allStudents;
  if(_stuClass!=='all')students=students.filter(s=>s.class===_stuClass);
  if(q){const lq=q.toLowerCase();students=students.filter(s=>(s.firstName+' '+s.lastName).toLowerCase().includes(lq)||(s.admNo||'').toLowerCase().includes(lq)||(s.class||'').toLowerCase().includes(lq));}
  document.getElementById('students-count-sub').textContent=allStudents.length+' students enrolled · '+students.length+' showing';
  renderSSSAssignmentBanner();
  const cls=[...new Set(allStudents.map(s=>s.class).filter(Boolean))].sort();
  document.getElementById('class-filter-row').innerHTML=['all',...cls].map(c=>`<div class="chip ${_stuClass===c?'active':''}" onclick="setStuClass('${c}')">${c==='all'?'All classes':c}</div>`).join('');

  // Fee-status summary strip — respects the class filter (so it reads "this class's
  // breakdown" when one is picked) but ignores the search box so it stays stable while typing.
  const summarySet=_stuClass==='all'?allStudents:allStudents.filter(s=>s.class===_stuClass);
  const summaryEl=document.getElementById('students-summary');
  if(summaryEl){
    if(!summarySet.length){summaryEl.innerHTML='';}
    else{
      let paidCount=0,partialCount=0,owingCount=0;
      summarySet.forEach(s=>{const st=studentFeeStatus(s);if(st==='paid')paidCount++;else if(st==='partial')partialCount++;else owingCount++;});
      summaryEl.innerHTML=`<div class="att-summary">
        <div class="att-sum-card"><div class="att-sum-num" style="color:var(--navy);">${summarySet.length}</div><div class="att-sum-lbl">${_stuClass==='all'?'Total':_stuClass}</div></div>
        <div class="att-sum-card"><div class="att-sum-num" style="color:var(--green);">${paidCount}</div><div class="att-sum-lbl">Fully Paid</div></div>
        <div class="att-sum-card"><div class="att-sum-num" style="color:var(--amber);">${partialCount}</div><div class="att-sum-lbl">Partial</div></div>
        <div class="att-sum-card"><div class="att-sum-num" style="color:var(--red);">${owingCount}</div><div class="att-sum-lbl">Owing</div></div>
      </div>`;
    }
  }

  if(!students.length){el.innerHTML='<div class="empty-state"><div class="empty-icon">🎓</div><div class="empty-title">'+(q?'No results found':'No students enrolled yet')+'</div><div class="empty-sub"><a onclick="goEnrol()" style="color:var(--navy-light);cursor:pointer;font-weight:600;">Enrol first student</a></div></div>';return;}
  el.innerHTML=students.map(s=>{
    const att=(schoolData.attendance||{})[s.id],fp=s.fingerprints?.length,feeStatus=studentFeeStatus(s);
    return`<div class="student-card" onclick="openStudentProfile('${s.id}',true)">
      ${s.photoUrl?`<img src="${s.photoUrl}" class="avatar" style="object-fit:cover;">`:`<div class="avatar">${initials(s.firstName,s.lastName)}</div>`}
      <div style="flex:1;min-width:0;">
        <div style="font-size:14px;font-weight:700;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${s.firstName} ${s.lastName}${fp?'<span class="badge badge-green" style="font-size:9px;">FP ✓</span>':''}</div>
        <div style="font-size:12px;color:var(--tx3);">${s.class} · Adm: ${s.admNo} · ${s.gender||''}</div>
      </div>
      <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
        ${!isActiveStudent(s) ? `<span class="badge" style="background:#fee2e2;color:#dc2626;">${s.status==='graduated'?'🎓 Graduated':s.status==='transferred'?'Transferred':'Withdrawn'}</span>` : `
        <span class="fee-${feeStatus}">${feeStatus==='paid'?'Paid':feeStatus==='partial'?'Partial':'Owing'}</span>
        ${att?`<span class="badge badge-${att}">${att}</span>`:''}
        `}
      </div>
    </div>`;
  }).join('');
}
function filterStudents(q){renderStudents(q);}
function setStuClass(c){_stuClass=c;renderStudents(document.getElementById('student-search')?.value||'');}
// Removes the student currently open in the profile screen (see the "🗑
// Remove student" button in renderStudentProfile's header), then returns to
// the students list since the profile's data no longer exists.
async function deleteStudent(){
  if(!_currentStudentId)return;
  if(!canEditStudentInfo()){showToast('You do not have permission to do this.');return;}
  const s=schoolData.students[_currentStudentId];
  if(!confirm(`Remove ${s?.firstName} ${s?.lastName}? This cannot be undone.`))return;
  try{
    await db.collection('schools').doc(currentProfile.schoolId).collection('students').doc(_currentStudentId).delete();
    // Clean up the portal login lookup too, so a stale entry never points at a
    // deleted student doc (that would break the Student/Parent portal for
    // anyone still holding this Student ID, or silently confuse a future one).
    if(s?.studentId){
      try{await db.collection('studentIdIndex').doc(s.studentId).delete();}catch(e){/* best-effort; not fatal to the delete itself */}
    }
    delete schoolData.students[_currentStudentId];
    showToast('Student removed');
    switchScreen('students',document.getElementById('snav-students'));
  }catch(e){showToast('Error: '+e.message);}
}

// ENROLMENT
let _scanFinger=null;
function scanFinger(idx){
  if(_scanFinger!==null)return;_scanFinger=idx;
  const names=['Right Thumb','Right Index','Right Middle','Right Ring','Right Little'];
  document.getElementById('fp-f'+idx).className='fp-finger sn';
  document.getElementById('fp-box').className='fp-scanner scanning';
  document.getElementById('fp-icon').textContent='⏳';
  document.getElementById('fp-label').textContent='Scanning '+names[idx]+'...';
  document.getElementById('fp-sub').textContent='Hold still...';
  setTimeout(()=>{
    if(!_fpScanned.includes(idx))_fpScanned.push(idx);
    document.getElementById('fp-f'+idx).className='fp-finger done';
    document.getElementById('fp-box').className='fp-scanner captured';
    document.getElementById('fp-icon').textContent='✅';
    document.getElementById('fp-label').textContent=names[idx]+' captured!';
    document.getElementById('fp-sub').textContent=_fpScanned.length+' registered. Tap another or proceed.';
    _scanFinger=null;
  },1200);
}
function simulateScan(){if(_scanFinger!==null)return;const n=[0,1,2,3,4].find(i=>!_fpScanned.includes(i));if(n!==undefined)scanFinger(n);else showToast('All fingers registered');}

function generatePIN(length) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let pin = '';
  for (let i = 0; i < length; i++) pin += chars[Math.floor(Math.random() * chars.length)];
  return pin;
}

// Department only applies to Senior Secondary students. The department list
// itself is Principal-editable (see getSSSDepartments()/populateDeptSelect()
// in subjects.js) — Science/Arts/Commercial are just the starting defaults.
const SSS_CLASSES = ['SSS 1', 'SSS 2', 'SSS 3'];
// Legacy fixed 3-letter admission-number codes for the original three
// departments (keeps existing admission numbers' format unchanged); any
// department the Principal adds later gets an auto-derived code instead.
const DEPT_CODE = { Science: 'SCI', Arts: 'ART', Commercial: 'COM' };
function deptCode(department) {
  if (DEPT_CODE[department]) return DEPT_CODE[department];
  const letters = (department || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  return letters.slice(0, 3) || 'GEN';
}
function toggleEnrolDeptField() {
  const cls = document.getElementById('enr-class').value;
  const row = document.getElementById('enr-department-row');
  if (!row) return;
  const isSSS = SSS_CLASSES.includes(cls);
  row.style.display = isSSS ? 'grid' : 'none';
  if (!isSSS) {
    document.getElementById('enr-department').value = '';
    document.getElementById('enr-subjects-block').style.display = 'none';
  } else {
    populateDeptSelect('enr-department', '');
    renderEnrolSubjectPicker();
  }
}

// Shows the core/elective/skilled subject picker once a department is picked
// for an SSS student (Science/Arts/Commercial → getSSSCoreSubjects()), pulling
// the Principal-managed elective/skilled pools from settings/subjectPools.
function renderEnrolSubjectPicker() {
  const cls = document.getElementById('enr-class').value;
  const dept = document.getElementById('enr-department').value;
  const block = document.getElementById('enr-subjects-block');
  if (!block) return;
  if (!SSS_CLASSES.includes(cls) || !dept) { block.style.display = 'none'; return; }
  block.style.display = '';
  Promise.all([loadSubjectLists(), loadSubjectPools()]).then(([, pools]) => {
    document.getElementById('enr-core-subjects').textContent = getSSSCoreSubjects(dept).join(', ');
    const elWrap = document.getElementById('enr-electives-list');
    const skWrap = document.getElementById('enr-skilled-list');
    elWrap.innerHTML = pools.electives.length
      ? pools.electives.map(s => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:400;color:var(--tx2);"><input type="checkbox" class="enr-elective-check" value="${s}" style="width:auto;"> ${s}</label>`).join('')
      : '<div style="font-size:12px;color:var(--tx3);">No electives configured yet — ask the Principal to add some in Subjects.</div>';
    skWrap.innerHTML = pools.skilled.length
      ? pools.skilled.map((s, i) => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:400;color:var(--tx2);"><input type="radio" name="enr-skilled" class="enr-skilled-radio" value="${s}" style="width:auto;"> ${s}</label>`).join('')
      : '<div style="font-size:12px;color:var(--tx3);">No skilled subjects configured yet — ask the Principal to add some in Subjects.</div>';
  });
}
function getEnrolSelectedElectives() {
  return Array.from(document.querySelectorAll('.enr-elective-check:checked')).map(el => el.value);
}
function getEnrolSelectedSkilled() {
  return document.querySelector('.enr-skilled-radio:checked')?.value || '';
}

// ══ ENROLMENT WIZARD (Personal → Class/Admission → Parent/Guardian → Fingerprint) ══
// Every field keeps its original id from the old single-page form, so
// enrolStudent() below needed zero changes — the wizard only changes which
// panel is visible and gates progress behind per-step validation.
let _enrolStep = 1;

function resetEnrolWizard() {
  _enrolStep = 1;
  renderEnrolSteps();
}

function renderEnrolSteps() {
  [1, 2, 3, 4].forEach(n => {
    const stepEl = document.querySelector(`.enrol-step[data-step="${n}"]`);
    const panelEl = document.getElementById('enrol-panel-' + n);
    if (stepEl) {
      stepEl.classList.toggle('active', n === _enrolStep);
      stepEl.classList.toggle('done', n < _enrolStep);
    }
    if (panelEl) panelEl.classList.toggle('active', n === _enrolStep);
  });
  if (_enrolStep === 4) renderEnrolReview();
}

// Returns true/false; shows a toast naming what's missing so office staff
// aren't blocked without knowing why (same validation enrolStudent() itself
// does at save time, just surfaced earlier per-step instead of all at once).
function validateEnrolStep(step) {
  if (step === 1) {
    const fn = document.getElementById('enr-fname').value.trim();
    const ln = document.getElementById('enr-lname').value.trim();
    if (!fn || !ln) { showToast('Enter the student\'s first and last name'); return false; }
    return true;
  }
  if (step === 2) {
    const cls = document.getElementById('enr-class').value;
    if (!cls) { showToast('Select a class'); return false; }
    if (SSS_CLASSES.includes(cls) && !document.getElementById('enr-department').value) {
      showToast('Select a department for SSS students');
      return false;
    }
    return true;
  }
  if (step === 3) {
    const pn = document.getElementById('enr-parent').value.trim();
    const pp = document.getElementById('enr-phone').value.trim();
    if (!pn || !pp) { showToast('Parent/guardian name and phone are required'); return false; }
    return true;
  }
  return true;
}

function nextEnrolStep() {
  if (!validateEnrolStep(_enrolStep)) return;
  _enrolStep = Math.min(4, _enrolStep + 1);
  renderEnrolSteps();
}

function prevEnrolStep() {
  _enrolStep = Math.max(1, _enrolStep - 1);
  renderEnrolSteps();
}

// Clicking a step number in the header: jump straight back to any earlier
// step freely, but jumping ahead must pass validation for every step in between.
function goToEnrolStep(n) {
  if (n <= _enrolStep) { _enrolStep = n; renderEnrolSteps(); return; }
  for (let s = _enrolStep; s < n; s++) { if (!validateEnrolStep(s)) return; }
  _enrolStep = n;
  renderEnrolSteps();
}

function renderEnrolReview() {
  const el = document.getElementById('enrol-review-content');
  if (!el) return;
  const fn = document.getElementById('enr-fname').value.trim();
  const ln = document.getElementById('enr-lname').value.trim();
  const cls = document.getElementById('enr-class').value;
  const dept = document.getElementById('enr-department').value;
  const adm = document.getElementById('enr-adm').value.trim();
  const pn = document.getElementById('enr-parent').value.trim();
  const pp = document.getElementById('enr-phone').value.trim();
  const rel = document.getElementById('enr-rel').value;
  let subjectsRow = '';
  if (SSS_CLASSES.includes(cls) && dept) {
    const electives = getEnrolSelectedElectives();
    const skilled = getEnrolSelectedSkilled();
    const parts = [getSSSCoreSubjects(dept).join(', ')];
    if (electives.length) parts.push('Electives: ' + electives.join(', '));
    if (skilled) parts.push('Skilled: ' + skilled);
    subjectsRow = `<div class="enrol-review-row"><span>Subjects</span><strong>${parts.join(' · ')}</strong></div>`;
  }
  el.innerHTML = `
    <div class="enrol-review-row"><span>Student</span><strong>${fn} ${ln}</strong></div>
    <div class="enrol-review-row"><span>Class</span><strong>${cls}${dept ? ' · ' + dept : ''}</strong></div>
    ${subjectsRow}
    <div class="enrol-review-row"><span>Admission no.</span><strong>${adm || 'Auto-generated'}</strong></div>
    <div class="enrol-review-row"><span>Parent/Guardian</span><strong>${pn} (${rel})</strong></div>
    <div class="enrol-review-row"><span>Phone</span><strong>${pp}</strong></div>
  `;
}

async function enrolStudent(){
  const fn=document.getElementById('enr-fname').value.trim(),ln=document.getElementById('enr-lname').value.trim();
  const cls=document.getElementById('enr-class').value,pp=document.getElementById('enr-phone').value.trim();
  const pn=document.getElementById('enr-parent').value.trim();
  const parentEmail=document.getElementById('enr-parent-email')?.value.trim()||'';
  if(!fn||!ln||!cls){showToast('First name, last name and class required');return;}
  if(!pp){showToast('Parent phone required');return;}
  if(_fpScanned.length<2){showToast('Scan at least 2 fingerprints');return;}

  const yearAdmitted=document.getElementById('enr-year').value;
  const schoolCode=getSchoolCode();

  // Department (Science/Arts/Commercial) only applies to SSS 1-3 students, and
  // becomes part of their admission number below.
  const isSSS=SSS_CLASSES.includes(cls);
  const department=isSSS?document.getElementById('enr-department').value:'';
  if(isSSS&&!department){showToast('Select a department for SSS students');return;}

  // Subject selection (SSS only): compulsory core (Math+English+department core)
  // plus whatever electives/skilled subject the student picked at enrolment.
  const electiveSubjects=isSSS?getEnrolSelectedElectives():[];
  const skilledSubject=isSSS?getEnrolSelectedSkilled():'';
  const subjects=isSSS?[...getSSSCoreSubjects(department),...electiveSubjects,...(skilledSubject?[skilledSubject]:[])]:[];

  // Admission number: SCHOOLCODE/YY/NNNN (Primary/JSS), or
  // SCHOOLCODE/YY/DEPT/NNNN for SSS students — sequence resets each admission
  // year, and separately per department for SSS so each track counts its own.
  // If the office types their own, just enforce it's not already used at this school.
  let adm=document.getElementById('enr-adm').value.trim();
  if(adm){
    const dupe=Object.values(schoolData.students).some(s=>(s.admNo||'').trim().toLowerCase()===adm.toLowerCase());
    if(dupe){showToast('Admission number "'+adm+'" is already used at this school. Choose another.');return;}
  }else{
    try{
      const yy=(yearAdmitted||new Date().getFullYear().toString()).slice(-2);
      if(isSSS){
        const admDeptCode=deptCode(department);
        const seq=await nextSchoolSequence(currentProfile.schoolId,'admission_'+yearAdmitted+'_'+admDeptCode);
        adm=`${schoolCode}/${yy}/${admDeptCode}/${seq}`;
      }else{
        const seq=await nextSchoolSequence(currentProfile.schoolId,'admission_'+yearAdmitted);
        adm=`${schoolCode}/${yy}/${seq}`;
      }
    }catch(e){showToast('Could not generate admission number: '+e.message);return;}
  }

  // Student ID (portal login credential) + PIN. Uses its own continuous,
  // transaction-backed counter — see nextSchoolSequence in utils.js — so it can
  // never collide with another student's ID, even after deletions.
  let studentId;
  try{
    const studentNum=await nextSchoolSequence(currentProfile.schoolId,'student');
    studentId=`${schoolCode}-STU-${studentNum}`;
  }catch(e){showToast('Could not generate Student ID: '+e.message);return;}
  const studentPin=generatePIN(6);

  const student={firstName:fn,lastName:ln,dob:document.getElementById('enr-dob').value,gender:document.getElementById('enr-gender').value,class:cls,department,electiveSubjects,skilledSubject,subjects,admNo:adm,studentId,studentPin,yearAdmitted,parentName:pn,parentPhone:pp,parentEmail,parentRel:document.getElementById('enr-rel').value,address:document.getElementById('enr-address').value.trim(),medical:document.getElementById('enr-medical').value.trim(),stateOrigin:document.getElementById('enr-state-origin').value,religion:document.getElementById('enr-religion').value,prevSchool:document.getElementById('enr-prev').value.trim(),fingerprints:_fpScanned.map(i=>'fp_'+i+'_'+Date.now()),enrolledAt:new Date().toISOString(),schoolId:currentProfile.schoolId,
    conduct:'', teacherComment:'', principalComment:'',
    sportsActivities:[], excursions:[]};
  try{
    const ref=await db.collection('schools').doc(currentProfile.schoolId).collection('students').add(student);
    schoolData.students[ref.id]=student;

    // Lightweight lookup index so the student/parent portal can find the school by Student ID alone
    await db.collection('studentIdIndex').doc(studentId).set({ schoolId: currentProfile.schoolId, studentDocId: ref.id });

    showToast(fn+' '+ln+' enrolled ✓ Adm No: '+adm+' · Student ID: '+studentId);
    ['enr-fname','enr-lname','enr-dob','enr-parent','enr-phone','enr-adm','enr-address','enr-medical','enr-parent-email','enr-parent-occ','enr-prev'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
    document.getElementById('enr-class').value='';
    const deptEl=document.getElementById('enr-department');if(deptEl)deptEl.value='';
    document.getElementById('enr-electives-list').innerHTML='';
    document.getElementById('enr-skilled-list').innerHTML='';
    toggleEnrolDeptField();
    _fpScanned=[];
    [0,1,2,3,4].forEach(i=>{const el=document.getElementById('fp-f'+i);if(el)el.className='fp-finger';});
    document.getElementById('fp-box').className='fp-scanner';document.getElementById('fp-icon').textContent='👆';document.getElementById('fp-label').textContent='Tap to scan fingerprint';document.getElementById('fp-sub').textContent='Place finger on the scanner device';

    // Offer to send login details to parent right away
    setTimeout(() => {
      if (confirm(`Send ${fn}'s Student ID and PIN to the parent via WhatsApp now?`)) {
        sendStudentCredentialsWhatsApp(studentId, studentPin, fn+' '+ln, pp);
      }
    }, 400);

    switchScreen('students',document.getElementById('snav-students'));
  }catch(e){showToast('Error: '+e.message);}
}

function sendStudentCredentialsWhatsApp(studentId, pin, studentName, parentPhone) {
  const school = schoolData.settings?.name || 'our school';
  const msg = `*SchoolTrack Parent Portal — ${school}*\n\n`+
    `Dear Parent/Guardian,\n\n`+
    `${studentName} has been enrolled at ${school}. You can now view their report card, scores, attendance and fee status anytime.\n\n`+
    `🆔 *Student ID:* ${studentId}\n`+
    `🔑 *PIN:* ${pin}\n\n`+
    `To view:\n`+
    `1. Open schooltrackng.netlify.app\n`+
    `2. Tap "Student / Parent"\n`+
    `3. Enter the Student ID and PIN above\n\n`+
    `Keep this PIN private — it gives access to your child's school records.`;
  let phone = (parentPhone||'').replace(/\D/g,'');
  if (phone.startsWith('0')) phone = '234' + phone.slice(1);
  window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(msg), '_blank');
}

// -- STUDENTS TAB (class detail) --

function renderClassStudentsTab(students) {
  if(!students.length) return `<div class="empty-state"><div class="empty-icon">🎓</div><div class="empty-title">No students in this class</div><div class="empty-sub">Enrol students and assign them to this class arm.</div></div>`;
  return `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
      <div style="font-size:13px;color:var(--tx2);">${students.length} students enrolled</div>
      <button class="btn-sm btn-navy" style="color:#fff;" onclick="switchScreen('enrol',document.getElementById('snav-enrol'))">+ Enrol student</button>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${students.map((s,i) => {
        const feeStatus = studentFeeStatus(s);
        const att = (schoolData.attendance||{})[s.id];
        return `<div class="student-card" onclick="openStudentProfile('${s.id}')">
          <div style="width:28px;text-align:center;font-size:12px;color:var(--tx3);flex-shrink:0;">${i+1}</div>
          <div class="avatar sm">${initials(s.firstName,s.lastName)}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:14px;font-weight:700;color:var(--tx);">${s.firstName} ${s.lastName}</div>
            <div style="font-size:11px;color:var(--tx3);">Adm: ${s.admNo} · ${s.gender||''}</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
            <span class="fee-${feeStatus}">${feeStatus==='paid'?'Paid':feeStatus==='partial'?'Partial':'Owing'}</span>
            ${att?`<span class="badge badge-${att}" style="font-size:9px;">${att}</span>`:''}
          </div>
        </div>`;
      }).join('')}
    </div>`;
}

// ══ STUDENT PROFILE ══
let _currentStudentId = null;
let _studentProfileTab = 'overview';
let _editingStudentBio = false;

// Mirrors the /students write rule in firestore.rules: Principal and VP
// Academics can edit ANY student; a Class Teacher/Year Tutor can only edit
// students in their own assigned class (their one classAssigned LEVEL,
// covering every arm of it — same "own class" scope already enforced for
// Attendance and the Classes tab, see isClassScopedRole()/myAssignedLevel()
// in classes.js). Subject Teacher never gets this at all — they only get
// "Change subjects" via canManageStudentSubjects() above, a separate gate.
//
// FIXED (previously role-only, a real gap): this used to just check role,
// so ANY Class Teacher could edit ANY student school-wide, not just their
// own homeroom — the "Edit" button just didn't tell you it wouldn't work
// outside your class, and the Firestore rule didn't stop it either. Now
// both layers check class ownership.
//
// Defaults to the student currently open in the profile screen
// (_currentStudentId) when no class is passed — every call site except the
// SSS post-promotion queue (openAssignSSSSubjectsModal/
// renderSSSAssignmentBanner, which spans multiple students/classes) relies
// on that default rather than passing one explicitly.
function canEditStudentInfo(studentClass){
  // Staff can hold multiple roles at once (see buildRolesArray() in
  // permissions.js) and `role` is just roles[0] — for any teaching staff
  // member that's always 'subject-teacher', even if they're ALSO a Class
  // Teacher/Year Tutor. So this must check the full `roles` array, not the
  // single legacy `role` field, or a real Class Teacher would silently fail
  // this check.
  const roles = currentProfile?.roles || [currentProfile?.role];
  if (roles.includes('principal') || roles.includes('vp-academics')) return true;
  if (!roles.some(r => ['teacher','year-tutor'].includes(r))) return false;
  const cls = studentClass !== undefined ? studentClass : schoolData.students?.[_currentStudentId]?.class;
  if (!cls) return false;
  return typeof myAssignedLevel === 'function' && typeof resolveLevelForClassString === 'function'
    && myAssignedLevel() === resolveLevelForClassString(cls);
}

// Gates the staff-facing "🖨️ Report Card" and "📋 1st CA Sheet" preview
// tabs (see renderStaffReportCardTab()/renderCA1SheetTab() below) — per
// explicit spec: Principal (any class), VP Academics (any student), Exam
// Board (any student), Class Teacher (their own class only). Deliberately
// separate from canEditStudentInfo() above — Exam Board never gets edit
// rights anywhere else in the app, but DOES get to review/print report
// cards, same read-only pattern already used for exam results.
function canViewStudentReportCard(studentClass){
  const roles = currentProfile?.roles || [currentProfile?.role];
  if (roles.some(r => ['principal','vp-academics','exam-board'].includes(r))) return true;
  if (!roles.some(r => ['teacher','year-tutor'].includes(r))) return false;
  const cls = studentClass !== undefined ? studentClass : schoolData.students?.[_currentStudentId]?.class;
  if (!cls) return false;
  return typeof myAssignedLevel === 'function' && typeof resolveLevelForClassString === 'function'
    && myAssignedLevel() === resolveLevelForClassString(cls);
}

function openStudentProfile(id, fromList) {
  _currentStudentId = id;
  _studentProfileTab = 'overview';
  _editingStudentBio = false;
  // Opened directly from the main Students list (not via a class roster) —
  // clear any leftover class context so the "Back to..." link below doesn't
  // point at whatever class was last viewed.
  if (fromList) { _currentClassLevel = null; _currentClassArm = null; }
  switchScreen('student-profile', null);
  renderStudentProfile();
}

function toggleEditStudentBio(on){
  _editingStudentBio = !!on;
  renderStudentProfile();
}

async function saveStudentBioEdit(){
  const s = schoolData.students[_currentStudentId];
  if(!s || !currentProfile?.schoolId) return;
  const val = id => document.getElementById(id)?.value?.trim();
  const updates = {
    firstName: val('sp-edit-fname') || s.firstName,
    lastName: val('sp-edit-lname') || s.lastName,
    class: val('sp-edit-class') || s.class,
    gender: val('sp-edit-gender') || '',
    dob: val('sp-edit-dob') || '',
    stateOrigin: val('sp-edit-stateorigin') || '',
    religion: val('sp-edit-religion') || '',
    parentName: val('sp-edit-parentname') || '',
    parentPhone: val('sp-edit-parentphone') || '',
    parentRel: val('sp-edit-parentrel') || '',
    parentEmail: val('sp-edit-parentemail') || '',
    address: val('sp-edit-address') || '',
    prevSchool: val('sp-edit-prevschool') || ''
  };
  if(!updates.firstName || !updates.lastName){ showToast('First and last name are required.'); return; }
  try {
    await db.collection('schools').doc(currentProfile.schoolId).collection('students').doc(_currentStudentId).update(updates);
    Object.assign(schoolData.students[_currentStudentId], updates);
    showToast('Student info updated ✓');
    _editingStudentBio = false;
    renderStudentProfile();
  } catch(e) { showToast('Error: ' + e.message); }
}

// "View Credentials" — lets Principal/VP Academics/the student's own Class
// Teacher look up (and resend) a student's Student/Parent Portal login
// (Student ID + PIN) at any point after enrolment, not just the one-time
// WhatsApp prompt sendStudentCredentialsWhatsApp() fires right when a
// student is first enrolled (see students.js enrolStudent()). Without this,
// a parent who loses that message or a staff member who needs to look it up
// again had no way to retrieve it short of a Principal opening Firestore
// directly. Gated by canEditStudentInfo() — same three roles already agreed
// for report card access: Principal/VP Academics (any student), Class
// Teacher (their own class only).
async function openCredentialsModal(){
  const s = schoolData.students[_currentStudentId];
  if(!s || !canEditStudentInfo()) return;
  const el = document.getElementById('credentials-modal-body');
  if(!el) return;

  // Legacy safety net: a small number of very early accounts (or a bulk
  // CSV import row that failed partway) could in principle be missing
  // studentId/studentPin — generate them on the spot rather than leaving
  // staff with a dead end, using the exact same generator + counter as
  // enrolStudent() so IDs never collide.
  if(!s.studentId || !s.studentPin){
    el.innerHTML = `<div style="font-size:13px;color:var(--tx2);margin-bottom:14px;">${s.firstName} doesn't have portal credentials yet — this can happen for accounts enrolled before this feature existed.</div>
      <button class="btn-sm btn-navy" style="color:#fff;" onclick="generateMissingCredentials()">Generate credentials now</button>`;
    openModal('credentials-modal');
    return;
  }

  el.innerHTML = `
    <div style="font-size:13px;color:var(--tx2);margin-bottom:16px;">These are ${s.firstName}'s login details for the Student/Parent Portal — where the parent can view the report card, fees and attendance.</div>
    <div class="info-row"><span class="info-label">Student ID</span><span class="info-val" style="font-weight:800;font-size:15px;">${s.studentId}</span></div>
    <div class="info-row"><span class="info-label">PIN</span><span class="info-val" style="font-weight:800;font-size:15px;letter-spacing:2px;">${s.studentPin}</span></div>
    ${s.parentPhone ? `<div class="info-row"><span class="info-label">Parent phone</span><span class="info-val">${s.parentPhone}</span></div>` : `<div style="font-size:12px;color:var(--red);margin-top:8px;">No parent phone on file — add one under "Edit info" to resend via WhatsApp.</div>`}
    <div style="display:flex;gap:8px;margin-top:16px;">
      ${s.parentPhone ? `<button class="btn-sm btn-navy" style="color:#fff;flex:1;" onclick="sendStudentCredentialsWhatsApp('${s.studentId}','${s.studentPin}','${(s.firstName+' '+s.lastName).replace(/'/g,"\\'")}','${s.parentPhone}')">💬 Resend via WhatsApp</button>` : ''}
      <button class="btn-sm btn-outline" onclick="closeModal('credentials-modal')">Close</button>
    </div>`;
  openModal('credentials-modal');
}

async function generateMissingCredentials(){
  const s = schoolData.students[_currentStudentId];
  if(!s || !canEditStudentInfo() || !currentProfile?.schoolId) return;
  try{
    const schoolCode = typeof getSchoolCode === 'function' ? getSchoolCode() : 'SCH';
    const studentNum = await nextSchoolSequence(currentProfile.schoolId, 'student');
    const studentId = `${schoolCode}-STU-${studentNum}`;
    const studentPin = generatePIN(6);
    await db.collection('schools').doc(currentProfile.schoolId).collection('students').doc(_currentStudentId).update({ studentId, studentPin });
    await db.collection('studentIdIndex').doc(studentId).set({ schoolId: currentProfile.schoolId, studentDocId: _currentStudentId });
    Object.assign(s, { studentId, studentPin });
    showToast('Credentials generated ✓');
    openCredentialsModal();
  }catch(e){ showToast('Error: ' + e.message); }
}

function renderStudentProfile() {
  const s = schoolData.students[_currentStudentId];
  if(!s) return;
  const att = schoolData.attendance || {};
  const el = document.getElementById('student-profile-content');

  // Fee summary across all terms — each term can have its own class fee structure
  const studentClass = studentClassLevel(s);
  const termsFee = ['first','second','third'].map(term => {
    const structure = structureFor(studentClass, term);
    const expected = structure?.totalAmount || 0;
    const paid = studentPaidTotal(_currentStudentId, term);
    return { term, paid, expected, outstanding: Math.max(0, expected-paid), status: expected===0?'owing':paid>=expected?'paid':paid>0?'partial':'owing' };
  });
  const totalPaid = termsFee.reduce((s,t)=>s+t.paid,0);
  const totalExpected = termsFee.reduce((s,t)=>s+t.expected,0);

  // Attendance stats
  const attStatus = att[_currentStudentId];

  // Scores — each subject/term is 1st CA (0-20) + 2nd CA (0-20) + Exam (0-60) = Term Total.
  // SSS students each take their own subject set (department core + electives
  // + skilled — see the "🎯 Subjects" card above), so show THEIR list, not
  // every subject the class level offers. Falls back to the level-wide
  // curriculum for Primary/JSS (same subjects for the whole class) or an SSS
  // student who hasn't had subjects assigned yet.
  const subjects = (SSS_CLASSES.includes(s.class) && Array.isArray(s.subjects) && s.subjects.length)
    ? s.subjects
    : Object.keys(getCurriculumForLevel(s.class?.replace(/[ABC]$/,'').trim() || s.class)||{});
  const termScores = ['first','second','third'].map(term => {
    const scores = subjects.map(sub => {
      const subjectKey = sub.replace(/\s/g,'_');
      return { sub, subjectKey, ...getScoreParts(_currentStudentId, term, subjectKey) };
    });
    return { term, scores };
  });

  // Back-link: go to the class roster if we came from one, otherwise back to
  // the main Students list — avoids pointing at a stale/unrelated class when
  // the profile was opened directly from the list (see openStudentProfile).
  const backLabel = _currentClassArm || 'Students';
  const backAction = _currentClassLevel
    ? `openClassDetail('${_currentClassLevel}','${_currentClassArm}')`
    : `switchScreen('students',document.getElementById('snav-students'))`;

  el.innerHTML = `
    <div class="student-detail-header">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
        <div class="class-detail-back" onclick="${backAction}">
          ← Back to ${backLabel}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${canEditStudentInfo() && _studentProfileTab==='overview' ? (
            _editingStudentBio
              ? `<button class="btn-sm btn-outline" onclick="toggleEditStudentBio(false)">Cancel</button><button class="btn-sm btn-green" style="color:#fff;" onclick="saveStudentBioEdit()">💾 Save changes</button>`
              : `<button class="btn-sm btn-outline" onclick="toggleEditStudentBio(true)">✏️ Edit info</button>`
          ) : ''}
          ${canEditStudentInfo() ? `<button class="btn-sm btn-outline" onclick="openCredentialsModal()">🔑 View Credentials</button>` : ''}
          ${canEditStudentInfo() ? (
            isActiveStudent(s)
              ? `<button class="btn-sm btn-outline" onclick="openStatusChangeModal()">↪ Transfer / Withdraw</button>`
              : `<button class="btn-sm btn-green" style="color:#fff;" onclick="reactivateStudent()">↩ Reactivate</button>`
          ) : ''}
          ${canEditStudentInfo() ? `<button class="btn-sm btn-danger" onclick="deleteStudent()">🗑 Remove student</button>` : ''}
        </div>
      </div>
      ${!isActiveStudent(s) ? `<div style="background:rgba(220,38,38,.12);color:#fca5a5;border-radius:var(--rs);padding:8px 12px;margin-top:10px;font-size:12px;">
        ${s.status==='graduated'?'🎓 Graduated':'↪ '+(s.status==='transferred'?'Transferred':'Withdrawn')}${s.statusDate?' on '+s.statusDate:''}${s.statusNotes?' — '+s.statusNotes:''}
      </div>` : ''}
      <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
        <div style="position:relative;">
          ${s.photoUrl
            ? `<img src="${s.photoUrl}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;border:2px solid rgba(255,255,255,.3);">`
            : `<div class="student-avatar-lg">${initials(s.firstName,s.lastName)}</div>`}
          ${PHOTOS_ENABLED && canEditStudentInfo() ? `<label for="sp-photo-input" style="position:absolute;bottom:-4px;right:-4px;background:var(--navy);border:2px solid #fff;border-radius:50%;width:24px;height:24px;display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:12px;" title="Upload photo">📷</label>
          <input type="file" id="sp-photo-input" accept="image/*" style="display:none;" onchange="handleStudentPhotoSelected(this)">` : ''}
        </div>
        <div style="flex:1;">
          <div style="font-size:22px;font-weight:800;color:#fff;">${s.firstName} ${s.lastName}</div>
          <div style="font-size:13px;color:rgba(255,255,255,.65);">${s.class} · Adm: ${s.admNo} · ${s.gender||''}</div>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
            <span style="background:${termsFee[0].status==='paid'?'#dcfce7':'#fee2e2'};color:${termsFee[0].status==='paid'?'#15803d':'#dc2626'};font-size:10px;font-weight:700;padding:3px 10px;border-radius:20px;">
              Term 1: ${termsFee[0].status==='paid'?'Paid':termsFee[0].status==='partial'?'Partial ₦'+termsFee[0].paid.toLocaleString():'Owing'}
            </span>
            <span style="background:${termsFee[1].status==='paid'?'#dcfce7':'#fee2e2'};color:${termsFee[1].status==='paid'?'#15803d':'#dc2626'};font-size:10px;font-weight:700;padding:3px 10px;border-radius:20px;">
              Term 2: ${termsFee[1].status==='paid'?'Paid':termsFee[1].status==='partial'?'Partial':'Owing'}
            </span>
            <span style="background:${termsFee[2].status==='paid'?'#dcfce7':'#fee2e2'};color:${termsFee[2].status==='paid'?'#15803d':'#dc2626'};font-size:10px;font-weight:700;padding:3px 10px;border-radius:20px;">
              Term 3: ${termsFee[2].status==='paid'?'Paid':termsFee[2].status==='partial'?'Partial':'Owing'}
            </span>
            ${s.fingerprints?.length?'<span style="background:#dcfce7;color:#15803d;font-size:10px;font-weight:700;padding:3px 10px;border-radius:20px;">FP ✓</span>':''}
          </div>
        </div>
      </div>
    </div>

    <div class="class-tabs">
      <div class="class-tab ${_studentProfileTab==='overview'?'active':''}" onclick="setStudentTab('overview')">📋 Overview</div>
      <div class="class-tab ${_studentProfileTab==='scores'?'active':''}" onclick="setStudentTab('scores')">📝 Scores</div>
      <div class="class-tab ${_studentProfileTab==='fees'?'active':''}" onclick="setStudentTab('fees')">💰 Fees</div>
      <div class="class-tab ${_studentProfileTab==='attendance'?'active':''}" onclick="setStudentTab('attendance')">📋 Attendance</div>
      <div class="class-tab ${_studentProfileTab==='report'?'active':''}" onclick="setStudentTab('report')">🎖️ Report Card Info</div>
      ${canViewStudentReportCard(s.class) ? `
      <div class="class-tab ${_studentProfileTab==='reportcard'?'active':''}" onclick="setStudentTab('reportcard')">🖨️ Report Card</div>
      <div class="class-tab ${_studentProfileTab==='ca1sheet'?'active':''}" onclick="setStudentTab('ca1sheet')">📋 1st CA Sheet</div>` : ''}
    </div>

    <div id="sp-tab-overview" class="class-tab-content ${_studentProfileTab==='overview'?'active':''}">
      <div class="two-col">
        <div class="card">
          <div class="card-header"><span class="card-title">👤 Personal details</span></div>
          <div class="card-body">
            ${_editingStudentBio ? `
            <div class="field-row"><div class="field"><label>First name</label><input type="text" id="sp-edit-fname" value="${s.firstName||''}"></div><div class="field"><label>Last name</label><input type="text" id="sp-edit-lname" value="${s.lastName||''}"></div></div>
            <div class="info-row"><span class="info-label">Admission no.</span><span class="info-val">${s.admNo} <span style="color:var(--tx3);font-weight:400;">(not editable)</span></span></div>
            <div class="field"><label>Class</label><select id="sp-edit-class">${FEE_CLASS_LEVELS.map(c=>`<option ${s.class===c?'selected':''}>${c}</option>`).join('')}</select></div>
            <div class="field-row"><div class="field"><label>Gender</label><select id="sp-edit-gender"><option value="Female" ${s.gender==='Female'?'selected':''}>Female</option><option value="Male" ${s.gender==='Male'?'selected':''}>Male</option></select></div><div class="field"><label>Date of birth</label><input type="date" id="sp-edit-dob" value="${s.dob||''}"></div></div>
            <div class="field"><label>State of origin</label><input type="text" id="sp-edit-stateorigin" value="${s.stateOrigin||''}"></div>
            <div class="field"><label>Religion</label><select id="sp-edit-religion"><option value="" ${!s.religion?'selected':''}>— Optional —</option><option ${s.religion==='Christianity'?'selected':''}>Christianity</option><option ${s.religion==='Islam'?'selected':''}>Islam</option><option ${s.religion==='Traditional'?'selected':''}>Traditional</option><option ${s.religion==='Other'?'selected':''}>Other</option></select></div>
            ` : `
            <div class="info-row"><span class="info-label">Full name</span><span class="info-val">${s.firstName} ${s.lastName}</span></div>
            <div class="info-row"><span class="info-label">Admission no.</span><span class="info-val">${s.admNo}</span></div>
            <div class="info-row"><span class="info-label">Class</span><span class="info-val">${s.class}</span></div>
            <div class="info-row"><span class="info-label">Gender</span><span class="info-val">${s.gender||'—'}</span></div>
            <div class="info-row"><span class="info-label">Date of birth</span><span class="info-val">${s.dob||'—'}</span></div>
            <div class="info-row"><span class="info-label">State of origin</span><span class="info-val">${s.stateOrigin||'—'}</span></div>
            <div class="info-row"><span class="info-label">Religion</span><span class="info-val">${s.religion||'—'}</span></div>
            <div class="info-row"><span class="info-label">Year admitted</span><span class="info-val">${s.yearAdmitted||'—'}</span></div>
            ${s.medical?`<div class="info-row"><span class="info-label">Medical</span><span class="info-val" style="color:var(--red);">${s.medical}</span></div>`:''}
            `}
          </div>
        </div>
        <div class="card">
          <div class="card-header"><span class="card-title">👨‍👩‍👧 Parent / Guardian</span></div>
          <div class="card-body">
            ${_editingStudentBio ? `
            <div class="field"><label>Parent/guardian name</label><input type="text" id="sp-edit-parentname" value="${s.parentName||''}"></div>
            <div class="field-row"><div class="field"><label>Phone number</label><input type="tel" id="sp-edit-parentphone" value="${s.parentPhone||''}"></div><div class="field"><label>Relationship</label><select id="sp-edit-parentrel"><option ${s.parentRel==='Father'?'selected':''}>Father</option><option ${s.parentRel==='Mother'?'selected':''}>Mother</option><option ${s.parentRel==='Guardian'?'selected':''}>Guardian</option><option ${s.parentRel==='Uncle'?'selected':''}>Uncle</option><option ${s.parentRel==='Aunt'?'selected':''}>Aunt</option><option ${s.parentRel==='Other'?'selected':''}>Other</option></select></div></div>
            <div class="field"><label>Parent email</label><input type="email" id="sp-edit-parentemail" value="${s.parentEmail||''}"></div>
            <div class="field"><label>Home address</label><input type="text" id="sp-edit-address" value="${s.address||''}"></div>
            <div class="field"><label>Previous school</label><input type="text" id="sp-edit-prevschool" value="${s.prevSchool||''}"></div>
            ` : `
            <div class="info-row"><span class="info-label">Name</span><span class="info-val">${s.parentName||'—'}</span></div>
            <div class="info-row"><span class="info-label">Phone</span><span class="info-val"><a href="tel:${s.parentPhone}" style="color:var(--navy-light);">${s.parentPhone||'—'}</a></span></div>
            <div class="info-row"><span class="info-label">Relationship</span><span class="info-val">${s.parentRel||'—'}</span></div>
            ${s.address?`<div class="info-row"><span class="info-label">Address</span><span class="info-val">${s.address}</span></div>`:''}
            ${s.prevSchool?`<div class="info-row"><span class="info-label">Previous school</span><span class="info-val">${s.prevSchool}</span></div>`:''}
            `}
          </div>
          <div class="card-header" style="margin-top:0;"><span class="card-title">📊 Quick summary</span></div>
          <div class="card-body">
            <div class="info-row"><span class="info-label">Total fees paid</span><span class="info-val" style="color:var(--green);font-weight:800;">₦${totalPaid.toLocaleString()}</span></div>
            <div class="info-row"><span class="info-label">Today's attendance</span><span class="info-val" style="color:${attStatus==='present'?'var(--green)':attStatus==='absent'?'var(--red)':'var(--tx3)'};">${attStatus||'Not marked'}</span></div>
            <div class="info-row"><span class="info-label">Fingerprint</span><span class="info-val">${s.fingerprints?.length?s.fingerprints.length+' fingers registered':'Not registered'}</span></div>
            <div class="info-row"><span class="info-label">Session</span><span class="info-val">${_activeSession}</span></div>
          </div>
        </div>
      </div>
      ${SSS_CLASSES.includes(s.class) ? `
      <div class="card">
        <div class="card-header" style="display:flex;align-items:center;justify-content:space-between;">
          <span class="card-title">🎯 Subjects</span>
          ${canManageStudentSubjects(s) ? `<button class="btn-sm btn-outline" onclick="openChangeStudentSubjectsModal()">🔁 Change subjects</button>` : ''}
        </div>
        <div class="card-body">
          ${s.department ? `
          <div class="info-row"><span class="info-label">Department</span><span class="info-val">${s.department}</span></div>
          <div class="info-row"><span class="info-label">Core (compulsory)</span><span class="info-val">${getSSSCoreSubjects(s.department).join(', ')}</span></div>
          <div class="info-row"><span class="info-label">Electives</span><span class="info-val">${(s.electiveSubjects||[]).length ? s.electiveSubjects.join(', ') : '—'}</span></div>
          <div class="info-row"><span class="info-label">Skilled subject</span><span class="info-val">${s.skilledSubject || '—'}</span></div>
          ` : `<div style="font-size:12px;color:var(--tx3);">No department/subjects assigned yet.</div>`}
        </div>
      </div>` : ''}
    </div>

    <div id="sp-tab-scores" class="class-tab-content ${_studentProfileTab==='scores'?'active':''}">
      <div class="card" style="margin-bottom:20px;">
        <div class="card-header"><span class="card-title">📊 Score by Subject</span></div>
        <div class="card-body">
          <div style="position:relative;height:300px;">
            <canvas id="sp-scores-chart"></canvas>
          </div>
          <div style="font-size:11px;color:var(--tx3);margin-top:8px;">Term Total (/100) per subject — each term's bars appear here in a distinct color as soon as that term has any scores entered.</div>
        </div>
      </div>
      ${['first','second','third'].map(term => {
        const scores = termScores.find(t=>t.term===term)?.scores || [];
        const filled = scores.filter(x=>x.total!==null);
        const avg = filled.length ? Math.round(filled.reduce((a,b)=>a+b.total,0)/filled.length) : null;
        const showFirst = term !== 'first';
        const showSecond = term === 'third';
        return `<div style="margin-bottom:20px;">
          <div style="font-size:14px;font-weight:700;color:var(--tx);margin-bottom:10px;display:flex;align-items:center;gap:10px;">
            ${{first:'First Term',second:'Second Term',third:'Third Term'}[term]}
            ${avg!==null?`<span class="score-grade ${getGrade(avg).cls}" style="padding:3px 10px;">${avg}% avg — ${getGrade(avg).grade}</span>`:'<span style="font-size:11px;color:var(--tx3);">No scores yet</span>'}
          </div>
          <div style="overflow-x:auto;">
            <table class="data-table" style="min-width:560px;">
              <thead><tr>
                <th>Subject</th><th>1st CA<br><span style="font-weight:400;">/20</span></th><th>2nd CA<br><span style="font-weight:400;">/20</span></th><th>Exam<br><span style="font-weight:400;">/60</span></th><th>Term Total</th>
                ${showFirst?'<th>1st Term</th>':''}
                ${showSecond?'<th>2nd Term</th>':''}
                ${term==='third'?'<th>Average</th><th>Grade</th>':''}
              </tr></thead>
              <tbody>
                ${scores.map(sc => {
                  const firstTotal = showFirst ? getScoreParts(_currentStudentId,'first',sc.subjectKey).total : null;
                  const secondTotal = showSecond ? getScoreParts(_currentStudentId,'second',sc.subjectKey).total : null;
                  let subAvg = null, subGrade = null;
                  if(term==='third'){
                    const totals = [firstTotal, secondTotal, sc.total].filter(x=>x!==null);
                    subAvg = totals.length ? Math.round(totals.reduce((a,b)=>a+b,0)/totals.length) : null;
                    subGrade = subAvg!==null ? getGrade(subAvg) : null;
                  }
                  return `<tr>
                    <td style="font-weight:600;">${sc.sub}</td>
                    <td>${sc.ca1??'—'}</td>
                    <td>${sc.ca2??'—'}</td>
                    <td>${sc.exam??'—'}</td>
                    <td style="font-weight:700;">${sc.total!==null?sc.total:'—'}</td>
                    ${showFirst?`<td style="color:var(--tx3);">${firstTotal!==null?firstTotal:'—'}</td>`:''}
                    ${showSecond?`<td style="color:var(--tx3);">${secondTotal!==null?secondTotal:'—'}</td>`:''}
                    ${term==='third'?`<td style="font-weight:700;">${subAvg!==null?subAvg+'%':'—'}</td><td>${subGrade?`<span class="score-grade ${subGrade.cls}">${subGrade.grade}</span>`:'—'}</td>`:''}
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>`;
      }).join('')}
    </div>

    <div id="sp-tab-fees" class="class-tab-content ${_studentProfileTab==='fees'?'active':''}">
      <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:16px;">
        ${termsFee.map(({term,paid,expected,outstanding,status}) => {
          const structure = structureFor(studentClass, term);
          const paidByType = studentPaidByType(_currentStudentId, term);
          return `
        <div class="card" style="margin:0;">
          <div class="card-body">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
              <div>
                <div style="font-size:14px;font-weight:700;color:var(--tx);">${{first:'First Term',second:'Second Term',third:'Third Term'}[term]}</div>
                <div style="font-size:12px;color:var(--tx3);margin-top:2px;">
                  Paid: <strong style="color:var(--green);">₦${paid.toLocaleString()}</strong>
                  ${outstanding>0?` · Outstanding: <strong style="color:var(--red);">₦${outstanding.toLocaleString()}</strong>`:''}
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="fee-${status}">${status==='paid'?'Fully Paid':status==='partial'?'Partial Payment':expected===0?'No Structure Set':'Not Paid'}</span>
                ${outstanding>0?`<button class="btn-sm btn-green" style="color:#fff;font-size:11px;" onclick="switchScreen('fees',document.getElementById('snav-fees'));setFeeTab('collect');_collectClass='${studentClass}';_expandedStudentId='${_currentStudentId}';">Collect</button>`:''}
              </div>
            </div>
            ${structure?.items?.length?`<div style="margin-top:10px;display:flex;flex-direction:column;gap:6px;">
              ${structure.items.map(item=>{
                const itemPaid=paidByType[item.feeTypeId]||0;
                const itemBalance=Math.max(0,item.amount-itemPaid);
                return`<div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0;border-bottom:1px solid var(--bor);">
                  <span style="color:var(--tx2);">${item.feeTypeName}</span>
                  <span style="color:${itemBalance>0?'var(--red)':'var(--green)'};font-weight:600;">₦${itemPaid.toLocaleString()} / ₦${item.amount.toLocaleString()}</span>
                </div>`;
              }).join('')}
            </div>`:''}
            ${paid>0&&expected>0?`<div style="margin-top:10px;height:6px;background:var(--bor);border-radius:3px;overflow:hidden;">
              <div style="height:100%;width:${Math.min(paid/expected*100,100)}%;background:var(--green);border-radius:3px;"></div>
            </div>`:''}
          </div>
        </div>`;}).join('')}
      </div>
      <div style="font-size:13px;color:var(--tx2);padding:10px;background:var(--sur2);border-radius:var(--rs);">
        Total fees paid this session: <strong style="color:var(--green);">₦${totalPaid.toLocaleString()}</strong> of ₦${totalExpected.toLocaleString()} (3 terms)
      </div>
    </div>

    <div id="sp-tab-attendance" class="class-tab-content ${_studentProfileTab==='attendance'?'active':''}">
      <div class="empty-state">
        <div class="empty-icon">📋</div>
        <div class="empty-title">Today: ${attStatus||'Not marked'}</div>
        <div class="empty-sub">Full attendance history per term coming in the next update. For now, check the Attendance screen for daily records.</div>
      </div>
    </div>

    <div id="sp-tab-report" class="class-tab-content ${_studentProfileTab==='report'?'active':''}">
      <div style="background:var(--navy-pale);border:1px solid rgba(37,99,168,.15);border-radius:var(--rs);padding:12px 14px;margin-bottom:16px;font-size:12px;color:var(--navy-mid);line-height:1.6;">
        Everything entered here appears on ${s.firstName}'s report card, visible to the parent through the Student/Parent Portal.
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">⭐ Conduct Rating</span></div>
        <div class="card-body">
          <select id="rc-conduct" style="margin-bottom:10px;">
            <option value="">— Not rated —</option>
            <option value="Excellent" ${s.conduct==='Excellent'?'selected':''}>Excellent</option>
            <option value="Good" ${s.conduct==='Good'?'selected':''}>Good</option>
            <option value="Fair" ${s.conduct==='Fair'?'selected':''}>Fair</option>
            <option value="Needs Improvement" ${s.conduct==='Needs Improvement'?'selected':''}>Needs Improvement</option>
          </select>
          <button class="btn-sm btn-navy" style="color:#fff;" onclick="saveConductRating()">Save</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">🏥 Medical Notes</span></div>
        <div class="card-body">
          ${canEditStudentInfo() ? `
          <textarea id="rc-medical" rows="2" placeholder="e.g. Asthmatic — carries inhaler. No incidents this term.">${s.medical||''}</textarea>
          <button class="btn-sm btn-navy" style="color:#fff;margin-top:8px;" onclick="saveMedicalNotes()">Save</button>
          ` : `
          <div style="font-size:13px;color:var(--tx2);">${s.medical || 'No medical notes on file.'}</div>
          <div style="font-size:11px;color:var(--tx3);margin-top:6px;">👁 View only — your role cannot edit medical records.</div>
          `}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <span class="card-title">⚽ Sports &amp; Activities</span>
          <button class="btn-sm btn-outline" onclick="addSportsEntry()">+ Add</button>
        </div>
        <div class="card-body" id="rc-sports-list">
          ${(s.sportsActivities||[]).map((a,i) => `
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
              <input type="text" value="${a.event||''}" placeholder="Event (e.g. Inter-house sports — 100m)" style="flex:2;" onchange="updateSportsEntry(${i},'event',this.value)">
              <input type="text" value="${a.position||''}" placeholder="Position (e.g. 1st place)" style="flex:1;" onchange="updateSportsEntry(${i},'position',this.value)">
              <button class="btn-sm btn-danger" onclick="removeSportsEntry(${i})">✕</button>
            </div>`).join('') || '<p style="font-size:12px;color:var(--tx3);">No activities added yet.</p>'}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <span class="card-title">🚌 Excursions &amp; Field Trips</span>
          <button class="btn-sm btn-outline" onclick="addExcursionEntry()">+ Add</button>
        </div>
        <div class="card-body" id="rc-excursions-list">
          ${(s.excursions||[]).map((e,i) => `
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
              <input type="text" value="${e.name||''}" placeholder="Trip name (e.g. National Museum visit)" style="flex:2;" onchange="updateExcursionEntry(${i},'name',this.value)">
              <input type="text" value="${e.note||''}" placeholder="Note (e.g. Attended, well behaved)" style="flex:1;" onchange="updateExcursionEntry(${i},'note',this.value)">
              <button class="btn-sm btn-danger" onclick="removeExcursionEntry(${i})">✕</button>
            </div>`).join('') || '<p style="font-size:12px;color:var(--tx3);">No excursions added yet.</p>'}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">💬 Class Teacher's Comment</span></div>
        <div class="card-body">
          <textarea id="rc-teacher-comment" rows="3" placeholder="e.g. ${s.firstName} has shown great improvement in Mathematics this term...">${s.teacherComment||''}</textarea>
          <button class="btn-sm btn-navy" style="color:#fff;margin-top:8px;" onclick="saveTeacherComment()">Save</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">🏫 Principal's Comment</span></div>
        <div class="card-body">
          <textarea id="rc-principal-comment" rows="3" placeholder="e.g. A pleasure to have in school. Keep up the good work.">${s.principalComment||''}</textarea>
          <button class="btn-sm btn-navy" style="color:#fff;margin-top:8px;" onclick="savePrincipalComment()">Save</button>
        </div>
      </div>
    </div>

    ${canViewStudentReportCard(s.class) ? `
    <div id="sp-tab-reportcard" class="class-tab-content ${_studentProfileTab==='reportcard'?'active':''}">
      <div id="sp-reportcard-content"><div class="empty-state"><div class="empty-icon">🖨️</div><div class="empty-title">Loading report card…</div></div></div>
    </div>
    <div id="sp-tab-ca1sheet" class="class-tab-content ${_studentProfileTab==='ca1sheet'?'active':''}">
      <div id="sp-ca1sheet-content"><div class="empty-state"><div class="empty-icon">📋</div><div class="empty-title">Loading 1st CA sheet…</div></div></div>
    </div>` : ''}`;
}

// Staff-facing report card preview — same polished, printable layout the
// parent portal shows (buildReportCardHtml() in reports.js), reused as-is
// so Principal/VP Academics/Exam Board can review a student's report card
// (and a Class Teacher their own class's) for mistakes BEFORE it's printed
// and handed out, per the explicit spec. Gated by canViewStudentReportCard()
// above; the tab itself is only in the DOM at all when that's true, but this
// also double-checks since it's reachable via setStudentTab() directly.
async function renderStaffReportCardTab(){
  const s = schoolData.students[_currentStudentId];
  if(!s || !canViewStudentReportCard(s.class)) return;
  const el = document.getElementById('sp-reportcard-content');
  if(!el) return;
  try{
    const data = await getStaffReportCardData(_currentStudentId);
    _activeReportCardStudent = data;
    el.innerHTML = buildReportCardHtml(data);
  }catch(e){
    el.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><div class="empty-title">Could not load report card</div><div class="empty-sub">${e.message}</div></div>`;
  }
}

// Staff-facing 1st CA sheet — see buildCA1SheetHtml() in reports.js for why
// this is deliberately much lighter than the full report card above.
async function renderCA1SheetTab(){
  const s = schoolData.students[_currentStudentId];
  if(!s || !canViewStudentReportCard(s.class)) return;
  const el = document.getElementById('sp-ca1sheet-content');
  if(!el) return;
  try{
    const data = await getStaffReportCardData(_currentStudentId);
    _activeReportCardStudent = data;
    el.innerHTML = buildCA1SheetHtml(data);
  }catch(e){
    el.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><div class="empty-title">Could not load 1st CA sheet</div><div class="empty-sub">${e.message}</div></div>`;
  }
}

// -- REPORT CARD INPUT HANDLERS --
async function updateStudentField(field, value) {
  if (!_currentStudentId || !currentProfile?.schoolId) return;
  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('students').doc(_currentStudentId).update({ [field]: value });
    if (schoolData.students[_currentStudentId]) schoolData.students[_currentStudentId][field] = value;
    showToast('Saved ✓');
  } catch(e) { showToast('Error: ' + e.message); }
}

function saveConductRating() {
  const val = document.getElementById('rc-conduct').value;
  updateStudentField('conduct', val);
}
function saveMedicalNotes() {
  if (!canEditStudentInfo()) { showToast('Your role has view-only access to medical records.'); return; }
  const val = document.getElementById('rc-medical').value.trim();
  updateStudentField('medical', val);
}
function saveTeacherComment() {
  const val = document.getElementById('rc-teacher-comment').value.trim();
  updateStudentField('teacherComment', val);
}
function savePrincipalComment() {
  const val = document.getElementById('rc-principal-comment').value.trim();
  updateStudentField('principalComment', val);
}

function addSportsEntry() {
  const s = schoolData.students[_currentStudentId];
  if (!s.sportsActivities) s.sportsActivities = [];
  s.sportsActivities.push({ event:'', position:'' });
  updateStudentField('sportsActivities', s.sportsActivities);
  renderStudentProfile();
  setStudentTabSilent('report');
}
function updateSportsEntry(i, field, value) {
  const s = schoolData.students[_currentStudentId];
  if (!s.sportsActivities) return;
  s.sportsActivities[i][field] = value;
  updateStudentField('sportsActivities', s.sportsActivities);
}
function removeSportsEntry(i) {
  const s = schoolData.students[_currentStudentId];
  if (!s.sportsActivities) return;
  s.sportsActivities.splice(i, 1);
  updateStudentField('sportsActivities', s.sportsActivities);
  renderStudentProfile();
  setStudentTabSilent('report');
}

function addExcursionEntry() {
  const s = schoolData.students[_currentStudentId];
  if (!s.excursions) s.excursions = [];
  s.excursions.push({ name:'', note:'' });
  updateStudentField('excursions', s.excursions);
  renderStudentProfile();
  setStudentTabSilent('report');
}
function updateExcursionEntry(i, field, value) {
  const s = schoolData.students[_currentStudentId];
  if (!s.excursions) return;
  s.excursions[i][field] = value;
  updateStudentField('excursions', s.excursions);
}
function removeExcursionEntry(i) {
  const s = schoolData.students[_currentStudentId];
  if (!s.excursions) return;
  s.excursions.splice(i, 1);
  updateStudentField('excursions', s.excursions);
  renderStudentProfile();
  setStudentTabSilent('report');
}

function setStudentTabSilent(tab) {
  _studentProfileTab = tab;
  document.querySelectorAll('#student-profile-content .class-tab').forEach(t => {
    t.classList.toggle('active', t.getAttribute('onclick')?.includes("'"+tab+"'"));
  });
  document.querySelectorAll('#student-profile-content .class-tab-content').forEach(t=>t.classList.remove('active'));
  const content = document.getElementById('sp-tab-'+tab);
  if(content) content.classList.add('active');
}

function setStudentTab(tab) {
  _studentProfileTab = tab;
  document.querySelectorAll('#student-profile-content .class-tab').forEach(t=>t.classList.remove('active'));
  document.querySelectorAll('#student-profile-content .class-tab-content').forEach(t=>t.classList.remove('active'));
  event.target.classList.add('active');
  const content = document.getElementById('sp-tab-'+tab);
  if(content) content.classList.add('active');
  // Chart.js can't correctly size a canvas that's still display:none (see
  // .class-tab-content CSS) — only build/rebuild the chart once this tab
  // actually becomes visible, not on every profile render.
  if(tab==='scores') renderStudentScoreChart();
  if(tab==='reportcard') renderStaffReportCardTab();
  if(tab==='ca1sheet') renderCA1SheetTab();
}

// Grouped bar chart (Chart.js) on the student profile's Scores tab: one
// colored bar series per term (1st/2nd/3rd), x-axis = subject, y-axis =
// Term Total (/100). A term's series only appears once that term actually
// has at least one score entered — so the chart starts as just 1st Term's
// bars and grows a new color as 2nd and 3rd Term scores come in over the
// school year, per the requested behaviour. Reuses getScoreParts() (see
// results.js), the same source of truth as the tables below it and the
// report card, so the chart can never disagree with the numbers next to it.
// Colors match the app's own palette (--navy-light/--gold/--teal in
// styles.css) rather than Chart.js defaults.
let _studentScoreChart = null;
function renderStudentScoreChart(){
  const canvas = document.getElementById('sp-scores-chart');
  if(!canvas || typeof Chart==='undefined') return;
  const s = schoolData.students[_currentStudentId];
  if(!s) return;

  const subjects = (SSS_CLASSES.includes(s.class) && Array.isArray(s.subjects) && s.subjects.length)
    ? s.subjects
    : Object.keys(getCurriculumForLevel(s.class?.replace(/[ABC]$/,'').trim() || s.class)||{});

  const termMeta = [
    { term:'first',  label:'1st Term', color:'#2563a8' },
    { term:'second', label:'2nd Term', color:'#e8a020' },
    { term:'third',  label:'3rd Term', color:'#0f766e' }
  ];
  const datasets = termMeta.reduce((acc,{term,label,color})=>{
    const totals = subjects.map(sub=>getScoreParts(_currentStudentId, term, sub.replace(/\s/g,'_')).total);
    if(totals.some(t=>t!==null)) acc.push({ label, data: totals, backgroundColor: color, borderRadius: 4, maxBarThickness: 34 });
    return acc;
  }, []);

  if(_studentScoreChart){ _studentScoreChart.destroy(); _studentScoreChart = null; }
  if(!subjects.length || !datasets.length) return; // "No scores yet" per-term messaging below already covers this state

  _studentScoreChart = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: { labels: subjects, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { stepSize: 20 }, title: { display: true, text: 'Score (%)' } },
        x: { title: { display: true, text: 'Subject' } }
      },
      plugins: {
        legend: { position: 'bottom' },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y ?? '—'}` } }
      }
    }
  });
}

// ══ CLASS PROMOTION / NEW-SESSION ROLLOVER ══
// At the start of a new academic session every student needs to move up one
// class level. This is deliberately Principal-only (bulk, hard-to-undo) and
// preserves history: fees/results/attendance stay keyed by studentId+term, so
// promoting never touches or deletes past records — it only changes `class`
// (and, for SSS 3 leavers, sets status:'graduated' instead of assigning a class
// that doesn't exist).
const CLASS_PROMOTION_ORDER = ['Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6','JSS 1','JSS 2','JSS 3','SSS 1','SSS 2','SSS 3'];
function nextClassFor(cls) {
  const idx = CLASS_PROMOTION_ORDER.indexOf(cls);
  if (idx === -1) return null; // unrecognized class label — leave the student alone, flagged in the preview
  if (idx === CLASS_PROMOTION_ORDER.length - 1) return 'GRADUATED';
  return CLASS_PROMOTION_ORDER[idx + 1];
}

// A student only counts as "active" (shows up in rosters, attendance, results
// entry, promotion) if they have no status, or status is explicitly 'active'.
// Graduated/transferred/withdrawn students are excluded but never deleted.
function isActiveStudent(s) {
  return !s.status || s.status === 'active';
}

function guessNextSessionLabel() {
  const cur = schoolData.settings?.currentSession || _activeSession || '';
  const m = cur.match(/(\d{4})\s*\/\s*(\d{4})/);
  if (m) { const a = parseInt(m[1],10), b = parseInt(m[2],10); return (a+1)+'/'+(b+1); }
  return '';
}

function openPromotionModal() {
  if (currentProfile?.role !== 'principal') { showToast('Only the Principal can promote students.'); return; }
  document.getElementById('promo-new-session').value = guessNextSessionLabel();
  renderPromotionPreview();
  openModal('promotion-modal');
}

function renderPromotionPreview() {
  const el = document.getElementById('promo-preview');
  if (!el) return;
  const active = Object.entries(schoolData.students).map(([id,s])=>({id,...s})).filter(isActiveStudent);
  const byClass = {};
  active.forEach(s => { (byClass[s.class] = byClass[s.class] || []).push(s); });
  const rows = Object.keys(byClass).sort((a,b)=>CLASS_PROMOTION_ORDER.indexOf(a)-CLASS_PROMOTION_ORDER.indexOf(b)).map(cls => {
    const count = byClass[cls].length;
    const next = nextClassFor(cls);
    const nextLabel = next === 'GRADUATED' ? '🎓 Graduating (leaves active roster)' : next === null ? '⚠️ Unrecognized class — will be skipped' : '→ ' + next;
    return `<div class="info-row"><span class="info-label">${cls} (${count})</span><span class="info-val">${nextLabel}</span></div>`;
  }).join('');
  el.innerHTML = `<div class="card" style="margin:0;"><div class="card-body">${rows || '<p style="font-size:12px;color:var(--tx3);">No active students to promote.</p>'}</div></div>`;
}

async function confirmPromotion() {
  if (currentProfile?.role !== 'principal') { showToast('Only the Principal can promote students.'); return; }
  const newSession = document.getElementById('promo-new-session').value.trim();
  if (!newSession) { showToast('Enter a session label, e.g. 2026/2027'); return; }
  const active = Object.entries(schoolData.students).map(([id,s])=>({id,...s})).filter(isActiveStudent);
  if (!active.length) { showToast('No active students to promote.'); return; }
  const btn = document.getElementById('promo-confirm-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Promoting…'; }
  try {
    const schoolId = currentProfile.schoolId;
    // Firestore batches cap at 500 writes — chunk defensively for larger schools.
    const chunks = [];
    for (let i = 0; i < active.length; i += 400) chunks.push(active.slice(i, i+400));
    for (const chunk of chunks) {
      const batch = db.batch();
      chunk.forEach(s => {
        const next = nextClassFor(s.class);
        if (next === null) return; // unrecognized class label, skip
        const ref = db.collection('schools').doc(schoolId).collection('students').doc(s.id);
        if (next === 'GRADUATED') {
          batch.update(ref, { status: 'graduated', graduatedAt: new Date().toISOString(), graduatedSession: schoolData.settings?.currentSession || _activeSession || '' });
        } else {
          batch.update(ref, { class: next });
        }
      });
      await batch.commit();
    }
    // Reflect the change locally right away rather than waiting on the listener.
    active.forEach(s => {
      const next = nextClassFor(s.class);
      if (next === null) return;
      if (!schoolData.students[s.id]) return;
      if (next === 'GRADUATED') { schoolData.students[s.id].status = 'graduated'; }
      else { schoolData.students[s.id].class = next; }
    });
    await db.collection('schools').doc(schoolId).update({ currentSession: newSession });
    schoolData.settings = schoolData.settings || {};
    schoolData.settings.currentSession = newSession;
    _activeSession = newSession;
    safeStorage.setItem('st_active_session', newSession);
    closeModal('promotion-modal');
    showToast('Promoted ' + active.length + ' student(s) to ' + newSession + ' ✓');
    render();
  } catch(e) {
    showToast('Promotion error: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Promote all students'; }
  }
}

// ══ SSS SUBJECT ASSIGNMENT (post-promotion fix-up) ══
// A student promoted from JSS 3 → SSS 1 has no department/subjects yet — the
// bulk promotion above just moves the class label, it can't reasonably ask a
// department for hundreds of students inline. Instead, any active SSS student
// missing a department shows up here, scoped through canEditStudentInfo()
// same as the rest of student-info editing (Principal/VP Academics see every
// pending student; a Class Teacher/Year Tutor only sees pending students in
// their own class) — works through them one at a time via a "Assign now"
// banner on Students.
function getPendingSSSStudents() {
  return Object.entries(schoolData.students).map(([id, s]) => ({ id, ...s }))
    .filter(s => isActiveStudent(s) && SSS_CLASSES.includes(s.class) && !s.department);
}

// Same "own class" scoping as canEditStudentInfo(), applied per-student since
// this queue can span several classes at once — a Class Teacher/Year Tutor
// only sees/works through the pending students in their own class; Principal
// and VP Academics see everyone, matching canEditStudentInfo()'s defaults.
function scopedPendingSSSStudents() {
  return getPendingSSSStudents().filter(s => canEditStudentInfo(s.class));
}

function renderSSSAssignmentBanner() {
  const el = document.getElementById('sss-subjects-banner');
  if (!el) return;
  const pending = scopedPendingSSSStudents();
  if (!pending.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="card" style="margin-bottom:12px;background:#fff7ed;border:1px solid #fdba74;">
    <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
      <div style="font-size:13px;color:var(--tx2);">⚠️ <strong>${pending.length} SSS student(s)</strong> need a department &amp; subjects assigned (usually after JSS→SSS promotion).</div>
      <button class="btn-sm btn-navy" style="color:#fff;" onclick="openAssignSSSSubjectsModal()">Assign now</button>
    </div></div>`;
}

let _sssAssignQueue = [], _sssAssignIndex = 0;
function openAssignSSSSubjectsModal() {
  _sssAssignQueue = scopedPendingSSSStudents();
  _sssAssignIndex = 0;
  if (!_sssAssignQueue.length) { showToast('No students pending subject assignment.'); return; }
  renderSSSAssignmentForm();
  openModal('assign-sss-subjects-modal');
}

function renderSSSAssignmentForm() {
  const s = _sssAssignQueue[_sssAssignIndex];
  const form = document.getElementById('assign-sss-form');
  const progress = document.getElementById('assign-sss-progress');
  const actions = document.getElementById('assign-sss-actions');
  if (!form) return;
  if (!s) {
    form.innerHTML = '<div class="empty-state"><div class="empty-icon">✅</div><div class="empty-title">All done</div><div class="empty-sub">Every pending student now has a department and subjects.</div></div>';
    if (progress) progress.textContent = '';
    if (actions) actions.style.display = 'none';
    setTimeout(() => { closeModal('assign-sss-subjects-modal'); render(); }, 900);
    return;
  }
  if (actions) actions.style.display = '';
  if (progress) progress.textContent = `${_sssAssignIndex + 1} of ${_sssAssignQueue.length}`;
  form.innerHTML = `
    <div style="font-size:14px;font-weight:700;margin-bottom:10px;">${s.firstName} ${s.lastName} — ${s.class} · Adm: ${s.admNo || '—'}</div>
    <div class="field" style="margin-bottom:10px;"><label>Department *</label><select id="assign-sss-dept" onchange="renderSSSAssignmentSubjectPicker()"></select></div>
    <div id="assign-sss-subjects-block" style="display:none;">
      <div class="field" style="margin-bottom:10px;"><label>Core subjects (compulsory)</label><div id="assign-sss-core" style="font-size:13px;color:var(--tx2);padding:8px 10px;background:var(--bg2);border-radius:8px;"></div></div>
      <div class="field" style="margin-bottom:10px;"><label>Elective subjects (choose any)</label><div id="assign-sss-electives" style="display:flex;flex-direction:column;gap:4px;"></div></div>
      <div class="field"><label>Skilled / vocational subject (choose one)</label><div id="assign-sss-skilled" style="display:flex;flex-direction:column;gap:4px;"></div></div>
    </div>`;
  populateDeptSelect('assign-sss-dept', '');
}

function renderSSSAssignmentSubjectPicker() {
  const dept = document.getElementById('assign-sss-dept')?.value;
  const block = document.getElementById('assign-sss-subjects-block');
  if (!block) return;
  if (!dept) { block.style.display = 'none'; return; }
  block.style.display = '';
  Promise.all([loadSubjectLists(), loadSubjectPools()]).then(([, pools]) => {
    document.getElementById('assign-sss-core').textContent = getSSSCoreSubjects(dept).join(', ');
    const elWrap = document.getElementById('assign-sss-electives');
    const skWrap = document.getElementById('assign-sss-skilled');
    elWrap.innerHTML = pools.electives.length
      ? pools.electives.map(x => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:400;color:var(--tx2);"><input type="checkbox" class="assign-sss-elective-check" value="${x}" style="width:auto;"> ${x}</label>`).join('')
      : '<div style="font-size:12px;color:var(--tx3);">No electives configured yet — ask the Principal to add some in Subjects.</div>';
    skWrap.innerHTML = pools.skilled.length
      ? pools.skilled.map(x => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:400;color:var(--tx2);"><input type="radio" name="assign-sss-skilled-radio" class="assign-sss-skilled-radio" value="${x}" style="width:auto;"> ${x}</label>`).join('')
      : '<div style="font-size:12px;color:var(--tx3);">No skilled subjects configured yet — ask the Principal to add some in Subjects.</div>';
  });
}

async function saveSSSAssignment() {
  const s = _sssAssignQueue[_sssAssignIndex];
  if (!s) return;
  const dept = document.getElementById('assign-sss-dept')?.value;
  if (!dept) { showToast('Select a department'); return; }
  const electiveSubjects = Array.from(document.querySelectorAll('.assign-sss-elective-check:checked')).map(x => x.value);
  const skilledSubject = document.querySelector('.assign-sss-skilled-radio:checked')?.value || '';
  const subjects = [...getSSSCoreSubjects(dept), ...electiveSubjects, ...(skilledSubject ? [skilledSubject] : [])];
  try {
    await db.collection('schools').doc(currentProfile.schoolId).collection('students').doc(s.id)
      .update({ department: dept, electiveSubjects, skilledSubject, subjects });
    schoolData.students[s.id] = { ...schoolData.students[s.id], department: dept, electiveSubjects, skilledSubject, subjects };
    showToast(s.firstName + "'s subjects saved ✓");
    _sssAssignIndex++;
    renderSSSAssignmentForm();
  } catch (e) { showToast('Error: ' + e.message); }
}

function skipSSSAssignment() {
  _sssAssignIndex++;
  renderSSSAssignmentForm();
}

// A Class/Subject Teacher can change subjects only for a student in a class
// they're actually assigned to. HOD/VP/Exam Board/Year Tutor-without-Class-
// Teacher are deliberately NOT given this — the request was specifically
// "class teacher or subject teacher", and the Principal always can
// regardless of class.
//
// FIXED (previously a real gap): this used to only check myAssignedLevel()
// (a Class Teacher's one classAssigned homeroom), so a PLAIN Subject Teacher
// with no homeroom — exactly the scenario the multi-class Subject Teacher
// model exists for, e.g. one Maths teacher covering JSS1&2 while a second
// covers JSS3+SS1A&B (see teachers.js's subject-assignment builder) — could
// never use "Change subjects" for ANY class they actually teach. It also
// compared myAssignedLevel() (always a bare LEVEL) directly against s.class,
// which silently failed for a school that had split that level into arms
// (s.class would be an ARM string like "SSS 1A", never equal to "SSS 1").
// Both are fixed by reusing myResultsClasses() (results.js) — the exact same
// "every class/arm this staff member is allowed to touch" scoping already
// used for Exam Results, which unions their homeroom with every class/arm
// named in their subjectAssignments and returns null for cross-class roles
// (HOD/VP Academics/VP Admin/Exam Board), which we explicitly exclude below
// rather than treat null as "unscoped".
function canManageStudentSubjects(s) {
  const roles = currentProfile?.roles || [currentProfile?.role];
  if (roles.includes('principal')) return true;
  const studentLevel = typeof resolveLevelForClassString === 'function' ? resolveLevelForClassString(s.class) : s.class;
  if (!SSS_CLASSES.includes(studentLevel)) return false;
  if (!roles.some(r => ['teacher', 'subject-teacher'].includes(r))) return false;
  const crossClassRoles = ['hod', 'vp-academics', 'vp-admin', 'exam-board'];
  if (roles.some(r => crossClassRoles.includes(r))) return false;
  if (typeof myResultsClasses !== 'function') return false;
  const allowed = myResultsClasses();
  return Array.isArray(allowed) && allowed.includes(s.class);
}

// ══ CHANGE SUBJECTS (existing SSS student switching a subject) ══
function openChangeStudentSubjectsModal() {
  const s = schoolData.students[_currentStudentId];
  if (!s || !canManageStudentSubjects(s)) { showToast('You do not have permission to do this.'); return; }
  renderChangeStudentSubjectsForm();
  openModal('change-student-subjects-modal');
}

function renderChangeStudentSubjectsForm() {
  const s = schoolData.students[_currentStudentId];
  const form = document.getElementById('csub-form');
  if (!s || !form) return;
  form.innerHTML = `
    <div style="font-size:14px;font-weight:700;margin-bottom:10px;">${s.firstName} ${s.lastName} — ${s.class}</div>
    <div class="field" style="margin-bottom:10px;"><label>Department *</label><select id="csub-dept" onchange="renderChangeStudentSubjectsPicker()"></select></div>
    <div id="csub-subjects-block" style="display:none;">
      <div class="field" style="margin-bottom:10px;"><label>Core subjects (compulsory)</label><div id="csub-core" style="font-size:13px;color:var(--tx2);padding:8px 10px;background:var(--bg2);border-radius:8px;"></div></div>
      <div class="field" style="margin-bottom:10px;"><label>Elective subjects (choose any)</label><div id="csub-electives" style="display:flex;flex-direction:column;gap:4px;"></div></div>
      <div class="field"><label>Skilled / vocational subject (choose one)</label><div id="csub-skilled" style="display:flex;flex-direction:column;gap:4px;"></div></div>
    </div>`;
  populateDeptSelect('csub-dept', s.department || '');
  if (s.department) renderChangeStudentSubjectsPicker();
}

function renderChangeStudentSubjectsPicker() {
  const s = schoolData.students[_currentStudentId];
  const dept = document.getElementById('csub-dept')?.value;
  const block = document.getElementById('csub-subjects-block');
  if (!block) return;
  if (!dept) { block.style.display = 'none'; return; }
  block.style.display = '';
  Promise.all([loadSubjectLists(), loadSubjectPools()]).then(([, pools]) => {
    document.getElementById('csub-core').textContent = getSSSCoreSubjects(dept).join(', ');
    const currentElectives = (dept === s.department) ? (s.electiveSubjects || []) : [];
    const currentSkilled = (dept === s.department) ? (s.skilledSubject || '') : '';
    const elWrap = document.getElementById('csub-electives');
    const skWrap = document.getElementById('csub-skilled');
    elWrap.innerHTML = pools.electives.length
      ? pools.electives.map(x => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:400;color:var(--tx2);"><input type="checkbox" class="csub-elective-check" value="${x}" ${currentElectives.includes(x)?'checked':''} style="width:auto;"> ${x}</label>`).join('')
      : '<div style="font-size:12px;color:var(--tx3);">No electives configured yet — ask the Principal to add some in Subjects.</div>';
    skWrap.innerHTML = pools.skilled.length
      ? pools.skilled.map(x => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:400;color:var(--tx2);"><input type="radio" name="csub-skilled-radio" class="csub-skilled-radio" value="${x}" ${currentSkilled===x?'checked':''} style="width:auto;"> ${x}</label>`).join('')
      : '<div style="font-size:12px;color:var(--tx3);">No skilled subjects configured yet — ask the Principal to add some in Subjects.</div>';
  });
}

async function saveChangeStudentSubjects() {
  const s = schoolData.students[_currentStudentId];
  if (!s || !canManageStudentSubjects(s)) { showToast('You do not have permission to do this.'); return; }
  const dept = document.getElementById('csub-dept')?.value;
  if (!dept) { showToast('Select a department'); return; }
  const electiveSubjects = Array.from(document.querySelectorAll('.csub-elective-check:checked')).map(x => x.value);
  const skilledSubject = document.querySelector('.csub-skilled-radio:checked')?.value || '';
  const subjects = [...getSSSCoreSubjects(dept), ...electiveSubjects, ...(skilledSubject ? [skilledSubject] : [])];
  try {
    await db.collection('schools').doc(currentProfile.schoolId).collection('students').doc(_currentStudentId)
      .update({ department: dept, electiveSubjects, skilledSubject, subjects });
    schoolData.students[_currentStudentId] = { ...s, department: dept, electiveSubjects, skilledSubject, subjects };
    showToast('Subjects updated ✓');
    closeModal('change-student-subjects-modal');
    renderStudentProfile();
  } catch (e) { showToast('Error: ' + e.message); }
}

// ══ TRANSFER / WITHDRAWAL ══
// A softer alternative to deleteStudent(): sets a status instead of removing
// the Firestore document, so fees/results/report-card history for the child
// is never lost even after they leave. See isActiveStudent() above for how
// this status is used to filter rosters, attendance and results entry.
function openStatusChangeModal(){
  if(!canEditStudentInfo()){ showToast('You do not have permission to do this.'); return; }
  document.getElementById('status-change-reason').value = 'transferred';
  document.getElementById('status-change-date').value = todayKey();
  document.getElementById('status-change-notes').value = '';
  openModal('status-change-modal');
}

async function confirmStatusChange(){
  const s = schoolData.students[_currentStudentId];
  if(!s || !currentProfile?.schoolId) return;
  const reason = document.getElementById('status-change-reason').value;
  const date = document.getElementById('status-change-date').value || todayKey();
  const notes = document.getElementById('status-change-notes').value.trim();
  try{
    const updates = { status: reason, statusDate: date, statusNotes: notes };
    await db.collection('schools').doc(currentProfile.schoolId).collection('students').doc(_currentStudentId).update(updates);
    Object.assign(schoolData.students[_currentStudentId], updates);
    closeModal('status-change-modal');
    showToast((reason==='transferred'?'Marked as transferred':'Marked as withdrawn') + ' ✓');
    renderStudentProfile();
  }catch(e){ showToast('Error: ' + e.message); }
}

async function reactivateStudent(){
  const s = schoolData.students[_currentStudentId];
  if(!s || !currentProfile?.schoolId) return;
  if(!canEditStudentInfo()){ showToast('You do not have permission to do this.'); return; }
  try{
    const updates = { status: 'active', statusDate: null, statusNotes: null };
    await db.collection('schools').doc(currentProfile.schoolId).collection('students').doc(_currentStudentId).update(updates);
    Object.assign(schoolData.students[_currentStudentId], { status: 'active', statusDate: '', statusNotes: '' });
    showToast(s.firstName + ' reactivated ✓');
    renderStudentProfile();
  }catch(e){ showToast('Error: ' + e.message); }
}

// Toggle between the normal active roster and a read-focused list of
// graduated/transferred/withdrawn students (their fee/result history stays
// intact — this view exists purely so they aren't simply invisible forever).
let _showingFormerStudents = false;
function toggleFormerStudentsView(){
  _showingFormerStudents = !_showingFormerStudents;
  const chip = document.getElementById('chip-former-students');
  if(chip) chip.classList.toggle('active', _showingFormerStudents);
  renderStudents(document.getElementById('student-search')?.value||'');
}

// ══ BULK CSV IMPORT ══
// For schools onboarding an existing student list, instead of the one-by-one
// enrolment wizard. Admission numbers and Student IDs are still generated
// through the same transaction-backed sequence used by enrolStudent(), so
// numbering stays consistent and collision-free whichever path was used.
const CSV_TEMPLATE_HEADERS = ['firstName','lastName','class','gender','dob','parentName','parentPhone','parentRel','parentEmail','address','stateOrigin','religion','medical','prevSchool'];

function downloadCsvTemplate(){
  const sample = ['firstName','lastName','class','gender','dob','parentName','parentPhone','parentRel','parentEmail','address','stateOrigin','religion','medical','prevSchool'];
  const exampleRow = ['Chidinma','Okafor','JSS 1','Female','2013-04-12','Mrs. Ngozi Okafor','08011112222','Mother','ngozi@email.com','12 Aba Road, Enugu','Enugu','Christianity','','Sunrise Primary School'];
  const csv = sample.join(',') + '\n' + exampleRow.map(csvEscape).join(',') + '\n';
  const blob = new Blob([csv], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'schooltrack-student-import-template.csv';
  document.body.appendChild(a); a.click(); a.remove();
}

function csvEscape(v){
  v = String(v ?? '');
  return /[",\n]/.test(v) ? '"' + v.replace(/"/g,'""') + '"' : v;
}

// Minimal but quote-aware CSV line splitter — handles commas and escaped
// quotes inside quoted fields (e.g. addresses like "12 Aba Road, Enugu").
function parseCsvText(text){
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i+1];
    if (inQuotes) {
      if (c === '"' && next === '"') { field += '"'; i++; }
      else if (c === '"') { inQuotes = false; }
      else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && next === '\n') i++;
        row.push(field); field = '';
        if (row.some(f=>f.trim()!=='')) rows.push(row);
        row = [];
      } else field += c;
    }
  }
  if (field !== '' || row.length) { row.push(field); if (row.some(f=>f.trim()!=='')) rows.push(row); }
  return rows;
}

let _csvImportRows = [];

function handleCsvFileSelected(input){
  const file = input.files?.[0];
  const importBtn = document.getElementById('csv-import-btn');
  const previewEl = document.getElementById('csv-import-preview');
  if (!file) { _csvImportRows = []; if(importBtn) importBtn.disabled = true; if(previewEl) previewEl.innerHTML = ''; return; }
  const reader = new FileReader();
  reader.onload = () => {
    const rows = parseCsvText(String(reader.result||''));
    if (!rows.length) { showToast('CSV file is empty'); return; }
    const header = rows[0].map(h => h.trim());
    const dataRows = rows.slice(1);
    const fnameIdx = header.findIndex(h=>/^first\s*name$/i.test(h));
    const lnameIdx = header.findIndex(h=>/^last\s*name$/i.test(h));
    const classIdx = header.findIndex(h=>/^class$/i.test(h));
    if (fnameIdx===-1 || lnameIdx===-1 || classIdx===-1) {
      showToast('CSV must have firstName, lastName and class columns');
      _csvImportRows = []; if(importBtn) importBtn.disabled = true; if(previewEl) previewEl.innerHTML = '';
      return;
    }
    const fieldIdx = {};
    CSV_TEMPLATE_HEADERS.forEach(f => { const i = header.findIndex(h=>h.toLowerCase()===f.toLowerCase()); if(i!==-1) fieldIdx[f]=i; });
    _csvImportRows = dataRows.map((r,i) => {
      const get = f => (fieldIdx[f]!==undefined ? (r[fieldIdx[f]]||'').trim() : '');
      const firstName = get('firstName'), lastName = get('lastName'), cls = get('class');
      const valid = !!(firstName && lastName && CLASS_PROMOTION_ORDER.includes(cls));
      return { rowNum:i+2, firstName, lastName, class:cls, gender:get('gender'), dob:get('dob'), parentName:get('parentName'), parentPhone:get('parentPhone'), parentRel:get('parentRel')||'Guardian', parentEmail:get('parentEmail'), address:get('address'), stateOrigin:get('stateOrigin'), religion:get('religion'), medical:get('medical'), prevSchool:get('prevSchool'), valid };
    });
    const validCount = _csvImportRows.filter(r=>r.valid).length;
    const invalidRows = _csvImportRows.filter(r=>!r.valid);
    if (previewEl) {
      previewEl.innerHTML = `<div class="card" style="margin-top:10px;"><div class="card-body">
        <div style="font-size:13px;font-weight:700;margin-bottom:8px;">${validCount} of ${_csvImportRows.length} rows ready to import</div>
        ${invalidRows.length ? `<div style="font-size:12px;color:var(--red);margin-bottom:8px;">Skipping ${invalidRows.length} row(s) with a missing name or an unrecognized class: rows ${invalidRows.map(r=>r.rowNum).join(', ')}</div>` : ''}
        <div style="font-size:12px;color:var(--tx3);max-height:160px;overflow-y:auto;">
          ${_csvImportRows.slice(0,20).map(r=>`<div>${r.valid?'✅':'⚠️'} ${r.firstName} ${r.lastName} — ${r.class||'(no class)'}</div>`).join('')}
          ${_csvImportRows.length>20?`<div>…and ${_csvImportRows.length-20} more</div>`:''}
        </div>
      </div></div>`;
    }
    if (importBtn) importBtn.disabled = validCount === 0;
  };
  reader.readAsText(file);
}

async function confirmCsvImport(){
  const validRows = _csvImportRows.filter(r=>r.valid);
  if (!validRows.length) { showToast('No valid rows to import'); return; }
  const btn = document.getElementById('csv-import-btn');
  if (btn) { btn.disabled = true; }
  let successCount = 0, errorCount = 0;
  const schoolId = currentProfile.schoolId;
  const schoolCode = getSchoolCode();
  const yearAdmitted = new Date().getFullYear().toString();
  const yy = yearAdmitted.slice(-2);
  for (const row of validRows) {
    if (btn) btn.textContent = `Importing… (${successCount+errorCount+1}/${validRows.length})`;
    try {
      const isSSS = SSS_CLASSES.includes(row.class);
      let admNo;
      if (isSSS) {
        const seq = await nextSchoolSequence(schoolId, 'admission_'+yearAdmitted+'_GEN');
        admNo = `${schoolCode}/${yy}/GEN/${seq}`;
      } else {
        const seq = await nextSchoolSequence(schoolId, 'admission_'+yearAdmitted);
        admNo = `${schoolCode}/${yy}/${seq}`;
      }
      const studentNum = await nextSchoolSequence(schoolId, 'student');
      const studentId = `${schoolCode}-STU-${studentNum}`;
      const studentPin = generatePIN(6);
      const student = {
        firstName:row.firstName, lastName:row.lastName, class:row.class, admNo, studentId, studentPin, yearAdmitted,
        gender:row.gender, dob:row.dob, parentName:row.parentName, parentPhone:row.parentPhone, parentRel:row.parentRel,
        parentEmail:row.parentEmail, address:row.address, stateOrigin:row.stateOrigin, religion:row.religion,
        medical:row.medical, prevSchool:row.prevSchool, fingerprints:[], enrolledAt:new Date().toISOString(), schoolId,
        conduct:'', teacherComment:'', principalComment:'', sportsActivities:[], excursions:[]
      };
      const ref = await db.collection('schools').doc(schoolId).collection('students').add(student);
      schoolData.students[ref.id] = student;
      await db.collection('studentIdIndex').doc(studentId).set({ schoolId, studentDocId: ref.id });
      successCount++;
    } catch(e) { errorCount++; }
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Import students'; }
  closeModal('csv-import-modal');
  _csvImportRows = [];
  document.getElementById('csv-import-file').value = '';
  document.getElementById('csv-import-preview').innerHTML = '';
  showToast(`Imported ${successCount} student(s)` + (errorCount ? `, ${errorCount} failed` : '') + ' ✓ Register fingerprints from each profile when ready.');
  switchScreen('students',document.getElementById('snav-students'));
}

// ══ STUDENT PHOTO / PASSPORT UPLOAD ══
// Stored in Firebase Storage (bucket already configured in FIREBASE_CONFIG —
// see storage.rules for the matching write-permission rules, deployed the
// same manual way as firestore.rules via the Firebase Console). Only the
// download URL is kept on the student document; the file itself lives at
// student-photos/{schoolId}/{studentDocId}.jpg.
async function handleStudentPhotoSelected(input){
  if(!PHOTOS_ENABLED || !storage){ showToast('Photo upload isn\'t turned on for this school yet.'); return; }
  const file = input.files?.[0];
  if(!file || !_currentStudentId || !currentProfile?.schoolId) return;
  if(!file.type.startsWith('image/')){ showToast('Please choose an image file'); return; }
  if(file.size > 5*1024*1024){ showToast('Photo must be under 5MB'); return; }
  showToast('Uploading photo…');
  try{
    const ext = (file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'') || 'jpg';
    const path = `student-photos/${currentProfile.schoolId}/${_currentStudentId}.${ext}`;
    const ref = storage.ref().child(path);
    await ref.put(file);
    const url = await ref.getDownloadURL();
    await db.collection('schools').doc(currentProfile.schoolId).collection('students').doc(_currentStudentId).update({ photoUrl: url });
    if(schoolData.students[_currentStudentId]) schoolData.students[_currentStudentId].photoUrl = url;
    showToast('Photo updated ✓');
    renderStudentProfile();
  }catch(e){ showToast('Photo upload failed: ' + e.message); }
  finally{ input.value=''; }
}
