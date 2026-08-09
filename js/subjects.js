// SUBJECTS
// These three are just the seed/fallback values used the first time a school
// opens the Subjects screen — after that, the real (editable) lists live in
// Firestore at schools/{schoolId}/settings/subjectLists, see loadSubjectLists()
// below. Kept here so a brand-new school isn't staring at a blank page.
const PRI_SUBJ=['English Language','Mathematics','Basic Science','Social Studies','Civic Education','Agricultural Science','Cultural & Creative Arts','Computer Studies','Physical & Health Education','Religious Studies','Yoruba/Igbo/Hausa'];
const JSS_SUBJ=['English Language','Mathematics','Basic Science','Social Studies','Basic Technology','Agricultural Science','Civic Education','Christian Religious Studies','Business Studies'];
const SEC_SUBJ=['English Language','Mathematics','Physics','Chemistry','Biology','Further Mathematics','Economics','Government','Geography','Commerce','Agricultural Science','Technical Drawing','Computer Science','Financial Accounting','Literature in English','Civic Education','Physical & Health Education']; // legacy, no longer displayed directly — kept in case anything else still references it

// ══ SSS SUBJECT MODEL ══
// Mathematics + English Language are compulsory for every SSS student
// regardless of department. Each department (Science/Arts/Commercial — the
// track picked at enrolment, see enr-department in the wizard) then has its
// own set of core subjects — editable per school from the Subjects screen
// (pick a department there to add/remove that department's subjects).
// On top of that, a student can pick any number of elective subjects and one
// skilled/vocational subject from pools the Principal populates separately
// (starts empty — "Principal enters them from scratch").
const UNIVERSAL_SSS_SUBJECTS = ['Mathematics', 'English Language'];
const DEPARTMENT_CORE_SUBJECTS = {
  Science: ['Physics', 'Chemistry', 'Biology'],
  Arts: ['Literature in English', 'Government', 'Geography'],
  Commercial: ['Financial Accounting', 'Commerce', 'Economics']
};
function getDefaultSSSCore(department) {
  return [...UNIVERSAL_SSS_SUBJECTS, ...(DEPARTMENT_CORE_SUBJECTS[department] || [])];
}
// Prefers the live, Principal-editable list (once loadSubjectLists() has
// warmed _subjectListsCache) and falls back to the hardcoded default before
// that — every call site that can, awaits loadSubjectLists()/loadSubjectPools()
// first so this is warm by the time it's actually used.
function getSSSCoreSubjects(department) {
  const cached = _subjectListsCache?.sss?.[department];
  return cached && cached.length ? cached : getDefaultSSSCore(department);
}

// Editable Primary / Junior Secondary / Senior-Secondary-by-department subject
// lists — Firestore-backed at schools/{schoolId}/settings/subjectLists so
// "Add Subject" on the Subjects screen actually persists and reflects, unlike
// the old hardcoded PRI_SUBJ/SEC_SUBJ display. `departments` is the editable
// list of SSS departments itself (starts as the original three, but the
// Principal can add more from the Subjects screen) — `sss` is then keyed by
// whatever department names exist in that list, not hardcoded to 3.
const DEFAULT_SSS_DEPARTMENTS = ['Science', 'Arts', 'Commercial'];
let _subjectListsCache = null;
async function loadSubjectLists() {
  if (_subjectListsCache) return _subjectListsCache;
  const defaultSss = {};
  DEFAULT_SSS_DEPARTMENTS.forEach(d => { defaultSss[d] = getDefaultSSSCore(d); });
  const defaults = { primary: [...PRI_SUBJ], jss: [...JSS_SUBJ], departments: [...DEFAULT_SSS_DEPARTMENTS], sss: defaultSss };
  try {
    const ref = db.collection('schools').doc(currentProfile.schoolId).collection('settings').doc('subjectLists');
    const doc = await ref.get();
    if (doc.exists) {
      const d = doc.data();
      const departments = d.departments?.length ? d.departments : defaults.departments;
      const sss = {};
      departments.forEach(dept => { sss[dept] = d.sss?.[dept]?.length ? d.sss[dept] : getDefaultSSSCore(dept); });
      _subjectListsCache = {
        primary: d.primary?.length ? d.primary : defaults.primary,
        jss: d.jss?.length ? d.jss : defaults.jss,
        departments,
        sss
      };
    } else {
      _subjectListsCache = defaults;
      await ref.set(defaults);
    }
  } catch (e) { _subjectListsCache = defaults; }
  return _subjectListsCache;
}
async function saveSubjectLists(lists) {
  await db.collection('schools').doc(currentProfile.schoolId).collection('settings').doc('subjectLists').set(lists, { merge: true });
  _subjectListsCache = lists;
}

