// CLASSES
// ══ CLASS ARMS DATA ══
// schoolData.classArms = { 'JSS 1': ['JSS 1A','JSS 1B'], 'Primary 1': ['Primary 1A'], ... }
// Stored in Firestore: schools/{sid}/classArms/{level} → { arms: [...] }
let _expandedLevels = new Set();
let _activeTerm = safeStorage.getItem('st_active_term') || 'first';
let _activeSession = safeStorage.getItem('st_active_session') || '2025/2026';

function setActiveTerm(term) {
  _activeTerm = term;
  safeStorage.setItem('st_active_term', term);
  const sel = document.getElementById('active-term-select');
  if(sel) sel.value = term;
}

function getClassArms(level) {
  return (schoolData.classArms || {})[level] || [];
}

function getStudentsInArm(arm) {
  // Excludes graduated/transferred/withdrawn students (see isActiveStudent in
  // students.js) so class rosters, attendance and results entry only ever show
  // currently-enrolled students, without deleting their historical records.
  return Object.entries(schoolData.students)
    .map(([id,s]) => ({id,...s}))
    .filter(s => s.class === arm && isActiveStudent(s));
}

function getStudentsInLevel(level) {
  return Object.entries(schoolData.students)
    .map(([id,s]) => ({id,...s}))
    .filter(s => {
      const arms = getClassArms(level);
      return s.class === level || arms.includes(s.class);
    });
}

// A Class/Subject Teacher is assigned to exactly one class (classAssigned,
// set when their staff login is created/changed — see teachers.js). They
// should only ever see and open that one class here, not browse the whole
// school. Every other role (Principal, VPs, HOD, Year Tutor, etc.) still
// sees the full class list.
function isClassScopedRole(){
  // A staff member can now hold multiple roles at once (Subject Teacher +
  // Class Teacher + HOD, etc — see teachers.js buildRolesArray()). Someone
  // is scoped to just their own class when they have a classAssigned AND
  // don't also hold a role that legitimately needs to see across classes
  // (HOD reviewing their whole department, VP/Exam Board overseeing the
  // school). Plain Subject Teacher, Class Teacher, and Class Teacher+Year
  // Tutor all stay scoped to their one class.
  const roles=currentProfile?.roles||[currentProfile?.role];
  const crossClassRoles=['hod','vp-academics','vp-admin','exam-board'];
  return !!currentProfile?.classAssigned && !roles.some(r=>crossClassRoles.includes(r));
}
// The 12 class levels, shared by anything that needs to tell a bare LEVEL
// string ("JSS 2") apart from a specific ARM string ("JSS 2A") — used for
// homeroom scoping (myAssignedLevel) and for the multi-class Subject Teacher
// assignment model (see resolveLevelForClassString/expandClassToArms below,
// and js/teachers.js's subject-assignment builder / js/results.js's
// myResultsClasses()).
const ALL_CLASS_LEVELS=['Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6','JSS 1','JSS 2','JSS 3','SSS 1','SSS 2','SSS 3'];

// Given either a bare level ("JSS 2") or a specific arm ("JSS 2A"), resolves
// back to the level it belongs to. Used wherever something is stored as
// "maybe a level, maybe an arm" and needs to be grouped/compared by level.
function resolveLevelForClassString(c){
  if(!c)return c;
  if(ALL_CLASS_LEVELS.includes(c))return c;
  for(const lvl of ALL_CLASS_LEVELS){ if(getClassArms(lvl).includes(c))return lvl; }
  return c;
}

// Given either a bare level or a specific arm, returns the concrete list of
// arm strings it covers — a bare level expands to every arm currently
// defined for it (or just itself, if that level has no arms configured yet,
// matching the "no arms = the level IS the class" convention used
// throughout this file). A specific arm expands to just itself.
function expandClassToArms(c){
  if(ALL_CLASS_LEVELS.includes(c)){
    const arms=getClassArms(c);
    return arms.length?arms:[c];
  }
  return [c];
}

function myAssignedLevel(){
  // classAssigned may be a bare level ("JSS 2") or a specific arm ("JSS 2A").
  // Resolve back to the level so the class list still groups correctly.
  const ca=currentProfile?.classAssigned;
  if(!ca)return null;
  return resolveLevelForClassString(ca);
}

// Renders a checkbox grid of every class level/arm in the school, grouped by
// level, for picking which classes a staff member teaches a given subject in
// (see js/teachers.js's subject-assignment builder in the Create/Change Staff
// modals). Returns an HTML string rather than writing to the DOM directly, so
// callers can embed it inside a larger per-subject row.
function renderClassPickerOptions(selectedClasses){
  const sel=new Set(selectedClasses||[]);
  return ALL_CLASS_LEVELS.map(level=>{
    const arms=getClassArms(level);
    const options=arms.length?arms:[level];
    return `<div style="margin-bottom:4px;">
      <div style="font-size:11px;font-weight:700;color:var(--tx3);margin-top:6px;">${level}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px 14px;">
        ${options.map(o=>`<label style="display:flex;align-items:center;gap:4px;font-size:12px;font-weight:400;color:var(--tx2);"><input type="checkbox" value="${o}" ${sel.has(o)?'checked':''} style="width:auto;"> ${o}</label>`).join('')}
      </div>
    </div>`;
  }).join('');
}

