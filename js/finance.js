// ══════════════════════════════════════════════════════════════════
// FEE MODULE — every class has its own fee structure (built from a shared
// Fee Types library), collection tracks balance per fee-type line (not just
// a lump sum, so partial payment is tracked accurately), invoices/reminders
// can be sent to a parent via WhatsApp using the number on the student
// record, and every payment edit is audit-logged rather than silently
// overwritten. Per SchoolTrack_Fee_Module_Spec.md.
// ══════════════════════════════════════════════════════════════════
const FEE_CLASS_LEVELS=['Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6','JSS 1','JSS 2','JSS 3','SSS 1','SSS 2','SSS 3'];
const FEE_TERM_LABELS={first:'First Term',second:'Second Term',third:'Third Term'};

let _feeTab='dashboard';
let _collectClass='all';
let _expandedStudentId=null;
let _ledgerChannel='all';

function baseClassLevel(cls){ return (cls||'').replace(/\s*[A-Za-z]$/,'').trim(); }
function studentClassLevel(s){ return baseClassLevel(s.class); }
function feeStructureId(classLevel,term){ return classLevel.replace(/ /g,'_')+'_'+term; }
function structureFor(classLevel,term){ return schoolData.classFeeStructures?.[feeStructureId(classLevel,term||_activeTerm)]||null; }

function studentPaidTotal(studentId,term){
  return (schoolData.feePayments||[]).filter(p=>p.studentId===studentId&&p.term===(term||_activeTerm)).reduce((s,p)=>s+(parseFloat(p.amount)||0),0);
}
function studentPaidByType(studentId,term){
  const map={};
  (schoolData.feePayments||[]).filter(p=>p.studentId===studentId&&p.term===(term||_activeTerm)).forEach(p=>{
    map[p.feeTypeId]=(map[p.feeTypeId]||0)+(parseFloat(p.amount)||0);
  });
  return map;
}

// ── Tab dispatch (renderFees is called by the generic render() dispatcher
// whenever the Fees screen is active, and by setFeeTab when switching tabs) ──
function renderFees(){
  ['dashboard','types','structures','collect','ledger'].forEach(t=>{
    const b=document.getElementById('feetab-'+t); if(b)b.classList.toggle('active',t===_feeTab);
  });
  if(_feeTab==='dashboard')renderFeeDashboardTab();
  else if(_feeTab==='types')renderFeeTypesTab();
  else if(_feeTab==='structures')renderFeeStructuresTab();
  else if(_feeTab==='collect')renderCollectFeesTab();
  else if(_feeTab==='ledger')renderFeeLedgerTab();
}
function setFeeTab(tab){ _feeTab=tab; renderFees(); }

// ── shared summary computation used by the Dashboard tab and the defaulters export ──
function computeFeeSummary(){
  const students=Object.entries(schoolData.students||{}).map(([id,s])=>({id,...s}));
  const byClass={};
  let totalExpected=0,totalCollected=0,studentsOwing=0,collectedToday=0;
  const today=todayKey();

  students.forEach(s=>{
    const cl=studentClassLevel(s);
    if(!byClass[cl])byClass[cl]={classLevel:cl,expected:0,collected:0,fullyPaid:0,partial:0,owing:0,studentCount:0};
    const structure=structureFor(cl);
    const expected=structure?.totalAmount||0;
    const paid=studentPaidTotal(s.id);
    byClass[cl].studentCount++;
    byClass[cl].expected+=expected;
    byClass[cl].collected+=paid;
    totalExpected+=expected; totalCollected+=paid;
    if(expected>0&&paid>=expected)byClass[cl].fullyPaid++;
    else if(paid>0)byClass[cl].partial++;
    else byClass[cl].owing++;
    if(expected>0&&paid<expected)studentsOwing++;
  });

  (schoolData.feePayments||[]).forEach(p=>{
    if(p.term===_activeTerm&&p.recordedAt&&p.recordedAt.slice(0,10)===today)collectedToday+=(parseFloat(p.amount)||0);
  });

  return{
    classSummaries:Object.values(byClass).filter(c=>c.studentCount>0).sort((a,b)=>FEE_CLASS_LEVELS.indexOf(a.classLevel)-FEE_CLASS_LEVELS.indexOf(b.classLevel)),
    totalExpected,totalCollected,totalOutstanding:Math.max(0,totalExpected-totalCollected),collectedToday,studentsOwing
  };
}

