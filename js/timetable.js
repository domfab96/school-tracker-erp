// ══════════════════════════════════════════════════════════════════
// TIMETABLE — built entirely in-app (no file upload), per the explicit
// request. Three SEPARATE weekly grids/period structures — Primary,
// JSS, SSS — since these sections run different subjects AND typically
// different bell schedules (Primary often has shorter periods / earlier
// close than the secondary sections). Each individual class/arm then
// gets its own subject+teacher grid, built against its section's shared
// period structure.
//
// Data model (see firestore.rules):
//   schools/{schoolId}/settings/timetableConfig_primary|_jss|_sss
//     { days:['Mon',...,'Fri'], periods:[{id,label,start,end,type}], updatedAt }
//     type is 'period' (editable per class), 'break', or 'lunch' (shown as a
//     shaded label row across every class's grid, never editable).
//   schools/{schoolId}/timetables/{classKey}   (classKey = class/arm, spaces->_)
//     { class, section, slots:{ 'Mon_p1':[{subject,teacherId,teacherName}], ... }, updatedAt, updatedBy }
//     slots is an ARRAY per cell (not a single entry) so an SSS period that
//     splits into parallel elective groups can hold more than one
//     subject+teacher at once; Primary/JSS cells normally hold just one.
//
// Editing (Firestore-rule-enforced, not just client-side): Principal, VP
// Academics, HOD. Viewing: anyone with 'timetable' nav access — which now
// also includes Class/Subject/Year Tutor roles, view-only, so the people
// the timetable is actually FOR can see it (see permissions.js).
// ══════════════════════════════════════════════════════════════════

const TIMETABLE_SECTIONS = {
  primary: { key: 'primary', label: 'Primary School', levels: ['Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6'] },
  jss:     { key: 'jss',     label: 'Junior Secondary (JSS)', levels: ['JSS 1','JSS 2','JSS 3'] },
  sss:     { key: 'sss',     label: 'Senior Secondary (SSS)', levels: ['SSS 1','SSS 2','SSS 3'] }
};
const TIMETABLE_DAYS = ['Mon','Tue','Wed','Thu','Fri'];
const TIMETABLE_DAY_LABELS = { Mon:'Monday', Tue:'Tuesday', Wed:'Wednesday', Thu:'Thursday', Fri:'Friday' };

function sectionForLevel(level) {
  const resolved = (typeof resolveLevelForClassString === 'function') ? resolveLevelForClassString(level) : level;
  for (const key of Object.keys(TIMETABLE_SECTIONS)) {
    if (TIMETABLE_SECTIONS[key].levels.includes(resolved)) return key;
  }
  return null;
}
function timetableClassKey(cls) { return (cls || '').replace(/ /g, '_'); }

// Mirrors the firestore.rules exception on /settings/{timetableConfig_*} and
// /timetables/{classKey} — Principal, VP Academics, HOD. Everyone else who
// can reach this screen (Class/Subject/Year Tutor, Exam Board) is view-only.
function canEditTimetable() {
  const roles = currentProfile?.roles || [currentProfile?.role];
  return roles.some(r => ['principal','vp-academics','hod'].includes(r));
}

// ── STATE & LOADING ──
let _ttState = {
  loaded: false,
  configs: { primary: null, jss: null, sss: null },   // section -> {days,periods,updatedAt} | null if not set up
  classes: {},                                          // classKey -> {class,section,slots,...}
  sssSubjects: [],                                      // flat pool, fetched once (see subjects.js getAllSubjectNamesFlat)
  view: 'class',                                        // 'class' | 'myschedule'
  selectedClass: null,
  editingSlot: null                                     // {day,periodId} while the inline editor is open
};