function renderClasses() {
  const el = document.getElementById('classes-list');
  if(!el) return;

  // Sync active term selector
  const sel = document.getElementById('active-term-select');
  if(sel) sel.value = _activeTerm;
  const badge = document.getElementById('current-session-badge');
  if(badge) badge.textContent = _activeSession + ' Session';

  if(isClassScopedRole()){
    const level=myAssignedLevel();
    const arms=getClassArms(level);
    const students=getStudentsInLevel(level);
    _expandedLevels.add(level);
    el.innerHTML=`<div style="margin-bottom:8px;font-size:11px;font-weight:700;color:var(--tx3);text-transform:uppercase;letter-spacing:.07em;">My Class</div>
      <div class="class-level-card">
        <div class="class-level-header" style="background:#185FA5;">
          <div>
            <div class="class-level-name">${level}</div>
            <div class="class-level-meta">${students.length} student${students.length!==1?'s':''} · You are assigned to this class</div>
          </div>
        </div>
        <div class="class-arms-grid">
          ${(arms.length?arms:[level]).map(arm=>{
            const armStudents=getStudentsInArm(arm===level?level:arm);
            return `<div class="class-arm-card" onclick="openClassDetail('${level}','${arm}')">
              <div><div class="class-arm-name">${arm}</div><div class="class-arm-count">${armStudents.length} students</div></div>
              <span class="arm-badge">Open →</span>
            </div>`;
          }).join('')}
        </div>
      </div>`;
    return;
  }

  const LEVELS = [
    { group: 'Primary School', levels: ['Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6'] },
    { group: 'Junior Secondary School', levels: ['JSS 1','JSS 2','JSS 3'] },
    { group: 'Senior Secondary School', levels: ['SSS 1','SSS 2','SSS 3'] }
  ];

  const LEVEL_COLOURS = {
    'Primary School': '#0F6E56',
    'Junior Secondary School': '#185FA5',
    'Senior Secondary School': '#712B13'
  };

  let html = '';
  LEVELS.forEach(({group, levels}) => {
    const colour = LEVEL_COLOURS[group];
    html += `<div style="margin-bottom:8px;font-size:11px;font-weight:700;color:var(--tx3);text-transform:uppercase;letter-spacing:.07em;">${group}</div>`;
    levels.forEach(level => {
      const arms = getClassArms(level);
      const students = getStudentsInLevel(level);
      const teacher = Object.values(schoolData.teachers||{}).find(t=>t.classAssigned===level || arms.includes(t.classAssigned));
      const expanded = _expandedLevels.has(level);
      const totalStudents = students.length;

      html += `<div class="class-level-card">
        <div class="class-level-header" onclick="toggleLevel('${level}')" style="background:${colour};">
          <div>
            <div class="class-level-name">${level}</div>
            <div class="class-level-meta">${totalStudents} student${totalStudents!==1?'s':''} · ${arms.length ? arms.length+' arm'+(arms.length!==1?'s':'') : 'No arms yet'} · Teacher: ${teacher?.name||'Not assigned'}</div>
          </div>
          <div style="display:flex;align-items:center;gap:12px;">
            <div style="text-align:center;">
              <div style="font-size:22px;font-weight:800;color:#fff;">${totalStudents}</div>
              <div style="font-size:10px;color:rgba(255,255,255,.6);">students</div>
            </div>
            <div class="class-level-toggle ${expanded?'open':''}">›</div>
          </div>
        </div>`;

      if(expanded) {
        html += `<div class="class-arms-grid">`;
        // Add arm cards
        arms.forEach(arm => {
          const armStudents = getStudentsInArm(arm);
          html += `<div class="class-arm-card" onclick="openClassDetail('${level}','${arm}')">
            <div>
              <div class="class-arm-name">${arm}</div>
              <div class="class-arm-count">${armStudents.length} students</div>
            </div>
            <span class="arm-badge">Open →</span>
          </div>`;
        });
        // If no arms, show "open whole class" option
        if(!arms.length) {
          html += `<div class="class-arm-card" onclick="openClassDetail('${level}','${level}')">
            <div>
              <div class="class-arm-name">${level} (all students)</div>
              <div class="class-arm-count">${totalStudents} students</div>
            </div>
            <span class="arm-badge">Open →</span>
          </div>`;
        }
        // Add arm button
        html += `<button class="add-arm-btn" onclick="promptAddArm('${level}',event)">
          <span style="font-size:18px;">+</span> Add arm (${level}A, ${level}B...)
        </button>`;
        html += `</div>`;
      }
      html += `</div>`;
    });
  });

  el.innerHTML = html;
}

