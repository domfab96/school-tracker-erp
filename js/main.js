function goEnrol(){switchScreen('enrol',document.getElementById('snav-enrol'));}
function globalSearch(q){
  if(!q){return;}
  const lq=q.toLowerCase();
  const students=Object.entries(schoolData.students).map(([id,s])=>({id,...s}));
  const matches=students.filter(s=>(s.firstName+' '+s.lastName).toLowerCase().includes(lq)||(s.admNo||'').toLowerCase().includes(lq));
  if(matches.length>0){
    switchScreen('students',document.getElementById('snav-students'));
    document.getElementById('student-search').value=q;
    filterStudents(q);
    showToast(matches.length+' student(s) found');
  } else {
    showToast('No results for "'+q+'"');
  }
}
function goAtt(){switchScreen('attendance',document.getElementById('snav-attendance'));}

async function loadSchoolData(){
  if(!currentProfile?.schoolId)return;
  const sid=currentProfile.schoolId;
  const[st,te,at,fe,ex,ft,cfs,fp,rs]=await Promise.all([
    db.collection('schools').doc(sid).collection('students').get(),
    db.collection('schools').doc(sid).collection('teachers').get(),
    db.collection('schools').doc(sid).collection('attendance').doc(todayKey()).get(),
    db.collection('schools').doc(sid).collection('fees').get(),
    db.collection('schools').doc(sid).collection('expenses').get(),
    db.collection('schools').doc(sid).collection('feeTypes').get(),
    db.collection('schools').doc(sid).collection('classFeeStructures').get(),
    db.collection('schools').doc(sid).collection('feePayments').get(),
    db.collection('schools').doc(sid).collection('results').get()
  ]);
  schoolData.students={};st.forEach(d=>schoolData.students[d.id]=d.data());
  schoolData.teachers={};te.forEach(d=>schoolData.teachers[d.id]=d.data());
  schoolData.attendance=at.exists?at.data():{};
  schoolData.fees=[];fe.forEach(d=>schoolData.fees.push({id:d.id,...d.data()}));
  schoolData.expenses=[];ex.forEach(d=>schoolData.expenses.push({id:d.id,...d.data()}));
  schoolData.feeTypes=[];ft.forEach(d=>schoolData.feeTypes.push({id:d.id,...d.data()}));
  schoolData.classFeeStructures={};cfs.forEach(d=>schoolData.classFeeStructures[d.id]=d.data());
  schoolData.feePayments=[];fp.forEach(d=>schoolData.feePayments.push({id:d.id,...d.data()}));
  schoolData.results={};rs.forEach(d=>schoolData.results[d.id]=d.data());
  setSyncStatus('ok');
}

// Denormalized usage counters on the school doc itself (studentCount,
// staffCount, lastActiveAt) — read by the Super Admin console (admin.html/
// js/admin-app.js) so the platform owner can see how active every school is
// without needing broad new cross-tenant Firestore rules granting a platform
// admin read access into every school's students/staffAccounts
// subcollections. Best-effort, fire-and-forget — never blocks the dashboard.
// Only the Principal writes this (matches the existing `allow update: if
// isPrincipalOf(schoolId)` rule on /schools/{schoolId}, no rules change needed).
async function updateSchoolUsageCounters(){
  if(!currentProfile?.schoolId || !(currentProfile.roles||[]).includes('principal')) return;
  try{
    const staffSnap = await db.collection('schools').doc(currentProfile.schoolId).collection('staffAccounts').get();
    const studentCount = Object.keys(schoolData.students||{}).length;
    const staffCount = staffSnap.size;
    await db.collection('schools').doc(currentProfile.schoolId).update({
      studentCount, staffCount, lastActiveAt: new Date().toISOString()
    });
  }catch(e){ /* best-effort — a failed counter update should never block the dashboard */ }
}

