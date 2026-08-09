// TEACHERS
function renderTeachers(){
  const el=document.getElementById('teachers-list');
  const teachers=Object.entries(schoolData.teachers).map(([id,t])=>({id,...t}));
  if(!teachers.length){el.innerHTML='<div class="empty-state"><div class="empty-icon">👩‍🏫</div><div class="empty-title">No teachers added yet</div><div class="empty-sub">Add your first teacher to get started.</div></div>';return;}
  el.innerHTML=`<div class="card"><div class="card-body" style="padding:0;overflow-x:auto;"><table class="data-table"><thead><tr><th>Name</th><th>Class</th><th>Role(s)</th><th>Qualification</th><th>Subjects</th><th>Phone</th></tr></thead><tbody>${teachers.map(t=>`<tr><td><div style="font-weight:700;">${t.name}</div><div style="font-size:11px;color:var(--tx3);">${t.gender||''} · ${t.dateOfEmployment?'Joined '+t.dateOfEmployment:''}</div></td><td>${t.classAssigned||'—'}</td><td style="font-size:12px;">${(t.roles||[]).join(', ')||'—'}</td><td><span class="badge badge-blue">${t.qualification||'—'}</span></td><td style="font-size:12px;max-width:160px;">${Array.isArray(t.subjects)?t.subjects.join(', '):(t.subjects||'—')}</td><td><a href="tel:${t.phone}" style="color:var(--navy-light);">${t.phone||'—'}</a></td></tr>`).join('')}</tbody></table></div></div>`;
}

async function saveTeacher(){
  const name=document.getElementById('t-name').value.trim(),phone=document.getElementById('t-phone').value.trim();
  if(!name||!phone){showToast('Name and phone required');return;}
  const roles=[];
  if(document.getElementById('t-role-ct')?.checked)roles.push('Class Teacher');
  if(document.getElementById('t-role-st')?.checked)roles.push('Subject Teacher');
  if(document.getElementById('t-role-hod')?.checked)roles.push('HOD');
  const subjects=Array.from(document.querySelectorAll('.t-subj-check:checked')).map(c=>c.value);
  const teacher={name,phone,email:document.getElementById('t-email').value.trim(),qualification:document.getElementById('t-qual').value,gender:document.getElementById('t-gender').value,classAssigned:document.getElementById('t-class').value,roles,subjects,dateOfEmployment:document.getElementById('t-doe').value,addedAt:new Date().toISOString()};
  try{
    const ref=await db.collection('schools').doc(currentProfile.schoolId).collection('teachers').add(teacher);
    schoolData.teachers[ref.id]=teacher;
    closeModal('teacher-modal');
    showToast('Teacher added ✓');
    ['t-name','t-phone','t-email','t-doe'].forEach(id=>document.getElementById(id).value='');
    document.getElementById('t-class').value='';
    document.getElementById('t-qual').selectedIndex=0;
    document.getElementById('t-gender').selectedIndex=0;
    ['t-role-ct','t-role-st','t-role-hod'].forEach(id=>{const el=document.getElementById(id);if(el)el.checked=false;});
    renderTeacherSubjectChecklist();
    renderTeachers();
    renderStaffToLink();
  }
  catch(e){showToast('Error: '+e.message);}
}

// Pre-fills "Create Staff Login" from an existing Teacher record so the principal
// doesn't have to retype name/phone/class/subjects — just confirm the role and save.
function openGenerateKeyModal(teacherId){
  const t=schoolData.teachers[teacherId];
  if(!t){showToast('Teacher not found');return;}
  document.getElementById('cs-linked-teacher-id').value=teacherId;
  document.getElementById('cs-name').value=t.name||'';
  document.getElementById('cs-phone').value=t.phone||'';
  document.getElementById('cs-class').value=t.classAssigned||'';
  // Pre-tick teaching-role checkboxes from this teacher directory entry's
  // human-readable roles ('Class Teacher'/'HOD'/'Subject Teacher' — see
  // saveTeacher()). Subject Teacher is implied automatically either way.
  const dirRoles=t.roles||[];
  document.getElementById('cs-mgmt-role').value='';
  document.getElementById('cs-role-teacher').checked=dirRoles.includes('Class Teacher');
  document.getElementById('cs-role-yeartutor').checked=false;
  document.getElementById('cs-role-hod').checked=dirRoles.includes('HOD');
  toggleDeptField('cs');
  // The "teachers" directory entry (t.subjects) is just free text/an array
  // with no class information — best-effort seed it as "these subjects, in
  // the class just pre-filled above" and let the Principal adjust from
  // there; nothing here is the permission-bearing data until they save.
  onStaffClassChange('cs');
  if(!document.getElementById('cs-primary-allsubj')?.checked){
    initSubjectAssignments('cs', legacyMigrateAssignments(Array.isArray(t.subjects) ? t.subjects : [], t.classAssigned||''));
  }
  openModal('create-staff-modal');
}

