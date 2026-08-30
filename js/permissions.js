const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAuQ2t5dhArh7rXIJPlp-UZWEDZBbopZ3s",
  authDomain: "schooltracker-ad208.firebaseapp.com",
  projectId: "schooltracker-ad208",
  storageBucket: "schooltracker-ad208.firebasestorage.app",
  messagingSenderId: "811525123888",
  appId: "1:811525123888:web:3603b7d2e4c4a910ac22f5"
};
let app,auth,db,storage,currentUser=null,currentProfile=null;

// Photo upload needs Firebase Storage, which needs the school's project on the
// Blaze plan (Spark/free plan has no Storage bucket). Flip this to true once
// storage.rules has been published and the project is on Blaze — see the
// comment at the top of storage.rules for the two-step turn-on process.
const PHOTOS_ENABLED = false;
let schoolData={students:{},teachers:{},attendance:{},fees:[],expenses:[],settings:{}};
let _role='principal',_viewStudentId=null,_fpScanned=[],_attState={},_attClass='all',_stuClass='all',_tutorHistory=[];

// ══════════════════════════════════════════════════════════════════
// ROLES & PERMISSIONS — single source of truth (Phase 1 of build plan)
// Every screen/button should check can(role, module, action) instead of
// hardcoding role checks. Nav visibility is driven by the same map.
// ══════════════════════════════════════════════════════════════════
const ALL_NAV_IDS=['dashboard','students','enrol','attendance','classes','subjects','results','timetable','teachers','staffmgmt','staffattendance','fees','expenses','reports','certificates','learn','billing'];

const DEPARTMENTS={
  'Mathematics':['Mathematics','Further Mathematics','Computer and ICT'],
  'Science':['Physics','Chemistry','Biology','Agricultural Science','PHE','Basic Science'],
  'Vocational':['Fine Art','Visual Art','Basic Technology','Technical Drawing','Home Economics','Food and Nutrition','Music'],
  'Humanities':['English Language','Yoruba','Hausa','Igbo','Literature','French'],
  'Arts and Social Sciences':['Geography','Economics','Accounting','Commerce','Civic','Government','Business Studies','CRK','IRK']
};

// module values: 'edit' (can enter/change data), 'view' (read-only), absent = no access
const PERMISSIONS={
  principal:{nav:ALL_NAV_IDS,attendance:'view',scores:'view',finance:'view',medical:'view',staffAttendance:'view'},
  'vp-academics':{nav:['dashboard','students','enrol','classes','subjects','results','timetable','learn'],results:'view',curriculum:'edit'},
  'vp-admin':{nav:['dashboard','staffattendance','reports','learn'],staffAttendance:'view',medical:'view'},
  secretary:{nav:['dashboard','staffattendance'],staffAttendance:'edit'},
  bursar:{nav:['dashboard','fees','expenses','reports'],finance:'edit'},
  'exam-board':{nav:['dashboard','results','timetable','learn'],cbt:'edit',examSchedule:'edit'},
  // 'timetable' added for HOD (per the explicit "Principal + VP Academics +
  // HOD can edit" decision — see canEditTimetable() in timetable.js) — HOD
  // previously had no timetable nav access at all.
  hod:{nav:['dashboard','subjects','results','timetable','learn'],lessonNotes:'view',medical:'view'},
  // 'timetable' added (view-only — canEditTimetable() in timetable.js
  // excludes these three roles) for year-tutor/teacher/subject-teacher below
  // too: the timetable builder is only useful if the people it's FOR —
  // class and subject teachers — can actually see their own schedule, which
  // none of these three roles could do before (the nav item simply wasn't
  // in their list, even though the placeholder screen existed).
  'year-tutor':{nav:['dashboard','students','enrol','attendance','results','timetable','learn'],attendance:'view',medical:'view'},
  teacher:{nav:['dashboard','students','enrol','attendance','classes','results','timetable','learn'],attendance:'edit',medical:'view'}, // Class Teacher
  // A plain Subject Teacher does NOT mark attendance — that's the Class
  // Teacher's job (attendance:'view' here, not 'edit'; a staff member who is
  // BOTH Subject Teacher and Class Teacher still gets edit access via their
  // 'teacher' role, since can()/getAllowedNavIds() union across every role
  // held). 'students' nav gives them read-only access to every student's
  // profile school-wide (medical:'view', not scoped to their own class) so
  // they can check medical notes for any student — canEditStudentInfo() in
  // students.js still excludes 'subject-teacher', so Edit/Transfer/Remove
  // stay hidden. scores:'edit' is further restricted PER SUBJECT to only
  // what's in their `subjects` list — see canEditSubjectScores() in results.js.
  'subject-teacher':{nav:['dashboard','students','attendance','results','timetable','learn'],attendance:'view',scores:'edit',medical:'view'},
  admin:{nav:['dashboard','learn']}, // legacy "Admin Staff" fallback
  lga:{nav:['dashboard','reports','learn']},
  state:{nav:['dashboard','reports','learn']}
};