// Prefers the live, editable department list; falls back to the original
// three before the cache is warm.
function getSSSDepartments() {
  return _subjectListsCache?.departments?.length ? _subjectListsCache.departments : DEFAULT_SSS_DEPARTMENTS;
}

async function addDepartment() {
  const input = document.getElementById('new-department-name');
  const name = input?.value.trim();
  if (!name) { showToast('Enter a department name'); return; }
  const lists = await loadSubjectLists();
  if (lists.departments.some(d => d.toLowerCase() === name.toLowerCase())) { showToast('That department already exists'); return; }
  lists.departments = [...lists.departments, name];
  lists.sss = { ...lists.sss, [name]: getDefaultSSSCore(name) };
  try {
    await saveSubjectLists(lists);
    input.value = '';
    showToast(name + ' added ✓');
    renderSubjects();
  } catch (e) { showToast('Error: ' + e.message); }
}

async function removeDepartment(index) {
  const lists = await loadSubjectLists();
  const dept = lists.departments[index];
  const inUse = Object.values(schoolData.students || {}).some(s => s.department === dept && isActiveStudent(s));
  if (inUse) { showToast(`Can't remove "${dept}" — one or more active students are in it.`); return; }
  if (!confirm(`Remove the "${dept}" department? Its subject list will be deleted too.`)) return;
  lists.departments = lists.departments.filter((_, i) => i !== index);
  const sss = { ...lists.sss };
  delete sss[dept];
  lists.sss = sss;
  try {
    await saveSubjectLists(lists);
    if (_subjectsMgmtDept === dept) _subjectsMgmtDept = lists.departments[0] || '';
    showToast('Department removed');
    renderSubjects();
  } catch (e) { showToast('Error: ' + e.message); }
}

// Elective / skilled subject pools — Principal-managed, school-specific, start
// empty. Stored at schools/{schoolId}/settings/subjectPools as { electives:[], skilled:[] }.
let _subjectPoolsCache = null;
async function loadSubjectPools() {
  if (_subjectPoolsCache) return _subjectPoolsCache;
  try {
    const doc = await db.collection('schools').doc(currentProfile.schoolId).collection('settings').doc('subjectPools').get();
    _subjectPoolsCache = doc.exists ? { electives: doc.data().electives || [], skilled: doc.data().skilled || [] } : { electives: [], skilled: [] };
  } catch (e) { _subjectPoolsCache = { electives: [], skilled: [] }; }
  return _subjectPoolsCache;
}
async function saveSubjectPools(pools) {
  await db.collection('schools').doc(currentProfile.schoolId).collection('settings').doc('subjectPools').set(pools, { merge: true });
  _subjectPoolsCache = pools;
}

function renderSubjectPoolsMgmt() {
  const el = document.getElementById('subject-pools-mgmt');
  if (!el) return;
  loadSubjectPools().then(pools => {
    const rowHtml = (list, kind) => list.length
      ? list.map((s, i) => `<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--bor);font-size:13px;color:var(--tx2);"><span>${s}</span><button class="btn-sm btn-danger" style="font-size:10px;padding:2px 8px;" onclick="removeSubjectPoolItem('${kind}',${i})">✕</button></div>`).join('')
      : `<div style="font-size:12px;color:var(--tx3);padding:6px 0;">None yet — add some below.</div>`;
    el.innerHTML = `
      <div class="two-col">
        <div class="card"><div class="card-header"><span class="card-title">🎯 Elective subjects (SSS)</span></div><div class="card-body">
          <div style="font-size:12px;color:var(--tx3);margin-bottom:8px;">Students can pick any number of these in addition to their department's core subjects.</div>
          ${rowHtml(pools.electives, 'electives')}
          <div class="field-row" style="margin-top:10px;"><div class="field" style="flex:1;"><input type="text" id="new-elective-name" placeholder="e.g. French"></div></div>
          <button class="btn-sm btn-navy" style="color:#fff;" onclick="addSubjectPoolItem('electives')">Add Elective</button>
        </div></div>
        <div class="card"><div class="card-header"><span class="card-title">🛠️ Skilled / vocational subjects (SSS)</span></div><div class="card-body">
          <div style="font-size:12px;color:var(--tx3);margin-bottom:8px;">Students pick exactly one of these.</div>
          ${rowHtml(pools.skilled, 'skilled')}
          <div class="field-row" style="margin-top:10px;"><div class="field" style="flex:1;"><input type="text" id="new-skilled-name" placeholder="e.g. Catering"></div></div>
          <button class="btn-sm btn-navy" style="color:#fff;" onclick="addSubjectPoolItem('skilled')">Add Skilled Subject</button>
        </div></div>
      </div>`;
  });
}