function startListener(){
  if(!currentProfile?.schoolId)return;
  const sid=currentProfile.schoolId;
  db.collection('schools').doc(sid).collection('students').onSnapshot(s=>{schoolData.students={};s.forEach(d=>schoolData.students[d.id]=d.data());setSyncStatus('ok');render();},()=>setSyncStatus('err'));
  db.collection('schools').doc(sid).collection('teachers').onSnapshot(s=>{schoolData.teachers={};s.forEach(d=>schoolData.teachers[d.id]=d.data());render();});
  db.collection('schools').doc(sid).collection('fees').onSnapshot(s=>{schoolData.fees=[];s.forEach(d=>schoolData.fees.push({id:d.id,...d.data()}));render();});
  db.collection('schools').doc(sid).collection('feeTypes').onSnapshot(s=>{schoolData.feeTypes=[];s.forEach(d=>schoolData.feeTypes.push({id:d.id,...d.data()}));render();});
  db.collection('schools').doc(sid).collection('classFeeStructures').onSnapshot(s=>{schoolData.classFeeStructures={};s.forEach(d=>schoolData.classFeeStructures[d.id]=d.data());render();});
  db.collection('schools').doc(sid).collection('feePayments').onSnapshot(s=>{schoolData.feePayments=[];s.forEach(d=>schoolData.feePayments.push({id:d.id,...d.data()}));render();});
  // Exam results — was previously only cached in localStorage, which meant scores
  // entered on one device/browser were invisible everywhere else (class Results
  // tab and the student profile Scores tab both showed blank on a fresh session).
  // Firestore is now the single source of truth; see getScore() in results.js.
  db.collection('schools').doc(sid).collection('results').onSnapshot(s=>{schoolData.results={};s.forEach(d=>schoolData.results[d.id]=d.data());render();});
}
const TITLES={dashboard:'Dashboard',staffaccess:'Staff Access',staffmgmt:'Staff Logins',staffattendance:'Staff Attendance',students:'Students',enrol:'Enrol Student',attendance:'Attendance',classes:'Classes','class-detail':'Class Detail','student-profile':'Student Profile',subjects:'Subjects',results:'Exam Results',timetable:'Timetable',teachers:'Teachers',fees:'School Fees',expenses:'Expenses',reports:'Reports',certificates:'Certificates',learn:'Learning Hub'};
function render(){
  // Session label used to live purely in this browser's localStorage, so a
  // Promotion done on one device was invisible on another. schools/{id}.currentSession
  // is now the shared source of truth once a school has promoted at least once
  // (see confirmPromotion() in students.js); older schools fall back to the
  // per-browser value already set at load time in classes.js.
  if(schoolData.settings?.currentSession) _activeSession=schoolData.settings.currentSession;
  const a=document.querySelector('.screen.active')?.id?.replace('screen-','');
  if(a==='dashboard')renderDashboard();
  if(a==='students')renderStudents();
  if(a==='attendance')renderAttendance();
  if(a==='classes')renderClasses();
  if(a==='teachers')renderTeachers();
  if(a==='reports')renderReports();
  if(a==='fees')renderFees();
  if(a==='expenses')renderExpenses();
  if(a==='certificates')populateCertificateStudentPicker();
}
function topbarAction(){
  const a=document.querySelector('.screen.active')?.id;
  if(a==='screen-students')switchScreen('enrol',document.getElementById('snav-enrol'));
  if(a==='screen-teachers')openModal('teacher-modal');
}