function toggleLevel(level) {
  if(_expandedLevels.has(level)) _expandedLevels.delete(level);
  else _expandedLevels.add(level);
  renderClasses();
}

async function promptAddArm(level, event) {
  event.stopPropagation();
  const existing = getClassArms(level);
  const letters = ['A','B','C','D','E','F'];
  const nextLetter = letters[existing.length] || String.fromCharCode(65+existing.length);
  const suggested = level + nextLetter;
  const name = prompt(`New arm name for ${level}:`, suggested);
  if(!name || !name.trim()) return;
  const armName = name.trim();
  if(existing.includes(armName)) { showToast('Arm already exists'); return; }
  const newArms = [...existing, armName];
  if(!schoolData.classArms) schoolData.classArms = {};
  schoolData.classArms[level] = newArms;
  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('classArms').doc(level.replace(/ /g,'_')).set({ arms: newArms, updatedAt: new Date().toISOString() });
    showToast(`${armName} added ✓`);
  } catch(e) { showToast('Error: '+e.message); }
  renderClasses();
}

// ══ CLASS DETAIL ══
let _currentClassLevel = null;
let _currentClassArm = null;
let _currentClassTab = 'students';

function openClassDetail(level, arm) {
  if(isClassScopedRole()){
    const myLevel=myAssignedLevel();
    const myArms=getClassArms(myLevel);
    const arms=myArms.length?myArms:[myLevel];
    if(level!==myLevel || !arms.includes(arm)){
      showToast("You can only open your assigned class");
      return;
    }
  }
  _currentClassLevel = level;
  _currentClassArm = arm;
  _currentClassTab = 'students';
  switchScreen('class-detail', null);
  renderClassDetail();
}

function renderClassDetail() {
  const level = _currentClassLevel;
  const arm = _currentClassArm;
  const students = getStudentsInArm(arm === level ? level : arm);
  const teacher = Object.values(schoolData.teachers||{}).find(t=>t.classAssigned===arm||t.classAssigned===level);
  const termLabel = {first:'First Term', second:'Second Term', third:'Third Term'}[_activeTerm];
  const el = document.getElementById('class-detail-content');

  el.innerHTML = `
    <div class="class-detail-header">
      <div class="class-detail-back" onclick="switchScreen('classes',document.getElementById('snav-classes'));renderClasses();">
        ← Back to all classes
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <div>
          <div class="class-detail-title">${arm}</div>
          <div class="class-detail-meta">${students.length} students · Teacher: ${teacher?.name||'Not assigned'} · ${_activeSession} · ${termLabel}</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <span style="background:rgba(255,255,255,.15);color:#fff;font-size:11px;font-weight:700;padding:4px 12px;border-radius:20px;">${level}</span>
        </div>
      </div>
    </div>

    <div class="class-tabs">
      <div class="class-tab ${_currentClassTab==='students'?'active':''}" onclick="setClassTab('students')">👥 Students (${students.length})</div>
      <div class="class-tab ${_currentClassTab==='attendance'?'active':''}" onclick="setClassTab('attendance')">📋 Attendance</div>
      <div class="class-tab ${_currentClassTab==='curriculum'?'active':''}" onclick="setClassTab('curriculum')">📚 Curriculum</div>
      <div class="class-tab ${_currentClassTab==='fees'?'active':''}" onclick="setClassTab('fees')">💰 Fees</div>
      <div class="class-tab ${_currentClassTab==='results'?'active':''}" onclick="setClassTab('results')">📝 Results</div>
    </div>

    <div id="class-tab-students" class="class-tab-content ${_currentClassTab==='students'?'active':''}">
      ${renderClassStudentsTab(students)}
    </div>
    <div id="class-tab-attendance" class="class-tab-content ${_currentClassTab==='attendance'?'active':''}">
      ${renderClassAttendanceTab(students)}
    </div>
    <div id="class-tab-curriculum" class="class-tab-content ${_currentClassTab==='curriculum'?'active':''}">
      ${renderCurriculumTab(level)}
    </div>
    <div id="class-tab-fees" class="class-tab-content ${_currentClassTab==='fees'?'active':''}">
      ${renderClassFeesTab(students)}
    </div>
    <div id="class-tab-results" class="class-tab-content ${_currentClassTab==='results'?'active':''}">
      ${renderClassResultsTab(students, level)}
    </div>`;

  // Load per-class attendance for today, then refresh attendance tab if currently visible
  loadClassAttendanceToday(arm).then(() => {
    if (_currentClassTab === 'attendance') {
      const tab = document.getElementById('class-tab-attendance');
      if (tab) tab.innerHTML = renderClassAttendanceTab(students);
    }
  });
}

function setClassTab(tab) {
  _currentClassTab = tab;
  document.querySelectorAll('.class-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.class-tab-content').forEach(t => t.classList.remove('active'));
  event.target.classList.add('active');
  const content = document.getElementById('class-tab-' + tab);
  if(content) content.classList.add('active');
}