// ══ DASHBOARD TAB ══
function renderFeeDashboardTab(){
  const el=document.getElementById('fees-tab-content'); if(!el)return;
  const sum=computeFeeSummary();
  const pct=sum.totalExpected?Math.round(sum.totalCollected/sum.totalExpected*100):0;

  el.innerHTML=`
    <div style="font-size:12px;color:var(--tx3);margin-bottom:12px;">${FEE_TERM_LABELS[_activeTerm]} · ${_activeSession||''} · every class has its own fee structure</div>
    <div class="metric-grid" style="grid-template-columns:repeat(5,1fr);">
      <div class="metric-card a-blue"><div class="metric-label">Total Expected</div><div class="metric-value">₦${sum.totalExpected.toLocaleString()}</div></div>
      <div class="metric-card a-green"><div class="metric-label">Collected</div><div class="metric-value">₦${sum.totalCollected.toLocaleString()}</div></div>
      <div class="metric-card a-red"><div class="metric-label">Outstanding</div><div class="metric-value">₦${sum.totalOutstanding.toLocaleString()}</div></div>
      <div class="metric-card a-gold"><div class="metric-label">Collected Today</div><div class="metric-value">₦${sum.collectedToday.toLocaleString()}</div></div>
      <div class="metric-card a-red"><div class="metric-label">Students Owing</div><div class="metric-value">${sum.studentsOwing}</div></div>
    </div>
    <div class="card" style="margin-top:16px;"><div class="card-body">
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--tx2);margin-bottom:6px;"><span>Overall collection progress</span><span style="font-weight:700;color:var(--navy);">${pct}%</span></div>
      <div style="background:var(--sur2);border-radius:8px;height:10px;overflow:hidden;"><div style="width:${Math.min(pct,100)}%;height:100%;background:var(--green);"></div></div>
    </div></div>
    <div class="card" style="margin-top:16px;">
      <div class="card-header"><span class="card-title">Collected vs Outstanding — by class</span></div>
      <div class="card-body">
        ${!sum.classSummaries.length?'<div style="color:var(--tx3);font-size:13px;">No students enrolled yet.</div>':sum.classSummaries.map(c=>{
          const collectedPct=c.expected?Math.round(c.collected/c.expected*100):0;
          return`<div style="display:grid;grid-template-columns:90px 1fr 150px;align-items:center;gap:10px;margin-bottom:10px;">
            <div style="font-size:12px;font-weight:700;">${c.classLevel}</div>
            <div style="background:var(--sur2);border-radius:6px;height:18px;overflow:hidden;display:flex;">
              <div style="width:${Math.min(collectedPct,100)}%;background:var(--green);height:100%;"></div>
              <div style="width:${Math.max(0,100-Math.min(collectedPct,100))}%;background:var(--red);height:100%;"></div>
            </div>
            <div style="font-size:11px;color:var(--tx3);text-align:right;">₦${c.collected.toLocaleString()} / ₦${c.expected.toLocaleString()}</div>
          </div>`;
        }).join('')}
      </div>
    </div>
    <div class="card" style="margin-top:16px;">
      <div class="card-header"><span class="card-title">Class breakdown — click a class in Collect Fees to see who's owing</span></div>
      <div class="card-body" style="padding:0;">
        <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Class</th><th>Fee (per student)</th><th>Collected</th><th>Outstanding</th><th>Fully Paid</th><th>Partial</th><th>Owing</th></tr></thead>
          <tbody>${sum.classSummaries.map(c=>`<tr>
            <td style="font-weight:700;">${c.classLevel}</td>
            <td>₦${(c.studentCount?Math.round(c.expected/c.studentCount):0).toLocaleString()}</td>
            <td style="color:var(--green);font-weight:700;">₦${c.collected.toLocaleString()}</td>
            <td style="color:var(--red);">₦${Math.max(0,c.expected-c.collected).toLocaleString()}</td>
            <td style="text-align:center;">${c.fullyPaid}</td>
            <td style="text-align:center;">${c.partial}</td>
            <td style="text-align:center;"><span style="background:${c.owing?'#fee2e2':'var(--green-pale)'};color:${c.owing?'var(--red)':'var(--green)'};border-radius:10px;padding:2px 8px;font-weight:700;">${c.owing}</span></td>
          </tr>`).join('')}</tbody>
        </table>
        </div>
      </div>
    </div>`;
}