async function addSubjectPoolItem(kind) {
  const inputId = kind === 'electives' ? 'new-elective-name' : 'new-skilled-name';
  const input = document.getElementById(inputId);
  const name = input?.value.trim();
  if (!name) { showToast('Enter a subject name'); return; }
  const pools = await loadSubjectPools();
  if (pools[kind].some(s => s.toLowerCase() === name.toLowerCase())) { showToast('Already in the list'); return; }
  pools[kind] = [...pools[kind], name];
  try {
    await saveSubjectPools(pools);
    input.value = '';
    showToast(name + ' added ✓');
    renderSubjectPoolsMgmt();
  } catch (e) { showToast('Error: ' + e.message); }
}

async function removeSubjectPoolItem(kind, index) {
  const pools = await loadSubjectPools();
  const removed = pools[kind][index];
  if (!confirm(`Remove "${removed}" from the ${kind === 'electives' ? 'elective' : 'skilled subject'} list?`)) return;
  pools[kind] = pools[kind].filter((_, i) => i !== index);
  try {
    await saveSubjectPools(pools);
    showToast('Removed');
    renderSubjectPoolsMgmt();
  } catch (e) { showToast('Error: ' + e.message); }
}
let _subjectsMgmtDept = '';
function renderSubjects(){
  loadSubjectLists().then(lists => {
    if (!_subjectsMgmtDept || !lists.departments.includes(_subjectsMgmtDept)) _subjectsMgmtDept = lists.departments[0] || '';
    renderSubjectListCard(lists.primary, 'primary-subjects-list', 'primary', false);
    renderSubjectListCard(lists.jss, 'jss-subjects-list', 'jss', false);
    renderDepartmentsMgmt(lists);
    renderSSSSubjectsCard(lists);
    populateDeptSelect('sub-department', '');
  });
  renderSubjectPoolsMgmt();
}

// SSS Departments management — Principal adds/removes departments here; every
// department selector across the app (enrolment, Add Subject, post-promotion
// assignment, Change Subjects) pulls from this same list via
// populateDeptSelect(), so a newly-added department shows up everywhere.
function renderDepartmentsMgmt(lists) {
  const el = document.getElementById('sss-departments-mgmt');
  if (!el) return;
  el.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header"><span class="card-title">🏛️ SSS Departments</span></div>
      <div class="card-body">
        <div style="font-size:12px;color:var(--tx3);margin-bottom:8px;">SSS students pick one of these at enrolment. Add more here based on your school's curriculum (e.g. Technical, Humanities).</div>
        ${lists.departments.length ? lists.departments.map((d,i)=>`<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--bor);font-size:13px;color:var(--tx2);"><span>${d}</span><button class="btn-sm btn-danger" style="font-size:10px;padding:2px 8px;" onclick="removeDepartment(${i})">✕</button></div>`).join('') : '<div style="font-size:12px;color:var(--tx3);padding:6px 0;">None yet.</div>'}
        <div class="field-row" style="margin-top:10px;"><div class="field" style="flex:1;"><input type="text" id="new-department-name" placeholder="e.g. Technical"></div></div>
        <button class="btn-sm btn-navy" style="color:#fff;" onclick="addDepartment()">Add Department</button>
      </div>
    </div>`;
}

// Populates a department <select> from the live department list, keeping
// whatever value is currently selected (or `preferValue` if given).
function populateDeptSelect(selectId, preferValue) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  loadSubjectLists().then(lists => {
    const current = preferValue !== undefined && preferValue !== '' ? preferValue : sel.value;
    sel.innerHTML = '<option value="">Select department...</option>' + lists.departments.map(d => `<option value="${d}" ${d===current?'selected':''}>${d}</option>`).join('');
  });
}

function renderSubjectListCard(list, elId, kind) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.innerHTML = list.length
    ? list.map((s,i)=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--bor);font-size:13px;color:var(--tx2);"><span><span style="color:var(--green);">✓</span> ${s}</span><button class="btn-sm btn-danger" style="font-size:10px;padding:2px 8px;" onclick="removeSubjectFromList('${kind}',${i})">✕</button></div>`).join('')
    : '<div style="font-size:12px;color:var(--tx3);padding:6px 0;">None yet.</div>';
}

function setSubjectsMgmtDept(dept) {
  _subjectsMgmtDept = dept;
  loadSubjectLists().then(renderSSSSubjectsCard);
}

