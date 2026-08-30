// Tracks whichever student object (portal OR staff-viewed) is currently
// backing #report-card-printable, purely so downloadReportCard() can name
// the PDF file — everything else about the two callers is identical.
let _activeReportCardStudent = null;

function renderPortalReportCard() {
  _activeReportCardStudent = _portalStudent;
  document.getElementById('student-portal-content').innerHTML = buildReportCardHtml(_portalStudent);
}

// Extracted from the old renderPortalReportCard() so the exact same markup
// can be reused for the STAFF-facing report card preview (see
// renderStaffReportCardTab() in students.js) — Principal/VP Academics/Exam
// Board reviewing ANY student, or a Class Teacher reviewing their own class,
// before a report card is printed and handed out. `s` must be shaped like
// _portalStudent: the base student fields plus __school/__fees/__results/
// __feePayments/__classFeeStructures/__attendance (see getStaffReportCardData
// below for how the staff side builds this from already-cached schoolData).
function buildReportCardHtml(s) {
  const school = s.__school || {};
  const att = s.__attendance || { presentDays:0, lateDays:0, absentDays:0, totalDays:0 };
  const attRate = att.totalDays ? Math.round((att.presentDays / att.totalDays) * 100) : null;
  const punctualityFlag = att.totalDays >= 5 && (att.lateDays / att.totalDays) > 0.3;

  // Group results by term then subject — each entry keeps the full
  // 1st CA (/20) + 2nd CA (/20) + Exam (/60) = Term Total (/100) breakdown.
  const termResults = { first: {}, second: {}, third: {} };
  (s.__results || []).forEach(r => {
    if (!termResults[r.term]) termResults[r.term] = {};
    const ca1 = typeof r.ca1==='number' ? r.ca1 : null;
    const ca2 = typeof r.ca2==='number' ? r.ca2 : null;
    const exam = typeof r.exam==='number' ? r.exam : null;
    const total = typeof r.total==='number' ? r.total : ((ca1===null && ca2===null && exam===null) ? null : (ca1||0)+(ca2||0)+(exam||0));
    termResults[r.term][r.subject] = { ca1, ca2, exam, total };
  });

  // Itemized fee status per term, built from this student's class fee structure
  // + their recorded feePayments (per fee-type line, not just a lump total)
  const studentClass = baseClassLevel(s.class);
  const termsFee = ['first','second','third'].map(term => {
    const structure = (s.__classFeeStructures||{})[feeStructureId(studentClass, term)] || null;
    const paidByType = {};
    (s.__feePayments||[]).filter(p=>p.term===term).forEach(p=>{
      paidByType[p.feeTypeId] = (paidByType[p.feeTypeId]||0) + (parseFloat(p.amount)||0);
    });
    const items = (structure?.items||[]).map(item => {
      const paid = paidByType[item.feeTypeId] || 0;
      return { ...item, paid, balance: Math.max(0, item.amount-paid) };
    });
    const expected = structure?.totalAmount || 0;
    const paid = items.reduce((sum,i)=>sum+i.paid,0);
    const status = expected===0 ? 'owing' : paid>=expected ? 'paid' : paid>0 ? 'partial' : 'owing';
    return { term, items, paid, expected, status };
  });

  return `
    <div id="report-card-printable">
      <!-- Keeps each section from being sliced across a page break when
           html2pdf.js paginates this into a multi-page PDF — see
           downloadReportCard() below. No effect on normal screen display. -->
      <style>#report-card-printable .card,#report-card-printable .two-col{page-break-inside:avoid;break-inside:avoid;}</style>
      <!-- Header -->
      <div style="background:var(--sur);border:1px solid var(--bor);border-radius:var(--r);padding:20px;margin:16px 0;text-align:center;box-shadow:var(--shadow);">
        <div style="font-size:11px;font-weight:700;color:var(--navy-light);text-transform:uppercase;letter-spacing:.08em;margin-bottom:4px;">${school.lga||''}, ${school.state||''}</div>
        <div style="font-size:20px;font-weight:800;color:var(--navy);">${school.name || 'School'}</div>
        <div style="font-size:12px;color:var(--tx3);margin-top:2px;">Student Report Card</div>
      </div>

      <!-- Student info -->
      <div class="card">
        <div class="card-body" style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
          <div class="avatar lg">${initials(s.firstName,s.lastName)}</div>
          <div style="flex:1;min-width:200px;">
            <div style="font-size:18px;font-weight:800;color:var(--tx);">${s.firstName} ${s.lastName}</div>
            <div style="font-size:12px;color:var(--tx3);margin-top:2px;">${s.class} · Admission No: ${s.admNo} · ${_activeSession}</div>
          </div>
          <button class="btn-sm btn-navy" style="color:#fff;" onclick="downloadReportCard()">⬇ Download PDF</button>
        </div>
      </div>

      <!-- Attendance / punctuality -->
      <div class="card">
        <div class="card-header"><span class="card-title">📋 Attendance &amp; Punctuality</span></div>
        <div class="card-body">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;margin-bottom:10px;">
            <div class="metric-card a-blue" style="margin:0;"><div class="metric-label">Days Present</div><div class="metric-value" style="font-size:20px;">${att.presentDays}</div></div>
            <div class="metric-card a-red" style="margin:0;"><div class="metric-label">Days Absent</div><div class="metric-value" style="font-size:20px;">${att.absentDays}</div></div>
            <div class="metric-card a-gold" style="margin:0;"><div class="metric-label">Days Late</div><div class="metric-value" style="font-size:20px;">${att.lateDays}</div></div>
            <div class="metric-card a-green" style="margin:0;"><div class="metric-label">Attendance Rate</div><div class="metric-value" style="font-size:20px;">${attRate!==null?attRate+'%':'—'}</div></div>
          </div>
          ${punctualityFlag ? '<div style="background:#fef3c7;border:1px solid #fbbf24;border-radius:var(--rs);padding:10px 14px;font-size:12px;color:#92400e;">⚠️ This student has been consistently late this term — over 30% of recorded school days.</div>' : ''}
        </div>
      </div>

      <!-- Academic scores -->
      <div class="card">
        <div class="card-header"><span class="card-title">📝 Academic Performance</span></div>
        <div class="card-body">
          ${['first','second','third'].map(term => {
            const scores = termResults[term] || {};
            const entries = Object.entries(scores);
            if (!entries.length) return '';
            const totals = entries.map(([,v])=>v.total).filter(x=>x!==null);
            const avg = totals.length ? Math.round(totals.reduce((a,b)=>a+b,0) / totals.length) : null;
            const showFirst = term !== 'first';
            const showSecond = term === 'third';
            return `<div style="margin-bottom:16px;">
              <div style="font-size:13px;font-weight:700;color:var(--tx);margin-bottom:8px;display:flex;align-items:center;gap:10px;">
                ${{first:'First Term',second:'Second Term',third:'Third Term'}[term]}
                ${avg!==null?`<span class="score-grade ${getGrade(avg).cls}">${avg}% avg — ${getGrade(avg).grade}</span>`:''}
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
                    ${entries.map(([sub,v]) => {
                      const firstTotal = showFirst ? (termResults.first[sub]?.total ?? null) : null;
                      const secondTotal = showSecond ? (termResults.second[sub]?.total ?? null) : null;
                      let subAvg = null, subGrade = null;
                      if(term==='third'){
                        const subTotals = [firstTotal, secondTotal, v.total].filter(x=>x!==null);
                        subAvg = subTotals.length ? Math.round(subTotals.reduce((a,b)=>a+b,0)/subTotals.length) : null;
                        subGrade = subAvg!==null ? getGrade(subAvg) : null;
                      }
                      return `<tr>
                        <td style="font-weight:600;">${sub}</td>
                        <td>${v.ca1??'—'}</td>
                        <td>${v.ca2??'—'}</td>
                        <td>${v.exam??'—'}</td>
                        <td style="font-weight:700;">${v.total!==null?v.total:'—'}</td>
                        ${showFirst?`<td style="color:var(--tx3);">${firstTotal!==null?firstTotal:'—'}</td>`:''}
                        ${showSecond?`<td style="color:var(--tx3);">${secondTotal!==null?secondTotal:'—'}</td>`:''}
                        ${term==='third'?`<td style="font-weight:700;">${subAvg!==null?subAvg+'%':'—'}</td><td>${subGrade?`<span class="score-grade ${subGrade.cls}">${subGrade.grade}</span>`:'—'}</td>`:''}
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>`;
          }).join('') || '<div style="color:var(--tx3);font-size:13px;">No scores recorded yet.</div>'}
        </div>
      </div>

      <!-- Health, sports, excursions -->
      <div class="two-col">
        <div class="card">
          <div class="card-header"><span class="card-title">🏥 Medical &amp; Health</span></div>
          <div class="card-body">
            <p style="font-size:13px;color:var(--tx2);line-height:1.6;">${s.medical || 'No medical notes on file.'}</p>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><span class="card-title">⚽ Sports &amp; Activities</span></div>
          <div class="card-body">
            ${(s.sportsActivities && s.sportsActivities.length)
              ? s.sportsActivities.map(a => `<div class="info-row"><span class="info-label">${a.event||'Activity'}</span><span class="info-val">${a.position||'Participated'}</span></div>`).join('')
              : '<p style="font-size:13px;color:var(--tx3);">No sports activity recorded this term.</p>'}
          </div>
        </div>
      </div>

      <!-- Excursions -->
      <div class="card">
        <div class="card-header"><span class="card-title">🚌 Excursions &amp; Field Trips</span></div>
        <div class="card-body">
          ${(s.excursions && s.excursions.length)
            ? s.excursions.map(e => `<div class="info-row"><span class="info-label">${e.name||'Trip'}</span><span class="info-val">${e.note||'Attended'}</span></div>`).join('')
            : '<p style="font-size:13px;color:var(--tx3);">No excursions recorded this term.</p>'}
        </div>
      </div>

      <!-- Conduct & comments -->
      <div class="card">
        <div class="card-header"><span class="card-title">💬 Conduct &amp; Remarks</span></div>
        <div class="card-body">
          <div class="info-row"><span class="info-label">Conduct rating</span><span class="info-val">${s.conduct || 'Not yet rated'}</span></div>
          <div class="divider"></div>
          <div style="margin-bottom:10px;">
            <div style="font-size:12px;font-weight:700;color:var(--tx2);margin-bottom:4px;">Class Teacher's Comment</div>
            <p style="font-size:13px;color:var(--tx2);line-height:1.6;">${s.teacherComment || 'No comment recorded yet.'}</p>
          </div>
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--tx2);margin-bottom:4px;">Principal's Comment</div>
            <p style="font-size:13px;color:var(--tx2);line-height:1.6;">${s.principalComment || 'No comment recorded yet.'}</p>
          </div>
        </div>
      </div>

      <!-- Fees -->
      <div class="card">
        <div class="card-header"><span class="card-title">💰 Fee Status</span></div>
        <div class="card-body">
          <div style="display:flex;flex-direction:column;gap:14px;">
            ${termsFee.map(({term,items,paid,expected,status}) => `
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--bor);">
                <span style="font-size:13px;font-weight:700;color:var(--tx);">${{first:'First Term',second:'Second Term',third:'Third Term'}[term]}</span>
                <span class="fee-${status}">${status==='paid'?'Fully Paid':status==='partial'?'Partial':expected===0?'No Structure Set':'Not Paid'}</span>
              </div>
              ${items.length?`<div style="display:flex;flex-direction:column;gap:4px;margin-top:6px;">
                ${items.map(item=>`<div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;">
                  <span style="color:var(--tx2);">${item.feeTypeName}</span>
                  <span style="color:${item.balance>0?'var(--red)':'var(--green)'};font-weight:600;">₦${item.paid.toLocaleString()} / ₦${item.amount.toLocaleString()}</span>
                </div>`).join('')}
                <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;padding-top:4px;border-top:1px dashed var(--bor);margin-top:2px;">
                  <span>Total</span><span>₦${paid.toLocaleString()} / ₦${expected.toLocaleString()}</span>
                </div>
              </div>`:'<div style="font-size:12px;color:var(--tx3);margin-top:4px;">No fee structure set for this class yet.</div>'}
            </div>`).join('')}
          </div>
        </div>
      </div>
    </div>`;
}

// 1st CA Report Sheet — a much lighter mid-term slip, NOT the full termly
// report card. Nigerian schools hand these out around the middle of the
// term so parents can see how a child is doing before the term total exists
// (2nd CA and Exam haven't happened yet). Just subject + 1st CA (/20), read
// live off getScoreParts()/schoolData.results — the same cache the class
// Results screen writes to and that Firestore keeps synced in real time —
// so a subject teacher entering a score there shows up here immediately,
// no separate save step. Uses the app's global _activeTerm (same term
// selector as the class Results/Reports screens) since every term has its
// own 1st CA checkpoint, not just "first term" of the session.
function buildCA1SheetHtml(s) {
  const school = s.__school || {};
  const term = (typeof _activeTerm !== 'undefined' && _activeTerm) || 'first';
  const termLabel = { first: 'First Term', second: 'Second Term', third: 'Third Term' }[term];
  const level = typeof baseClassLevel === 'function' ? baseClassLevel(s.class) : s.class;
  const subjects = (typeof SSS_CLASSES !== 'undefined' && SSS_CLASSES.includes(level) && Array.isArray(s.subjects) && s.subjects.length)
    ? s.subjects
    : Object.keys((typeof getCurriculumForLevel === 'function' ? getCurriculumForLevel(level) : {}) || {});

  const rows = subjects.map(sub => {
    const subjectKey = sub.replace(/\s/g, '_');
    const parts = typeof getScoreParts === 'function' ? getScoreParts(s.id, term, subjectKey) : { ca1: null };
    return { sub, ca1: parts.ca1 };
  });
  const entered = rows.filter(r => r.ca1 !== null);
  const avg = entered.length ? Math.round(entered.reduce((a, r) => a + r.ca1, 0) / entered.length) : null;

  return `
    <div id="report-card-printable">
      <style>#report-card-printable .card{page-break-inside:avoid;break-inside:avoid;}</style>
      <div style="background:var(--sur);border:1px solid var(--bor);border-radius:var(--r);padding:20px;margin:16px 0;text-align:center;box-shadow:var(--shadow);">
        <div style="font-size:11px;font-weight:700;color:var(--navy-light);text-transform:uppercase;letter-spacing:.08em;margin-bottom:4px;">${school.lga || ''}, ${school.state || ''}</div>
        <div style="font-size:20px;font-weight:800;color:var(--navy);">${school.name || 'School'}</div>
        <div style="font-size:12px;color:var(--tx3);margin-top:2px;">1st CA Report Sheet — ${termLabel}</div>
      </div>

      <div class="card">
        <div class="card-body" style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
          <div class="avatar lg">${initials(s.firstName, s.lastName)}</div>
          <div style="flex:1;min-width:200px;">
            <div style="font-size:18px;font-weight:800;color:var(--tx);">${s.firstName} ${s.lastName}</div>
            <div style="font-size:12px;color:var(--tx3);margin-top:2px;">${s.class} · Admission No: ${s.admNo} · ${(typeof _activeSession !== 'undefined' && _activeSession) || ''}</div>
          </div>
          <button class="btn-sm btn-navy" style="color:#fff;" onclick="downloadReportCard('1stCASheet')">⬇ Download PDF</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">📋 ${termLabel} — 1st CA</span></div>
        <div class="card-body">
          ${rows.length ? `
          <div style="overflow-x:auto;">
            <table class="data-table" style="min-width:360px;">
              <thead><tr><th>Subject</th><th>1st CA <span style="font-weight:400;">/20</span></th></tr></thead>
              <tbody>
                ${rows.map(r => `<tr><td style="font-weight:600;">${r.sub}</td><td style="font-weight:700;">${r.ca1 ?? '—'}</td></tr>`).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:flex;justify-content:space-between;margin-top:14px;padding-top:10px;border-top:1px dashed var(--bor);font-size:13px;">
            <span style="color:var(--tx3);">${entered.length} of ${rows.length} subject(s) recorded</span>
            <span style="font-weight:700;">${avg !== null ? 'Average: ' + avg + '/20' : ''}</span>
          </div>` : '<div style="color:var(--tx3);font-size:13px;">No subjects configured for this class yet.</div>'}
        </div>
      </div>
    </div>`;
}

// Builds the SAME __fees/__results/__feePayments/__classFeeStructures/
// __attendance/__school shape loginStudent() builds for the parent portal,
// but from data staff sessions already have cached (schoolData — kept live
// by startListener() in main.js) instead of a fresh set of Firestore reads.
// Only the per-class attendance history needs its own fetch (not part of
// loadSchoolData()'s always-on sync — same one-off pattern used elsewhere,
// e.g. loadTimetableData()). Used by the "🖨️ Report Card" and "📋 1st CA
// Sheet" tabs on the staff-facing student profile (see students.js).
async function getStaffReportCardData(studentId) {
  const base = schoolData.students?.[studentId];
  if (!base) throw new Error('Student not found');
  const s = { id: studentId, ...base };
  s.__school = schoolData.settings || {};
  s.__fees = (schoolData.fees || []).filter(f => f.studentId === studentId);
  s.__results = Object.values(schoolData.results || {}).filter(r => r.studentId === studentId);
  s.__feePayments = (schoolData.feePayments || []).filter(p => p.studentId === studentId);
  s.__classFeeStructures = schoolData.classFeeStructures || {};

  let presentDays = 0, lateDays = 0, absentDays = 0, totalDays = 0;
  try {
    const armKey = (base.class || '').replace(/ /g, '_');
    const attSnap = await db.collection('schools').doc(currentProfile.schoolId)
      .collection('classAttendance')
      .where(firebase.firestore.FieldPath.documentId(), '>=', armKey + '_')
      .where(firebase.firestore.FieldPath.documentId(), '<', armKey + '_')
      .get();
    attSnap.forEach(doc => {
      const rec = doc.data();
      if (rec[studentId]) {
        totalDays++;
        if (rec[studentId] === 'present') presentDays++;
        else if (rec[studentId] === 'late') lateDays++;
        else if (rec[studentId] === 'absent') absentDays++;
      }
    });
  } catch (e) { /* best-effort — report card still shows without attendance if this fails */ }
  s.__attendance = { presentDays, lateDays, absentDays, totalDays };

  return s;
}

// Portal view switching — the student/parent portal used to only ever show
// the report card, with no way to reach the Learning Hub (which the
// marketing homepage promises to "every student enrolled") or a school
// handbook. Three tabs now share the same content area.
let _portalView = 'report';
function renderStudentPortal(){
  _portalView = 'report';
  renderPortalView();
}
function renderPortalView(){
  if(_portalView==='learn') renderPortalLearningHub();
  else if(_portalView==='handbook') renderPortalHandbook();
  else renderPortalReportCard();
  const tabs=document.getElementById('portal-nav-tabs');
  if(tabs) Array.from(tabs.children).forEach(b=>b.classList.toggle('active', b.dataset.view===_portalView));
}
function showPortalView(view){
  _portalView = view;
  renderPortalView();
  window.scrollTo(0,0);
}

function renderPortalLearningHub(){
  const el = document.getElementById('student-portal-content');
  el.innerHTML = `
    <div class="learn-hero" style="margin:16px 0;">
      <div style="font-size:11px;font-weight:700;color:var(--gold);text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px;">Free for every registered student</div>
      <div style="font-family:var(--font-serif);font-size:24px;color:#fff;margin-bottom:8px;">Learning Hub 🧠</div>
      <div style="font-size:13px;color:rgba(255,255,255,.7);line-height:1.7;max-width:560px;">Free learning tools, an AI tutor and past questions — no data cost, no textbooks needed.</div>
    </div>
    <div class="learn-grid">
      <div class="learn-card" onclick="openLearningTool('khanacademy')"><div class="learn-card-icon">📐</div><div class="learn-card-title">Khan Academy</div><div class="learn-card-sub">Maths, Science, English — free forever</div></div>
      <div class="learn-card" onclick="openLearningTool('pastquestions')"><div class="learn-card-icon">📚</div><div class="learn-card-title">Past Questions</div><div class="learn-card-sub">WAEC &amp; NECO 2010–2024</div></div>
      <div class="learn-card" onclick="document.getElementById('portal-ai-tutor-section').style.display='block';document.getElementById('portal-ai-tutor-section').scrollIntoView({behavior:'smooth'});"><div class="learn-card-icon">🤖</div><div class="learn-card-title">AI Tutor</div><div class="learn-card-sub">Ask any question, get an explanation</div></div>
      <div class="learn-card" onclick="openLearningTool('library')"><div class="learn-card-icon">📖</div><div class="learn-card-title">Digital Library</div><div class="learn-card-sub">Free books and reading materials</div></div>
      <div class="learn-card" onclick="openLearningTool('youtube')"><div class="learn-card-icon">▶️</div><div class="learn-card-title">Video Lessons</div><div class="learn-card-sub">Curated curriculum videos</div></div>
      <div class="learn-card" onclick="openLearningTool('games')"><div class="learn-card-icon">🎮</div><div class="learn-card-title">Math Games</div><div class="learn-card-sub">Learn through interactive play</div></div>
    </div>
    <div class="card" id="portal-ai-tutor-section" style="display:none;margin-top:16px;">
      <div class="card-header"><span class="card-title">🤖 AI Tutor — ask anything</span><button class="btn-sm btn-outline" onclick="document.getElementById('portal-ai-tutor-section').style.display='none'">Close</button></div>
      <div class="card-body">
        <div id="portal-ai-tutor-messages" style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;margin-bottom:14px;min-height:80px;">
          <div class="ai-msg-bot">👋 Hello! Ask me to explain any topic — Maths, English, Science, Social Studies, or anything from your school syllabus.</div>
        </div>
        <div style="display:flex;gap:8px;">
          <input type="text" id="portal-ai-tutor-input" placeholder="e.g. Explain photosynthesis simply..." style="flex:1;" onkeydown="if(event.key==='Enter')sendPortalTutorMessage()">
          <button onclick="sendPortalTutorMessage()" class="btn-sm btn-navy" style="color:#fff;padding:10px 18px;">Ask →</button>
        </div>
      </div>
    </div>`;
}

let _portalTutorHistory = [];
async function sendPortalTutorMessage(){
  const input=document.getElementById('portal-ai-tutor-input'),text=input.value.trim();if(!text)return;input.value='';
  const msgs=document.getElementById('portal-ai-tutor-messages');
  msgs.innerHTML+=`<div class="ai-msg-user" style="align-self:flex-end;">${text}</div>`;
  msgs.innerHTML+=`<div id="portal-tutor-thinking" class="ai-msg-bot" style="color:var(--tx3);">Thinking...</div>`;
  msgs.scrollTop=msgs.scrollHeight;_portalTutorHistory.push({role:'user',content:text});
  try{
    const res=await fetch('https://fishtrackpro.netlify.app/.netlify/functions/ai-chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({system:'You are a friendly, patient school teacher AI tutor for Nigerian primary and secondary school students. Explain concepts simply and clearly in Nigerian English. Keep answers concise — 3-5 sentences unless more is needed.',messages:_portalTutorHistory.slice(-8)})});
    const data=await res.json();const reply=data.content?.[0]?.text||'Sorry, could not get a response. Try again.';
    _portalTutorHistory.push({role:'assistant',content:reply});document.getElementById('portal-tutor-thinking')?.remove();
    msgs.innerHTML+=`<div class="ai-msg-bot">${reply}</div>`;msgs.scrollTop=msgs.scrollHeight;
  }catch(e){
    document.getElementById('portal-tutor-thinking')?.remove();
    msgs.innerHTML+=`<div class="ai-msg-bot">Sorry, I couldn't connect. Please try again.</div>`;
  }
}