// Lists teachers who don't have a linked staff login yet, with a one-click
// "Generate Key" action — the fix for "all teachers should appear here so I can
// just click to create their key" instead of retyping into a blank form.
function renderStaffToLink(){
  const el=document.getElementById('staff-to-link-list');
  const badge=document.getElementById('staff-to-link-count-badge');
  if(!el)return;
  const linkedIds=new Set((schoolData.staffAccounts||[]).map(a=>a.linkedTeacherId).filter(Boolean));
  const teachers=Object.entries(schoolData.teachers||{}).map(([id,t])=>({id,...t})).filter(t=>!linkedIds.has(t.id));
  if(badge)badge.textContent=teachers.length;
  if(!teachers.length){
    el.innerHTML='<div class="empty-state" style="padding:32px 20px;"><div class="empty-icon">✓</div><div class="empty-title">All teachers have a login</div><div class="empty-sub">New teachers you add will appear here.</div></div>';
    return;
  }
  el.innerHTML=`<table class="data-table">
    <thead><tr><th>Name</th><th>Class</th><th>Role(s)</th><th>Phone</th><th>Action</th></tr></thead>
    <tbody>
      ${teachers.map(t=>`<tr>
        <td style="font-weight:700;">${t.name}</td>
        <td style="font-size:12px;">${t.classAssigned||'—'}</td>
        <td style="font-size:12px;">${(t.roles||[]).join(', ')||'—'}</td>
        <td style="font-size:12px;">${t.phone||'—'}</td>
        <td><button class="btn-sm btn-navy" style="color:#fff;font-size:11px;" onclick="openGenerateKeyModal('${t.id}')">🔑 Generate Key</button></td>
      </tr>`).join('')}
    </tbody>
  </table>`;
}

// ════════════════════════════════════════════
// STAFF ACCESS SYSTEM — Term PIN + Staff ID
// ════════════════════════════════════════════

let _lastCreatedStaff = null;

// getSchoolCode() lives in utils.js (shared with students.js so admission
// numbers, Student IDs and Staff IDs all use the same school-code prefix).

// Generate a 6-digit PIN
function generate6DigitPIN() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// ── STAFF LOGIN MANAGEMENT ──
// Used to show a shared "Term PIN" panel here — one PIN for the whole school,
// shared by every staff member for the whole term. That was a security risk
// (one leaked PIN compromised everyone at once), so it's been removed. Each
// staff member now gets their own individual PIN, generated when their
// account is created (see createStaffAccount()) and resettable any time by
// the Principal (see resetStaffPin()) — no shared/term-wide secret exists
// anymore.
async function renderStaffMgmt() {
  if (!currentProfile?.schoolId) return;
  const lbl = document.getElementById('staffmgmt-session-label');
  if (lbl) lbl.textContent = _activeSession;
  try {
    await loadAndRenderStaffAccounts();
    renderStaffToLink();
  } catch(e) { showToast('Error loading staff data: ' + e.message); }
}

// Generates a 6-character alphanumeric PIN (excludes look-alike characters
// like 0/O/1/I) — same format the old shared term PIN used, just individual
// per staff member now.
function generateIndividualPin() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let pin = '';
  for (let i = 0; i < 6; i++) pin += chars[Math.floor(Math.random() * chars.length)];
  return pin;
}

// "Mathematics (JSS 1, JSS 2A); Further Mathematics (SSS 1, SSS 2, SSS 3)" —
// a compact, at-a-glance readout of a staff member's real subjectAssignments
// so a Principal can sanity-check who covers what without opening Change
// Role for every account. Falls back to the flat legacy `subjects` list for
// any account not yet migrated to the new per-class model.
function formatSubjectAssignments(a){
  const list = Array.isArray(a.subjectAssignments) ? a.subjectAssignments : [];
  if (list.length) return list.map(x => `${x.subject} (${(x.classes||[]).join(', ')})`).join('; ');
  return Array.isArray(a.subjects) && a.subjects.length ? a.subjects.join(', ') : '—';
}