const ROLE_LABELS={principal:'Principal',teacher:'Class Teacher','subject-teacher':'Subject Teacher',bursar:'Bursar',admin:'Admin Staff','vp-academics':'VP (Academics)','vp-admin':'VP (Administration)',secretary:'Secretary','exam-board':'Exam Board',hod:'HOD','year-tutor':'Year Tutor',lga:'LGA Officer',state:'State Commissioner'};
function joinRoleLabels(roles){
  return (roles||[]).map(r=>ROLE_LABELS[r]||r).join(' + ');
}

// A staff member can hold MULTIPLE roles at once (e.g. Subject Teacher + Class
// Teacher + HOD — see teachers.js buildRolesArray()). can()/applyRoleNav() both
// accept either a single role string (legacy call sites, and Principal/LGA/
// State which are always single-role) or an array of roles, and union
// permissions/nav across every role held.
function can(roleOrRoles,module,action){
  const roles=Array.isArray(roleOrRoles)?roleOrRoles:[roleOrRoles];
  return roles.some(role=>{
    const p=PERMISSIONS[role];
    if(!p)return false;
    const level=p[module];
    if(action==='view')return level==='view'||level==='edit';
    if(action==='edit')return level==='edit';
    return false;
  });
}

// Shows/hides sidebar items based on role(s). Unmapped roles fall back to
// full nav (safety net for principal/legacy accounts), never to nothing.
// Also hides section headers (Overview/Students/Academics/...) when every
// item under them is hidden, so restricted roles don't see empty labels
// with nothing underneath (e.g. Admin Staff seeing a bare "Finance" header).
function getAllowedNavIds(roleOrRoles){
  const roles=Array.isArray(roleOrRoles)?roleOrRoles:[roleOrRoles];
  const allowed=new Set();
  let anyMapped=false;
  roles.forEach(role=>{
    const nav=PERMISSIONS[role]?.nav;
    if(nav){anyMapped=true;nav.forEach(id=>allowed.add(id));}
  });
  if(!anyMapped)ALL_NAV_IDS.forEach(id=>allowed.add(id));
  return allowed;
}
function applyRoleNav(roleOrRoles){
  const allowed=getAllowedNavIds(roleOrRoles);
  ALL_NAV_IDS.forEach(id=>{
    const el=document.getElementById('snav-'+id);
    if(el)el.style.display=allowed.has(id)?'':'none';
  });
  const nav=document.querySelector('.sidebar-nav');
  if(!nav)return;
  let currentSection=null,sectionHasVisibleItem=false;
  Array.from(nav.children).forEach(child=>{
    if(child.classList.contains('nav-section')){
      if(currentSection)currentSection.style.display=sectionHasVisibleItem?'':'none';
      currentSection=child;sectionHasVisibleItem=false;
    } else if(child.classList.contains('sidebar-item')){
      if(child.style.display!=='none')sectionHasVisibleItem=true;
    }
  });
  if(currentSection)currentSection.style.display=sectionHasVisibleItem?'':'none';
}