// DASHBOARD — content is tailored per role so each staff member sees what
// concerns them (their class, their fee collections, their staff roster,
// etc.) instead of a one-size-fits-all school-wide view. Quick Actions are
// filtered against PERMISSIONS[role].nav as a safety net so a restricted
// role can never reach a screen from a dashboard card that isn't in their
// sidebar either.
function metricCardHtml(accent,icon,label,value,change){
  return `<div class="metric-card a-${accent}"><div class="metric-icon">${icon}</div><div class="metric-label">${label}</div><div class="metric-value">${value}</div><div class="metric-change">${change||''}</div></div>`;
}
function qaCardHtml(icon,label,navId,onclick){
  const roles=currentProfile?.roles||[currentProfile?.role||'principal'];
  const allowed=getAllowedNavIds(roles);
  if(navId && !allowed.has(navId))return '';
  return `<div class="qa-card" onclick="${onclick}"><div class="qa-icon">${icon}</div><div class="qa-label">${label}</div></div>`;
}
function attendanceBarHtml(present,absent,total){
  const pct=total?Math.round(present/total*100):0;
  if(!total)return '<div class="empty-state" style="padding:14px 0;"><div class="empty-icon" style="font-size:28px;">📋</div><div class="empty-title" style="font-size:13px;">No students yet</div></div>';
  return '<div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;"><div style="flex:1;height:8px;background:var(--bor);border-radius:4px;overflow:hidden;"><div style="height:100%;width:'+pct+'%;background:var(--green);border-radius:4px;"></div></div><div style="font-size:16px;font-weight:800;color:var(--green);">'+pct+'%</div></div><div style="font-size:13px;color:var(--tx2);">'+present+' present · '+absent+' absent · '+(total-present-absent)+' unmarked</div>';
}
function studentListHtml(list,emptyMsg){
  if(!list.length)return `<div style="color:var(--tx3);font-size:13px;">${emptyMsg}</div>`;
  return list.map(s=>`<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--bor);"><div class="avatar sm">${initials(s.firstName,s.lastName)}</div><div style="flex:1;"><div style="font-size:13px;font-weight:700;">${s.firstName} ${s.lastName}</div><div style="font-size:11px;color:var(--tx3);">${s.class} · ${s.admNo}</div></div></div>`).join('');
}

