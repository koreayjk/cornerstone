// Live grades & attendance (Supabase). Loaded after live.js.
//   office:   Classes (create a class, pick its teacher, enroll students), and any class's
//             gradebook and attendance
//   teacher:  Gradebook and Attendance for their own classes
//   parent:   Academics: each child's classes with the average and letter, assignments, and
//             this school year's attendance
// RLS (supabase/migrations): teachers write only their classes' grades and their students'
// attendance; parents read only their own children's rows.
Object.assign(LIVE, { classes: [], enroll: [], grades: [], att: [], kids: [], gb: { cls: null, term: null, draft: {}, cols: [] }, attSel: { cls: null, date: null, draft: null }, clsForm: null });

// ---------- terms and averages ----------
// Fall runs August–December, Spring January–July; the school year starts on August 1
const liveTerm = (d = today()) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return m >= 8 ? `Fall ${y}` : `Spring ${y}` };
const liveTerms = () => { const d = today(), y = +d.slice(0, 4), m = +d.slice(5, 7), fy = m >= 8 ? y : y - 1; return [`Fall ${fy}`, `Spring ${fy + 1}`] };
const liveYearStart = () => { const d = today(), y = +d.slice(0, 4); return `${+d.slice(5, 7) >= 8 ? y : y - 1}-08-01` };
const liveTermName = term => { const [s, y] = term.split(' '); return t(s === 'Fall' ? 'live.gb.fall' : 'live.gb.spring', { year: y }) };
// grades 6-12 (middle and upper classes): major grades 60%, teacher-discretion (daily) 40%
const liveWeighted = cls => cls && cls.division !== 'lower';
function liveAvg(rows, weighted) {
  const sc = rows.filter(r => r.score !== null && r.score !== undefined && r.score !== '' && !Number.isNaN(Number(r.score)));
  const mean = a => a.reduce((s, r) => s + Number(r.score), 0) / a.length;
  if (!sc.length) return null;
  const major = sc.filter(r => (r.kind || 'major') === 'major'), daily = sc.filter(r => r.kind === 'daily');
  return Math.round(weighted && major.length && daily.length ? mean(major) * 0.6 + mean(daily) * 0.4 : mean(sc));
}
const liveStudent = id => LIVE.kids.find(s => s.id === id) || LIVE.students.find(s => s.id === id);
const liveClassStudents = cid => LIVE.enroll.filter(e => e.class_id === cid).map(e => liveStudent(e.student_id)).filter(Boolean)
  .sort((a, b) => (a.last_name + a.first_name).localeCompare(b.last_name + b.first_name));
const liveTeacherName = c => (c.teacher && c.teacher.full_name) || ((LIVE.accts.find(a => a.id === c.teacher_id) || {}).full_name) || '';
const liveMyClasses = () => LIVE.classes.filter(c => liveIsAdmin() || c.teacher_id === LIVE.user.id);

