// CERTIFICATES — built as printable HTML (browser's own print-to-PDF), not a
// PDF library, to keep the app dependency-light like the rest of SchoolTrack.
// See the @media print rules in styles.css (#certificate-print-area) and the
// "no-print" class used on the controls card so only the certificate itself
// prints.

function populateCertificateStudentPicker(){
  const sel = document.getElementById('cert-student');
  if(!sel) return;
  const current = sel.value;
  const students = Object.entries(schoolData.students||{}).map(([id,s])=>({id,...s})).filter(isActiveStudent);
  students.sort((a,b)=>(a.firstName+a.lastName).localeCompare(b.firstName+b.lastName));
  sel.innerHTML = '<option value="">Select a student...</option>' +
    students.map(s=>`<option value="${s.id}" ${current===s.id?'selected':''}>${s.firstName} ${s.lastName} — ${s.class}</option>`).join('');
}

function renderCertificatePreview(){
  const studentId = document.getElementById('cert-student')?.value;
  const type = document.getElementById('cert-type')?.value || 'leaving';
  const meritField = document.getElementById('cert-merit-field');
  if(meritField) meritField.style.display = type==='merit' ? '' : 'none';

  const emptyEl = document.getElementById('cert-empty-state');
  const contentEl = document.getElementById('cert-preview-content');
  if(!studentId){
    if(emptyEl) emptyEl.style.display='';
    if(contentEl){ contentEl.style.display='none'; contentEl.innerHTML=''; }
    return;
  }
  const s = schoolData.students[studentId];
  if(!s) return;
  if(emptyEl) emptyEl.style.display='none';
  if(contentEl) contentEl.style.display='';

  const school = schoolData.settings || {};
  const schoolName = school.name || 'Your School';
  const schoolLoc = [school.lga, school.state].filter(Boolean).join(', ');
  const today = new Date().toLocaleDateString('en-NG',{year:'numeric',month:'long',day:'numeric'});
  const session = schoolData.settings?.currentSession || _activeSession || '';
  const fullName = `${s.firstName} ${s.lastName}`;

  let title, body;
  if(type==='leaving'){
    title = 'School Leaving Certificate';
    body = `This is to certify that <span class="cert-name">${fullName}</span> (Admission No: ${s.admNo}) was a student of
      <strong>${s.class}</strong> at ${schoolName}${schoolLoc?', '+schoolLoc:''}, from
      <strong>${s.yearAdmitted||'—'}</strong> to <strong>${session||today}</strong>, and left the school in good standing.`;
  } else if(type==='testimonial'){
    title = 'Character Reference';
    const conductLine = s.conduct ? `Conduct during this time has been rated <strong>${s.conduct}</strong>.` : '';
    const commentLine = s.teacherComment ? `In the words of ${s.firstName}'s class teacher: "${s.teacherComment}"` : '';
    body = `This is to certify that <span class="cert-name">${fullName}</span> (Admission No: ${s.admNo}) is/was a student of
      <strong>${s.class}</strong> at ${schoolName}. ${conductLine} ${commentLine}
      We have found ${s.firstName} to be of good character during their time with us.`;
  } else {
    title = 'Certificate of Merit';
    const reason = document.getElementById('cert-merit-reason')?.value.trim() || 'outstanding achievement';
    body = `This certificate is proudly awarded to <span class="cert-name">${fullName}</span> of
      <strong>${s.class}</strong>, ${schoolName}, in recognition of <strong>${reason}</strong>.`;
  }

  contentEl.innerHTML = `
    <div class="cert-paper">
      <div class="cert-school">${schoolName}</div>
      <div class="cert-sub">${schoolLoc || 'Nigeria'}</div>
      <div class="cert-title">${title}</div>
      <div class="cert-body">${body}</div>
      <div style="font-size:12px;color:#555;margin-top:20px;">Issued on ${today}</div>
      <div class="cert-sign-row">
        <div class="cert-sign">Principal's Signature</div>
        <div class="cert-sign">School Seal</div>
      </div>
    </div>
  `;
}