// ══ FEE TYPES TAB ══
// A fee type applies either to every class ("all") or to a specific set of
// classes (e.g. an SS1 exam fee) — set via the checkboxes below. The amount
// entered here is just the default; the Class Structures tab can still
// override it per class/term when the total is assembled.
function feeTypeAppliesLabel(t){
  const ac=t.applicableClasses;
  if(!ac||!ac.length||ac.includes('all'))return'All classes';
  return ac.join(', ');
}
function renderFeeTypesTab(){
  const el=document.getElementById('fees-tab-content'); if(!el)return;
  const types=schoolData.feeTypes||[];
  el.innerHTML=`
    <div class="card">
      <div class="card-header"><span class="card-title">🏷️ Fee Types</span></div>
      <div class="card-body">
        <div class="field-row">
          <div class="field"><label>Fee type name</label><input type="text" id="ft-name" placeholder="e.g. Sport Fee"></div>
          <div class="field"><label>Amount (₦)</label><input type="number" id="ft-amount" min="0" placeholder="e.g. 5000"></div>
        </div>
        <div class="field"><label>Description (optional)</label><input type="text" id="ft-desc" placeholder="e.g. Termly sports levy"></div>
        <div class="field">
          <label>Applies to</label>
          <div style="margin-bottom:8px;"><label style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px;cursor:pointer;"><input type="checkbox" id="ft-all-classes" checked style="width:auto;" onchange="toggleFtClassPicker()"> All classes</label></div>
          <div id="ft-class-picker" style="display:none;flex-wrap:wrap;gap:4px 14px;border:1px solid var(--bor);border-radius:var(--rs);padding:10px;">
            ${FEE_CLASS_LEVELS.map(c=>`<label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;min-width:90px;"><input type="checkbox" class="ft-class-check" value="${c}" style="width:auto;">${c}</label>`).join('')}
          </div>
        </div>
        <button class="btn-sm btn-navy" style="color:#fff;" onclick="addFeeType()">+ Add Fee Type</button>
      </div>
    </div>
    <div class="card" style="margin-top:16px;">
      <div class="card-header"><span class="card-title">All fee types</span><span class="badge badge-blue">${types.length}</span></div>
      <div class="card-body" style="padding:0;">
        ${!types.length?'<div class="empty-state" style="padding:24px;"><div class="empty-icon">🏷️</div><div class="empty-title">No fee types yet</div><div class="empty-sub">Add Tuition, Sport Fee, Exam Fee, etc. above — you\'ll pick from these when building each class\'s fee structure.</div></div>':`
        <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Name</th><th>Amount</th><th>Applies to</th><th>Description</th><th>Action</th></tr></thead>
          <tbody>${types.map(t=>`<tr><td style="font-weight:700;">${t.name}</td><td style="color:var(--green);font-weight:700;">₦${(t.defaultAmount||0).toLocaleString()}</td><td style="font-size:12px;">${feeTypeAppliesLabel(t)}</td><td style="font-size:12px;color:var(--tx3);">${t.description||'—'}</td><td><button class="btn-sm btn-danger" style="font-size:11px;" onclick="deleteFeeType('${t.id}')">Delete</button></td></tr>`).join('')}</tbody>
        </table>
        </div>`}
      </div>
    </div>`;
}
function toggleFtClassPicker(){
  const all=document.getElementById('ft-all-classes').checked;
  document.getElementById('ft-class-picker').style.display=all?'none':'flex';
}
async function addFeeType(){
  const name=document.getElementById('ft-name').value.trim();
  const description=document.getElementById('ft-desc').value.trim();
  const defaultAmount=parseFloat(document.getElementById('ft-amount').value)||0;
  const allClasses=document.getElementById('ft-all-classes').checked;
  const applicableClasses=allClasses?['all']:Array.from(document.querySelectorAll('.ft-class-check:checked')).map(c=>c.value);
  if(!name){showToast('Enter a fee type name');return;}
  if(!allClasses&&!applicableClasses.length){showToast('Select at least one class, or check "All classes"');return;}
  try{
    const data={name,description,defaultAmount,applicableClasses,createdAt:new Date().toISOString()};
    const ref=await db.collection('schools').doc(currentProfile.schoolId).collection('feeTypes').add(data);
    schoolData.feeTypes.push({id:ref.id,...data});
    document.getElementById('ft-name').value='';document.getElementById('ft-desc').value='';document.getElementById('ft-amount').value='';
    document.getElementById('ft-all-classes').checked=true;
    document.querySelectorAll('.ft-class-check').forEach(c=>c.checked=false);
    toggleFtClassPicker();
    showToast('Fee type added ✓');
    renderFeeTypesTab();
  }catch(e){showToast('Error: '+e.message);}
}
async function deleteFeeType(id){
  const t=(schoolData.feeTypes||[]).find(x=>x.id===id);
  if(!confirm(`Delete "${t?.name||'this fee type'}"? Existing class structures that already use it keep showing its name, but you won't be able to pick it for new structures.`))return;
  try{
    await db.collection('schools').doc(currentProfile.schoolId).collection('feeTypes').doc(id).delete();
    schoolData.feeTypes=schoolData.feeTypes.filter(x=>x.id!==id);
    showToast('Fee type deleted');
    renderFeeTypesTab();
  }catch(e){showToast('Error: '+e.message);}
}