async function liveLoadSchool() {
  const sb = LIVE.sb;
  const [cl, en, st, gr, at] = await Promise.all([
    sb.from('classes').select('id,name,division,period,teacher_id,teacher:profiles!teacher_id(full_name)').order('name'),
    sb.from('enrollments').select('student_id,class_id'),
    sb.from('students').select('id,first_name,last_name,grade,student_code,dob,entered_on,is_international').order('grade').order('last_name'),
    sb.from('grades').select('id,student_id,class_id,term,label,score,kind,updated_at').order('updated_at').limit(10000),
    sb.from('attendance').select('id,student_id,date,status').gte('date', liveYearStart()).order('date').limit(20000)
  ]);
  if (!cl.error && cl.data) LIVE.classes = cl.data;
  if (!en.error && en.data) LIVE.enroll = en.data;
  if (!st.error && st.data) LIVE.kids = st.data;
  if (!gr.error && gr.data) LIVE.grades = gr.data;
  if (!at.error && at.data) LIVE.att = at.data;
}
const liveClassBox = () => `<div class="box"><div class="empty">${esc(t(liveIsAdmin() ? 'live.cls.noneAdmin' : 'live.cls.noneTeacher'))}</div></div>`;
const liveClassLabel = c => [c.name, c.period ? t('live.cls.periodN', { n: c.period }) : ''].filter(Boolean).join(' · ');
function liveClassPicker(id, sel, onchange) {
  return `<label for="${id}">${esc(t('live.cls.class'))}</label><select id="${id}" onchange="${onchange}">${liveMyClasses().map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(liveClassLabel(c))}</option>`).join('')}</select>`;
}

// ---------- gradebook (staff) ----------
function liveGbClass() {
  const mine = liveMyClasses(), g = LIVE.gb;
  if (!mine.some(c => c.id === g.cls)) { g.cls = mine.length ? mine[0].id : null; g.draft = {}; g.cols = [] }
  if (!g.term) g.term = liveTerm();
  return LIVE.classes.find(c => c.id === g.cls);
}
function liveGbColumns(cls) {
  const g = LIVE.gb, seen = new Map();
  LIVE.grades.filter(r => r.class_id === cls.id && r.term === g.term).forEach(r => { if (!seen.has(r.label)) seen.set(r.label, r.kind || 'major') });
  g.cols.forEach(c => { if (!seen.has(c.label)) seen.set(c.label, c.kind) });
  return [...seen].map(([label, kind]) => ({ label, kind }));
}
const liveGbKey = (sid, label) => sid + '\u0001' + label;
function liveGbScore(cls, sid, label) {
  const k = liveGbKey(sid, label);
  if (k in LIVE.gb.draft) return LIVE.gb.draft[k];
  const r = LIVE.grades.find(x => x.class_id === cls.id && x.term === LIVE.gb.term && x.student_id === sid && x.label === label);
  return r && r.score !== null ? Number(r.score) : '';
}
function liveGbRowAvg(cls, sid, cols) {
  return liveAvg(cols.map(c => ({ score: liveGbScore(cls, sid, c.label), kind: c.kind })), liveWeighted(cls));
}
const liveFmtAvg = (p, grade) => p === null ? '—' : `${p}% · ${letter(p, grade)}`;
function liveGradebookView() {
  const cls = liveGbClass();
  if (!cls) return liveClassBox();
  const g = LIVE.gb, cols = liveGbColumns(cls), kids = liveClassStudents(cls.id), w = liveWeighted(cls), dirty = Object.keys(g.draft).length || g.cols.length;
  const head = c => `${esc(c.label)}${w ? `<br><small class="gb-kind">${esc(t('live.gb.kind.' + c.kind))}</small>` : ''}`;
  return `<div class="box"><div class="live-pick"><div>${liveClassPicker('gbCls', cls.id, 'liveGbPick(this.value)')}</div>