async function loadAndRenderStaffAccounts() {
  if (!currentProfile?.schoolId) return;
  try {
    const snap = await db.collection('schools').doc(currentProfile.schoolId)
      .collection('staffAccounts').get();

    const accounts = [];
    snap.forEach(d => accounts.push({ id: d.id, ...d.data() }));
    schoolData.staffAccounts = accounts;

    const badge = document.getElementById('staff-count-badge');
    if (badge) badge.textContent = accounts.length + ' account' + (accounts.length !== 1 ? 's' : '');

    const el = document.getElementById('staff-accounts-list');
    if (!el) return;

    if (!accounts.length) {
      el.innerHTML = '<div class="empty-state" style="padding:32px 20px;"><div class="empty-icon">🔑</div><div class="empty-title">No staff accounts yet</div><div class="empty-sub">Click "+ Create staff login" to give a teacher their Staff ID.</div></div>';
      return;
    }

    // Accounts created before individual PINs existed (or before this update)
    // have no `pin` field at all and can't sign in until one is set — offer a
    // one-click way to generate PINs for everyone missing one, instead of
    // making the Principal click "Reset PIN" on each account one at a time.
    const missingPin = accounts.filter(a => !a.pin);
    const banner = document.getElementById('staff-missing-pin-banner');
    if (banner) {
      banner.style.display = missingPin.length ? 'flex' : 'none';
      banner.querySelector('span')?.remove();
      if (missingPin.length) banner.innerHTML = `<span>⚠️ ${missingPin.length} staff account${missingPin.length!==1?'s have':' has'} no individual PIN yet and can't sign in — this happens for accounts created before individual PINs. </span><button class="btn-sm btn-navy" style="color:#fff;" onclick="bulkGeneratePins()">Generate PINs for all</button>`;
    }

    el.innerHTML = `<table class="data-table">
      <thead><tr><th>Name</th><th>Staff ID</th><th>PIN</th><th>Role(s)</th><th>Homeroom</th><th>Subjects &amp; classes</th><th>Last login</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>
        ${accounts.map(a => `<tr>
          <td><div style="font-weight:700;">${a.name}</div><div style="font-size:11px;color:var(--tx3);">${a.phone||''}</div></td>
          <td><span class="staff-id-badge">${a.id}</span></td>
          <td><span style="font-family:monospace;font-weight:700;letter-spacing:.06em;">${a.pin||'—'}</span></td>
          <td style="font-size:12px;">${joinRoleLabels(a.roles||[a.role])}</td>
          <td style="font-size:12px;">${a.classAssigned||'—'}</td>
          <td style="font-size:11px;max-width:220px;">${formatSubjectAssignments(a)}</td>
          <td style="font-size:11px;color:var(--tx3);">${a.lastLogin ? new Date(a.lastLogin).toLocaleDateString('en-NG') : 'Never'}</td>
          <td><span class="${a.active?'status-active':'status-revoked'}">${a.active?'Active':'Revoked'}</span></td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn-sm btn-outline" style="font-size:11px;" onclick="openChangeRoleModal('${a.id}')">🔄 Change role</button>
              <button class="btn-sm btn-outline" style="font-size:11px;" onclick="resetStaffPin('${a.id}','${a.name}')">🔁 Reset PIN</button>
              ${a.active
                ? `<button class="btn-sm btn-danger" style="font-size:11px;" onclick="revokeStaffAccount('${a.id}','${a.name}')">Revoke</button>`
                : `<button class="btn-sm btn-green" style="color:#fff;font-size:11px;" onclick="reinstateStaff('${a.id}')">Reinstate</button>`}
              <button class="btn-sm btn-outline" style="font-size:11px;" onclick="shareStaffId('${a.id}','${a.name}')">📱 Share</button>
            </div>
          </td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  } catch(e) { showToast('Error: ' + e.message); }
}