// ══ CLASS STRUCTURES TAB ══
function renderFeeStructuresTab(){
  const el=document.getElementById('fees-tab-content'); if(!el)return;
  el.innerHTML=`
    <div class="card">
      <div class="card-header"><span class="card-title">🏛️ Class Fee Structure</span></div>
      <div class="card-body">
        <div class="field-row">
          <div class="field"><label>Class</label><select id="cfs-class" onchange="renderFeeStructureEditor()">${FEE_CLASS_LEVELS.map(c=>`<option>${c}</option>`).join('')}</select></div>
          <div class="field"><label>Term</label><select id="cfs-term" onchange="renderFeeStructureEditor()">${Object.entries(FEE_TERM_LABELS).map(([v,l])=>`<option value="${v}" ${v===_activeTerm?'selected':''}>${l}</option>`).join('')}</select></div>
        </div>
        <div id="fee-structure-editor"></div>
      </div>
    </div>`;
  renderFeeStructureEditor();
}
function renderFeeStructureEditor(){
  const box=document.getElementById('fee-structure-editor'); if(!box)return;
  const cls=document.getElementById('cfs-class').value, term=document.getElementById('cfs-term').value;
  const allTypes=schoolData.feeTypes||[];
  // Only offer fee types that apply to this class — a type applies if it's
  // marked "all classes" or specifically lists this class (e.g. an SS1 exam fee).
  const types=allTypes.filter(t=>{const ac=t.applicableClasses;return!ac||!ac.length||ac.includes('all')||ac.includes(cls);});
  const existing=structureFor(cls,term);
  const existingMap={}; (existing?.items||[]).forEach(i=>existingMap[i.feeTypeId]=i.amount);

  if(!allTypes.length){
    box.innerHTML='<div class="empty-state" style="padding:20px 0;"><div class="empty-icon">🏷️</div><div class="empty-title">No fee types yet</div><div class="empty-sub">Add fee types in the Fee Types tab first.</div></div>';
    return;
  }
  if(!types.length){
    box.innerHTML=`<div class="empty-state" style="padding:20px 0;"><div class="empty-icon">🏷️</div><div class="empty-title">No fee types apply to ${cls}</div><div class="empty-sub">None of your fee types are set to "All classes" or specifically include ${cls}. Check the Fee Types tab.</div></div>`;
    return;
  }
  box.innerHTML=`
    <div style="margin-top:16px;border:1px solid var(--bor);border-radius:var(--rs);overflow:hidden;">
      <div class="table-scroll">
      <table class="data-table">
        <thead><tr><th style="width:40px;"></th><th>Fee Type</th><th style="width:160px;">Amount (₦)</th></tr></thead>
        <tbody>${types.map(t=>`<tr>
          <td><input type="checkbox" class="cfs-check" data-feetype="${t.id}" data-name="${t.name.replace(/"/g,'&quot;')}" ${existingMap[t.id]!==undefined?'checked':''} style="width:auto;" onchange="updateStructureTotal()"></td>
          <td style="font-weight:600;">${t.name}</td>
          <td><input type="number" class="cfs-amount" data-feetype="${t.id}" min="0" value="${existingMap[t.id]!==undefined?existingMap[t.id]:(t.defaultAmount||'')}" placeholder="0" oninput="updateStructureTotal()"></td>
        </tr>`).join('')}</tbody>
      </table>
      </div>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:14px;flex-wrap:wrap;gap:10px;">
      <div style="font-size:14px;font-weight:700;">Total: <span id="cfs-total" style="color:var(--navy);">₦${(existing?.totalAmount||0).toLocaleString()}</span></div>
      <button class="btn-sm btn-green" style="color:#fff;" onclick="saveFeeStructure()">Save Structure</button>
    </div>`;
}
function updateStructureTotal(){
  let total=0;
  document.querySelectorAll('.cfs-check:checked').forEach(chk=>{
    const amt=document.querySelector(`.cfs-amount[data-feetype="${chk.dataset.feetype}"]`);
    total+=parseFloat(amt?.value)||0;
  });
  const t=document.getElementById('cfs-total'); if(t)t.textContent='₦'+total.toLocaleString();
}
async function saveFeeStructure(){
  const cls=document.getElementById('cfs-class').value, term=document.getElementById('cfs-term').value;
  const items=[]; let total=0;
  document.querySelectorAll('.cfs-check:checked').forEach(chk=>{
    const amtEl=document.querySelector(`.cfs-amount[data-feetype="${chk.dataset.feetype}"]`);
    const amount=parseFloat(amtEl?.value)||0;
    items.push({feeTypeId:chk.dataset.feetype,feeTypeName:chk.dataset.name,amount});
    total+=amount;
  });
  const id=feeStructureId(cls,term);
  const data={classLevel:cls,term,session:_activeSession||'',items,totalAmount:total,updatedAt:new Date().toISOString()};
  try{
    await db.collection('schools').doc(currentProfile.schoolId).collection('classFeeStructures').doc(id).set(data);
    schoolData.classFeeStructures[id]=data;
    showToast(`${cls} — ${FEE_TERM_LABELS[term]} structure saved ✓`);
  }catch(e){showToast('Error: '+e.message);}
}