<div><label for="gbTerm">${esc(t('live.gb.term'))}</label><select id="gbTerm" onchange="liveGbTerm(this.value)">${liveTerms().map(x => `<option value="${x}"${x === g.term ? ' selected' : ''}>${esc(liveTermName(x))}</option>`).join('')}</select></div></div>
<div class="boxh"><div><h2>${esc(liveClassLabel(cls))}</h2><div class="sub">${esc(t(w ? 'live.gb.hintWeighted' : 'live.gb.hint'))}</div></div>
<div class="gbact"><span class="tag" id="gbDirty"${dirty ? '' : ' hidden'}>${esc(t('gb.unsaved'))}</span><button class="sbtn pri" onclick="liveGbSave()">${esc(t('gb.save'))}</button></div></div>
${kids.length ? `<div class="tbl-wrap"><table class="gb"><tr><th>${esc(t('th.student'))}</th>${cols.map(c => `<th>${head(c)}</th>`).join('')}<th>${esc(t('th.average'))}</th></tr>
${kids.map(s => `<tr><td><b style="font-weight:600">${esc(liveStuName(s))}</b></td>${cols.map(c => `<td><input class="gbin" type="number" inputmode="numeric" min="0" max="100" step="1" value="${liveGbScore(cls, s.id, c.label)}" aria-label="${esc(t('gb.cell', { student: liveStuName(s), assignment: c.label }))}" oninput="liveGbInput(this,'${s.id}',${esc(JSON.stringify(c.label))})"></td>`).join('')}<td class="grade" id="gbavg-${s.id}">${esc(liveFmtAvg(liveGbRowAvg(cls, s.id, cols), s.grade))}</td></tr>`).join('')}
</table></div>` : `<div class="empty">${esc(t('live.cls.noStudents'))}</div>`}
<div class="gbadd"><label class="sr" for="gbNew">${esc(t('gb.addPh'))}</label><input id="gbNew" maxlength="80" placeholder="${esc(t('gb.addPh'))}" onkeydown="if(event.key==='Enter'&&!event.isComposing)liveGbAdd()">
${w ? `<label class="sr" for="gbKind">${esc(t('live.gb.kindLabel'))}</label><select id="gbKind">${['major', 'daily'].map(k => `<option value="${k}">${esc(t('live.gb.kind.' + k))}</option>`).join('')}</select>` : ''}<button class="sbtn" onclick="liveGbAdd()">${esc(t('gb.add'))}</button></div></div>`;
}
function liveGbLeave() { if (Object.keys(LIVE.gb.draft).length || LIVE.gb.cols.length) return confirm(t('live.gb.discard')); return true }
function liveGbPick(id) { if (!liveGbLeave()) return render(); Object.assign(LIVE.gb, { cls: id, draft: {}, cols: [] }); render() }
function liveGbTerm(term) { if (!liveGbLeave()) return render(); Object.assign(LIVE.gb, { term, draft: {}, cols: [] }); render() }
function liveGbInput(el, sid, label) {
  const raw = el.value.trim(), n = Number(raw), ok = raw === '' || (Number.isFinite(n) && n >= 0 && n <= 100);
  el.setAttribute('aria-invalid', String(!ok)); el.classList.toggle('bad', !ok);
  LIVE.gb.draft[liveGbKey(sid, label)] = raw === '' ? '' : ok ? Math.round(n * 100) / 100 : NaN;
  const cls = liveGbClass(), s = liveStudent(sid), cell = document.getElementById('gbavg-' + sid);
  if (cell) cell.textContent = ok ? liveFmtAvg(liveGbRowAvg(cls, sid, liveGbColumns(cls)), s.grade) : '—';
  document.getElementById('gbDirty').hidden = false;
}
function liveGbAdd() {
  const i = document.getElementById('gbNew'), label = i.value.trim(), k = document.getElementById('gbKind');
  if (!label) { toast(t('gb.needName')); i.focus(); return }
  const cls = liveGbClass();
  if (liveGbColumns(cls).some(c => c.label.toLowerCase() === label.toLowerCase())) { toast(t('live.gb.dupName')); i.focus(); return }
  LIVE.gb.cols.push({ label, kind: k ? k.value : 'major' }); render();
  const n = document.querySelector('.gb tr:nth-child(2) td:nth-last-child(2) input'); if (n) n.focus();
}
function liveGbSave() {
  const cls = liveGbClass(), g = LIVE.gb; if (!cls) return;
  if (Object.values(g.draft).some(v => Number.isNaN(v))) return toast(t('gb.invalid'));
  const cols = liveGbColumns(cls), kids = liveClassStudents(cls.id), rows = [];
  for (const c of cols) for (const s of kids) {
    const k = liveGbKey(s.id, c.label), isNew = g.cols.some(x => x.label === c.label);
    if (!(k in g.draft) && !isNew) continue;
    const v = liveGbScore(cls, s.id, c.label);
    rows.push({ student_id: s.id, class_id: cls.id, term: g.term, label: c.label, kind: c.kind, score: v === '' ? null : v, letter: v === '' ? null : letter(v, s.grade), updated_at: new Date().toISOString() });
  }
  if (!rows.length) return toast(t('gb.saved'));
  liveRun(async () => {
    const { error } = await LIVE.sb.from('grades').upsert(rows, { onConflict: 'student_id,class_id,term,label' });
    if (error) return toast(t('live.saveFailed'));
    g.draft = {}; g.cols = [];
    await liveLoadSchool(); render(); toast(t('gb.saved'));
  });
}

// ---------- attendance (staff) ----------
function liveAttView() {
  const a = LIVE.attSel, mine = liveMyClasses();
  if (!mine.some(c => c.id === a.cls)) { a.cls = mine.length ? mine[0].id : null; a.draft = null }
  if (!a.date) a.date = today();
  const cls = LIVE.classes.find(c => c.id === a.cls);
  if (!cls) return liveClassBox();
  const kids = liveClassStudents(cls.id), saved = {};
  LIVE.att.filter(r => r.date === a.date).forEach(r => { saved[r.student_id] = r.status });
  const d = a.draft || (a.draft = Object.fromEntries(kids.map(s => [s.id, saved[s.id] || 'present'])));
  const done = kids.length && kids.every(s => saved[s.id]), n = x => kids.filter(s => d[s.id] === x).length;
  return `<div class="box"><div class="live-pick"><div>${liveClassPicker('atCls', cls.id, 'liveAttPick(this.value)')}</div>