async function loadTimetableData(force) {
  if (_ttState.loaded && !force) return;
  const schoolId = currentProfile?.schoolId;
  if (!schoolId) return;

  const [primarySnap, jssSnap, sssSnap, timetablesSnap, sssSubjects] = await Promise.all([
    db.collection('schools').doc(schoolId).collection('settings').doc('timetableConfig_primary').get(),
    db.collection('schools').doc(schoolId).collection('settings').doc('timetableConfig_jss').get(),
    db.collection('schools').doc(schoolId).collection('settings').doc('timetableConfig_sss').get(),
    db.collection('schools').doc(schoolId).collection('timetables').get(),
    (typeof getAllSubjectNamesFlat === 'function') ? getAllSubjectNamesFlat() : Promise.resolve([])
  ]);

  _ttState.configs.primary = primarySnap.exists ? primarySnap.data() : null;
  _ttState.configs.jss = jssSnap.exists ? jssSnap.data() : null;
  _ttState.configs.sss = sssSnap.exists ? sssSnap.data() : null;

  _ttState.classes = {};
  timetablesSnap.forEach(d => { _ttState.classes[d.id] = d.data(); });

  _ttState.sssSubjects = sssSubjects || [];

  // Staff list is needed for the teacher picker but isn't part of
  // loadSchoolData()'s always-on sync (see teachers.js loadAndRenderStaffAccounts)
  // — only fetch it if nothing's already cached from a Staff Logins visit.
  if (!Array.isArray(schoolData.staffAccounts)) {
    try {
      const staffSnap = await db.collection('schools').doc(schoolId).collection('staffAccounts').get();
      schoolData.staffAccounts = [];
      staffSnap.forEach(d => schoolData.staffAccounts.push({ id: d.id, ...d.data() }));
    } catch (e) { schoolData.staffAccounts = schoolData.staffAccounts || []; }
  }

  _ttState.loaded = true;
}

// Every class/arm level offers — for Primary/JSS this is the shared
// level-wide curriculum (same convention used across the app: no arms
// configured yet = the level IS the class); for SSS it's the full
// school-wide subject pool, since one arm's students can be split across
// several departments/electives (see subjects.js) and a class-level
// timetable slot needs to offer all of them, not just one student's list.
function timetableSubjectsForClass(cls) {
  const level = (typeof resolveLevelForClassString === 'function') ? resolveLevelForClassString(cls) : cls;
  const section = sectionForLevel(level);
  if (section === 'sss') return _ttState.sssSubjects;
  return Object.keys(getCurriculumForLevel(level) || {});
}

// ── SCREEN ENTRY ──
async function renderTimetableScreen() {
  const el = document.getElementById('timetable-content');
  if (!el) return;
  el.innerHTML = '<div class="empty-state"><div class="empty-icon">🗓️</div><div class="empty-title">Loading timetable...</div></div>';
  await loadTimetableData();

  // A Class/Subject/Year Tutor scoped to one class defaults straight to it
  // (same "own class first" convention as Attendance/Results); everyone
  // else (Principal/VP/HOD/Exam Board) starts on the class picker.
  if (!_ttState.selectedClass) {
    const roles = currentProfile?.roles || [currentProfile?.role];
    const isScoped = currentProfile?.classAssigned && roles.some(r => ['teacher','year-tutor','subject-teacher'].includes(r)) && !roles.some(r => ['hod','vp-academics','vp-admin','exam-board','principal'].includes(r));
    if (isScoped) _ttState.selectedClass = currentProfile.classAssigned;
  }

  renderTimetableTabs();
}

function renderTimetableTabs() {
  const el = document.getElementById('timetable-content');
  if (!el) return;
  const hasStaffId = !!currentProfile?.staffId;
  el.innerHTML = `
    <div class="class-tabs" style="margin-bottom:16px;">
      <div class="class-tab ${_ttState.view==='class'?'active':''}" onclick="setTimetableView('class')">🏫 By Class</div>
      ${hasStaffId ? `<div class="class-tab ${_ttState.view==='myschedule'?'active':''}" onclick="setTimetableView('myschedule')">🧑‍🏫 My Schedule</div>` : ''}
    </div>
    <div id="timetable-view-body"></div>`;
  renderTimetableViewBody();
}
function setTimetableView(view) {
  _ttState.view = view;
  renderTimetableTabs();
}

