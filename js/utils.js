// Safe localStorage wrapper — some mobile browsers (WhatsApp/Facebook in-app
// browsers, Safari Private Mode) block or throw on localStorage access.
// Without this, the very first localStorage call below would crash the
// entire script before anything renders, with no visible error.
const safeStorage = {
  _mem: {},
  getItem(k) { try { return localStorage.getItem(k); } catch(e) { return this._mem[k] || null; } },
  setItem(k,v) { try { localStorage.setItem(k,v); } catch(e) { this._mem[k] = v; } },
  removeItem(k) { try { localStorage.removeItem(k); } catch(e) { delete this._mem[k]; } }
};

window.addEventListener('error', function(e) {
  const ls = document.getElementById('loading-screen');
  if (ls) {
    ls.innerHTML = '<div style="background:#fff;color:#dc2626;padding:24px;border-radius:12px;max-width:90%;font-family:monospace;font-size:13px;text-align:left;white-space:pre-wrap;word-break:break-word;"><strong style="display:block;margin-bottom:10px;font-size:15px;">⚠️ SchoolTrack failed to load</strong>' +
      'Error: ' + e.message + '\n' +
      'File: ' + (e.filename||'inline') + '\n' +
      'Line: ' + e.lineno + ', Col: ' + e.colno + '\n\n' +
      'Please screenshot this and send it to Dominic for debugging.</div>';
    ls.style.display = 'flex';
  }
});
'use strict';

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error((label||'Request')+' timed out after '+(ms/1000)+'s. Check your internet connection and try again.')), ms))
  ]);
}

function todayKey(){return new Date().toISOString().split('T')[0];}

function switchScreen(name,btn){
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
  document.querySelectorAll('.sidebar-item').forEach(b=>b.classList.remove('active'));
  const s=document.getElementById('screen-'+name);if(s)s.classList.add('active');if(btn)btn.classList.add('active');
  document.getElementById('topbar-title').textContent=TITLES[name]||name;
  const am={students:'+ Enrol',teachers:'+ Add Teacher'};
  const ab=document.getElementById('topbar-action-btn');
  if(am[name]){ab.style.display='block';ab.textContent=am[name];}else{ab.style.display='none';}
  render();if(name==='subjects')renderSubjects();if(name==='enrol')resetEnrolWizard();if(name==='results'&&typeof scopeResultsClassPicker==='function')scopeResultsClassPicker();if(name==='timetable'&&typeof renderTimetableScreen==='function')renderTimetableScreen();
  if(window.innerWidth<769){document.getElementById('sidebar').classList.remove('mobile-open');const ov=document.getElementById('sidebar-overlay');if(ov)ov.classList.remove('visible');}
}

function toggleSidebar(){
  const s=document.getElementById('sidebar'),m=document.getElementById('main-area');
  if(window.innerWidth>=769){
    s.classList.toggle('mini');
    m.classList.toggle('mini-margin');
  } else {
    s.classList.toggle('mobile-open');
    let ov=document.getElementById('sidebar-overlay');
    if(!ov){ov=document.createElement('div');ov.id='sidebar-overlay';ov.className='sidebar-overlay';ov.onclick=function(){document.getElementById('sidebar').classList.remove('mobile-open');ov.classList.remove('visible');};document.body.appendChild(ov);}
    ov.classList.toggle('visible',s.classList.contains('mobile-open'));
  }
}
function initials(f='',l=''){return((f[0]||'')+(l[0]||'')).toUpperCase()||'?';}

// UTILS
function openModal(id){document.getElementById(id).classList.add('open');}
function closeModal(id){document.getElementById(id).classList.remove('open');}
function showToast(msg){const t=document.getElementById('toast');if(!t){console.warn('Toast element missing:',msg);return;}t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2800);}
function setSyncStatus(s){const dot=document.getElementById('sync-dot'),lbl=document.getElementById('sync-label');if(s==='ok'){dot.className='sync-dot ok';lbl.textContent='Synced';}else if(s==='err'){dot.className='sync-dot err';lbl.textContent='Offline';}else{dot.className='sync-dot';lbl.textContent='Connecting...';}}
document.querySelectorAll('.modal-overlay').forEach(o=>o.addEventListener('click',e=>{if(e.target===o)o.classList.remove('open');}));

function getGrade(score) {
  if(score >= 70) return {grade:'A', cls:'grade-A'};
  if(score >= 60) return {grade:'B', cls:'grade-B'};
  if(score >= 50) return {grade:'C', cls:'grade-C'};
  if(score >= 45) return {grade:'D', cls:'grade-D'};
  return {grade:'F', cls:'grade-F'};
}

// ══ SCHOOL-SCOPED ID GENERATION ══
// Every school gets a short code from its own name, and admission numbers /
// Student IDs / Staff IDs are all built as SCHOOLCODE-... so two different
// schools never produce the same-looking ID, and each school's own numbers
// are guaranteed unique to that school (see nextSchoolSequence below).
function getSchoolCode() {
  const name = schoolData.settings?.name || 'SCH';
  return name.replace(/[^A-Z]/gi,'').toUpperCase().slice(0,3) || 'SCH';
}

// Atomic, per-school, per-purpose sequence counter. Backed by a Firestore
// transaction (not a client-side count of existing documents), so it stays
// correct even if: two staff enrol students/create staff accounts at the same
// moment, or records get deleted later (a plain "count existing docs + 1"
// approach would eventually re-issue a number that's already in use).
// counterKey examples: 'student', 'admission_2026', 'staff_bur'.
async function nextSchoolSequence(schoolId, counterKey, pad=4) {
  const ref = db.collection('schools').doc(schoolId).collection('counters').doc(counterKey);
  const next = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const current = snap.exists ? (snap.data().value || 0) : 0;
    const n = current + 1;
    tx.set(ref, { value: n, updatedAt: new Date().toISOString() }, { merge: true });
    return n;
  });
  return String(next).padStart(pad, '0');
}