// Generates + saves a PIN for every staff account that doesn't have one yet
// (accounts created before individual PINs existed), then offers to export
// the full list so the Principal can share each PIN with its owner.
async function bulkGeneratePins() {
  const accounts = (schoolData.staffAccounts || []).filter(a => !a.pin);
  if (!accounts.length) { showToast('Every account already has a PIN'); return; }
  if (!confirm(`Generate a new individual PIN for ${accounts.length} staff account(s)? You'll get a list to share with each of them afterward.`)) return;
  const results = [];
  try {
    for (const a of accounts) {
      const pin = generateIndividualPin();
      await db.collection('schools').doc(currentProfile.schoolId)
        .collection('staffAccounts').doc(a.id).update({ pin, pinResetAt: new Date().toISOString(), pinResetBy: currentProfile.name || 'Principal' });
      a.pin = pin;
      results.push({ id: a.id, name: a.name, pin });
    }
    loadAndRenderStaffAccounts();
    const lines = results.map(r => `${r.name} (${r.id}): ${r.pin}`).join('\n');
    showToast(results.length + ' PIN(s) generated ✓');
    alert('New PINs generated — share these with each staff member:\n\n' + lines);
  } catch(e) { showToast('Error: ' + e.message); }
}

// Principal-only — regenerates a staff member's individual PIN (their Staff
// ID stays the same). There is no self-service "change my PIN" per the
// Principal's own decision — only the Principal can set/reset it.
async function resetStaffPin(staffId, name) {
  if (!confirm(`Generate a new PIN for ${name}? Their old PIN will stop working immediately.`)) return;
  const pin = generateIndividualPin();
  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('staffAccounts').doc(staffId).update({ pin, pinResetAt: new Date().toISOString(), pinResetBy: currentProfile.name || 'Principal' });
    const acct = (schoolData.staffAccounts || []).find(x => x.id === staffId);
    if (acct) acct.pin = pin;
    loadAndRenderStaffAccounts();
    showToast('New PIN for ' + name + ': ' + pin);
    setTimeout(() => { if (confirm('Share the new PIN with ' + name + ' via WhatsApp now?')) shareStaffId(staffId, name); }, 400);
  } catch(e) { showToast('Error: ' + e.message); }
}

function shareStaffId(staffId, name) {
  const acct = (schoolData.staffAccounts || []).find(x => x.id === staffId);
  const pin = acct?.pin || null;
  const school = schoolData.settings?.name || 'our school';
  const msg = `*SchoolTrack Login — ${school}*\n\n` +
    `Dear ${name},\n\n` +
    `Your SchoolTrack login details:\n\n` +
    `🆔 *Staff ID:* ${staffId}\n` +
    `🔑 *PIN:* ${pin || 'Ask principal to set your PIN'}\n\n` +
    `To sign in:\n` +
    `1. Open schooltrackng.netlify.app\n` +
    `2. Tap "Teacher / Staff"\n` +
    `3. Enter your Staff ID and PIN\n\n` +
    `⚠️ This PIN is yours alone — do not share it with anyone else.`;
  window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
}

// Staff ID prefix code — when a staff member holds multiple roles, the code
// is picked by precedence (most senior/distinctive role wins) purely for the
// ID string; it has no effect on what they can actually do, which comes from
// the full `roles` array.
const ROLE_CODE_PRECEDENCE = ['vp-academics','vp-admin','secretary','admin','bursar','exam-board','hod','year-tutor','teacher','subject-teacher'];
const ROLE_CODES = { teacher: 'TCH', 'subject-teacher': 'SUB', bursar: 'BUR', admin: 'ADM', 'vp-academics': 'VPA', 'vp-admin': 'VPD', secretary: 'SEC', 'exam-board': 'EXB', hod: 'HOD', 'year-tutor': 'YRT' };
function primaryRoleCode(roles){
  const primary = ROLE_CODE_PRECEDENCE.find(r=>roles.includes(r)) || 'subject-teacher';
  return ROLE_CODES[primary] || 'STF';
}