// Department field shows whenever the HOD checkbox is ticked — HOD is now a
// teaching-role checkbox (can combine with Class Teacher etc), not a single
// mutually-exclusive role, see the Create/Change-role modals in index.html
// and buildRolesArray()/validateTeachingRoles() in teachers.js.
function toggleDeptField(prefix){
  prefix = prefix || 'cs';
  const hod=document.getElementById(prefix+'-role-hod')?.checked;
  const f=document.getElementById(prefix+'-dept-field');
  if(f)f.style.display=hod?'':'none';
}

// Year Tutor and HOD are mutually exclusive; Year Tutor requires Class
// Teacher. These three handlers keep the three teaching-role checkboxes
// self-consistent as the Principal ticks/unticks them.
function onClassTeacherCheck(prefix){
  const ct=document.getElementById(prefix+'-role-teacher');
  const yt=document.getElementById(prefix+'-role-yeartutor');
  if(ct && !ct.checked && yt) yt.checked=false; // Year Tutor needs Class Teacher
  toggleDeptField(prefix);
}
function onYearTutorCheck(prefix){
  const yt=document.getElementById(prefix+'-role-yeartutor');
  const hod=document.getElementById(prefix+'-role-hod');
  const ct=document.getElementById(prefix+'-role-teacher');
  if(yt && yt.checked){
    if(hod) hod.checked=false; // can't be both Year Tutor and HOD
    if(ct) ct.checked=true; // Year Tutor is always also a Class Teacher
  }
  toggleDeptField(prefix);
}
function onHodCheck(prefix){
  const hod=document.getElementById(prefix+'-role-hod');
  const yt=document.getElementById(prefix+'-role-yeartutor');
  if(hod && hod.checked && yt) yt.checked=false; // can't be both HOD and Year Tutor
  toggleDeptField(prefix);
}

// Builds the `roles` array for a staff account from the Create/Change-role
// modal's fields — a management role (optional, single-select) plus any
// combination of teaching-role checkboxes. Every teaching staff member is
// automatically 'subject-teacher', matching "all teaching staff are subject
// teachers" — including a management role holder (e.g. VP) who is ALSO
// given a teaching role.
function buildRolesArray(prefix){
  const mgmt=document.getElementById(prefix+'-mgmt-role')?.value||'';
  const classTeacher=!!document.getElementById(prefix+'-role-teacher')?.checked;
  const yearTutor=!!document.getElementById(prefix+'-role-yeartutor')?.checked;
  const hod=!!document.getElementById(prefix+'-role-hod')?.checked;
  const roles=[];
  if(mgmt)roles.push(mgmt);
  const isTeachingStaff=!mgmt||classTeacher||yearTutor||hod;
  if(isTeachingStaff){
    roles.push('subject-teacher');
    if(classTeacher)roles.push('teacher');
    if(yearTutor)roles.push('year-tutor');
    if(hod)roles.push('hod');
  }
  return roles;
}

// Returns an error message string if the current teaching-role checkbox
// state is invalid, or null if it's fine. (The checkboxes already prevent
// most invalid states live via onClassTeacherCheck/onYearTutorCheck/
// onHodCheck, but this is checked again at save time as a safety net.)
function validateTeachingRoles(prefix){
  const classTeacher=!!document.getElementById(prefix+'-role-teacher')?.checked;
  const yearTutor=!!document.getElementById(prefix+'-role-yeartutor')?.checked;
  const hod=!!document.getElementById(prefix+'-role-hod')?.checked;
  if(yearTutor&&hod)return 'A staff member cannot be both Year Tutor and HOD.';
  if(yearTutor&&!classTeacher)return 'Year Tutor must also be a Class Teacher — check that box too.';
  return null;
}