// ══ COLLECT FEES TAB ══
function renderCollectFeesTab(){
  const el=document.getElementById('fees-tab-content'); if(!el)return;
  el.innerHTML=`
    <div class="card">
      <div class="card-body">
        <div class="field-row">
          <div class="field"><label>Class</label><select id="collect-class-filter" onchange="_collectClass=this.value;renderCollectFeesTab();">
            <option value="all" ${_collectClass==='all'?'selected':''}>All classes</option>
            ${FEE_CLASS_LEVELS.map(c=>`<option value="${c}" ${_collectClass===c?'selected':''}>${c}</option>`).join('')}
          </select></div>
          <div class="field"><label>Search</label><input type="text" id="collect-search" placeholder="Student name or admission no..." oninput="renderCollectFeesTab()"></div>
        </div>
      </div>
    </div>
    <div id="collect-students-list" style="margin-top:16px;"></div>`;

  const q=(document.getElementById('collect-search')?.value||'').toLowerCase();
  let students=Object.entries(schoolData.students||{}).map(([id,s])=>({id,...s}));
  if(_collectClass!=='all')students=students.filter(s=>studentClassLevel(s)===_collectClass);
  if(q)students=students.filter(s=>(s.firstName+' '+s.lastName).toLowerCase().includes(q)||(s.admNo||'').toLowerCase().includes(q));

  const list=document.getElementById('collect-students-list');
  if(!students.length){list.innerHTML='<div class="empty-state"><div class="empty-icon">💰</div><div class="empty-title">No students found</div></div>';return;}

  list.innerHTML=students.map(s=>{
    const cl=studentClassLevel(s);
    const structure=structureFor(cl);
    const expected=structure?.totalAmount||0;
    const paid=studentPaidTotal(s.id);
    const balance=Math.max(0,expected-paid);
    const status=expected===0?'No structure':paid>=expected?'Paid':paid>0?'Partial':'Owing';
    const statusColor=status==='Paid'?'var(--green)':status==='Partial'?'var(--amber)':status==='Owing'?'var(--red)':'var(--tx3)';
    return`<div class="card" style="margin-bottom:10px;">
      <div class="card-body" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
        <div class="avatar sm">${initials(s.firstName,s.lastName)}</div>
        <div style="flex:1;min-width:160px;"><div style="font-weight:700;">${s.firstName} ${s.lastName}</div><div style="font-size:11px;color:var(--tx3);">${s.admNo} · ${s.class}</div></div>
        <div style="text-align:right;"><div style="font-size:11px;color:var(--tx3);">Balance</div><div style="font-weight:800;color:${statusColor};">₦${balance.toLocaleString()}</div></div>
        <span style="font-size:11px;font-weight:700;color:${statusColor};">${status}</span>
        <button class="btn-sm btn-navy" style="color:#fff;font-size:11px;" onclick="toggleCollectPanel('${s.id}')">${_expandedStudentId===s.id?'Close':'View & Collect'}</button>
      </div>
      ${_expandedStudentId===s.id?renderCollectPanel(s,cl,structure):''}
    </div>`;
  }).join('');
}
function toggleCollectPanel(studentId){
  _expandedStudentId=_expandedStudentId===studentId?null:studentId;
  renderCollectFeesTab();
}
function renderCollectPanel(s,classLevel,structure){
  if(!structure||!structure.items?.length){
    return`<div style="padding:0 16px 16px;color:var(--tx3);font-size:12px;">No fee structure set for ${classLevel} this term. Set one in the Class Structures tab.</div>`;
  }
  const paidByType=studentPaidByType(s.id);
  const rows=structure.items.map(item=>{
    const paid=paidByType[item.feeTypeId]||0;
    const balance=Math.max(0,item.amount-paid);
    const status=balance===0?'Paid':paid>0?'Partial':'Unpaid';
    return{...item,paid,balance,status};
  });
  const totalBalance=rows.reduce((sum,r)=>sum+r.balance,0);

  return`<div style="padding:0 16px 16px;">
    <div class="table-scroll">
    <table class="data-table">
      <thead><tr><th style="width:30px;"></th><th>Fee Type</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th><th style="width:100px;">Pay now</th></tr></thead>
      <tbody>${rows.map(r=>`<tr>
        <td><input type="checkbox" class="collect-check" data-feetype="${r.feeTypeId}" data-name="${r.feeTypeName.replace(/"/g,'&quot;')}" ${r.balance>0?'checked':'disabled'} style="width:auto;"></td>
        <td style="font-weight:600;">${r.feeTypeName}</td>
        <td>₦${r.amount.toLocaleString()}</td>
        <td style="color:var(--green);">₦${r.paid.toLocaleString()}</td>
        <td style="color:${r.balance>0?'var(--red)':'var(--tx3)'};font-weight:700;">₦${r.balance.toLocaleString()}</td>
        <td><span class="fee-${r.status.toLowerCase()}">${r.status}</span></td>
        <td><input type="number" class="collect-pay-amount" data-feetype="${r.feeTypeId}" min="0" max="${r.balance}" value="${r.balance>0?r.balance:0}" style="width:90px;" ${r.balance===0?'disabled':''}></td>
      </tr>`).join('')}</tbody>
    </table>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;flex-wrap:wrap;gap:10px;">
      <div class="field" style="max-width:180px;margin:0;"><label>Payment method</label><select id="collect-method"><option>Cash</option><option>Bank transfer</option><option>POS</option><option>Online</option></select></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn-sm btn-outline" onclick="sendFeeReminderWhatsApp('${s.id}')">📱 Send Invoice (WhatsApp)</button>
        <button class="btn-sm btn-green" style="color:#fff;" onclick="collectSelectedFees('${s.id}','${classLevel}')">Collect Selected (Balance: ₦${totalBalance.toLocaleString()})</button>
      </div>
    </div>
  </div>`;
}
async function collectSelectedFees(studentId,classLevel){
  const method=document.getElementById('collect-method').value;
  const checks=Array.from(document.querySelectorAll('.collect-check:checked'));
  if(!checks.length){showToast('Select at least one fee line');return;}
  const sid=currentProfile.schoolId;
  const batch=db.batch();
  let count=0;
  checks.forEach(chk=>{
    const amtEl=document.querySelector(`.collect-pay-amount[data-feetype="${chk.dataset.feetype}"]`);
    const amount=parseFloat(amtEl?.value)||0;
    if(amount<=0)return;
    const ref=db.collection('schools').doc(sid).collection('feePayments').doc();
    const channel=method.toLowerCase().includes('online')?'online':method.toLowerCase().includes('bank')?'bank':method.toLowerCase().includes('pos')?'pos':'cash';
    batch.set(ref,{
      studentId,classLevel,term:_activeTerm,session:_activeSession||'',
      feeTypeId:chk.dataset.feetype,feeTypeName:chk.dataset.name,
      amount,method,channel,
      recordedAt:new Date().toISOString(),recordedBy:currentProfile.name||'Bursar'
    });
    count++;
  });
  if(!count){showToast('Enter an amount for at least one line');return;}
  try{
    await batch.commit();
    showToast('Payment recorded ✓');
  }catch(e){showToast('Error: '+e.message);}
}