// ════════════════════════════════════════════
// SUBJECT-TEACHING ASSIGNMENTS (Create/Change Staff modals)
// ════════════════════════════════════════════
// Replaces the old flat "subjects taught" checklist (which was implicitly
// scoped to the single `classAssigned` class) with a real per-subject list
// of classes/arms, because a Subject Teacher very often teaches one subject
// across SEVERAL classes that have nothing to do with which class they're
// the Class Teacher of — e.g. a school splitting Maths across four teachers:
// one covers JSS1&2, another JSS3+SS1A&B, a third the rest of SS1+SS2, a
// fourth SS3+Further Maths in SS1-3. Stored as
// `subjectAssignments: [{subject, classes:[...]}]` on the staff account (see
// createStaffAccount()/saveStaffRoleChange() below); `subjects` is still
// saved alongside it as the flat deduped subject-name list, purely for any
// older code path that only cares "do they teach this subject at all"
// (kept small/cheap since it's also mirrored onto the auth custom-claims
// token — see staff-auth.js).
//
// Primary school is the other half of this: a Primary 1-3 teacher
// (occasionally up to Primary 6) normally teaches EVERY subject to their one
// class, not a hand-picked subset — ticking every subject individually would
// be tedious and error-prone. The "Teaches ALL subjects in this class"
// checkbox below auto-fills subjectAssignments with every Primary subject
// pointed at that one class, defaulting ON for Primary 1-3 and OFF for
// Primary 4-6 (since some schools start splitting by subject from Primary 4
// to prepare pupils for secondary school) — either way it's just a shortcut
// for populating the same underlying data, so a Principal can still switch
// it off and hand-build a split assignment for a Primary 4-6 teacher.
let _assignState = { cs: [], cr: [] };

function initSubjectAssignments(prefix, existing){
  _assignState[prefix] = (existing||[]).map(a=>({subject:a.subject||'', classes:[...(a.classes||[])]}));
  renderSubjectAssignments(prefix);
}
function addAssignmentRow(prefix){
  _assignState[prefix].push({subject:'', classes:[]});
  renderSubjectAssignments(prefix);
}
function removeAssignmentRow(prefix, idx){
  _assignState[prefix].splice(idx,1);
  renderSubjectAssignments(prefix);
}
function setAssignmentSubject(prefix, idx, value){
  if(_assignState[prefix][idx]) _assignState[prefix][idx].subject = value;
}
// Event-delegated: fires on ANY checkbox change inside a row's class-picker
// grid (the onchange lives on the wrapping div, not each checkbox), and just
// recomputes that row's classes list wholesale from whatever's checked —
// simpler and always-correct versus tracking individual add/remove events.
function onAssignmentClassChange(prefix, idx, containerEl){
  const checked = Array.from(containerEl.querySelectorAll('input[type=checkbox]:checked')).map(c=>c.value);
  if(_assignState[prefix][idx]) _assignState[prefix][idx].classes = checked;
}