function renderDashboard(){
  const h=new Date().getHours(),g=h<12?'Good morning':(h<17?'Good afternoon':'Good evening');
  document.getElementById('dash-greeting').textContent=g+', '+(currentProfile?.name?.split(' ')[0]||'')+' 👋';
  document.getElementById('dash-school-sub').textContent=(schoolData.settings?.name||'Your school')+' · '+(schoolData.settings?.lga||'')+', '+(schoolData.settings?.state||'');
  document.getElementById('dash-date').textContent=new Date().toLocaleDateString('en-NG',{weekday:'long',day:'numeric',month:'long'});

  // A staff member can hold multiple roles at once (e.g. Subject Teacher +
  // Class Teacher + HOD — see teachers.js buildRolesArray()). The dashboard
  // picks the single most useful view for their day-to-day work rather than
  // stacking every role's panel, but notes any other roles they also hold
  // under the greeting so nothing feels hidden.
  const roles=currentProfile?.roles||[currentProfile?.role||'principal'];
  const students=Object.values(schoolData.students||{}),att=schoolData.attendance||{};
  const present=Object.values(att).filter(v=>v==='present').length,absent=Object.values(att).filter(v=>v==='absent').length;
  const classes=[...new Set(students.map(s=>s.class).filter(Boolean))];
  const teachersCount=Object.keys(schoolData.teachers||{}).length;

  const otherRolesEl=document.getElementById('dash-other-roles');
  if(otherRolesEl){
    otherRolesEl.textContent = roles.length>1 ? 'Also: '+joinRoleLabels(roles) : '';
  }

  let metrics=[],qa=[],card1Title='📋 Today\'s attendance',card1Body='',card2Title='🎓 Recent enrolments',card2Body='';

  const crossClassRoles=['hod','vp-academics','vp-admin','exam-board'];
  const hasOwnClass = !!currentProfile?.classAssigned && !roles.some(r=>crossClassRoles.includes(r));

  if(hasOwnClass){
    const myClass=currentProfile?.classAssigned||'—';
    const myStudents=students.filter(s=>s.class===myClass);
    const myPresent=myStudents.filter(s=>att[s.id]==='present').length;
    const myAbsent=myStudents.filter(s=>att[s.id]==='absent').length;
    const owing=myStudents.filter(s=>studentFeeStatus(s)!=='paid').length;
    const pct=myStudents.length?Math.round(myPresent/myStudents.length*100):0;
    metrics=[
      metricCardHtml('blue','🏛️','My Class',myClass,myStudents.length+' student'+(myStudents.length!==1?'s':'')),
      metricCardHtml('green','✅','Present Today',myPresent,pct+'% attendance'),
      metricCardHtml('red','❌','Absent Today',myAbsent,(myStudents.length-myPresent-myAbsent)+' unmarked'),
      metricCardHtml('gold','💰','Fees Owing',owing,'of '+myStudents.length+' students')
    ];
    qa=[
      qaCardHtml('📋','Take Attendance','attendance',"switchScreen('attendance',document.getElementById('snav-attendance'))"),
      qaCardHtml('📝','Enter Results','results',"switchScreen('results',document.getElementById('snav-results'))"),
      qaCardHtml('🏛️','View My Class','classes',"switchScreen('classes',document.getElementById('snav-classes'))"),
      qaCardHtml('✏️','Enrol Student','enrol',"switchScreen('enrol',document.getElementById('snav-enrol'))"),
      qaCardHtml('🧠','Learning Hub','learn',"switchScreen('learn',document.getElementById('snav-learn'))")
    ];
    card1Title='📋 '+myClass+' attendance today';
    card1Body=attendanceBarHtml(myPresent,myAbsent,myStudents.length);
    card2Title='👥 '+myClass+' roster';
    card2Body=studentListHtml(myStudents.slice(0,6),'No students in your class yet.');
    if(typeof showDashboardTimetableCard==='function')showDashboardTimetableCard('class',myClass);
  } else if(roles.includes('bursar')){
    const sum=typeof computeFeeSummary==='function'?computeFeeSummary():{totalCollected:0,totalOutstanding:0,studentsOwing:0,collectedToday:0,classSummaries:[]};
    metrics=[
      metricCardHtml('green','💰','Total Collected','₦'+sum.totalCollected.toLocaleString(),'This term'),
      metricCardHtml('red','📉','Outstanding','₦'+sum.totalOutstanding.toLocaleString(),'Not yet paid'),
      metricCardHtml('gold','⚠️','Students Owing',sum.studentsOwing,'Across all classes'),
      metricCardHtml('teal','📅','Collected Today','₦'+sum.collectedToday.toLocaleString(),'So far today')
    ];
    qa=[
      qaCardHtml('💰','Record Fee','fees',"switchScreen('fees',document.getElementById('snav-fees'))"),
      qaCardHtml('📈','View Reports','reports',"switchScreen('reports',document.getElementById('snav-reports'))"),
      qaCardHtml('🧠','Learning Hub','learn',"switchScreen('learn',document.getElementById('snav-learn'))")
    ];
    card1Title='💰 Outstanding fees by class';
    const top=sum.classSummaries.filter(c=>c.expected-c.collected>0).sort((a,b)=>(b.expected-b.collected)-(a.expected-a.collected)).slice(0,6);
    card1Body=top.length?top.map(c=>`<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--bor);font-size:13px;"><span>${c.classLevel}</span><span style="color:var(--red);font-weight:700;">₦${(c.expected-c.collected).toLocaleString()}</span></div>`).join(''):'<div style="color:var(--tx3);font-size:13px;">No outstanding fees 🎉</div>';
    card2Title='🧾 Recent payments';
    const recentPay=[...(schoolData.feePayments||[])].sort((a,b)=>(b.recordedAt||'').localeCompare(a.recordedAt||'')).slice(0,6);
    card2Body=recentPay.length?recentPay.map(p=>`<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--bor);font-size:13px;"><span>${(schoolData.students[p.studentId]?.firstName||'')+' '+(schoolData.students[p.studentId]?.lastName||'')||'Student'}</span><span style="font-weight:700;color:var(--green);">₦${(parseFloat(p.amount)||0).toLocaleString()}</span></div>`).join(''):'<div style="color:var(--tx3);font-size:13px;">No payments recorded yet.</div>';
    if(typeof hideDashboardTimetableCard==='function')hideDashboardTimetableCard();
  } else if(roles.includes('vp-admin')||roles.includes('secretary')){
    metrics=[
      metricCardHtml('teal','👩‍🏫','Total Staff','—','On register'),
      metricCardHtml('green','✅','Present Today','—','Staff'),
      metricCardHtml('red','❌','Absent Today','—','Staff')
    ];
    qa=[
      qaCardHtml('🗓️','Staff Attendance','staffattendance',"switchScreen('staffattendance',document.getElementById('snav-staffattendance'));renderStaffAttendance();"),
      qaCardHtml('📈','View Reports','reports',"switchScreen('reports',document.getElementById('snav-reports'))"),
      qaCardHtml('🧠','Learning Hub','learn',"switchScreen('learn',document.getElementById('snav-learn'))")
    ];
    card1Title='🗓️ Staff attendance today';
    card1Body='<div style="color:var(--tx3);font-size:13px;">Loading…</div>';
    card2Title='👩‍🏫 Staff directory';
    card2Body='<div style="color:var(--tx3);font-size:13px;">Loading…</div>';
    fetchStaffAttendanceForDashboard();
    if(typeof hideDashboardTimetableCard==='function')hideDashboardTimetableCard();
  } else if(roles.includes('hod')){
    const dept=currentProfile?.department||'—';
    const subs=DEPARTMENTS[dept]||[];
    metrics=[
      metricCardHtml('teal','🏫','My Department',dept,subs.length+' subject'+(subs.length!==1?'s':'')),
      metricCardHtml('blue','📚','Subjects',subs.length,'In this department')
    ];
    qa=[
      qaCardHtml('📚','Subjects','subjects',"switchScreen('subjects',document.getElementById('snav-subjects'))"),
      qaCardHtml('📝','Exam Results','results',"switchScreen('results',document.getElementById('snav-results'))"),
      qaCardHtml('🧠','Learning Hub','learn',"switchScreen('learn',document.getElementById('snav-learn'))")
    ];
    card1Title='📚 '+dept+' subjects';
    card1Body=subs.length?subs.map(s=>`<div style="padding:8px 0;border-bottom:1px solid var(--bor);font-size:13px;">${s}</div>`).join(''):'<div style="color:var(--tx3);font-size:13px;">No department set. Ask your Principal to assign one.</div>';
    card2Title='🎓 School overview';
    card2Body=`<div style="font-size:13px;color:var(--tx2);">${students.length} students · ${classes.length} active classes</div>`;
    if(typeof showDashboardTimetableCard==='function')showDashboardTimetableCard('personal');
  } else if(roles.includes('vp-academics')||roles.includes('exam-board')){
    metrics=[
      metricCardHtml('blue','🎓','Total Students',students.length,'This session'),
      metricCardHtml('gold','🏛️','Active Classes',classes.length,'With students'),
      metricCardHtml('teal','👩‍🏫','Teachers',teachersCount,'On staff register')
    ];
    qa=[
      qaCardHtml('🏛️','Classes','classes',"switchScreen('classes',document.getElementById('snav-classes'))"),
      qaCardHtml('📚','Subjects','subjects',"switchScreen('subjects',document.getElementById('snav-subjects'))"),
      qaCardHtml('📝','Exam Results','results',"switchScreen('results',document.getElementById('snav-results'))"),
      qaCardHtml('🗓️','Timetable','timetable',"switchScreen('timetable',document.getElementById('snav-timetable'))"),
      qaCardHtml('🧠','Learning Hub','learn',"switchScreen('learn',document.getElementById('snav-learn'))")
    ];
    card1Title='🎓 Classes overview';
    card1Body=classes.length?classes.slice(0,6).map(c=>`<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--bor);font-size:13px;"><span>${c}</span><span style="color:var(--tx3);">${students.filter(s=>s.class===c).length} students</span></div>`).join(''):'<div style="color:var(--tx3);font-size:13px;">No classes with students yet.</div>';
    card2Title='🎓 Recent enrolments';
    card2Body=studentListHtml(Object.entries(schoolData.students).map(([id,s])=>({id,...s})).slice(-5).reverse(),'No students enrolled yet.');
    if(typeof showDashboardTimetableCard==='function')showDashboardTimetableCard('personal');
  } else if(roles.includes('admin')){
    metrics=[];
    qa=[qaCardHtml('🧠','Learning Hub','learn',"switchScreen('learn',document.getElementById('snav-learn'))")];
    card1Title='👋 Welcome';
    card1Body='<div style="color:var(--tx3);font-size:13px;">Your Principal hasn\'t assigned extra modules to this account yet. Contact them if you need access to something specific.</div>';
    card2Title='🎓 School overview';
    card2Body=`<div style="font-size:13px;color:var(--tx2);">${students.length} students · ${classes.length} active classes</div>`;
    if(typeof hideDashboardTimetableCard==='function')hideDashboardTimetableCard();
  } else if(roles.some(r=>['teacher','subject-teacher','year-tutor'].includes(r))){
    // Teaching staff with NO single homeroom class — e.g. a multi-class Subject
    // Teacher (see js/teachers.js's subject-assignment builder) who teaches
    // several classes but isn't Class Teacher of any of them. Previously fell
    // through to the full Principal-style dashboard below (school-wide metrics
    // that aren't theirs to manage) since hasOwnClass requires a classAssigned.
    // Gets a lighter, teacher-appropriate view instead, anchored on their
    // personal timetable rather than a single class roster.
    const myAssignedClasses=[...new Set((currentProfile?.subjectAssignments||[]).flatMap(a=>a.classes||[]))];
    metrics=[
      metricCardHtml('blue','📚','Classes You Teach',myAssignedClasses.length,myAssignedClasses.slice(0,3).join(', ')||'Not yet assigned')
    ];
    qa=[
      qaCardHtml('📝','Enter Results','results',"switchScreen('results',document.getElementById('snav-results'))"),
      qaCardHtml('🗓️','Timetable','timetable',"switchScreen('timetable',document.getElementById('snav-timetable'))"),
      qaCardHtml('🧠','Learning Hub','learn',"switchScreen('learn',document.getElementById('snav-learn'))")
    ];
    card1Title='📚 Classes you teach';
    card1Body=myAssignedClasses.length?myAssignedClasses.map(c=>`<div style="padding:8px 0;border-bottom:1px solid var(--bor);font-size:13px;">${c}</div>`).join(''):'<div style="color:var(--tx3);font-size:13px;">No subject assignments yet. Ask your Principal.</div>';
    card2Title='🎓 School overview';
    card2Body=`<div style="font-size:13px;color:var(--tx2);">${students.length} students · ${classes.length} active classes</div>`;
    if(typeof showDashboardTimetableCard==='function')showDashboardTimetableCard('personal');
  } else {
    // principal / lga / state / any unmapped role — full school-wide view (safety-net default)
    metrics=[
      metricCardHtml('blue','🎓','Total Students',students.length,'This session'),
      metricCardHtml('green','✅','Present Today',present,(students.length?Math.round(present/students.length*100):0)+'% attendance rate'),
      metricCardHtml('red','❌','Absent Today',absent,'Not in school'),
      metricCardHtml('teal','👩‍🏫','Teachers',teachersCount,'On staff register'),
      metricCardHtml('gold','🏛️','Active Classes',classes.length,'With students')
    ];
    qa=[
      qaCardHtml('✏️','Enrol Student','enrol',"switchScreen('enrol',document.getElementById('snav-enrol'))"),
      qaCardHtml('📋','Attendance','attendance',"switchScreen('attendance',document.getElementById('snav-attendance'))"),
      qaCardHtml('💰','Record Fee','fees',"switchScreen('fees',document.getElementById('snav-fees'))"),
      qaCardHtml('👩‍🏫','Add Teacher','teachers',"openModal('teacher-modal')"),
      qaCardHtml('📝','Enter Results','results',"switchScreen('results',document.getElementById('snav-results'))"),
      qaCardHtml('🧠','Learning Hub','learn',"switchScreen('learn',document.getElementById('snav-learn'))")
    ];
    card1Title='📋 Today\'s attendance';
    card1Body=attendanceBarHtml(present,absent,students.length);
    card2Title='🎓 Recent enrolments';
    card2Body=studentListHtml(Object.entries(schoolData.students).map(([id,s])=>({id,...s})).slice(-5).reverse(),'No students enrolled yet.');
    if(typeof hideDashboardTimetableCard==='function')hideDashboardTimetableCard();
  }

  document.getElementById('dash-metric-grid').innerHTML=metrics.join('');
  document.getElementById('dash-qa-grid').innerHTML=qa.join('');
  document.getElementById('dash-card1-title').textContent=card1Title;
  document.getElementById('dash-card1-body').innerHTML=card1Body;
  document.getElementById('dash-card2-title').textContent=card2Title;
  document.getElementById('dash-card2-body').innerHTML=card2Body;
}