function renderSSSSubjectsCard(lists) {
  const el = document.getElementById('sss-subjects-list');
  const sel = document.getElementById('sss-subjects-dept-select');
  if (sel) sel.innerHTML = lists.departments.map(d => `<option value="${d}" ${d===_subjectsMgmtDept?'selected':''}>${d}</option>`).join('') || '<option value="">No departments yet</option>';
  if (!el) return;
  const dept = _subjectsMgmtDept;
  const list = lists.sss[dept] || [];
  el.innerHTML = list.length
    ? list.map((s,i)=>{
        const compulsory = UNIVERSAL_SSS_SUBJECTS.includes(s);
        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--bor);font-size:13px;color:var(--tx2);"><span><span style="color:var(--green);">✓</span> ${s}${compulsory?' <span style="color:var(--tx3);font-size:11px;">(compulsory, all depts)</span>':''}</span>${compulsory?'':`<button class="btn-sm btn-danger" style="font-size:10px;padding:2px 8px;" onclick="removeSubjectFromSSSList('${dept}',${i})">✕</button>`}</div>`;
      }).join('')
    : '<div style="font-size:12px;color:var(--tx3);padding:6px 0;">None yet.</div>';
}

function toggleSubDeptField() {
  const lvl = document.getElementById('sub-level').value;
  const row = document.getElementById('sub-dept-row');
  if (row) row.style.display = lvl === 'sss' ? '' : 'none';
}

// Every subject offered at a class level, used to build the "subjects taught"
// checklist when creating/editing a staff account (see
// renderStaffSubjectsChecklist() below). For SSS this is the union across
// every department plus the elective/skilled pools — a subject teacher isn't
// tied to one department, they teach a subject to a whole class regardless
// of which department individual students are in.
async function getSubjectOptionsForLevel(level) {
  const lists = await loadSubjectLists();
  if (level.startsWith('Primary')) return lists.primary;
  if (level.startsWith('JSS')) return lists.jss;
  if (level.startsWith('SSS')) {
    const pools = await loadSubjectPools();
    const set = new Set();
    Object.values(lists.sss).forEach(arr => (arr||[]).forEach(s=>set.add(s)));
    (pools.electives||[]).forEach(s=>set.add(s));
    (pools.skilled||[]).forEach(s=>set.add(s));
    return Array.from(set).sort();
  }
  return [];
}

// Every subject name offered anywhere in the school (Primary + JSS + every
// SSS department + elective/skilled pools), deduped and sorted — used for the
// subject dropdown in the staff subject-assignment builder (see
// js/teachers.js), where a row is subject-first and the classes it's taught
// in are picked afterward, so the dropdown can't be scoped to one level yet.
async function getAllSubjectNamesFlat(){
  const lists = await loadSubjectLists();
  const pools = await loadSubjectPools();
  const set = new Set();
  (lists.primary||[]).forEach(s=>set.add(s));
  (lists.jss||[]).forEach(s=>set.add(s));
  Object.values(lists.sss||{}).forEach(arr=>(arr||[]).forEach(s=>set.add(s)));
  (pools.electives||[]).forEach(s=>set.add(s));
  (pools.skilled||[]).forEach(s=>set.add(s));
  return Array.from(set).sort();
}

// SUPERSEDED by the per-subject class-assignment builder in js/teachers.js
// (renderSubjectAssignments() etc) — a flat subject-only checklist implicitly
// scoped to one `classAssigned` class couldn't express a teacher who covers
// one subject across several unrelated classes/arms. No longer called from
// the Create/Change Staff modals; left here unused rather than deleted in
// case anything else still references it.
async function renderStaffSubjectsChecklist(prefix, preselected) {
  const cls = document.getElementById(prefix+'-class')?.value || '';
  const box = document.getElementById(prefix+'-subjects-checklist');
  if (!box) return;
  if (!cls) { box.innerHTML = '<div style="font-size:12px;color:var(--tx3);grid-column:1/-1;">Select a class above to see its subjects.</div>'; return; }
  const options = await getSubjectOptionsForLevel(cls);
  const pre = preselected || [];
  box.innerHTML = options.length
    ? options.map(s => `<label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:400;color:var(--tx2);"><input type="checkbox" class="${prefix}-subj-check" value="${s}" ${pre.includes(s)?'checked':''} style="width:auto;"> ${s}</label>`).join('')
    : '<div style="font-size:12px;color:var(--tx3);grid-column:1/-1;">No subjects configured for this class level yet — add some in Subjects.</div>';
}

async function addSubject(){
  const name=document.getElementById('sub-name').value.trim();
  const level=document.getElementById('sub-level').value; // 'primary' | 'jss' | 'sss'
  if(!name){showToast('Enter subject name');return;}
  const lists = await loadSubjectLists();
  try{
    if (level === 'sss') {
      const dept = document.getElementById('sub-department').value;
      if (!dept) { showToast('Select a department'); return; }
      if (lists.sss[dept].some(s=>s.toLowerCase()===name.toLowerCase())) { showToast('Already in the list'); return; }
      lists.sss[dept] = [...lists.sss[dept], name];
    } else {
      if (lists[level].some(s=>s.toLowerCase()===name.toLowerCase())) { showToast('Already in the list'); return; }
      lists[level] = [...lists[level], name];
    }
    await saveSubjectLists(lists);
    document.getElementById('sub-name').value='';
    showToast(name+' added ✓');
    renderSubjects();
  }catch(e){showToast('Error: '+e.message);}
}