async function renderSubjectAssignments(prefix){
  const box = document.getElementById(prefix+'-subject-assignments');
  if(!box) return;
  const rows = _assignState[prefix]||[];
  const allSubjects = await getAllSubjectNamesFlat();
  box.innerHTML = rows.length ? rows.map((row,idx)=>`
    <div style="border:1.5px solid var(--bor);border-radius:var(--rs);padding:10px 12px;margin-bottom:10px;">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
        <select style="flex:1;margin:0;" onchange="setAssignmentSubject('${prefix}',${idx},this.value)">
          <option value="">— Select subject —</option>
          ${allSubjects.map(s=>`<option value="${s.replace(/"/g,'&quot;')}" ${s===row.subject?'selected':''}>${s}</option>`).join('')}
        </select>
        <button type="button" class="btn-sm btn-danger" style="font-size:11px;white-space:nowrap;" onclick="removeAssignmentRow('${prefix}',${idx})">✕ Remove</button>
      </div>
      <div style="font-size:11px;color:var(--tx3);margin-bottom:4px;">Classes/arms taught for this subject:</div>
      <div onchange="onAssignmentClassChange('${prefix}',${idx},this)" style="max-height:180px;overflow-y:auto;padding:4px 8px;border:1px solid var(--bor);border-radius:6px;">
        ${typeof renderClassPickerOptions==='function'?renderClassPickerOptions(row.classes):''}
      </div>
    </div>
  `).join('') : '<div style="font-size:12px;color:var(--tx3);margin-bottom:8px;">No subjects assigned yet — click "+ Add subject" below.</div>';
}

// Shows/hides the "Teaches ALL subjects" shortcut based on whether the
// selected class is Primary, defaults its checked state (ON for P1-3, OFF
// for P4-6), and applies that default's effect immediately.
function onStaffClassChange(prefix){
  const cls = document.getElementById(prefix+'-class')?.value || '';
  const isPrimary = cls.startsWith('Primary');
  const field = document.getElementById(prefix+'-primary-allsubj-field');
  const checkbox = document.getElementById(prefix+'-primary-allsubj');
  if(field) field.style.display = isPrimary ? '' : 'none';
  if(checkbox){
    const num = parseInt(cls.replace('Primary','').trim(), 10);
    checkbox.checked = isPrimary && num>=1 && num<=3;
  }
  if(isPrimary) onPrimaryAllSubjectsToggle(prefix);
  else {
    const wrap = document.getElementById(prefix+'-subject-assignments-wrap');
    if(wrap) wrap.style.display = '';
    renderSubjectAssignments(prefix);
  }
}

async function onPrimaryAllSubjectsToggle(prefix){
  const checked = document.getElementById(prefix+'-primary-allsubj')?.checked;
  const cls = document.getElementById(prefix+'-class')?.value;
  const wrap = document.getElementById(prefix+'-subject-assignments-wrap');
  if(checked && cls){
    const lists = await loadSubjectLists();
    _assignState[prefix] = (lists.primary||[]).map(subj=>({subject:subj, classes:[cls]}));
    if(wrap) wrap.style.display = 'none';
  } else {
    if(wrap) wrap.style.display = '';
    renderSubjectAssignments(prefix);
  }
}

// Best-effort check for whether a set of assignments "looks like" the
// all-Primary-subjects shortcut for a given class (every current Primary
// subject, each pointed at just that one class) — used when opening the
// Change Role modal so the checkbox reflects reality instead of always
// starting unchecked for an account that was actually set up that way.
async function looksLikeAllPrimarySubjects(assignments, cls){
  if(!cls || !cls.startsWith('Primary') || !assignments || !assignments.length) return false;
  const lists = await loadSubjectLists();
  const primarySubjects = lists.primary||[];
  if(assignments.length !== primarySubjects.length) return false;
  return assignments.every(a=>a.classes.length===1 && a.classes[0]===cls && primarySubjects.includes(a.subject));
}

// Best-effort upgrade path for an account saved before subjectAssignments
// existed — treats their old flat `subjects` list as if every one of those
// subjects was taught in their single `classAssigned` class, matching
// exactly how canEditSubjectScores() already behaved for them (see
// results.js). Purely for pre-filling the edit modal with a sensible
// starting point; nothing is written until the Principal saves.
function legacyMigrateAssignments(subjects, classAssigned){
  if(!Array.isArray(subjects) || !subjects.length || !classAssigned) return [];
  return subjects.map(s=>({subject:s, classes:[classAssigned]}));
}

// Turns the in-progress builder state into what actually gets saved —
// validates every row has both a subject and at least one class, and derives
// the flat `subjects` name list kept alongside for legacy call sites (also
// mirrored onto the auth custom-claims token, see staff-auth.js). Returns
// {error} if the state isn't save-able yet.
function buildAssignmentsPayload(prefix){
  const rows = (_assignState[prefix]||[]).filter(r=>r.subject || (r.classes&&r.classes.length));
  const incomplete = rows.find(r=>!r.subject || !r.classes || !r.classes.length);
  if(incomplete) return { error: 'Every subject assignment needs a subject AND at least one class/arm ticked — fix or remove the incomplete row.' };
  const subjectAssignments = rows.map(r=>({subject:r.subject, classes:[...r.classes]}));
  const subjects = Array.from(new Set(subjectAssignments.map(a=>a.subject)));
  // Firebase custom-token claims must stay under 1000 bytes total once
  // minted (see staff-auth.js) — this is a generous early warning so the
  // Principal finds out here, not from the teacher's sign-in failing later.
  const approxSize = JSON.stringify(subjectAssignments).length + JSON.stringify(subjects).length;
  if(approxSize > 700) return { error: 'That is a lot of subject/class assignments for one login — split them across a second staff account, the same way big schools split one subject across several teachers.' };
  return { subjectAssignments, subjects };
}

// ── CREATE STAFF ACCOUNT ──
async function createStaffAccount() {
  const name = document.getElementById('cs-name').value.trim();
  const phone = document.getElementById('cs-phone').value.trim();
  const department = document.getElementById('cs-department')?.value || null;
  const cls = document.getElementById('cs-class').value;
  const linkedTeacherId = document.getElementById('cs-linked-teacher-id')?.value || null;

  if (!name) { showToast('Enter staff name'); return; }

  const roleError = validateTeachingRoles('cs');
  if (roleError) { showToast(roleError); return; }
  const roles = buildRolesArray('cs');
  if (!roles.length) { showToast('Select at least one role'); return; }
  if (roles.includes('hod') && !department) { showToast('Select a department for this HOD'); return; }
  if ((roles.includes('teacher') || roles.includes('year-tutor')) && !cls) { showToast('Select a class for this Class Teacher/Year Tutor'); return; }

  const assignPayload = buildAssignmentsPayload('cs');
  if (assignPayload.error) { showToast(assignPayload.error); return; }

  const schoolCode = getSchoolCode();
  const roleCode = primaryRoleCode(roles);

  // Atomic, per-role counter (see utils.js) — safe even if staff are revoked/
  // recreated later, unlike counting existing staffAccounts documents.
  let staffId;
  try {
    const num = await nextSchoolSequence(currentProfile.schoolId, 'staff_' + roleCode);
    staffId = `${schoolCode}-${roleCode}-${num}`;
  } catch (e) { showToast('Could not generate Staff ID: ' + e.message); return; }

  const pin = generateIndividualPin();

  const account = {
    name, phone,
    role: roles[0], roles, // `roles` array is the source of truth (see permissions.js can()/applyRoleNav()); `role` kept as roles[0] for older code paths
    pin,
    department: roles.includes('hod') ? department : null,
    linkedTeacherId: linkedTeacherId || null,
    classAssigned: cls,
    subjectAssignments: assignPayload.subjectAssignments,
    subjects: assignPayload.subjects,
    schoolId: currentProfile.schoolId,
    active: true,
    createdAt: new Date().toISOString(),
    createdBy: currentProfile.name || 'Principal',
    lastLogin: null
  };

  try {
    // Write the staff account under the school (this is what Firestore rules protect)
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('staffAccounts').doc(staffId).set(account);

    // Write a lightweight lookup index so login can find the school by Staff ID alone
    await db.collection('staffIdIndex').doc(staffId).set({ schoolId: currentProfile.schoolId });

    document.getElementById('cs-preview').style.display = 'block';
    document.getElementById('cs-preview-id').textContent = staffId;
    document.getElementById('cs-preview-class').textContent = cls || 'Not assigned';
    const pinEl = document.getElementById('cs-preview-pin');
    if (pinEl) pinEl.textContent = pin;

    showToast('Staff ID created: ' + staffId + ' · PIN: ' + pin);
    setTimeout(() => { if (confirm(`Share ${name}'s login details via WhatsApp?`)) shareStaffId(staffId, name); }, 400);

    ['cs-name','cs-phone'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('cs-mgmt-role').value = '';
    ['cs-role-teacher','cs-role-yeartutor','cs-role-hod'].forEach(id => { const el=document.getElementById(id); if(el) el.checked=false; });
    document.getElementById('cs-class').value = '';
    if (document.getElementById('cs-department')) document.getElementById('cs-department').value = '';
    if (document.getElementById('cs-linked-teacher-id')) document.getElementById('cs-linked-teacher-id').value = '';
    toggleDeptField('cs');
    onStaffClassChange('cs');
    initSubjectAssignments('cs', []);

    closeModal('create-staff-modal');
    renderStaffMgmt();

  } catch(e) { showToast('Error: ' + e.message); }
}