// ── WhatsApp invoice/reminder — pulls the parent's number straight from the
// student record (matched by admission number at enrolment), no manual entry ──
function sendFeeReminderWhatsApp(studentId){
  const s=schoolData.students[studentId];
  if(!s){showToast('Student not found');return;}
  let phone=(s.parentPhone||'').replace(/[^0-9]/g,'');
  if(!phone){showToast('No parent phone number on file for this student.');return;}
  if(phone.startsWith('0'))phone='234'+phone.slice(1);

  const cl=studentClassLevel(s);
  const structure=structureFor(cl);
  if(!structure||!structure.items?.length){showToast('No fee structure set for this class yet.');return;}
  const paidByType=studentPaidByType(studentId);
  const lines=[];
  let totalBalance=0;
  structure.items.forEach(item=>{
    const paid=paidByType[item.feeTypeId]||0;
    const balance=Math.max(0,item.amount-paid);
    if(balance<=0)return;
    totalBalance+=balance;
    lines.push(`- ${item.feeTypeName}: ₦${balance.toLocaleString()}${paid>0?' (₦'+paid.toLocaleString()+' of ₦'+item.amount.toLocaleString()+' already paid)':''}`);
  });
  if(!lines.length){showToast(`${s.firstName} has no outstanding fees this term.`);return;}

  const school=schoolData.settings?.name||'our school';
  const msg=`*${school} — Fee Reminder*\n\n`+
    `Dear Parent/Guardian of ${s.firstName} ${s.lastName} (${s.class}),\n\n`+
    `This is a reminder of outstanding fees for ${FEE_TERM_LABELS[_activeTerm]}:\n\n`+
    lines.join('\n')+'\n\n'+
    `*Total owing: ₦${totalBalance.toLocaleString()}*\n\n`+
    `Kindly make payment at your earliest convenience. Thank you.`;
  window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(msg),'_blank');
}