async function removeSubjectFromList(kind, index) {
  const lists = await loadSubjectLists();
  const removed = lists[kind][index];
  if (!confirm(`Remove "${removed}"?`)) return;
  lists[kind] = lists[kind].filter((_,i)=>i!==index);
  try { await saveSubjectLists(lists); showToast('Removed'); renderSubjects(); }
  catch(e){ showToast('Error: '+e.message); }
}

async function removeSubjectFromSSSList(dept, index) {
  const lists = await loadSubjectLists();
  const removed = lists.sss[dept][index];
  if (UNIVERSAL_SSS_SUBJECTS.includes(removed)) { showToast('Mathematics and English Language are compulsory for every department and cannot be removed.'); return; }
  if (!confirm(`Remove "${removed}" from ${dept}?`)) return;
  lists.sss[dept] = lists.sss[dept].filter((_,i)=>i!==index);
  try { await saveSubjectLists(lists); showToast('Removed'); renderSubjects(); }
  catch(e){ showToast('Error: '+e.message); }
}

// Subjects checklist in the Add Teacher modal — pulled from the pre-loaded NERDC
// curriculum lists (PRI_SUBJ / SEC_SUBJ) based on the selected class level, per
// the request to fetch from the subject list instead of free-typing subject names.
function renderTeacherSubjectChecklist(){
  const cls=document.getElementById('t-class')?.value||'';
  const box=document.getElementById('t-subjects-checklist');
  if(!box)return;
  if(!cls){box.innerHTML='<div style="font-size:12px;color:var(--tx3);grid-column:1/-1;">Select a class above to see its subjects.</div>';return;}
  const list=cls.startsWith('Primary')?PRI_SUBJ:SEC_SUBJ;
  box.innerHTML=list.map(s=>`<label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:400;color:var(--tx2);"><input type="checkbox" class="t-subj-check" value="${s}" style="width:auto;"> ${s}</label>`).join('');
}