<div><label for="atDate">${esc(t('live.att.date'))}</label><input id="atDate" type="date" value="${a.date}" max="${today()}" onchange="liveAttDate(this.value)"></div></div>
<div class="boxh"><div><h2>${esc(t('att.title'))}</h2><div class="sub">${esc(t('att.sub', { course: liveClassLabel(cls), date: fmt.long(a.date) }))}</div></div>
<div class="gbact">${done ? `<span class="tag green">${esc(t('live.att.savedTag'))}</span>` : ''}<button class="sbtn" onclick="liveAttAll()">${esc(t('att.all'))}</button><button class="sbtn pri" onclick="liveAttSave()">${esc(t('att.save'))}</button></div></div>
${kids.length ? `<p class="attsum" id="attSum">${esc(t('att.summary', { p: n('present'), a: n('absent'), t: n('tardy'), e: n('excused') }))}</p>
${kids.map(s => `<fieldset class="attrow"><legend><b>${esc(liveStuName(s))}</b></legend><div class="seg">${ATT.map(x => `<label class="s-${x}"><input type="radio" name="att-${s.id}" value="${x}"${d[s.id] === x ? ' checked' : ''} onchange="liveAttSet('${s.id}','${x}')"><span>${esc(t('att.s.' + x))}</span></label>`).join('')}</div></fieldset>`).join('')}`
    : `<div class="empty">${esc(t('live.cls.noStudents'))}</div>`}</div>`;
}
function liveAttPick(id) { Object.assign(LIVE.attSel, { cls: id, draft: null }); render() }
function liveAttDate(d) { if (!d || d > today()) return render(); Object.assign(LIVE.attSel, { date: d, draft: null }); render() }
function liveAttSet(sid, x) {
  const d = LIVE.attSel.draft; d[sid] = x;
  const v = Object.values(d), n = s => v.filter(y => y === s).length, el = document.getElementById('attSum');
  if (el) el.textContent = t('att.summary', { p: n('present'), a: n('absent'), t: n('tardy'), e: n('excused') });
}
function liveAttAll() { Object.keys(LIVE.attSel.draft).forEach(k => { LIVE.attSel.draft[k] = 'present' }); render() }
function liveAttSave() {
  const a = LIVE.attSel, rows = Object.entries(a.draft || {}).map(([student_id, status]) => ({ student_id, date: a.date, status, recorded_by: LIVE.user.id }));
  if (!rows.length) return;
  liveRun(async () => {
    const { error } = await LIVE.sb.from('attendance').upsert(rows, { onConflict: 'student_id,date' });
    if (error) return toast(t('live.saveFailed'));
    a.draft = null; await liveLoadSchool(); render(); toast(t('att.saved'));
  });
}

// ---------- classes (office) ----------
const LIVE_DIVS = ['lower', 'middle', 'upper'];
function liveClassesView() {
  const list = LIVE.classes.map(c => {
    const n = LIVE.enroll.filter(e => e.class_id === c.id).length, tn = liveTeacherName(c);
    return `<div class="acct"><div class="acct-m"><b>${esc(liveClassLabel(c))}</b><small>${esc(t('live.cls.div.' + c.division))} · ${esc(tn || t('live.cls.noTeacher'))} · ${esc(t('live.cls.nStudents', { n }))}</small></div>