// ══ ALL TRANSACTIONS (LEDGER) TAB ══
function renderFeeLedgerTab(){
  const el=document.getElementById('fees-tab-content'); if(!el)return;
  el.innerHTML=`
    <div class="card">
      <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <div class="field" style="max-width:200px;margin:0;"><label>Channel</label><select id="ledger-channel-filter" onchange="_ledgerChannel=this.value;renderFeeLedgerTab();">
          <option value="all" ${_ledgerChannel==='all'?'selected':''}>All channels</option>
          <option value="cash" ${_ledgerChannel==='cash'?'selected':''}>Cash</option>
          <option value="bank" ${_ledgerChannel==='bank'?'selected':''}>Bank transfer</option>
          <option value="pos" ${_ledgerChannel==='pos'?'selected':''}>POS</option>
          <option value="online" ${_ledgerChannel==='online'?'selected':''}>Online</option>
        </select></div>
        <button class="btn-sm btn-outline" onclick="downloadDefaultersReport()">⬇ Download Defaulters Report (CSV)</button>
      </div>
    </div>
    <div class="card" style="margin-top:16px;">
      <div class="card-header"><span class="card-title">📋 All Transactions — ${FEE_TERM_LABELS[_activeTerm]}</span></div>
      <div class="card-body" style="padding:0;" id="fee-ledger-list"></div>
    </div>`;

  let payments=(schoolData.feePayments||[]).filter(p=>p.term===_activeTerm).slice().reverse();
  if(_ledgerChannel!=='all')payments=payments.filter(p=>p.channel===_ledgerChannel);

  const listEl=document.getElementById('fee-ledger-list');
  if(!payments.length){listEl.innerHTML='<div class="empty-state" style="padding:24px;"><div class="empty-icon">📋</div><div class="empty-title">No transactions yet</div></div>';return;}

  listEl.innerHTML=`<div class="table-scroll"><table class="data-table">
    <thead><tr><th>Date</th><th>Student</th><th>Fee Type</th><th>Amount</th><th>Channel</th><th>Recorded By</th><th>Action</th></tr></thead>
    <tbody>${payments.map(p=>{
      const s=schoolData.students[p.studentId];
      return`<tr>
        <td style="font-size:12px;color:var(--tx3);">${p.recordedAt?new Date(p.recordedAt).toLocaleDateString('en-NG'):''}</td>
        <td style="font-weight:600;">${s?s.firstName+' '+s.lastName:p.studentId}</td>
        <td>${p.feeTypeName||'—'}</td>
        <td style="font-weight:700;color:var(--green);">₦${Number(p.amount).toLocaleString()}</td>
        <td><span class="badge badge-blue">${(p.channel||'cash').toUpperCase()}</span></td>
        <td style="font-size:12px;">${p.recordedBy||'—'}</td>
        <td><button class="btn-sm btn-outline" style="font-size:11px;" onclick="openEditPaymentModal('${p.id}')">Edit</button></td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

// ── Bursar payment edit — audit-logged, not a silent overwrite ──
function openEditPaymentModal(paymentId){
  const p=(schoolData.feePayments||[]).find(x=>x.id===paymentId);
  if(!p){showToast('Payment not found');return;}
  document.getElementById('ep-id').value=paymentId;
  document.getElementById('ep-amount').value=p.amount;
  document.getElementById('ep-method').value=p.method||'Cash';
  document.getElementById('ep-reason').value='';
  openModal('edit-payment-modal');
}
async function saveEditedPayment(){
  const id=document.getElementById('ep-id').value;
  const newAmount=parseFloat(document.getElementById('ep-amount').value);
  const newMethod=document.getElementById('ep-method').value;
  const reason=document.getElementById('ep-reason').value.trim();
  if(!reason){showToast('Enter a reason for this edit — it gets logged.');return;}
  if(isNaN(newAmount)||newAmount<0){showToast('Enter a valid amount');return;}
  const p=(schoolData.feePayments||[]).find(x=>x.id===id);
  if(!p){showToast('Payment not found');return;}
  const sid=currentProfile.schoolId;
  try{
    await db.collection('schools').doc(sid).collection('feePayments').doc(id).collection('edits').add({
      editedBy:currentProfile.name||'Bursar',editedAt:new Date().toISOString(),reason,
      changes:{amount:{old:p.amount,new:newAmount},method:{old:p.method,new:newMethod}}
    });
    await db.collection('schools').doc(sid).collection('feePayments').doc(id).update({amount:newAmount,method:newMethod,lastEditedAt:new Date().toISOString()});
    p.amount=newAmount; p.method=newMethod;
    showToast('Payment updated ✓ (change logged)');
    closeModal('edit-payment-modal');
    renderFees();
  }catch(e){showToast('Error: '+e.message);}
}

// ── Defaulters report — CSV export for the bursar to print/act on in school ──
function downloadDefaultersReport(){
  const students=Object.entries(schoolData.students||{}).map(([id,s])=>({id,...s}));
  const rows=[['Admission No','Name','Class','Expected','Paid','Balance']];
  students.forEach(s=>{
    const cl=studentClassLevel(s);
    const structure=structureFor(cl);
    const expected=structure?.totalAmount||0;
    const paid=studentPaidTotal(s.id);
    const balance=Math.max(0,expected-paid);
    if(balance>0)rows.push([s.admNo||'',s.firstName+' '+s.lastName,s.class||'',expected,paid,balance]);
  });
  if(rows.length===1){showToast('No students owing this term 🎉');return;}
  const csv=rows.map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob=new Blob([csv],{type:'text/csv'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download=`defaulters-${_activeTerm}-${todayKey()}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// EXPENSES (unchanged from before the fee-module rebuild)
function renderExpenses(){
  const el=document.getElementById('expenses-list'),expenses=schoolData.expenses||[];
  if(!expenses.length){el.innerHTML='<div style="color:var(--tx3);font-size:13px;">No expenses logged yet.</div>';return;}
  el.innerHTML=`<div class="table-scroll"><table class="data-table"><thead><tr><th>Description</th><th>Category</th><th>Amount</th><th>Date</th></tr></thead><tbody>${expenses.slice().reverse().slice(0,20).map(e=>`<tr><td style="font-weight:600;">${e.description}</td><td><span class="badge badge-gray">${e.category}</span></td><td style="font-weight:700;color:var(--red);">₦${Number(e.amount).toLocaleString()}</td><td style="font-size:12px;color:var(--tx3);">${e.date||''}</td></tr>`).join('')}</tbody></table></div>`;
}
async function recordExpense(){
  const desc=document.getElementById('exp-desc').value.trim(),cat=document.getElementById('exp-cat').value;
  const amount=document.getElementById('exp-amount').value,date=document.getElementById('exp-date').value;
  if(!desc||!amount){showToast('Description and amount required');return;}
  const exp={description:desc,category:cat,amount:parseFloat(amount),date,recordedAt:new Date().toISOString()};
  try{const ref=await db.collection('schools').doc(currentProfile.schoolId).collection('expenses').add(exp);schoolData.expenses.push({id:ref.id,...exp});showToast('Expense logged ✓');document.getElementById('exp-desc').value='';document.getElementById('exp-amount').value='';document.getElementById('exp-date').value='';renderExpenses();}
  catch(e){showToast('Error: '+e.message);}
}

// -- FEES TAB (class detail) — light summary here, actual collection happens
// in the main Fees > Collect Fees tab so there's one place that does it --
function renderClassFeesTab(students) {
  if(!students.length) return `<div class="empty-state"><div class="empty-icon">💰</div><div class="empty-title">No students enrolled</div></div>`;
  const level=baseClassLevel(_currentClassLevel||students[0].class);
  const structure=structureFor(level);
  const termLabel=FEE_TERM_LABELS[_activeTerm];

  if(!structure||!structure.items?.length){
    return`<div class="empty-state"><div class="empty-icon">🏛️</div><div class="empty-title">No fee structure set for ${level} yet</div><div class="empty-sub">Go to School Fees → Class Structures to set ${level}'s fees for ${termLabel}.</div></div>`;
  }

  let paidCount=0,owingCount=0,partialCount=0,totalCollected=0;
  const rows=students.map(s=>{
    const paid=studentPaidTotal(s.id);
    const outstanding=Math.max(0,structure.totalAmount-paid);
    totalCollected+=paid;
    let status,cls;
    if(paid>=structure.totalAmount){status='Paid';cls='fee-paid';paidCount++;}
    else if(paid>0){status='Partial';cls='fee-partial';partialCount++;}
    else{status='Owing';cls='fee-owing';owingCount++;}
    return{s,paid,outstanding,status,cls};
  });

  return`
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:16px;">
      <div class="metric-card a-blue" style="margin:0;"><div class="metric-label">Term</div><div class="metric-value" style="font-size:16px;">${termLabel}</div></div>
      <div class="metric-card a-green" style="margin:0;"><div class="metric-label">Collected</div><div class="metric-value" style="font-size:16px;">₦${totalCollected.toLocaleString()}</div></div>
      <div class="metric-card a-green" style="margin:0;"><div class="metric-label">Fully paid</div><div class="metric-value" style="font-size:16px;color:var(--green);">${paidCount}</div></div>
      <div class="metric-card a-gold" style="margin:0;"><div class="metric-label">Partial</div><div class="metric-value" style="font-size:16px;color:var(--amber);">${partialCount}</div></div>
      <div class="metric-card a-red" style="margin:0;"><div class="metric-label">Owing</div><div class="metric-value" style="font-size:16px;color:var(--red);">${owingCount}</div></div>
    </div>
    <div style="font-size:12px;color:var(--tx3);margin-bottom:12px;">${level} fee structure this term: ₦${structure.totalAmount.toLocaleString()} (${structure.items.map(i=>i.feeTypeName).join(', ')}). <a onclick="switchScreen('fees',document.getElementById('snav-fees'));setFeeTab('structures');" style="color:var(--navy-light);cursor:pointer;">Edit structure</a></div>
    <div class="card" style="margin:0;">
      <div class="card-body" style="padding:0;">
        <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>#</th><th>Student</th><th>Paid</th><th>Outstanding</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${rows.map(({s,paid,outstanding,status,cls},i) => `
            <tr>
              <td style="color:var(--tx3);font-size:12px;">${i+1}</td>
              <td><div style="font-weight:700;">${s.firstName} ${s.lastName}</div><div style="font-size:11px;color:var(--tx3);">${s.admNo}</div></td>
              <td style="font-weight:700;color:var(--green);">₦${paid.toLocaleString()}</td>
              <td style="font-weight:700;color:${outstanding>0?'var(--red)':'var(--tx3)'};">${outstanding>0?'₦'+outstanding.toLocaleString():'—'}</td>
              <td><span class="${cls}">${status}</span></td>
              <td><button class="btn-sm btn-outline" style="font-size:11px;" onclick="switchScreen('fees',document.getElementById('snav-fees'));setFeeTab('collect');_collectClass='${level}';_expandedStudentId='${s.id}';">Collect</button></td>
            </tr>`).join('')}
          </tbody>
        </table>
        </div>
      </div>
    </div>`;
}