// ══ NIGERIAN CURRICULUM PER LEVEL ══
const CURRICULUM = {
  'Primary': {
    'English Language': ['Reading comprehension','Composition writing','Grammar — nouns & pronouns','Grammar — verbs & tenses','Vocabulary development','Oral English / phonics','Letter writing','Comprehension — summary','Dictation & spelling','Literature — simple stories'],
    'Mathematics': ['Whole numbers & place value','Addition & subtraction','Multiplication tables','Division','Fractions — simple','Decimals','Measurement — length & mass','Shapes & geometry','Simple statistics','Word problems'],
    'Basic Science': ['Living & non-living things','Plants & their uses','Animals & their uses','Our environment','Water & its uses','Air & its properties','Simple machines','Human body systems','Food & nutrition','Weather & seasons'],
    'Social Studies': ['Our family & community','Our school & environment','Local government','Nigeria — states & capital','Our culture & tradition','Transportation','Communication','Occupation & work','National symbols','Civic responsibilities'],
    'Agricultural Science': ['Meaning of agriculture','Crop production basics','Animal husbandry basics','Farm tools & equipment','Soil & its types','Planting & harvesting','Food crops in Nigeria','Farm safety','Agricultural produce','Importance of agriculture'],
    'Civic Education': ['The family unit','Rights & responsibilities','Community living','Our leaders','Government in Nigeria','Traffic rules & safety','National values','Conflict resolution','Gender equality','Environmental citizenship'],
  },
  'JSS': {
    'English Language': ['Parts of speech — revision','Tenses — simple & continuous','Direct & indirect speech','Essay writing — narrative','Comprehension passages','Summary writing','Vocabulary in context','Figures of speech','Letter writing — formal','Oral English & intonation'],
    'Mathematics': ['Number bases','Indices & standard form','Algebraic expressions','Linear equations','Simultaneous equations','Plane geometry — angles','Statistics — mean, median, mode','Ratio & proportion','Percentage & interest','Pythagoras theorem'],
    'Basic Science': ['Scientific method','Matter & its properties','Elements compounds & mixtures','Acids, bases & salts','Cell biology','Reproduction in organisms','Genetics — simple','Ecology basics','Force & motion','Energy forms & transformation'],
    'Social Studies': ['Culture & social norms','National unity & integration','Democracy & government','Nigeria in the global community','Human rights','Environmental management','Population & development','Drug abuse & society','Conflict & peace','Citizenship education'],
    'Basic Technology': ['Technical drawing basics','Woods & woodwork joints','Metals & metalwork','Electricity — simple circuits','Electronics basics','Building construction','Mechanical devices','Agricultural technology','Safety in the workshop','Career opportunities in technology'],
    'Agricultural Science': ['Meaning & importance of agriculture','Soil composition & types','Land preparation methods','Crop production — cereals','Crop production — legumes','Animal production — poultry','Animal production — fish','Farm records & accounts','Agricultural pests & diseases','Harvesting & storage'],
    'Civic Education': ['Citizenship & nationality','Human rights & responsibilities','Rule of law','Functions of government','The three arms of government','Electoral process','National values & ethics','Corruption & its effects','Drug law enforcement','Community development'],
    'Christian Religious Studies': ['Creation & the fall','Abraham & the covenant','Moses & the exodus','The prophets','Birth & early life of Jesus','Ministry of Jesus','Miracles of Jesus','The passion of Jesus','The resurrection','The early church'],
    'Business Studies': ['Business & its environment','Communication in business','Keyboarding & typewriting','Office practice','Book-keeping basics','Commerce — buying & selling','Banking & financial institutions','Insurance concepts','Entrepreneurship basics','Career in business'],
  },
  'SSS': {
    'English Language': ['Lexis & structure','Comprehension & summary','Literature in English','Essay writing — expository','Oral English — vowels & consonants','Figures of speech','Register & varieties','Creative writing','Argumentative essay','Examination techniques'],
    'Mathematics': ['Surds & indices','Logarithms','Polynomials','Quadratic equations','Permutation & combination','Probability','Trigonometry','Mensuration','Coordinate geometry','Calculus — differentiation'],
    'Physics': ['Measurement & units','Motion — kinematics','Force & Newton\'s laws','Work, energy & power','Waves & sound','Light & optics','Electricity & magnetism','Electromagnetic spectrum','Atomic physics','Nuclear physics'],
    'Chemistry': ['Atomic structure','Bonding & structure','States of matter','Mole concept','Acids, bases & salts','Redox reactions','Organic chemistry — hydrocarbons','Electrochemistry','Industrial chemistry','Environmental chemistry'],
    'Biology': ['Cell theory & structure','Plant & animal tissues','Genetics & heredity','Evolution & natural selection','Ecology & ecosystems','Reproduction in organisms','Nutrition & digestion','Respiration & excretion','Transport systems','Nervous & endocrine systems'],
    'Economics': ['Basic economic problems','Demand & supply','Market structures','National income','Money & banking','Fiscal & monetary policy','International trade','Economic development','Agriculture in the economy','Entrepreneurship & business'],
    'Government': ['Definition & scope of government','Forms of government','Constitution & constitutionalism','Organs of government','Nigerian political history','Electoral systems','Citizenship & rights','Foreign policy','International organisations','Local government'],
    'Geography': ['Maps & map reading','Plate tectonics & landforms','Rocks & weathering','Rainfall & climate types','Soils & vegetation','Population geography','Agriculture in Nigeria','Mining & mineral resources','Transportation & trade','Environmental issues'],
    'Literature in English': ['Prose fiction analysis','Poetry appreciation','Drama analysis','African literature','The novel in context','Oral tradition','Critical appreciation','Language & style','Writing about literature','Examination preparation'],
    'Financial Accounting': ['Double entry bookkeeping','Trial balance','Final accounts — sole trader','Partnership accounts','Company accounts','Depreciation methods','Bank reconciliation','Cash flow statement','Control accounts','Auditing basics'],
  }
};

function getCurriculumForLevel(level) {
  if(level.startsWith('Primary')) return CURRICULUM['Primary'];
  if(level.startsWith('JSS')) return CURRICULUM['JSS'];
  if(level.startsWith('SSS')) return CURRICULUM['SSS'];
  return {};
}

// -- CURRICULUM TAB --
function getCurriculumKey(level) {
  // Curriculum is stored per CLASS LEVEL (e.g. "JSS 1"), shared by all arms (1A, 1B, 1C)
  return level.replace(/ /g, '_');
}

async function loadCurriculumForLevel(level) {
  if (!currentProfile?.schoolId) return null;
  const key = getCurriculumKey(level);
  try {
    const doc = await db.collection('schools').doc(currentProfile.schoolId)
      .collection('curriculum').doc(key).get();
    if (doc.exists) return doc.data();
    // No custom curriculum yet — seed from the default NERDC topics so the school
    // isn't starting from a blank page, then save that seed so it becomes editable.
    const defaults = getCurriculumForLevel(level);
    const seeded = { subjects: defaults, updatedAt: new Date().toISOString() };
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('curriculum').doc(key).set(seeded);
    return seeded;
  } catch(e) { return { subjects: getCurriculumForLevel(level) }; }
}

let _curriculumCache = {}; // level -> { subjects: {...} }