<div class="acct-a"><button class="sbtn" onclick="liveClsEdit('${c.id}')" aria-label="${esc(t('live.cls.editA', { name: c.name }))}">${esc(t('live.cls.edit'))}</button></div></div>`;
  }).join('');
  return (LIVE.clsForm ? liveClsFormBox() : `<div class="live-add"><button class="sbtn pri" onclick="liveClsNew()">${esc(t('live.cls.add'))}</button></div>`)
    + `<div class="box"><h2>${esc(t('title.classes'))}</h2><div class="sub">${esc(t('live.cls.sub', { n: LIVE.classes.length }))}</div>${list || `<div class="empty">${esc(t('live.cls.empty'))}</div>`}</div>`;
}
function liveClsNew() { LIVE.clsForm = { id: null, name: '', division: 'upper', period: '', teacher_id: '', students: [] }; liveClsShow() }
function liveClsEdit(id) {
  const c = LIVE.classes.find(x => x.id === id); if (!c) return;
  LIVE.clsForm = { id, name: c.name, division: c.division, period: c.period || '', teacher_id: c.teacher_id || '', students: LIVE.enroll.filter(e => e.class_id === id).map(e => e.student_id) };
  liveClsShow();
}
function liveClsShow() { render(); const f = document.getElementById('lcName'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus() } }
function liveClsCancel() { LIVE.clsForm = null; render() }
function liveClsFormBox() {
  const f = LIVE.clsForm, staff = LIVE.accts.filter(a => a.role !== 'parent');
  const pool = (LIVE.students.length ? LIVE.students : LIVE.kids);
  return `<form class="box live-form" novalidate onsubmit="liveClsSave(event)"><h2>${esc(t(f.id ? 'live.cls.editTitle' : 'live.cls.newTitle'))}</h2><div class="sub">${esc(t('live.cls.formSub'))}</div>
<label for="lcName">${esc(t('live.cls.name'))}</label><input id="lcName" value="${esc(f.name)}" maxlength="80" autocomplete="off" required>
<div class="row2"><div><label for="lcDiv">${esc(t('live.cls.division'))}</label><select id="lcDiv">${LIVE_DIVS.map(d => `<option value="${d}"${d === f.division ? ' selected' : ''}>${esc(t('live.cls.div.' + d))}</option>`).join('')}</select></div>
<div><label for="lcPeriod">${esc(t('live.cls.period'))}</label><input id="lcPeriod" type="number" inputmode="numeric" min="1" max="12" value="${esc(f.period)}"></div></div>
<label for="lcTeacher">${esc(t('live.cls.teacher'))}</label><select id="lcTeacher"><option value="">${esc(t('live.cls.noTeacher'))}</option>${staff.map(a => `<option value="${a.id}"${a.id === f.teacher_id ? ' selected' : ''}>${esc(a.full_name)} · ${esc(t('role.' + a.role))}</option>`).join('')}</select>
<fieldset class="invkids" id="lcKids"><legend>${esc(t('live.cls.students'))}</legend>${pool.map(s => `<label class="chk"><input type="checkbox" value="${s.id}"${f.students.includes(s.id) ? ' checked' : ''}><span>${esc(liveStuName(s))} · ${esc(liveGrade(s.grade))}</span></label>`).join('') || `<p class="hint">${esc(t('live.acct.noStudents'))}</p>`}</fieldset>
<p class="hint si-msg" id="lcMsg" role="status" aria-live="polite"></p>
<div class="si-row"><button class="sbtn pri" type="submit">${esc(t('live.save'))}</button><button class="sbtn" type="button" onclick="liveClsCancel()">${esc(t('live.cancel'))}</button>${f.id ? `<button class="sbtn" type="button" onclick="liveClsDelete()">${esc(t('live.cls.delete'))}</button>` : ''}</div></form>`;
}
function liveClsSave(ev) {
  ev.preventDefault();
  const v = id => document.getElementById(id).value.trim(), f = LIVE.clsForm;
  const row = { name: v('lcName'), division: v('lcDiv'), period: v('lcPeriod') ? Number(v('lcPeriod')) : null, teacher_id: v('lcTeacher') || null };
  if (!row.name) { const m = document.getElementById('lcMsg'); m.textContent = t('live.cls.needName'); m.classList.add('bad'); return }
  const want = [...document.querySelectorAll('#lcKids input:checked')].map(i => i.value);
  const id = f.id || crypto.randomUUID(), had = f.id ? LIVE.enroll.filter(e => e.class_id === id).map(e => e.student_id) : [];
  const add = want.filter(s => !had.includes(s)), drop = had.filter(s => !want.includes(s));
  liveRun(async () => {
    const sb = LIVE.sb;
    const { error } = await (f.id ? sb.from('classes').update(row).eq('id', id) : sb.from('classes').insert({ id, ...row }));
    if (error) return toast(t('live.saveFailed'));
    if (add.length) { const r = await sb.from('enrollments').insert(add.map(student_id => ({ student_id, class_id: id }))); if (r.error) return toast(t('live.saveFailed')) }
    if (drop.length) { const r = await sb.from('enrollments').delete().eq('class_id', id).in('student_id', drop); if (r.error) return toast(t('live.saveFailed')) }
    LIVE.clsForm = null; await liveLoadSchool(); render(); toast(t('live.cls.saved', { name: row.name }));
  });
}
function liveClsDelete() {
  const f = LIVE.clsForm; if (!f || !f.id) return;
  if (!confirm(t('live.cls.confirmDelete', { name: f.name }))) return;
  liveRun(async () => {
    const { error } = await LIVE.sb.from('classes').delete().eq('id', f.id);
    if (error) return toast(t('live.saveFailed'));
    LIVE.clsForm = null; await liveLoadSchool(); render(); toast(t('live.cls.deleted'));
  });
}

// ---------- academics (parent) ----------
function liveAcadView() {
  const kids = LIVE.kids;
  if (!kids.length) return `<div class="box"><div class="empty">${esc(t('live.acad.noKids'))}</div></div>`;
  const term = LIVE.gb.term || (LIVE.gb.term = liveTerm());
  return `<div class="live-pick live-pick-one"><div><label for="acTerm">${esc(t('live.gb.term'))}</label><select id="acTerm" onchange="LIVE.gb.term=this.value;render()">${liveTerms().map(x => `<option value="${x}"${x === term ? ' selected' : ''}>${esc(liveTermName(x))}</option>`).join('')}</select></div></div>`
    + kids.map(s => liveKidBox(s, term)).join('');
}
function liveKidBox(s, term) {
  const cls = LIVE.enroll.filter(e => e.student_id === s.id).map(e => LIVE.classes.find(c => c.id === e.class_id)).filter(Boolean);
  const rows = c => LIVE.grades.filter(r => r.student_id === s.id && r.class_id === c.id && r.term === term);
  const att = LIVE.att.filter(r => r.student_id === s.id), n = x => att.filter(r => r.status === x).length;
  const recent = att.filter(r => r.status !== 'present').slice(-5).reverse();
  const table = cls.length ? `<div class="tbl-wrap"><table class="acadt"><tr><th>${esc(t('th.course'))}</th><th class="col-t">${esc(t('th.teacher'))}</th><th>${esc(t('th.progress'))}</th><th>${esc(t('th.grade'))}</th></tr>
