// Live admissions and attendance alerts (Supabase, office only): the board on the Students page follows the school's
// process — inquiry → free 3-day trial → application → interview → enrolled (or "not now").
// Enrolling creates the student record and links it to the admission; the office then sets up
// tuition and invites the parent (both prefilled from here). RLS: only the office reads these rows.
const LIVE_ADM_STAGES = ['inquiry', 'trial', 'applied', 'interview', 'enrolled'];
const LIVE_ADM_DOCS = ['app', 'rec', 'imm', 'scr', 'int', 'reg'];
LIVE.adm = { list: [], tab: 'roster', adding: false, open: null };

async function liveLoadAdmissions() {
  const { data, error } = await LIVE.sb.from('admissions')
    .select('id,first_name,last_name,grade,guardian,phone,email,lang,stage,stage_on,trial_day,interview_on,checklist,note,student_id,created_at')
    .order('created_at');
  if (!error && data) LIVE.adm.list = data;
}
const liveAdmOpen = () => LIVE.adm.list.filter(a => a.stage !== 'enrolled' && a.stage !== 'declined').length;
const liveAdmName = a => `${a.first_name} ${a.last_name}`;
const liveAdmDays = a => Math.max(0, Math.round((new Date(today() + 'T12:00:00') - new Date(a.stage_on + 'T12:00:00')) / 864e5));

// the Students page: the roster and the admissions board as two tabs
function liveStudentsView() {
  const tab = LIVE.adm.tab;
  const b = (k, label, n) => `<button class="${tab === k ? 'on' : ''}" aria-pressed="${tab === k}" onclick="liveAdmTab('${k}')">${esc(t(label))}${n != null ? ` <span>${n}</span>` : ''}</button>`;
  return `<div class="kids off-tabs" role="group" aria-label="${esc(t('off.tabs'))}">${b('roster', 'off.tab.records', LIVE.students.length)}${b('adm', 'off.tab.adm', liveAdmOpen())}${b('att', 'off.tab.att', liveAlertRows().filter(r => r.level !== 'ok').length)}</div>`
    + (tab === 'adm' ? liveAdmView() : tab === 'att' ? liveAlertView() : liveRosterView());
}
function liveAdmTab(k) { LIVE.adm.tab = k; LIVE.adm.open = null; render() }