function renderCurriculumTab(level) {
  // Show a loading state immediately, then fetch + re-render once ready
  const key = getCurriculumKey(level);
  if (!_curriculumCache[key]) {
    loadCurriculumForLevel(level).then(data => {
      _curriculumCache[key] = data;
      const tab = document.getElementById('class-tab-curriculum');
      if (tab && _currentClassTab === 'curriculum') tab.innerHTML = renderCurriculumTabContent(level);
    });
    return '<div class="empty-state" style="padding:32px 0;"><div class="empty-icon">📚</div><div class="empty-title">Loading curriculum...</div></div>';
  }
  return renderCurriculumTabContent(level);
}

function renderCurriculumTabContent(level) {
  const key = getCurriculumKey(level);
  const curriculum = (_curriculumCache[key] && _curriculumCache[key].subjects) || {};
  const subjects = Object.keys(curriculum);
  const termLabel = {first:'First Term',second:'Second Term',third:'Third Term'}[_activeTerm];
  const coveredKey = key + '_' + _activeTerm;
  const covered = (curriculum.__covered && curriculum.__covered[coveredKey]) || {};
  const totalTopics = subjects.reduce((s,sub)=>s+(curriculum[sub]?.length||0),0);
  let coveredCount = 0;
  subjects.forEach(sub => { coveredCount += (covered[sub]||[]).length; });

  let html = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
      <div>
        <div style="font-size:14px;font-weight:700;color:var(--tx);">${level} — ${termLabel} Curriculum</div>
        <div style="font-size:12px;color:var(--tx3);margin-top:2px;">${coveredCount} of ${totalTopics} topics covered · Shared across all ${level} arms</div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <div style="height:8px;width:140px;background:var(--bor);border-radius:4px;overflow:hidden;">
          <div style="height:100%;width:${totalTopics?Math.round(coveredCount/totalTopics*100):0}%;background:var(--green);border-radius:4px;transition:width .4s;"></div>
        </div>
        <button class="btn-sm btn-navy" style="color:#fff;font-size:11px;" onclick="openModal('add-subject-modal')">+ Subject</button>
      </div>
    </div>
    <div class="term-selector">
      ${['first','second','third'].map(t=>`<button class="term-btn ${_activeTerm===t?'active':''}" onclick="setActiveTerm('${t}');renderClassDetail();">${{first:'First Term',second:'Second Term',third:'Third Term'}[t]}</button>`).join('')}
    </div>`;

  if (!subjects.length) {
    html += `<div class="empty-state"><div class="empty-icon">📚</div><div class="empty-title">No subjects yet</div><div class="empty-sub">Click "+ Subject" above to add the first subject for ${level}.</div></div>`;
    return html;
  }

  subjects.forEach(subject => {
    const topics = curriculum[subject] || [];
    const coveredTopics = covered[subject] || [];
    const pct = topics.length ? Math.round(coveredTopics.length/topics.length*100) : 0;
    const safeSub = subject.replace(/"/g, '&quot;');
    html += `<div class="curriculum-subject">
      <div class="curriculum-subject-header" style="cursor:pointer;" onclick="this.nextElementSibling.style.display=this.nextElementSibling.style.display==='none'?'block':'none'">
        <span class="curriculum-subject-name">${subject}</span>
        <span class="curriculum-progress">
          <span style="font-weight:700;color:var(--green);">${coveredTopics.length}/${topics.length}</span>
          <div style="width:60px;height:5px;background:var(--bor);border-radius:3px;overflow:hidden;">
            <div style="height:100%;width:${pct}%;background:var(--green);border-radius:3px;"></div>
          </div>
          ${pct}%
          <button class="btn-sm btn-outline" style="font-size:10px;padding:3px 8px;margin-left:6px;" onclick="event.stopPropagation();promptAddTopic('${level}','${safeSub}')">+ Topic</button>
          <button class="btn-sm btn-danger" style="font-size:10px;padding:3px 8px;" onclick="event.stopPropagation();removeSubject('${level}','${safeSub}')">Remove</button>
        </span>
      </div>
      <div class="curriculum-topics" style="display:none;">
        ${topics.map((topic,i) => {
          const done = coveredTopics.includes(i);
          return `<div class="curriculum-topic">
            <div class="topic-check ${done?'done':''}" onclick="toggleTopic('${level}','${safeSub}',${i})">
              ${done?'✓':''}
            </div>
            <div class="topic-name ${done?'done':''}" ondblclick="promptEditTopic('${level}','${safeSub}',${i})" title="Double-click to edit">${topic}</div>
            <div class="topic-week">Week ${i+1}</div>
            <button class="btn-sm btn-outline" style="font-size:9px;padding:2px 6px;" onclick="removeTopic('${level}','${safeSub}',${i})">✕</button>
          </div>`;
        }).join('')}
      </div>
    </div>`;
  });
  return html;
}

async function toggleTopic(level, subject, topicIndex) {
  const key = getCurriculumKey(level);
  const data = _curriculumCache[key];
  if (!data) return;
  if (!data.__covered) data.__covered = {};
  const coveredKey = key + '_' + _activeTerm;
  if (!data.__covered[coveredKey]) data.__covered[coveredKey] = {};
  if (!data.__covered[coveredKey][subject]) data.__covered[coveredKey][subject] = [];

  const arr = data.__covered[coveredKey][subject];
  const idx = arr.indexOf(topicIndex);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(topicIndex);

  const tab = document.getElementById('class-tab-curriculum');
  if (tab) tab.innerHTML = renderCurriculumTabContent(level);

  try {
    const update = {};
    update['__covered.' + coveredKey + '.' + subject] = arr;
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('curriculum').doc(key).set(update, { merge: true });
  } catch(e) { showToast('Sync error: ' + e.message); }
}

function promptAddTopic(level, subject) {
  const topic = prompt(`New topic for ${subject} (${level}):`);
  if (!topic || !topic.trim()) return;
  addTopicToFirestore(level, subject, topic.trim());
}

async function addTopicToFirestore(level, subject, topic) {
  const key = getCurriculumKey(level);
  const data = _curriculumCache[key];
  if (!data || !data.subjects) return;
  if (!data.subjects[subject]) data.subjects[subject] = [];
  data.subjects[subject].push(topic);

  const tab = document.getElementById('class-tab-curriculum');
  if (tab) tab.innerHTML = renderCurriculumTabContent(level);

  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('curriculum').doc(key).set({ subjects: data.subjects }, { merge: true });
    showToast('Topic added ✓');
  } catch(e) { showToast('Error: ' + e.message); }
}

function promptEditTopic(level, subject, topicIndex) {
  const key = getCurriculumKey(level);
  const data = _curriculumCache[key];
  const current = data?.subjects?.[subject]?.[topicIndex];
  if (current === undefined) return;
  const updated = prompt('Edit topic:', current);
  if (updated === null || !updated.trim()) return;
  data.subjects[subject][topicIndex] = updated.trim();

  const tab = document.getElementById('class-tab-curriculum');
  if (tab) tab.innerHTML = renderCurriculumTabContent(level);

  db.collection('schools').doc(currentProfile.schoolId)
    .collection('curriculum').doc(key).set({ subjects: data.subjects }, { merge: true })
    .then(() => showToast('Topic updated ✓'))
    .catch(e => showToast('Error: ' + e.message));
}

async function removeTopic(level, subject, topicIndex) {
  if (!confirm('Remove this topic?')) return;
  const key = getCurriculumKey(level);
  const data = _curriculumCache[key];
  if (!data || !data.subjects?.[subject]) return;
  data.subjects[subject].splice(topicIndex, 1);

  const tab = document.getElementById('class-tab-curriculum');
  if (tab) tab.innerHTML = renderCurriculumTabContent(level);

  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('curriculum').doc(key).set({ subjects: data.subjects }, { merge: true });
    showToast('Topic removed');
  } catch(e) { showToast('Error: ' + e.message); }
}

async function removeSubject(level, subject) {
  if (!confirm(`Remove "${subject}" entirely from ${level}'s curriculum? This deletes all its topics and progress.`)) return;
  const key = getCurriculumKey(level);
  const data = _curriculumCache[key];
  if (!data || !data.subjects) return;
  delete data.subjects[subject];

  const tab = document.getElementById('class-tab-curriculum');
  if (tab) tab.innerHTML = renderCurriculumTabContent(level);

  try {
    const update = {};
    update['subjects.' + subject] = firebase.firestore.FieldValue.delete();
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('curriculum').doc(key).update(update);
    showToast('Subject removed');
  } catch(e) { showToast('Error: ' + e.message); }
}

async function addNewSubject() {
  const name = document.getElementById('new-subject-name').value.trim();
  if (!name) { showToast('Enter a subject name'); return; }
  const level = _currentClassLevel;
  const key = getCurriculumKey(level);
  if (!_curriculumCache[key]) _curriculumCache[key] = { subjects: {} };
  if (!_curriculumCache[key].subjects) _curriculumCache[key].subjects = {};
  if (_curriculumCache[key].subjects[name]) { showToast('Subject already exists'); return; }
  _curriculumCache[key].subjects[name] = [];

  try {
    await db.collection('schools').doc(currentProfile.schoolId)
      .collection('curriculum').doc(key).set({ subjects: _curriculumCache[key].subjects }, { merge: true });
    showToast(name + ' added ✓');
    document.getElementById('new-subject-name').value = '';
    closeModal('add-subject-modal');
    const tab = document.getElementById('class-tab-curriculum');
    if (tab) tab.innerHTML = renderCurriculumTabContent(level);
  } catch(e) { showToast('Error: ' + e.message); }
}
