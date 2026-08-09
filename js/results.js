// RESULTS — standalone "Exam Results" screen (nav item reachable by
// subject-teacher, who has scores:'edit' but no 'classes' nav access, so this
// is their ONLY entry point to enter scores). Previously this rendered a
// dead-end grid whose Save button didn't persist anything at all — rebuilt
// to use the same real CA1/CA2/Exam gradebook + Firestore save as the class
// detail Results tab (see saveScorePart below).
let _examResultsSubject = null;
function setExamResultsSubject(subject){ _examResultsSubject = subject; loadResultsClass(); }

// SSS students each carry their own `subjects` array (department core +
// electives + skilled subject — set at enrolment/promotion/"Change subjects",
// see students.js) instead of every student in the class taking the same
// fixed curriculum. Primary/JSS classes still all share one subject list
// (per the original "All JSS1-JSS2 offer the same subject" spec), so only
// SSS classes need this per-student lens — these two helpers are shared by
// the class Results tab and the standalone Exam Results screen so both stay
// in sync.
function classSubjectOptions(students, level){
  if(typeof SSS_CLASSES!=='undefined' && SSS_CLASSES.includes(level)){
    const set=new Set();
    students.forEach(s=>(Array.isArray(s.subjects)?s.subjects:[]).forEach(sub=>set.add(sub)));
    return Array.from(set).sort();
  }
  return Object.keys(getCurriculumForLevel(level)||{});
}
function studentsTakingSubject(students, level, subject){
  if(typeof SSS_CLASSES!=='undefined' && SSS_CLASSES.includes(level)){
    return students.filter(s=>Array.isArray(s.subjects) && s.subjects.includes(subject));
  }
  return students;
}

// Every class/arm this staff member is allowed to open on the Exam Results
// screen — their homeroom (classAssigned, if Class/Year Tutor) unioned with
// every class/arm named in their subject-teaching assignments (see
// js/teachers.js's subject-assignment builder). Nigerian secondary schools
// routinely split one subject across several teachers by class/arm (e.g. one
// Maths teacher covers JSS1&2, another covers JSS3+SS1A&B, a third covers the
// rest of SS1+SS2, a fourth covers SS3+Further Maths) — a Subject Teacher is
// NOT limited to a single class the way the old classAssigned-only model
// assumed. Returns:
//   null       — unscoped (Principal, or a cross-class role like HOD/VP
//                Academics/VP Admin/Exam Board) — show every class.
//   []         — scoped, but nothing has been assigned to them yet.
//   [...]      — scoped to exactly these classes/arms.
function myResultsClasses(){
  const roles=currentProfile?.roles||[currentProfile?.role];
  const crossClassRoles=['hod','vp-academics','vp-admin','exam-board'];
  if(roles.includes('principal')||roles.some(r=>crossClassRoles.includes(r)))return null;
  const set=new Set();
  if(currentProfile?.classAssigned && roles.some(r=>['teacher','year-tutor'].includes(r))){
    expandClassToArms(currentProfile.classAssigned).forEach(c=>set.add(c));
  }
  (currentProfile?.subjectAssignments||[]).forEach(a=>(a.classes||[]).forEach(c=>expandClassToArms(c).forEach(x=>set.add(x))));
  // Legacy fallback: an account with a classAssigned but no subjectAssignments
  // yet (not re-saved through the new Change Role UI) keeps the old
  // single-class behaviour exactly as before, rather than suddenly losing
  // access to their one class.
  if(!set.size && currentProfile?.classAssigned){
    expandClassToArms(currentProfile.classAssigned).forEach(c=>set.add(c));
  }
  return Array.from(set);
}