// School/Student Handbook — link-based (not upload-based) so it works without
// Firebase Storage/Blaze plan. The Principal pastes a link (Google Drive,
// Dropbox, etc.) via editHandbookUrl() in the Reports screen; it's stored as
// schools/{schoolId}.handbookUrl and flows through to the portal since
// _portalStudent.__school is the full school doc (see auth.js loginStudent).
function renderPortalHandbook(){
  const el = document.getElementById('student-portal-content');
  const url = _portalStudent?.__school?.handbookUrl;
  el.innerHTML = `
    <div class="card" style="margin-top:16px;">
      <div class="card-header"><span class="card-title">📖 School / Student Handbook</span></div>
      <div class="card-body">
        ${url
          ? `<p style="font-size:13px;color:var(--tx2);line-height:1.6;margin-bottom:14px;">School rules, code of conduct, term calendar and other important documents from your school.</p><a href="${url}" target="_blank" rel="noopener" class="btn-sm btn-navy" style="color:#fff;display:inline-block;text-decoration:none;">📄 Open Handbook →</a>`
          : `<div class="empty-state"><div class="empty-icon">📖</div><div class="empty-title">No handbook shared yet</div><div class="empty-sub">Your school hasn't added a handbook link yet. Check back later or ask your Principal.</div></div>`}
      </div>
    </div>`;
}

// Generates an actual downloadable .pdf file from the live report card DOM,
// using html2pdf.js (bundles html2canvas + jsPDF — loaded via CDN in
// index.html). Renders straight from #report-card-printable as it's
// currently displayed, so it automatically picks up the app's real styling
// (CSS custom properties etc.) instead of the old approach's hand-duplicated
// stylesheet in a disconnected popup window. Falls back to the browser print
// dialog if html2pdf failed to load (e.g. CDN blocked on a restrictive
// network) so the feature still works, just less polished.
// Shared by the parent portal AND the staff-facing report card/CA1 sheet
// previews (see students.js) — all three just point #report-card-printable
// at different content and set _activeReportCardStudent before calling this.
// `label` distinguishes the filename ("ReportCard" vs "1stCASheet").
function downloadReportCard(label) {
  const el = document.getElementById('report-card-printable');
  if (!el) return;

  if (typeof html2pdf === 'undefined') {
    showToast('PDF generator unavailable — using print dialog instead.');
    window.print();
    return;
  }

  const btn = el.querySelector('button');
  const originalLabel = btn ? btn.textContent : null;
  if (btn) { btn.disabled = true; btn.textContent = 'Generating PDF...'; btn.style.display = 'none'; }

  const src = _activeReportCardStudent || _portalStudent;
  const first = (src?.firstName || 'Student').replace(/[^a-z0-9]+/gi, '_');
  const last = (src?.lastName || '').replace(/[^a-z0-9]+/gi, '_');
  const filename = `${first}_${last}_${label||'ReportCard'}_${_activeSession || ''}.pdf`.replace(/_+/g, '_').replace(/_\.pdf$/, '.pdf');

  const opt = {
    margin: [10, 8, 10, 8],
    filename,
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
    pagebreak: { mode: ['css', 'legacy'] }
  };

  html2pdf().set(opt).from(el).save()
    .then(() => showToast('Report card downloaded ✓'))
    .catch(() => showToast('Could not generate PDF — please try again.'))
    .finally(() => { if (btn) { btn.disabled = false; btn.textContent = originalLabel; btn.style.display = ''; } });
}

// REPORTS
function renderReports(){
  const students=Object.values(schoolData.students),att=schoolData.attendance||{},expenses=schoolData.expenses||[];
  const byClass={};students.forEach(s=>{byClass[s.class]=(byClass[s.class]||0)+1;});
  const present=Object.values(att).filter(v=>v==='present').length,pct=students.length?Math.round(present/students.length*100):0;
  // Total fees collected across all terms/classes, via the fee module's
  // feePayments collection (the old flat `fees` collection is no longer
  // written to — see js/finance.js).
  const totalFees=(schoolData.feePayments||[]).reduce((s,p)=>s+(parseFloat(p.amount)||0),0),totalExp=expenses.reduce((s,e)=>s+(parseFloat(e.amount)||0),0);
  document.getElementById('reports-content').innerHTML=`
    <div class="metric-grid">
      <div class="metric-card a-blue"><div class="metric-label">Total Enrolment</div><div class="metric-value">${students.length}</div></div>
      <div class="metric-card a-green"><div class="metric-label">Attendance Today</div><div class="metric-value">${pct}%</div></div>
      <div class="metric-card a-gold"><div class="metric-label">Fees Collected</div><div class="metric-value" style="font-size:20px;">₦${totalFees.toLocaleString()}</div></div>
      <div class="metric-card a-red"><div class="metric-label">Total Expenses</div><div class="metric-value" style="font-size:20px;">₦${totalExp.toLocaleString()}</div></div>
    </div>
    <div class="two-col">
      <div class="card"><div class="card-header"><span class="card-title">🎓 Enrolment by class</span></div><div class="card-body">${Object.entries(byClass).sort((a,b)=>b[1]-a[1]).map(([c,n])=>`<div class="progress-row"><div class="progress-lbl"><span style="font-weight:600;">${c}</span><span>${n} students</span></div><div class="progress-track"><div class="progress-fill2" style="width:${Math.round(n/(students.length||1)*100)}%;background:var(--navy-light);"></div></div></div>`).join('')||'<div style="color:var(--tx3);font-size:13px;">No data yet</div>'}</div></div>
      <div class="card"><div class="card-header"><span class="card-title">📊 School summary</span></div><div class="card-body">
        <div class="info-row"><span class="info-label">School name</span><span class="info-val">${schoolData.settings?.name||'—'}</span></div>
        <div class="info-row"><span class="info-label">LGA / State</span><span class="info-val">${schoolData.settings?.lga||'—'}, ${schoolData.settings?.state||'—'}</span></div>
        <div class="info-row"><span class="info-label">Total teachers</span><span class="info-val">${Object.keys(schoolData.teachers).length}</span></div>
        <div class="info-row"><span class="info-label">Classes with students</span><span class="info-val">${Object.keys(byClass).length}/12</span></div>
        <div class="info-row"><span class="info-label">Fee balance (est.)</span><span class="info-val" style="color:var(--green);">₦${(totalFees-totalExp).toLocaleString()}</span></div>
        <div class="info-row"><span class="info-label">School/Student Handbook</span><span class="info-val">${schoolData.settings?.handbookUrl?`<a href="${schoolData.settings.handbookUrl}" target="_blank" rel="noopener" style="color:var(--navy-light);">View link</a>`:'Not set'}${currentProfile?.role==='principal'?` · <a onclick="editHandbookUrl()" style="color:var(--navy-light);cursor:pointer;font-weight:600;">${schoolData.settings?.handbookUrl?'Edit':'Add link'}</a>`:''}</span></div>
      </div></div>
    </div>`;
}

// Lets the Principal paste a link (Google Drive, Dropbox, a hosted PDF, etc.)
// to the school's handbook — link-based rather than an upload, since real
// file uploads need Firebase Storage on the Blaze plan (same reason the
// lesson-notes upload feature and student photo upload were deferred). The
// student/parent portal's Handbook tab reads this from schools/{schoolId}.handbookUrl.
async function editHandbookUrl(){
  if(currentProfile?.role!=='principal'){showToast('Only the Principal can set this.');return;}
  const current=schoolData.settings?.handbookUrl||'';
  const url=prompt('Paste a link to your School/Student Handbook (Google Drive, Dropbox, or any hosted PDF link). Leave blank to remove:',current);
  if(url===null)return;
  const trimmed=url.trim();
  try{
    await db.collection('schools').doc(currentProfile.schoolId).update({handbookUrl:trimmed});
    schoolData.settings=schoolData.settings||{};
    schoolData.settings.handbookUrl=trimmed;
    showToast(trimmed?'Handbook link saved ✓':'Handbook link removed');
    renderReports();
  }catch(e){showToast('Error: '+e.message);}
}