${cls.map(c => { const r = rows(c), p = liveAvg(r, liveWeighted(c)); return `<tr><td><b style="font-weight:600">${esc(c.name)}</b>${r.length ? `<details class="live-asg"><summary>${esc(t('live.acad.assignments', { n: r.length }))}</summary><ul>${r.map(x => `<li><span>${esc(x.label)}${liveWeighted(c) ? ` · ${esc(t('live.gb.kind.' + (x.kind || 'major')))}` : ''}</span><b>${x.score === null ? '—' : esc(String(Number(x.score)))}</b></li>`).join('')}</ul></details>` : ''}</td><td class="col-t" style="color:var(--muted)">${esc(liveTeacherName(c))}</td><td>${p === null ? `<small style="color:var(--muted)">${esc(t('live.acad.noGrades'))}</small>` : `<div class="bar2"><i style="width:${p}%"></i></div><small style="color:var(--muted)">${p}%</small>`}</td><td class="grade">${p === null ? '—' : letter(p, s.grade)}</td></tr>` }).join('')}
</table></div>` : `<div class="empty">${esc(t('live.acad.noClasses'))}</div>`;
  return `<div class="grid2 live-kid"><div class="box"><h2>${esc(liveStuName(s))}</h2><div class="sub">${esc(liveGrade(s.grade))} · ${esc(liveTermName(term))}</div>${table}</div>
<div><div class="box kpi" style="margin-bottom:18px"><span>${esc(t('kpi.present'))}</span><b>${n('present') + n('tardy')}</b><small>${esc(t('live.acad.daysYear'))}</small></div>
<div class="box kpi"><span>${esc(t('kpi.absentTardy'))}</span><b>${n('absent') + n('excused')} · ${n('tardy')}</b><small>${esc(t('live.acad.excusedN', { n: n('excused') }))}</small>
${recent.length ? `<ul class="live-att">${recent.map(r => `<li>${esc(fmt.day(r.date))} · ${esc(t('att.s.' + r.status))}</li>`).join('')}</ul>` : ''}</div></div></div>`;
}