// Locks the class picker on this screen to whichever classes/arms this staff
// member is actually allowed to open, so they can't pull up (and enter scores
// for) a class that isn't theirs — but, unlike the old single-class lock,
// still lets them switch between several classes/arms if they teach a
// subject in more than one. Runs every time this screen opens.
function scopeResultsClassPicker(){
  const sel=document.getElementById('res-class');
  if(!sel)return;
  const myClasses=typeof myResultsClasses==='function'?myResultsClasses():null;
  if(myClasses===null){ sel.disabled=false; return; }
  if(!myClasses.length){
    sel.innerHTML='<option value="">— No classes assigned —</option>';
    sel.disabled=true;
    const el=document.getElementById('results-content');
    if(el)el.innerHTML='<div class="empty-state"><div class="empty-icon">🔒</div><div class="empty-title">No classes/subjects have been assigned to you yet</div><div class="empty-sub">Ask your principal to set this up in Staff Management.</div></div>';
    return;
  }
  sel.innerHTML=myClasses.map(c=>`<option value="${c}">${c}</option>`).join('');
  if(!myClasses.includes(sel.value))sel.value=myClasses[0];
  sel.disabled=false;
  loadResultsClass();
}

function loadResultsClass(){
  const cls=document.getElementById('res-class').value, term=document.getElementById('res-term').value;
  const el=document.getElementById('results-content');
  if(!cls){ el.innerHTML=''; return; }
  const myClasses=typeof myResultsClasses==='function'?myResultsClasses():null;
  if(myClasses && !myClasses.includes(cls)){
    el.innerHTML='<div class="empty-state"><div class="empty-icon">🔒</div><div class="empty-title">You can only view/enter results for your assigned classes</div></div>';
    return;
  }
  const students=Object.entries(schoolData.students).map(([id,s])=>({id,...s})).filter(s=>s.class===cls && isActiveStudent(s));
  if(!students.length){el.innerHTML='<div class="empty-state"><div class="empty-icon">🎓</div><div class="empty-title">No students in '+cls+'</div></div>';return;}
  const isSSS = typeof SSS_CLASSES!=='undefined' && SSS_CLASSES.includes(cls);
  const subjects = classSubjectOptions(students, cls);
  if(!subjects.length){
    const msg = isSSS ? 'No students in this class have subjects assigned yet — assign them from the Students screen.' : 'No subjects configured for this class level yet';
    el.innerHTML='<div class="empty-state"><div class="empty-icon">📝</div><div class="empty-title">'+msg+'</div></div>';return;
  }
  if(!_examResultsSubject || !subjects.includes(_examResultsSubject)) _examResultsSubject = subjects[0];
  const subjectKey = _examResultsSubject.replace(/\s/g,'_');
  const canEdit = canEditSubjectScores(_examResultsSubject, cls);
  const showFirst = term !== 'first';
  const showSecond = term === 'third';
  const subjectStudents = studentsTakingSubject(students, cls, _examResultsSubject);

  const viewOnlyMsg = canEditScores() ? '👁 View only — not one of your assigned subjects' : '👁 View only — your role cannot enter scores';
  el.innerHTML = `<div class="card">
    <div class="card-header"><span class="card-title">📝 ${cls} — ${{first:'First Term',second:'Second Term',third:'Third Term'}[term]} Results ${canEdit?'':`<span style="font-size:11px;font-weight:500;color:var(--tx3);">${viewOnlyMsg}</span>`}</span></div>
    <div class="card-body">
      <div class="field" style="max-width:280px;margin-bottom:14px;">
        <label>Subject</label>
        <select onchange="setExamResultsSubject(this.value)">
          ${subjects.map(s=>`<option value="${s}" ${s===_examResultsSubject?'selected':''}>${s}</option>`).join('')}
        </select>
      </div>
      ${isSSS?`<div style="font-size:11px;color:var(--tx3);margin-bottom:10px;">${subjectStudents.length} of ${students.length} students in ${cls} take ${_examResultsSubject}.</div>`:''}
      ${!subjectStudents.length?'<div class="empty-state" style="padding:24px 0;"><div class="empty-icon">🎓</div><div class="empty-title">No students take '+_examResultsSubject+'</div></div>':`
      <div style="overflow-x:auto;">
        <table class="data-table" style="min-width:560px;">
          <thead><tr>
            <th>Student</th><th>1st CA <span style="font-weight:400;">/20</span></th><th>2nd CA <span style="font-weight:400;">/20</span></th><th>Exam <span style="font-weight:400;">/60</span></th><th>Term Total</th>
            ${showFirst?'<th>1st Term</th>':''}
            ${showSecond?'<th>2nd Term</th>':''}
            ${term==='third'?'<th>Average</th><th>Grade</th>':''}
          </tr></thead>
          <tbody>
            ${subjectStudents.map(s => {
              const parts = getScoreParts(s.id, term, subjectKey);
              const firstTotal = showFirst ? getScoreParts(s.id,'first',subjectKey).total : null;
              const secondTotal = showSecond ? getScoreParts(s.id,'second',subjectKey).total : null;
              let avg = null, grade = null;
              if(term==='third'){
                const totals = [firstTotal, secondTotal, parts.total].filter(x=>x!==null);
                avg = totals.length ? Math.round(totals.reduce((a,b)=>a+b,0)/totals.length) : null;
                grade = avg!==null ? getGrade(avg) : null;
              }
              const partInput = (part, max) => `<input type="number" min="0" max="${max}" value="${parts[part]??''}" placeholder="—" ${canEdit?'':'disabled'}
                  style="width:52px;padding:4px;text-align:center;font-size:12px;border:1px solid var(--bor);border-radius:4px;${canEdit?'':'cursor:not-allowed;opacity:.7;'}"
                  ${canEdit?`onchange="saveScorePart('${s.id}','${subjectKey}','${part}',this.value,'${term}')"`:''}>`;
              return `<tr>
                <td style="font-weight:600;">${s.firstName} ${s.lastName}</td>
                <td>${partInput('ca1',20)}</td>
                <td>${partInput('ca2',20)}</td>
                <td>${partInput('exam',60)}</td>
                <td style="font-weight:700;">${parts.total!==null?parts.total:'—'}</td>
                ${showFirst?`<td style="color:var(--tx3);">${firstTotal!==null?firstTotal:'—'}</td>`:''}
                ${showSecond?`<td style="color:var(--tx3);">${secondTotal!==null?secondTotal:'—'}</td>`:''}
                ${term==='third'?`<td style="font-weight:700;">${avg!==null?avg+'%':'—'}</td><td>${grade?`<span class="score-grade ${grade.cls}">${grade.grade}</span>`:'—'}</td>`:''}
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:12px;color:var(--tx3);margin-top:10px;">1st CA and 2nd CA are out of 20 each, Exam is out of 60 — Term Total is out of 100. Scores auto-save as you type.</div>
      `}
    </div>
  </div>`;
}

// -- RESULTS TAB (class detail) --
function canEditScores(){ return can(currentProfile?.roles||currentProfile?.role,'scores','edit'); }

// Restricts score entry to the SPECIFIC (subject, class) pairs a teacher was
// actually assigned (currentProfile.subjectAssignments — an array of
// {subject, classes:[...]} built by the Principal in the Create/Change Staff
// modals, see js/teachers.js — and staff-auth.js custom claims). A teacher
// can teach the same subject across several different classes/arms that
// don't match their own Class Teacher assignment (e.g. one Maths teacher
// covers JSS1&2, another covers JSS3+SS1A&B, etc — see myResultsClasses()
// above), so this checks the CLASS being viewed, not just the subject name.
// `cls` may be a specific arm ("JSS 1A") or a bare level ("JSS 1") — matched
// against each assignment's classes either directly or via the level it
// resolves to (a bare level in an assignment means "every arm of that
// level").
// An EMPTY/absent subjectAssignments list falls back to the legacy flat
// `subjects` name-only check (pre-multi-class accounts not yet re-saved
// through the new UI) — still confined to their one classAssigned when a
// class context is supplied, matching what myResultsClasses() already
// restricts them to, so this stays a real check on its own rather than
// depending entirely on the caller having already gated navigation. A
// completely unconfigured account (no subjectAssignments AND no subjects) is
// treated as unrestricted-within-whatever-class-they-can-open — same "not
// configured yet" safety net as before, so nothing already deployed suddenly
// loses access.
function canEditSubjectScores(subject, cls){
  if(!canEditScores())return false;
  const assignments=Array.isArray(currentProfile?.subjectAssignments)?currentProfile.subjectAssignments:[];
  if(assignments.length){
    const row=assignments.find(a=>a.subject===subject);
    if(!row)return false;
    if(!cls)return true; // no class context supplied — subject-level match only
    const classes=row.classes||[];
    if(classes.includes(cls))return true;
    const level=typeof resolveLevelForClassString==='function'?resolveLevelForClassString(cls):cls;
    return classes.includes(level);
  }
  if(cls && currentProfile?.classAssigned){
    const sameArm=cls===currentProfile.classAssigned;
    const sameLevel=typeof resolveLevelForClassString==='function' && resolveLevelForClassString(cls)===resolveLevelForClassString(currentProfile.classAssigned);
    if(!sameArm && !sameLevel)return false;
  }
  const mySubjects=Array.isArray(currentProfile?.subjects)?currentProfile.subjects:[];
  if(!mySubjects.length)return true;
  return mySubjects.includes(subject);
}

// Figures out which class/arm is currently on-screen for score entry, so
// saveScorePart() can run the same (subject, class) check as the renderers
// above without needing every onchange handler in the generated HTML to
// thread a class argument through by hand.
function currentResultsClassContext(){
  if(document.getElementById('screen-results')?.classList.contains('active')){
    return document.getElementById('res-class')?.value || null;
  }
  return (typeof _currentClassArm!=='undefined' && _currentClassArm) || (typeof _currentClassLevel!=='undefined' && _currentClassLevel) || null;
}

// ══ GRADING SYSTEM ══
// Each subject, each term, is recorded as three components:
//   1st CA (0-20) + 2nd CA (0-20) + Exam (0-60) = Term Total (0-100)
// Second term additionally shows the First Term total; Third term shows both
// First and Second Term totals plus the average of all three term totals for
// that subject. Firestore doc id stays studentId_term_subjectKey (unchanged
// from the old single-score model) so nothing else needs to know about this
// shape — just the fields inside it changed from {score} to {ca1,ca2,exam,total}.
const SCORE_PART_MAX = { ca1: 20, ca2: 20, exam: 60 };
const SCORE_PART_LABEL = { ca1: '1st CA', ca2: '2nd CA', exam: 'Exam' };

// Reads the in-memory cache kept in sync with Firestore's results collection
// (see startListener() in main.js). Returns null for any component/total not
// yet entered, rather than treating a missing score as zero.
function getScoreParts(studentId, term, subjectKey){
  const doc = schoolData.results?.[studentId+'_'+term+'_'+subjectKey];
  const ca1 = doc && typeof doc.ca1==='number' ? doc.ca1 : null;
  const ca2 = doc && typeof doc.ca2==='number' ? doc.ca2 : null;
  const exam = doc && typeof doc.exam==='number' ? doc.exam : null;
  const total = (ca1===null && ca2===null && exam===null) ? null : (ca1||0)+(ca2||0)+(exam||0);
  return { ca1, ca2, exam, total };
}

// Back-compat convenience for call sites that only want the overall mark
// (student profile summary, portal average-across-subjects, etc).
function getScore(studentId, term, subjectKey){
  return getScoreParts(studentId, term, subjectKey).total;
}

let _activeResultSubject = null;
function setActiveResultSubject(subject){
  _activeResultSubject = subject;
  renderClassDetail();
}

function renderClassResultsTab(students, level) {
  if(!students.length) return `<div class="empty-state"><div class="empty-icon">📝</div><div class="empty-title">No students enrolled</div></div>`;
  const isSSS = typeof SSS_CLASSES!=='undefined' && SSS_CLASSES.includes(level);
  const subjects = classSubjectOptions(students, level);
  if(!subjects.length){
    const msg = isSSS ? 'No students in this class have subjects assigned yet — assign them from the Students screen.' : 'No subjects configured for this class level yet';
    return `<div class="empty-state"><div class="empty-icon">📝</div><div class="empty-title">${msg}</div></div>`;
  }
  if(!_activeResultSubject || !subjects.includes(_activeResultSubject)) _activeResultSubject = subjects[0];
  const subjectKey = _activeResultSubject.replace(/\s/g,'_');
  const termLabel = {first:'First Term',second:'Second Term',third:'Third Term'}[_activeTerm];
  const canEdit = canEditSubjectScores(_activeResultSubject, _currentClassArm || level);
  const viewOnlyMsg = canEditScores() ? '👁 View only — not one of your assigned subjects' : '👁 View only — your role cannot enter scores';
  const showFirst = _activeTerm !== 'first';
  const showSecond = _activeTerm === 'third';
  const showAvg = _activeTerm === 'third';
  const subjectStudents = studentsTakingSubject(students, level, _activeResultSubject);

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
      <div style="font-size:14px;font-weight:700;color:var(--tx);">${_currentClassArm} — ${termLabel} Results ${canEdit?'':`<span style="font-size:11px;font-weight:500;color:var(--tx3);">${viewOnlyMsg}</span>`}</div>
      <div class="term-selector" style="margin:0;">
        ${['first','second','third'].map(t=>`<button class="term-btn ${_activeTerm===t?'active':''}" onclick="setActiveTerm('${t}');renderClassDetail();">${{first:'1st Term',second:'2nd Term',third:'3rd Term'}[t]}</button>`).join('')}
      </div>
    </div>
    <div class="field" style="max-width:280px;margin-bottom:14px;">
      <label>Subject</label>
      <select onchange="setActiveResultSubject(this.value)">
        ${subjects.map(s=>`<option value="${s}" ${s===_activeResultSubject?'selected':''}>${s}</option>`).join('')}
      </select>
    </div>
    ${isSSS?`<div style="font-size:11px;color:var(--tx3);margin-bottom:10px;">${subjectStudents.length} of ${students.length} students in ${_currentClassArm} take ${_activeResultSubject}.</div>`:''}
    ${!subjectStudents.length?`<div class="empty-state" style="padding:24px 0;"><div class="empty-icon">🎓</div><div class="empty-title">No students take ${_activeResultSubject}</div></div>`:`
    <div style="overflow-x:auto;">
      <table class="data-table" style="min-width:700px;">
        <thead>
          <tr>
            <th style="min-width:150px;">Student</th>
            <th>1st CA <span style="font-weight:400;color:var(--tx3);">/20</span></th>
            <th>2nd CA <span style="font-weight:400;color:var(--tx3);">/20</span></th>
            <th>Exam <span style="font-weight:400;color:var(--tx3);">/60</span></th>
            <th>Term Total</th>
            ${showFirst?'<th>1st Term</th>':''}
            ${showSecond?'<th>2nd Term</th>':''}
            ${showAvg?'<th>Average</th><th>Grade</th>':''}
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${subjectStudents.map(s => {
            const parts = getScoreParts(s.id, _activeTerm, subjectKey);
            const firstTotal = showFirst ? getScoreParts(s.id,'first',subjectKey).total : null;
            const secondTotal = showSecond ? getScoreParts(s.id,'second',subjectKey).total : null;
            let avg = null, grade = null;
            if(showAvg){
              const totals = [firstTotal, secondTotal, parts.total].filter(x=>x!==null);
              avg = totals.length ? Math.round(totals.reduce((a,b)=>a+b,0)/totals.length) : null;
              grade = avg!==null ? getGrade(avg) : null;
            }
            const partInput = (part, max) => `<input type="number" min="0" max="${max}" value="${parts[part]??''}" placeholder="—" ${canEdit?'':'disabled'}
                style="width:52px;padding:4px;text-align:center;font-size:12px;border:1px solid var(--bor);border-radius:4px;${canEdit?'':'cursor:not-allowed;opacity:.7;'}"
                ${canEdit?`onchange="saveScorePart('${s.id}','${subjectKey}','${part}',this.value)"`:''}>`;
            return `<tr>
              <td onclick="openStudentProfile('${s.id}')" style="cursor:pointer;">
                <div style="font-weight:700;">${s.firstName} ${s.lastName}</div>
                <div style="font-size:10px;color:var(--tx3);">${s.admNo}</div>
              </td>
              <td>${partInput('ca1',20)}</td>
              <td>${partInput('ca2',20)}</td>
              <td>${partInput('exam',60)}</td>
              <td style="font-weight:700;">${parts.total!==null?parts.total:'—'}</td>
              ${showFirst?`<td style="color:var(--tx3);">${firstTotal!==null?firstTotal:'—'}</td>`:''}
              ${showSecond?`<td style="color:var(--tx3);">${secondTotal!==null?secondTotal:'—'}</td>`:''}
              ${showAvg?`<td style="font-weight:700;">${avg!==null?avg+'%':'—'}</td><td>${grade?`<span class="score-grade ${grade.cls}">${grade.grade}</span>`:'—'}</td>`:''}
              <td><button class="btn-sm btn-outline" style="font-size:11px;" onclick="openStudentProfile('${s.id}')">Profile</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    <div style="font-size:12px;color:var(--tx3);margin-top:10px;">1st CA and 2nd CA are out of 20 each, Exam is out of 60 — Term Total is out of 100. Scores auto-save as you type. Click a student name to view their full profile.</div>
    `}`;
}

// Refresh whichever score screen is currently on-screen, rather than waiting
// on the snapshot listener round-trip. Also used to visibly snap an input
// back to its last SAVED value when a rejected entry (out of range, or a
// permission check that somehow slipped through) would otherwise leave the
// invalid text sitting in the box looking like it was accepted — without
// this, an out-of-range score only ever got a toast that fades in a couple
// of seconds, and the field itself never showed anything was wrong.
function refreshResultsScreen(){
  if(document.getElementById('screen-results')?.classList.contains('active')) loadResultsClass();
  else if(typeof _currentClassLevel!=='undefined' && _currentClassLevel) renderClassDetail();
}

function saveScorePart(studentId, subjectKey, part, value, termOverride) {
  const subjectName = subjectKey.replace(/_/g,' ');
  const cls = currentResultsClassContext();
  if(!canEditSubjectScores(subjectName, cls)){
    showToast(canEditScores() ? subjectName+' is not one of your assigned subjects for this class.' : 'Your role has view-only access to scores.');
    refreshResultsScreen();
    return;
  }
  const term = termOverride || _activeTerm;
  const docKey = studentId + '_' + term + '_' + subjectKey;
  const ref = db.collection('schools').doc(currentProfile?.schoolId).collection('results').doc(docKey);
  const max = SCORE_PART_MAX[part];
  let val = value === '' ? null : parseFloat(value);
  if(val !== null){
    if(isNaN(val) || val < 0 || val > max){
      showToast(SCORE_PART_LABEL[part]+' must be between 0 and '+max+' — not saved.');
      refreshResultsScreen();
      return;
    }
  }
  // Optimistic local update so Term Total / cumulative columns recompute
  // instantly — the onSnapshot listener reconciles with the server moments later.
  schoolData.results = schoolData.results || {};
  const existing = schoolData.results[docKey] || {};
  const updated = { ...existing, studentId, subject: subjectKey.replace(/_/g,' '), term, savedAt: new Date().toISOString() };
  updated[part] = val;
  const ca1 = typeof updated.ca1==='number'?updated.ca1:null;
  const ca2 = typeof updated.ca2==='number'?updated.ca2:null;
  const exam = typeof updated.exam==='number'?updated.exam:null;
  updated.total = (ca1===null && ca2===null && exam===null) ? null : (ca1||0)+(ca2||0)+(exam||0);
  schoolData.results[docKey] = updated;
  ref.set(updated, {merge:true}).catch(e=>{showToast('Score not saved to cloud: '+e.message);});
  // Re-rendering the whole tab would lose focus/cursor position on the input
  // just typed into, so this is deliberately not called synchronously inside
  // the onchange handler's own input — only safe here because onchange
  // already fires after the value is committed.
  refreshResultsScreen();
}