async function revokeStaffAccount(staffId, name) {
  if (!confirm(`Revoke ${name}'s access? They will not be able to sign in until reinstated.`)) return;
  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('staffAccounts').doc(staffId).update({ active: false, revokedAt: new Date().toISOString() });
    showToast(name + ' access revoked');
    loadAndRenderStaffAccounts();
  } catch(e) { showToast('Error: ' + e.message); }
}

async function reinstateStaff(staffId) {
  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('staffAccounts').doc(staffId).update({ active: true, revokedAt: null });
    showToast('Staff access reinstated');
    loadAndRenderStaffAccounts();
  } catch(e) { showToast('Error: ' + e.message); }
}

// ── CHANGE STAFF ROLE ──
// Reassigns an existing staff account's role (and the fields tied to it —
// department for HODs, class assignment, subjects) without touching their
// Staff ID, so they keep the same login credentials. The new role only takes
// effect on their next sign-in, since staff-auth.js mints a fresh custom
// token (reading the current `role` field from Firestore) each time someone
// logs in — an already-open session keeps its old permissions until they
// sign out and back in.
async function openChangeRoleModal(staffId) {
  const a = (schoolData.staffAccounts || []).find(x => x.id === staffId);
  if (!a) { showToast('Staff account not found'); return; }
  const roles = a.roles || [a.role || 'teacher'];
  const mgmtRoles = ['vp-academics','vp-admin','secretary','admin','bursar','exam-board'];
  document.getElementById('cr-staff-id').value = staffId;
  document.getElementById('cr-staff-name').textContent = a.name || 'Staff';
  document.getElementById('cr-mgmt-role').value = mgmtRoles.find(r=>roles.includes(r)) || '';
  document.getElementById('cr-role-teacher').checked = roles.includes('teacher');
  document.getElementById('cr-role-yeartutor').checked = roles.includes('year-tutor');
  document.getElementById('cr-role-hod').checked = roles.includes('hod');
  document.getElementById('cr-department').value = a.department || '';
  document.getElementById('cr-class').value = a.classAssigned || '';
  toggleDeptField('cr');

  // Existing accounts already saved with subjectAssignments use those as-is;
  // older accounts only have the flat `subjects` list, so best-effort
  // upgrade them into the new shape as a starting point (see
  // legacyMigrateAssignments() above) — nothing is written until Save.
  const existingAssignments = Array.isArray(a.subjectAssignments) && a.subjectAssignments.length
    ? a.subjectAssignments
    : legacyMigrateAssignments(Array.isArray(a.subjects) ? a.subjects : [], a.classAssigned || '');

  const cls = a.classAssigned || '';
  const isPrimary = cls.startsWith('Primary');
  const field = document.getElementById('cr-primary-allsubj-field');
  const checkbox = document.getElementById('cr-primary-allsubj');
  const wrap = document.getElementById('cr-subject-assignments-wrap');
  if (field) field.style.display = isPrimary ? '' : 'none';
  if (isPrimary && checkbox) {
    const looksAll = await looksLikeAllPrimarySubjects(existingAssignments, cls);
    checkbox.checked = looksAll;
    if (wrap) wrap.style.display = looksAll ? 'none' : '';
  } else if (checkbox) {
    checkbox.checked = false;
    if (wrap) wrap.style.display = '';
  }
  initSubjectAssignments('cr', existingAssignments);

  openModal('change-role-modal');
}