// Staff-attendance metrics aren't preloaded at boot (only fetched on demand
// the way the Staff Attendance screen itself does), so the VP-Admin/Secretary
// dashboard fetches them once here and patches the cards in after the fact.
async function fetchStaffAttendanceForDashboard(){
  if(!currentProfile?.schoolId)return;
  try{
    if(!schoolData.staffAccounts && typeof loadAndRenderStaffAccounts==='function'){
      await loadAndRenderStaffAccounts();
    }
    const staff=schoolData.staffAccounts||[];
    const todaySnap=await db.collection('schools').doc(currentProfile.schoolId).collection('staffAttendance').doc(todayKey()).get();
    const today=todaySnap.exists?todaySnap.data():{};
    const present=staff.filter(s=>today[s.id]==='present').length;
    const absent=staff.filter(s=>today[s.id]==='absent').length;
    if(document.querySelector('.screen.active')?.id!=='screen-dashboard')return; // user navigated away
    document.getElementById('dash-metric-grid').innerHTML=[
      metricCardHtml('teal','👩‍🏫','Total Staff',staff.length,'On register'),
      metricCardHtml('green','✅','Present Today',present,'Staff'),
      metricCardHtml('red','❌','Absent Today',absent,'Staff')
    ].join('');
    document.getElementById('dash-card1-body').innerHTML=attendanceBarHtml(present,absent,staff.length);
    document.getElementById('dash-card2-body').innerHTML=staff.length?staff.slice(0,6).map(s=>`<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--bor);"><div class="avatar sm">${initials(...(s.name||'').split(' '))}</div><div style="flex:1;"><div style="font-size:13px;font-weight:700;">${s.name||s.id}</div><div style="font-size:11px;color:var(--tx3);">${s.role||''}</div></div></div>`).join(''):'<div style="color:var(--tx3);font-size:13px;">No staff logins created yet.</div>';
  }catch(e){ /* leave "Loading…" placeholders on failure, non-critical */ }
}

async function loadClassArms() {
  if(!currentProfile?.schoolId) return;
  try {
    const snap = await db.collection('schools').doc(currentProfile.schoolId).collection('classArms').get();
    schoolData.classArms = {};
    snap.forEach(d => {
      const level = d.id.replace(/_/g,' ');
      schoolData.classArms[level] = d.data().arms || [];
    });
  } catch(e) { schoolData.classArms = {}; }
}

try { boot(); } catch(e) {
  const ls = document.getElementById('loading-screen');
  if (ls) {
    ls.innerHTML = '<div style="background:#fff;color:#dc2626;padding:24px;border-radius:12px;max-width:90%;font-family:monospace;font-size:13px;text-align:left;white-space:pre-wrap;"><strong style="display:block;margin-bottom:10px;">⚠️ Boot failed</strong>' + e.message + '</div>';
    ls.style.display = 'flex';
  }
}