function renderTimetableViewBody() {
  const body = document.getElementById('timetable-view-body');
  if (!body) return;
  if (_ttState.view === 'myschedule') { renderMySchedule(body); return; }

  body.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-body">
        <div class="field" style="max-width:340px;">
          <label>Class</label>
          <select id="tt-class-select" onchange="onTimetableClassChange(this.value)">
            <option value="">Select a class...</option>
            ${Object.values(TIMETABLE_SECTIONS).map(sec => `
              <optgroup label="${sec.label}">
                ${sec.levels.flatMap(level => {
                  const arms = (typeof getClassArms === 'function') ? getClassArms(level) : [];
                  const options = arms.length ? arms : [level];
                  return options.map(o => `<option value="${o}" ${_ttState.selectedClass===o?'selected':''}>${o}</option>`);
                }).join('')}
              </optgroup>`).join('')}
          </select>
        </div>
      </div>
    </div>
    <div id="timetable-grid-wrap"></div>`;
  document.getElementById('tt-class-select').value = _ttState.selectedClass || '';
  renderTimetableGridWrap();
}

function onTimetableClassChange(cls) {
  _ttState.selectedClass = cls || null;
  _ttState.editingSlot = null;
  renderTimetableGridWrap();
}

function renderTimetableGridWrap() {
  const wrap = document.getElementById('timetable-grid-wrap');
  if (!wrap) return;
  if (!_ttState.selectedClass) { wrap.innerHTML = '<div class="empty-state"><div class="empty-icon">🗓️</div><div class="empty-title">Select a class to view its timetable</div></div>'; return; }

  const section = sectionForLevel(_ttState.selectedClass);
  const config = section ? _ttState.configs[section] : null;

  if (!config) {
    if (canEditTimetable()) { renderPeriodSetup(wrap, section); return; }
    wrap.innerHTML = `<div class="empty-state"><div class="empty-icon">🗓️</div><div class="empty-title">Timetable not set up yet</div><div class="empty-sub">Ask your Principal, VP Academics, or HOD to set up the ${TIMETABLE_SECTIONS[section]?.label || 'school'} period structure.</div></div>`;
    return;
  }

  renderClassGrid(wrap, _ttState.selectedClass, section, config);
}

// ── PERIOD SETUP (per section) ──
function defaultPeriodTemplate() {
  // A common Nigerian secondary-school bell schedule — 8 teaching periods
  // plus a short break and lunch. Just a starting point; every field is
  // editable/removable/addable before saving.
  return [
    { id:'p1', label:'Period 1', start:'08:00', end:'08:40', type:'period' },
    { id:'p2', label:'Period 2', start:'08:40', end:'09:20', type:'period' },
    { id:'p3', label:'Period 3', start:'09:20', end:'10:00', type:'period' },
    { id:'break', label:'Short Break', start:'10:00', end:'10:20', type:'break' },
    { id:'p4', label:'Period 4', start:'10:20', end:'11:00', type:'period' },
    { id:'p5', label:'Period 5', start:'11:00', end:'11:40', type:'period' },
    { id:'p6', label:'Period 6', start:'11:40', end:'12:20', type:'period' },
    { id:'lunch', label:'Lunch', start:'12:20', end:'13:00', type:'lunch' },
    { id:'p7', label:'Period 7', start:'13:00', end:'13:40', type:'period' },
    { id:'p8', label:'Period 8', start:'13:40', end:'14:20', type:'period' }
  ];
}
let _ttDraftPeriods = null;
function renderPeriodSetup(wrap, section) {
  if (!_ttDraftPeriods || _ttDraftPeriods._section !== section) {
    _ttDraftPeriods = (_ttState.configs[section]?.periods || []).map(p => ({...p}));
    _ttDraftPeriods._section = section;
  }
  const label = TIMETABLE_SECTIONS[section]?.label || section;
  wrap.innerHTML = `
    <div class="card">
      <div class="card-header"><span class="card-title">🗓️ Set up ${label} periods</span></div>
      <div class="card-body">
        <div style="font-size:12px;color:var(--tx3);margin-bottom:14px;">This period structure is shared by every ${label} class/arm — Mon–Fri. Set it up once; each class then fills in its own subjects.</div>
        ${!_ttDraftPeriods.length ? `<button class="btn-sm btn-outline" style="margin-bottom:14px;" onclick="useDefaultPeriodTemplate('${section}')">Use a typical school-day template</button>` : ''}
        <div id="tt-period-rows">${renderPeriodRows()}</div>
        <button class="btn-sm btn-outline" style="margin-top:10px;" onclick="addPeriodRow('${section}')">+ Add row</button>
        <div style="margin-top:16px;display:flex;gap:8px;">
          <button class="btn-sm btn-navy" style="color:#fff;" onclick="saveTimetableConfig('${section}')">💾 Save period structure</button>
        </div>
      </div>
    </div>`;
}
function renderPeriodRows() {
  if (!_ttDraftPeriods.length) return '<div style="font-size:12px;color:var(--tx3);">No periods yet — add a row or use the template above.</div>';
  return _ttDraftPeriods.map((p, i) => `
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap;">
      <select onchange="updatePeriodField(${i},'type',this.value)" style="width:100px;">
        <option value="period" ${p.type==='period'?'selected':''}>Period</option>
        <option value="break" ${p.type==='break'?'selected':''}>Break</option>
        <option value="lunch" ${p.type==='lunch'?'selected':''}>Lunch</option>
      </select>
      <input type="text" value="${p.label||''}" placeholder="Label" oninput="updatePeriodField(${i},'label',this.value)" style="width:140px;">
      <input type="time" value="${p.start||''}" oninput="updatePeriodField(${i},'start',this.value)" style="width:110px;">
      <span style="color:var(--tx3);">to</span>
      <input type="time" value="${p.end||''}" oninput="updatePeriodField(${i},'end',this.value)" style="width:110px;">
      <button class="btn-sm btn-danger" onclick="removePeriodRow(${i})">✕</button>
    </div>`).join('');
}
function useDefaultPeriodTemplate(section) {
  _ttDraftPeriods = defaultPeriodTemplate();
  _ttDraftPeriods._section = section;
  renderTimetableGridWrap();
}
function addPeriodRow(section) {
  const n = _ttDraftPeriods.filter(p=>p.type==='period').length + 1;
  _ttDraftPeriods.push({ id: 'p'+Date.now(), label: 'Period '+n, start:'', end:'', type:'period' });
  document.getElementById('tt-period-rows').innerHTML = renderPeriodRows();
}
function removePeriodRow(i) {
  _ttDraftPeriods.splice(i,1);
  document.getElementById('tt-period-rows').innerHTML = renderPeriodRows();
}
function updatePeriodField(i, field, value) {
  if (!_ttDraftPeriods[i]) return;
  _ttDraftPeriods[i][field] = value;
}
async function saveTimetableConfig(section) {
  if (!_ttDraftPeriods.length) { showToast('Add at least one period first'); return; }
  const incomplete = _ttDraftPeriods.find(p => !p.label);
  if (incomplete) { showToast('Every row needs a label'); return; }
  const periods = _ttDraftPeriods.map(({_section, ...p}) => p);
  const schoolId = currentProfile.schoolId;
  const docId = 'timetableConfig_' + section;
  const config = { days: TIMETABLE_DAYS, periods, updatedAt: new Date().toISOString(), updatedBy: currentProfile.name || 'Staff' };
  try {
    await db.collection('schools').doc(schoolId).collection('settings').doc(docId).set(config);
    _ttState.configs[section] = config;
    _ttDraftPeriods = null;
    showToast('Period structure saved ✓');
    renderTimetableGridWrap();
  } catch (e) { showToast('Error: ' + e.message); }
}

// ── CLASS GRID ──
function renderClassGrid(wrap, cls, section, config) {
  const classKey = timetableClassKey(cls);
  const doc = _ttState.classes[classKey] || { class: cls, section, slots: {} };
  const periodRows = config.periods || [];
  const canEdit = canEditTimetable();

  wrap.innerHTML = `
    <div class="card">
      <div class="card-header" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <span class="card-title">📅 ${cls} Timetable</span>
        ${canEdit ? `<button class="btn-sm btn-outline" onclick="_ttDraftPeriods=null;_ttState.configs['${section}']=null;renderTimetableGridWrap();">⚙️ Edit periods</button>` : ''}
      </div>
      <div class="card-body">
        <div style="overflow-x:auto;">
          <table class="data-table" style="min-width:720px;">
            <thead><tr>
              <th style="width:130px;">Period</th>
              ${TIMETABLE_DAYS.map(d=>`<th>${TIMETABLE_DAY_LABELS[d]}</th>`).join('')}
            </tr></thead>
            <tbody>
              ${periodRows.map(p => renderGridRow(p, doc, classKey, section, canEdit)).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;
}

function renderGridRow(period, doc, classKey, section, canEdit) {
  const timeLabel = (period.start && period.end) ? `${period.start}–${period.end}` : '';
  if (period.type !== 'period') {
    return `<tr style="background:var(--sur2);"><td style="font-weight:700;">${period.label}<div style="font-size:10px;color:var(--tx3);font-weight:400;">${timeLabel}</div></td><td colspan="${TIMETABLE_DAYS.length}" style="text-align:center;color:var(--tx3);font-size:12px;">${period.type==='lunch'?'🍽️':'☕'} ${period.label}</td></tr>`;
  }
  return `<tr>
    <td style="font-weight:700;">${period.label}<div style="font-size:10px;color:var(--tx3);font-weight:400;">${timeLabel}</div></td>
    ${TIMETABLE_DAYS.map(day => renderGridCell(day, period.id, doc, classKey, section, canEdit)).join('')}
  </tr>`;
}

function renderGridCell(day, periodId, doc, classKey, section, canEdit) {
  const slotKey = day + '_' + periodId;
  const entries = doc.slots?.[slotKey] || [];
  const isEditing = _ttState.editingSlot && _ttState.editingSlot.day === day && _ttState.editingSlot.periodId === periodId && _ttState.editingSlot.classKey === classKey;

  if (isEditing) return `<td style="min-width:200px;">${renderSlotEditor(day, periodId, classKey, section, entries)}</td>`;

  const content = entries.length
    ? entries.map(e => `<div style="font-size:12px;font-weight:600;color:var(--navy);">${e.subject}</div><div style="font-size:10px;color:var(--tx3);">${e.teacherName||'No teacher set'}</div>`).join('<div style="height:5px;"></div>')
    : `<span style="font-size:11px;color:var(--tx3);">${canEdit ? '+ Add' : '—'}</span>`;
  return `<td style="cursor:${canEdit?'pointer':'default'};min-width:130px;" ${canEdit?`onclick="openSlotEditor('${day}','${periodId}','${classKey}','${section}')"`:''}>${content}</td>`;
}

function openSlotEditor(day, periodId, classKey, section) {
  _ttState.editingSlot = { day, periodId, classKey, section };
  renderTimetableGridWrap();
}
function closeSlotEditor() {
  _ttState.editingSlot = null;
  renderTimetableGridWrap();
}

function renderSlotEditor(day, periodId, classKey, section, entries) {
  const cls = _ttState.selectedClass;
  const subjects = timetableSubjectsForClass(cls);
  const staff = (schoolData.staffAccounts || []).filter(s => s.active !== false);
  return `
    <div style="display:flex;flex-direction:column;gap:6px;padding:4px;">
      ${entries.map((e, i) => `
        <div style="display:flex;gap:4px;align-items:center;background:var(--sur2);padding:4px;border-radius:6px;">
          <span style="font-size:11px;flex:1;">${e.subject} — ${e.teacherName||'no teacher'}</span>
          <button class="btn-sm btn-danger" style="padding:2px 6px;" onclick="removeSlotEntry('${day}','${periodId}','${classKey}',${i})">✕</button>
        </div>`).join('')}
      <select id="tt-slot-subject" style="font-size:12px;">
        <option value="">Subject...</option>
        ${subjects.map(s=>`<option value="${s}">${s}</option>`).join('')}
      </select>
      <select id="tt-slot-teacher" style="font-size:12px;">
        <option value="">Teacher (optional)...</option>
        ${staff.map(s=>`<option value="${s.id}" data-name="${s.name}">${s.name} (${s.id})</option>`).join('')}
      </select>
      <div style="display:flex;gap:4px;">
        <button class="btn-sm btn-navy" style="color:#fff;flex:1;" onclick="saveSlotEntry('${day}','${periodId}','${classKey}','${section}')">Add</button>
        <button class="btn-sm btn-outline" onclick="closeSlotEditor()">Close</button>
      </div>
    </div>`;
}

async function saveSlotEntry(day, periodId, classKey, section) {
  const subject = document.getElementById('tt-slot-subject')?.value;
  const teacherSelect = document.getElementById('tt-slot-teacher');
  const teacherId = teacherSelect?.value || null;
  const teacherName = teacherId ? teacherSelect.options[teacherSelect.selectedIndex].dataset.name : null;
  if (!subject) { showToast('Select a subject'); return; }

  // Conflict check — same teacher, same day+period, a DIFFERENT class.
  // Warn but allow saving anyway, per the explicit "warn, don't block" decision.
  // Only ONE toast fires below (either this warning OR the plain "Saved ✓") —
  // calling showToast twice in a row would just have the second call
  // instantly overwrite the first, since the toast is a single shared element.
  let conflictMsg = null;
  if (teacherId) {
    const conflicts = findTeacherConflicts(day, periodId, teacherId, classKey);
    if (conflicts.length) conflictMsg = `⚠️ ${teacherName} is already teaching ${conflicts.join(', ')} at this same period — saved anyway.`;
  }

  const schoolId = currentProfile.schoolId;
  const doc = _ttState.classes[classKey] || { class: _ttState.selectedClass, section, slots: {} };
  const slotKey = day + '_' + periodId;
  const entries = doc.slots?.[slotKey] || [];
  entries.push({ subject, teacherId, teacherName });
  const slots = { ...(doc.slots||{}), [slotKey]: entries };
  const updated = { class: _ttState.selectedClass, section, slots, updatedAt: new Date().toISOString(), updatedBy: currentProfile.name || 'Staff' };
  try {
    await db.collection('schools').doc(schoolId).collection('timetables').doc(classKey).set(updated);
    _ttState.classes[classKey] = updated;
    _ttState.editingSlot = null;
    showToast(conflictMsg || 'Saved ✓');
    renderTimetableGridWrap();
  } catch (e) { showToast('Error: ' + e.message); }
}

async function removeSlotEntry(day, periodId, classKey, index) {
  const schoolId = currentProfile.schoolId;
  const doc = _ttState.classes[classKey];
  if (!doc) return;
  const slotKey = day + '_' + periodId;
  const entries = (doc.slots?.[slotKey] || []).filter((_, i) => i !== index);
  const slots = { ...(doc.slots||{}) };
  if (entries.length) slots[slotKey] = entries; else delete slots[slotKey];
  const updated = { ...doc, slots, updatedAt: new Date().toISOString(), updatedBy: currentProfile.name || 'Staff' };
  try {
    await db.collection('schools').doc(schoolId).collection('timetables').doc(classKey).set(updated);
    _ttState.classes[classKey] = updated;
    showToast('Removed ✓');
    renderTimetableGridWrap();
  } catch (e) { showToast('Error: ' + e.message); }
}

// Scans every OTHER cached class timetable for the same day+period slot
// already holding this teacherId — client-side only (no Firestore rule
// enforces this; the decision was "warn, don't block"), so this is purely
// advisory, same convention as the rest of this app's soft warnings.
function findTeacherConflicts(day, periodId, teacherId, excludeClassKey) {
  const slotKey = day + '_' + periodId;
  const conflicts = [];
  Object.entries(_ttState.classes).forEach(([classKey, doc]) => {
    if (classKey === excludeClassKey) return;
    const entries = doc.slots?.[slotKey] || [];
    if (entries.some(e => e.teacherId === teacherId)) conflicts.push(doc.class || classKey);
  });
  return conflicts;
}

// ── DASHBOARD CARD (today's slice, shown on the Dashboard screen itself) ──
// Called from js/main.js renderDashboard() — teaching staff (Class/Subject/
// Year Tutor), HOD, VP Academics and Exam Board get a "Today's Timetable"
// card on their dashboard so they don't have to leave the home screen to see
// what's happening today. Two modes:
//   'class'    — a Class/Subject/Year Tutor with a homeroom sees TODAY's full
//                 grid for that one class (every period, whoever's teaching it).
//   'personal' — HOD/VP Academics/Exam Board (and any teaching staff who
//                 reached the dashboard with no single homeroom — see
//                 main.js) don't have one class to anchor on, so they see
//                 THEIR OWN teaching slots today, compiled across every
//                 class, same data as the My Schedule tab but filtered to
//                 today only.
function todayTimetableDayCode() {
  const map = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const code = map[new Date().getDay()];
  return TIMETABLE_DAYS.includes(code) ? code : null;
}

function hideDashboardTimetableCard() {
  const el = document.getElementById('dash-timetable-card');
  if (el) el.style.display = 'none';
}

async function showDashboardTimetableCard(mode, cls) {
  const cardEl = document.getElementById('dash-timetable-card');
  const bodyEl = document.getElementById('dash-tt-body');
  const titleEl = document.getElementById('dash-tt-title');
  if (!cardEl || !bodyEl || !titleEl) return;
  cardEl.style.display = '';

  const dayLabel = new Date().toLocaleDateString('en-NG', { weekday: 'long' });
  titleEl.textContent = "🗓️ Today's Timetable — " + dayLabel;

  const dayCode = todayTimetableDayCode();
  if (!dayCode) {
    bodyEl.innerHTML = '<div style="color:var(--tx3);font-size:13px;">No classes today — enjoy the weekend! 🎉</div>';
    return;
  }

  bodyEl.innerHTML = '<div style="color:var(--tx3);font-size:13px;">Loading…</div>';
  try { await loadTimetableData(); } catch (e) {
    bodyEl.innerHTML = '<div style="color:var(--tx3);font-size:13px;">Could not load the timetable.</div>';
    return;
  }
  // The user may have navigated away from the dashboard while this loaded —
  // don't patch a screen they're no longer looking at.
  if (document.querySelector('.screen.active')?.id !== 'screen-dashboard') return;

  const rowHtml = (label, timeLabel, content) => `
    <div style="display:flex;justify-content:space-between;align-items:baseline;padding:7px 0;border-bottom:1px solid var(--bor);font-size:13px;gap:10px;">
      <span><strong>${label}</strong> <span style="color:var(--tx3);font-size:11px;">${timeLabel}</span></span>
      <span style="font-weight:600;color:var(--navy);text-align:right;">${content}</span>
    </div>`;

  if (mode === 'class') {
    if (!cls) { bodyEl.innerHTML = '<div style="color:var(--tx3);font-size:13px;">No class assigned yet.</div>'; return; }
    const section = sectionForLevel(cls);
    const config = section ? _ttState.configs[section] : null;
    if (!config) { bodyEl.innerHTML = `<div style="color:var(--tx3);font-size:13px;">Timetable not set up yet for ${cls}. Ask your Principal, VP Academics, or HOD.</div>`; return; }
    const classKey = timetableClassKey(cls);
    const doc = _ttState.classes[classKey] || { slots: {} };
    const rows = (config.periods || []).map(p => {
      const timeLabel = (p.start && p.end) ? `${p.start}–${p.end}` : '';
      if (p.type !== 'period') return rowHtml((p.type === 'lunch' ? '🍽️' : '☕') + ' ' + p.label, timeLabel, '');
      const entries = doc.slots?.[dayCode + '_' + p.id] || [];
      const content = entries.length ? entries.map(e => e.subject + (e.teacherName ? ' — ' + e.teacherName : '')).join('<br>') : '<span style="color:var(--tx3);font-weight:400;">—</span>';
      return rowHtml(p.label, timeLabel, content);
    }).join('');
    bodyEl.innerHTML = rows || '<div style="color:var(--tx3);font-size:13px;">No periods set up.</div>';
    return;
  }

  // mode === 'personal'
  const staffId = currentProfile?.staffId;
  if (!staffId) { bodyEl.innerHTML = '<div style="color:var(--tx3);font-size:13px;">No teaching slots to show.</div>'; return; }
  const rows = [];
  Object.values(_ttState.classes).forEach(doc => {
    const config = _ttState.configs[doc.section];
    Object.entries(doc.slots || {}).forEach(([slotKey, entries]) => {
      const [d, periodId] = slotKey.split('_');
      if (d !== dayCode) return;
      const period = config?.periods?.find(p => p.id === periodId);
      entries.forEach(e => { if (e.teacherId === staffId) rows.push({ start: period?.start || '', label: period?.label || periodId, timeLabel: (period?.start && period?.end) ? `${period.start}–${period.end}` : '', cls: doc.class, subject: e.subject }); });
    });
  });
  rows.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  bodyEl.innerHTML = rows.length
    ? rows.map(r => rowHtml(r.label, r.timeLabel, r.cls + ' — ' + r.subject)).join('')
    : '<div style="color:var(--tx3);font-size:13px;">No teaching slots assigned to you today.</div>';
}

// ── MY SCHEDULE (compiled personal view) ──
// A day-by-day list rather than a strict grid — a teacher can appear across
// several classes that belong to DIFFERENT sections (e.g. JSS and SSS),
// each with its own period structure/labels, so there's no single shared
// column set to build a grid from. Sorted by each entry's own period start
// time within the day.
function renderMySchedule(body) {
  const staffId = currentProfile.staffId;
  const rows = [];
  Object.values(_ttState.classes).forEach(doc => {
    const config = _ttState.configs[doc.section];
    Object.entries(doc.slots || {}).forEach(([slotKey, entries]) => {
      const [day, periodId] = slotKey.split('_');
      const period = config?.periods?.find(p => p.id === periodId);
      entries.forEach(e => {
        if (e.teacherId === staffId) rows.push({ day, start: period?.start || '', label: period?.label || periodId, cls: doc.class, subject: e.subject });
      });
    });
  });

  if (!rows.length) { body.innerHTML = '<div class="empty-state"><div class="empty-icon">🧑‍🏫</div><div class="empty-title">No teaching slots assigned to you yet</div><div class="empty-sub">Once a Principal, VP Academics, or HOD adds you to a class timetable, it shows up here.</div></div>'; return; }

  body.innerHTML = TIMETABLE_DAYS.map(day => {
    const dayRows = rows.filter(r => r.day === day).sort((a,b) => (a.start||'').localeCompare(b.start||''));
    if (!dayRows.length) return '';
    return `<div class="card" style="margin-bottom:12px;">
      <div class="card-header"><span class="card-title">${TIMETABLE_DAY_LABELS[day]}</span></div>
      <div class="card-body">
        ${dayRows.map(r => `<div class="info-row"><span class="info-label">${r.label}${r.start?' · '+r.start:''}</span><span class="info-val">${r.cls} — ${r.subject}</span></div>`).join('')}
      </div>
    </div>`;
  }).join('') || '<div class="empty-state"><div class="empty-icon">🧑‍🏫</div><div class="empty-title">No teaching slots this week</div></div>';
}