async function saveStaffRoleChange() {
  const staffId = document.getElementById('cr-staff-id').value;
  if (!staffId) { showToast('No staff member selected'); return; }

  const roleError = validateTeachingRoles('cr');
  if (roleError) { showToast(roleError); return; }
  const roles = buildRolesArray('cr');
  if (!roles.length) { showToast('Select at least one role'); return; }

  const department = document.getElementById('cr-department')?.value || null;
  const classAssigned = document.getElementById('cr-class').value;
  if (roles.includes('hod') && !department) { showToast('Select a department for this HOD'); return; }
  if ((roles.includes('teacher') || roles.includes('year-tutor')) && !classAssigned) { showToast('Select a class for this Class Teacher/Year Tutor'); return; }

  const assignPayload = buildAssignmentsPayload('cr');
  if (assignPayload.error) { showToast(assignPayload.error); return; }

  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('staffAccounts').doc(staffId)
      .update({
        role: roles[0], roles, // `roles` MUST stay in sync with `role` — staff-auth.js prefers `roles` when present, so a stale array here would silently keep granting the OLD permissions after a "change role"
        department: roles.includes('hod') ? department : null,
        classAssigned,
        subjectAssignments: assignPayload.subjectAssignments,
        subjects: assignPayload.subjects,
        roleChangedAt: new Date().toISOString(),
        roleChangedBy: currentProfile.name || 'Principal'
      });
    const acct = (schoolData.staffAccounts || []).find(x => x.id === staffId);
    if (acct) { acct.role = roles[0]; acct.roles = roles; acct.department = roles.includes('hod') ? department : null; acct.classAssigned = classAssigned; acct.subjectAssignments = assignPayload.subjectAssignments; acct.subjects = assignPayload.subjects; }
    closeModal('change-role-modal');
    showToast('Role updated — takes effect the next time they sign in.');
    loadAndRenderStaffAccounts();
  } catch(e) { showToast('Error: ' + e.message); }
}