function liveAdmView() {
  const shown = LIVE.adm.list.filter(a => a.stage !== 'declined');
  const declined = LIVE.adm.list.length - shown.length;
  const col = st => {
    const items = shown.filter(a => a.stage === st);
    return `<div class="adm-col"><h3>${esc(t('adm.st.' + st))} <span>${items.length}</span></h3>${items.map(liveAdmCard).join('') || '<p class="empty">—</p>'}</div>`;
  };
  return `<div class="box"><div class="boxh"><div><h2>${esc(t('adm.title'))}</h2><div class="sub">${esc(t('adm.sub'))}</div></div>
<div class="fin-tools"><button class="sbtn pri" onclick="liveAdmAdd()">${esc(t('adm.add'))}</button></div></div>
${LIVE.adm.adding ? liveAdmForm() : ''}
<div class="adm-board">${LIVE_ADM_STAGES.map(col).join('')}</div>
<p class="fin-note">${esc(t('live.adm.note'))}${declined ? ' ' + esc(t('live.adm.declinedN', { n: declined })) : ''}</p></div>`;
}
function liveAdmCard(a) {
  const extra = a.stage === 'trial' ? t('adm.trialDay', { n: a.trial_day || 1 })
    : a.stage === 'interview' && a.interview_on ? t('adm.interviewOn', { date: fmt.day(a.interview_on) })
      : a.stage === 'applied' || a.stage === 'interview' ? t('off.docsN', { n: a.checklist.length, total: LIVE_ADM_DOCS.length }) : '';
  const next = { inquiry: 'adm.toTrial', trial: 'adm.toApplied', applied: 'adm.toInterview', interview: 'adm.enroll' }[a.stage];
  const hasParent = a.student_id && LIVE.accts.some(x => (x.students || []).includes(a.student_id));
  const billed = a.student_id && LIVE.fin.rows.some(x => x.student_id === a.student_id);
  const contact = [a.phone ? `<a href="tel:${esc(a.phone.replace(/[^\d+]/g, ''))}">${esc(a.phone)}</a>` : '', a.email ? `<a href="mailto:${esc(a.email)}">${esc(a.email)}</a>` : ''].filter(Boolean).join(' · ');
  const acts = a.stage === 'enrolled'
    ? `${billed ? '' : `<button class="sbtn" onclick="liveAdmTuition('${a.id}')">${esc(t('live.adm.tuition'))}</button>`}${hasParent ? `<span class="tag green">${esc(t('live.adm.hasParent'))}</span>` : `<button class="sbtn pri" onclick="liveAdmInvite('${a.id}')">${esc(t('live.adm.invite'))}</button>`}`
    : `<button class="sbtn${a.stage === 'interview' ? ' pri' : ''}" onclick="liveAdmNext('${a.id}')">${esc(t(next))}</button><button class="sbtn" onclick="liveAdmDetails('${a.id}')" aria-expanded="${LIVE.adm.open === a.id}">${esc(t('live.adm.details'))}</button><button class="sbtn" onclick="liveAdmDecline('${a.id}')">${esc(t('adm.decline'))}</button>`;
  return `<div class="adm-card"><b>${esc(liveAdmName(a))}</b><small>${esc(liveGrade(a.grade))} · ${esc(a.guardian)} · ${esc(a.lang.toUpperCase())}</small>
${contact ? `<small>${contact}</small>` : ''}
${extra ? `<span class="tag gold">${esc(extra)}</span>` : ''}${a.note ? `<p>${esc(a.note)}</p>` : ''}
<small>${esc(t('adm.days', { n: liveAdmDays(a) }))}</small>
<div class="btns">${acts}</div>${LIVE.adm.open === a.id ? liveAdmDetailForm(a) : ''}</div>`;
}
function liveAdmForm() {
  const langs = [['en', 'English'], ['ko', '한국어'], ['zh', '中文'], ['es', 'Español']];
  return `<div class="fin-form off-new"><form onsubmit="liveAdmSave(event)"><h3>${esc(t('adm.add'))}</h3>
<label>${esc(t('live.stu.first'))}<input name="first" required maxlength="80" autocomplete="off"></label>
<label>${esc(t('live.stu.last'))}<input name="last" required maxlength="80" autocomplete="off"></label>
<label>${esc(t('off.f.grade'))}<select name="grade">${LIVE_GRADES.map(g => `<option value="${g}"${g === 1 ? ' selected' : ''}>${esc(liveGrade(g))}</option>`).join('')}</select></label>
<label>${esc(t('off.f.guardian'))}<input name="guardian" required maxlength="120" autocomplete="off"></label>
<label>${esc(t('off.f.phone'))}<input name="phone" type="tel" maxlength="40" autocomplete="off"></label>
<label>${esc(t('off.f.email'))}<input name="email" type="email" maxlength="200" autocomplete="off"></label>
<label>${esc(t('off.f.lang'))}<select name="lang">${langs.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
<label class="wide">${esc(t('fin.memo'))}<input name="note" maxlength="500"></label>
<div class="btns"><button class="sbtn pri">${esc(t('fin.save'))}</button><button type="button" class="sbtn" onclick="liveAdmAdd()">${esc(t('fin.cancel'))}</button></div></form></div>`;
}
function liveAdmDetailForm(a) {
  return `<form class="adm-detail" onsubmit="liveAdmSaveDetails(event,'${a.id}')">
${a.stage === 'trial' ? `<label>${esc(t('live.adm.trialDay'))}<select name="trial_day">${[1, 2, 3].map(n => `<option value="${n}"${(a.trial_day || 1) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
${a.stage === 'interview' ? `<label>${esc(t('live.adm.interview'))}<input name="interview_on" type="date" value="${esc(a.interview_on || '')}"></label>` : ''}
<fieldset><legend>${esc(t('off.th.checklist'))}</legend>${LIVE_ADM_DOCS.map(d => `<label class="chk"><input type="checkbox" name="doc_${d}"${a.checklist.includes(d) ? ' checked' : ''}> ${esc(t('off.doc.' + d))}</label>`).join('')}</fieldset>
<label>${esc(t('off.f.phone'))}<input name="phone" type="tel" maxlength="40" value="${esc(a.phone || '')}"></label>
<label>${esc(t('off.f.email'))}<input name="email" type="email" maxlength="200" value="${esc(a.email || '')}"></label>
<label>${esc(t('fin.memo'))}<input name="note" maxlength="500" value="${esc(a.note || '')}"></label>
<div class="btns"><button class="sbtn pri">${esc(t('fin.save'))}</button><button type="button" class="sbtn" onclick="liveAdmDetails('${a.id}')">${esc(t('fin.cancel'))}</button></div></form>`;
}

// ---------- actions ----------
async function liveAdmDone(error, key, vars) {
  if (error) return toast(t('live.error'));
  LIVE.adm.adding = false; LIVE.adm.open = null;
  await liveLoadAdmissions(); render(); if (key) toast(t(key, vars));
}
function liveAdmAdd() { LIVE.adm.adding = !LIVE.adm.adding; render(); const i = document.querySelector('.off-new input'); if (i) i.focus() }
function liveAdmDetails(id) { LIVE.adm.open = LIVE.adm.open === id ? null : id; render(); const i = document.querySelector('.adm-detail select, .adm-detail input'); if (i) i.focus() }
function liveAdmSave(e) {
  e.preventDefault();
  const f = new FormData(e.target), v = k => String(f.get(k) || '').trim();
  const row = { first_name: v('first'), last_name: v('last'), grade: Number(f.get('grade')), guardian: v('guardian'), phone: v('phone') || null, email: v('email').toLowerCase() || null, lang: f.get('lang'), note: v('note') || null, stage: 'inquiry', stage_on: today(), checklist: [] };
  if (!row.first_name || !row.last_name || !row.guardian) return;
  liveRun(async () => { const { error } = await LIVE.sb.from('admissions').insert(row); await liveAdmDone(error, 'fin.saved') });
}
function liveAdmSaveDetails(e, id) {
  e.preventDefault();
  const f = new FormData(e.target), v = k => String(f.get(k) || '').trim();
  const row = { checklist: LIVE_ADM_DOCS.filter(d => f.get('doc_' + d)), phone: v('phone') || null, email: v('email').toLowerCase() || null, note: v('note') || null };
  if (f.has('trial_day')) row.trial_day = Number(f.get('trial_day'));
  if (f.has('interview_on')) row.interview_on = v('interview_on') || null;
  liveRun(async () => { const { error } = await LIVE.sb.from('admissions').update(row).eq('id', id); await liveAdmDone(error, 'fin.saved') });
}
function liveAdmNext(id) {
  const a = LIVE.adm.list.find(x => x.id === id); if (!a) return;
  if (a.stage === 'interview') return liveAdmEnroll(a);
  const stage = LIVE_ADM_STAGES[LIVE_ADM_STAGES.indexOf(a.stage) + 1], row = { stage, stage_on: today() };
  if (stage === 'trial') row.trial_day = 1;
  if (stage === 'applied' && !a.checklist.includes('app')) row.checklist = [...a.checklist, 'app'];
  liveRun(async () => {
    const { error } = await LIVE.sb.from('admissions').update(row).eq('id', id);
    await liveAdmDone(error, 'adm.moved', { name: liveAdmName(a), stage: t('adm.st.' + stage) });
    if (!error && stage === 'interview') liveAdmDetails(id);   // pick the interview date next
  });
}
// enrolling creates the student record and links it; tuition and the parent's invitation follow
function liveAdmEnroll(a) {
  if (!confirm(t('live.adm.confirmEnroll', { name: liveAdmName(a) }))) return;
  liveRun(async () => {
    const sid = crypto.randomUUID();
    const st = await LIVE.sb.from('students').insert({ id: sid, first_name: a.first_name, last_name: a.last_name, grade: a.grade, division: liveDivision(a.grade), entered_on: today(), is_international: false });
    if (st.error) return toast(t('live.error'));
    const { error } = await LIVE.sb.from('admissions').update({ stage: 'enrolled', stage_on: today(), student_id: sid, checklist: [...new Set([...a.checklist, 'int'])] }).eq('id', a.id);
    await liveLoadOffice();
    await liveAdmDone(error, 'live.adm.enrolled', { name: liveAdmName(a) });
  });
}
function liveAdmDecline(id) {
  const a = LIVE.adm.list.find(x => x.id === id); if (!a) return;
  liveRun(async () => { const { error } = await LIVE.sb.from('admissions').update({ stage: 'declined', stage_on: today() }).eq('id', id); await liveAdmDone(error, 'adm.declined', { name: liveAdmName(a) }) });
}
function liveAdmInvite(id) {
  const a = LIVE.adm.list.find(x => x.id === id); if (!a) return;
  LIVE.invPrefill = { name: a.guardian, email: a.email || '', lang: a.lang, student: a.student_id };
  S.inviteRole = 'parent'; go('accts');
}
async function liveAdmTuition(id) {
  const a = LIVE.adm.list.find(x => x.id === id); if (!a) return;
  await liveLoadTuition();
  LIVE.fin.setup = a.student_id; go('fin');
}

// ---------- attendance alerts (from teachers' daily attendance) ----------
// 2026-27 Student Handbook: grades 9–12 lose credit after 10 absences in a semester; K–8 may not
// be promoted after 18 absences in the school year; 7 unexcused tardies in a semester send an
// email home. "Watch" at 70% of the limit or 5 tardies. Excused absences still count as absences.
const liveSemStart = () => { const d = today(), m = +d.slice(5, 7); return m >= 8 ? d.slice(0, 4) + '-08-01' : d.slice(0, 4) + '-01-01' };
function liveAlertRows() {
  const sem = liveSemStart(), year = liveYearStart();
  return LIVE.students.filter(s => !(LIVE.records[s.id] || {}).withdrawn).map(s => {
    const hs = s.grade >= 9, from = hs ? sem : year, limit = hs ? 10 : 18;
    const mine = (LIVE.att || []).filter(a => a.student_id === s.id);
    const away = mine.filter(a => a.date >= from && (a.status === 'absent' || a.status === 'excused'));
    const abs = away.length, exc = away.filter(a => a.status === 'excused').length;
    const tardy = mine.filter(a => a.date >= sem && a.status === 'tardy').length;
    const level = abs >= limit || tardy >= 7 ? 'limit' : abs / limit >= 0.7 || tardy >= 5 ? 'watch' : 'ok';
    return { s, abs, exc, tardy, limit, hs, level };
  }).sort((a, b) => ({ limit: 0, watch: 1, ok: 2 }[a.level] - { limit: 0, watch: 1, ok: 2 }[b.level]) || b.abs / b.limit - a.abs / a.limit);
}
function liveAlertView() {
  const rows = liveAlertRows(), parents = id => LIVE.accts.filter(a => a.role === 'parent' && (a.students || []).includes(id));
  return `<div class="box"><div class="boxh"><div><h2>${esc(t('attw.title'))}</h2><div class="sub">${esc(t('attw.sub'))}</div></div></div>
<div class="tbl-wrap"><table class="fin-t att-t"><thead><tr><th>${esc(t('fin.th.student'))}</th><th>${esc(t('attw.th.abs'))}</th><th>${esc(t('attw.th.tardy'))}</th><th>${esc(t('attw.th.status'))}</th><th><span class="sr">${esc(t('fin.th.actions'))}</span></th></tr></thead><tbody>
${rows.map(r => { const ps = parents(r.s.id); return `<tr class="lv-${r.level}"><td><b>${esc(liveStuName(r.s))}</b><small>${esc(liveGrade(r.s.grade))}${ps.length ? ' · ' + esc(ps.map(p => p.full_name).join(', ')) : ''}</small></td>
<td><div class="bar2"><i style="width:${Math.min(100, Math.round(r.abs / r.limit * 100))}%"></i></div><small>${esc(t('attw.absOf', { n: r.abs, limit: r.limit, exc: r.exc }))}</small></td>
<td><b>${r.tardy}</b><small>${esc(t('attw.tardyOf'))}</small></td>
<td><span class="tag ${r.level === 'limit' ? 'urgent' : r.level === 'watch' ? 'gold' : 'green'}">${esc(t('attw.lv.' + r.level))}</span><small>${esc(r.level === 'ok' ? '' : t(r.tardy >= 7 ? 'attw.why.tardy' : r.hs ? 'attw.why.hs' : 'attw.why.k8'))}</small></td>
<td class="act">${r.level !== 'ok' && ps.length ? `<button class="sbtn gold" onclick="liveAlertNotice('${r.s.id}')">${esc(t('attw.notice'))}</button>` : ''}</td></tr>` }).join('') || `<tr><td colspan="5" class="empty">${esc(t('live.stu.empty'))}</td></tr>`}
</tbody></table></div><p class="fin-note">${esc(t('attw.note'))}</p></div>`;
}
// the notice is written in the parent's language (their account setting) and opens in their mail app
async function liveAlertNotice(id) {
  const r = liveAlertRows().find(x => x.s.id === id), p = LIVE.accts.find(a => a.role === 'parent' && (a.students || []).includes(id));
  if (!r || !p) return;
  const L = p.lang || 'en', phone = (LIVE.records[id] || {}).phone || '';
  await I18N.loadLang(L);
  const T = (k, v) => I18N.tIn(L, k, v), first = r.s.first_name;
  const body = [T('rem.hello', { name: p.full_name }), r.tardy >= 7 ? T('attn.tardy', { name: first, n: r.tardy }) : T(r.hs ? 'attn.hs' : 'attn.k8', { name: first, n: r.abs, limit: r.limit }), T('attn.p2'), T('rem.sign')];
  const subject = T('attn.subject', { name: first });
  document.getElementById('doc').innerHTML = `<div class="doc-actions"><button onclick="closeModal()">${esc(t('docm.close'))}</button></div>
<div class="rem"><h2>${esc(t('attw.notice'))}</h2><div class="rem-i"><div class="rem-h"><b>${esc(p.full_name)}</b><span>${[p.email, phone, L.toUpperCase()].filter(Boolean).map(esc).join(' · ')}</span></div>
<p class="rem-s">${esc(subject)}</p>${body.map(l => `<p>${esc(l)}</p>`).join('')}
<div class="btns"><a class="sbtn pri" href="mailto:${esc(p.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.join('\n\n'))}">${esc(t('fin.remEmail'))}</a></div></div></div>`;
  openModal();
}
