// Live portal (Supabase): real sign-in for invited accounts, and the school calendar the
// office keeps. Everything else in the portal is still the demo (js/portal/demo.js) until
// it moves to the database step by step (CLAUDE.md §7, step 5).
//   * public calendar: every visitor (demo included) sees the office's current dates
//   * sign-in: email + password, a one-time email link, or "forgot password"
//   * invitation / reset links land here (#access_token=…&type=invite|recovery) → choose a password
//   * signed in as office staff (admin): add, edit and delete dates; the website shows them at once
const LIVE = { sb: null, user: null, profile: null, form: null, busy: false, anns: [] };
const LIVE_KINDS = ['event', 'off', 'early', 'staff', 'sat', 'notice', 'last'];
const LIVE_SESSION = (() => { try { return 'sb-' + new URL(CCA_SUPABASE.url).hostname.split('.')[0] + '-auth-token' } catch (e) { return '' } })();
const LIVE_HASH = new URLSearchParams(location.hash.replace(/^#/, ''));
const portalUrl = () => location.origin + location.pathname;

// database row → the portal's event shape (see S.events in demo.js)
function toPortalEvent(r) {
  const i18n = {};
  for (const l of TR_LANGS) { const x = (r.translations || {})[l]; if (x) i18n[l] = { title: x.title || '', s: x.note || '' } }
  return { id: r.id, row: r, kind: { off: 'off', staff: 'off', early: 'early', sat: 'sat' }[r.kind], date: r.starts_on, until: r.ends_on && r.ends_on !== r.starts_on ? r.ends_on : undefined,
    time: r.start_time ? r.start_time.slice(0, 5) : undefined, title: r.title, s: r.note || '', priv: r.is_public === false, i18n };
}
function useRows(rows) {
  const td = today();
  S.events = rows.map(toPortalEvent);
  S.events.filter(e => (e.until || e.date) >= td).slice(0, 4).forEach(e => { e.upcoming = true });
  S.eventsLive = true;
}

// ---------- public calendar for everyone ----------
loadPublicEvents().then(rows => { if (rows && !LIVE.user) { useRows(rows); render() } });

// ---------- Supabase Auth ----------
const liveMsg = (text, bad) => { const m = document.getElementById('siMsg'); if (m) { m.textContent = text; m.classList.toggle('bad', !!bad) } };
const liveEmail = () => (document.getElementById('siEmail').value || '').trim();
async function liveClient() { if (!LIVE.sb) LIVE.sb = await getSupabase(); return LIVE.sb }
async function liveRun(fn) {
  if (LIVE.busy) return; LIVE.busy = true;
  try { await fn() } catch (e) { if (S.role === 'live') toast(t('live.error')); else liveMsg(t('live.error'), true) } finally { LIVE.busy = false }
}
function liveSignIn(ev) {
  ev.preventDefault();
  const email = liveEmail(), password = document.getElementById('siPass').value;
  if (!email || !password) return liveMsg(t('live.needBoth'), true);
  liveRun(async () => {
    const sb = await liveClient();
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return liveMsg(t('live.badCreds'), true);
    await liveEnter(data.user);
  });
}
function liveMagic() {
  const email = liveEmail();
  if (!email) return liveMsg(t('live.needEmail'), true);
  liveRun(async () => {
    const sb = await liveClient();
    // shouldCreateUser: false: only invited accounts get a link (there is no public sign-up)
    await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: portalUrl() } });
    liveMsg(t('live.linkSent'));   // same answer whether or not the address has an account
  });
}
function liveForgot() {
  const email = liveEmail();
  if (!email) return liveMsg(t('live.needEmail'), true);
  liveRun(async () => {
    const sb = await liveClient();
    await sb.auth.resetPasswordForEmail(email, { redirectTo: portalUrl() });
    liveMsg(t('live.resetSent'));
  });
}
// invitation or password reset: choose a password before going in
function liveSetPassword(kind) {
  const f = document.getElementById('signin');
  f.open = true;
  f.innerHTML = `<summary>${esc(t('live.setTitle'))}</summary><form novalidate onsubmit="liveSavePassword(event)">
<p class="hint">${esc(t(kind === 'invite' ? 'live.setInvite' : 'live.setReset'))}</p>
<label for="siNew">${esc(t('live.newPass'))}</label><input id="siNew" type="password" autocomplete="new-password" minlength="8" required>
<label for="siNew2">${esc(t('live.newPass2'))}</label><input id="siNew2" type="password" autocomplete="new-password" minlength="8" required>
<div class="si-row"><button class="sbtn pri" type="submit">${esc(t('live.setSave'))}</button></div>
<p class="hint si-msg" id="siMsg" role="status" aria-live="polite"></p></form>`;
  document.getElementById('siNew').focus();
}
function liveSavePassword(ev) {
  ev.preventDefault();
  const a = document.getElementById('siNew').value, b = document.getElementById('siNew2').value;
  if (a.length < 8) return liveMsg(t('live.passShort'), true);
  if (a !== b) return liveMsg(t('live.passMismatch'), true);
  liveRun(async () => {
    const sb = await liveClient();
    const { data, error } = await sb.auth.updateUser({ password: a });
    if (error) return liveMsg(t('live.error'), true);
    toast(t('live.passSaved'));
    await liveEnter(data.user);
  });
}
async function liveEnter(user) {
  const sb = await liveClient();
  const { data } = await sb.from('profiles').select('full_name,role,lang').eq('id', user.id).limit(1);
  const profile = data && data[0];
  if (!profile) {   // signed in, but the office never set this account up: nothing to show
    await sb.auth.signOut();
    return liveMsg(t('live.noProfile'), true);
  }
  LIVE.user = user; LIVE.profile = profile;
  await Promise.all([liveReload(), liveLoadAnns()]);
  S.role = 'live'; S.view = 'ann'; S.calMonth = null;
  document.body.classList.add('is-live');
  const badge = document.querySelector('.p-top .demo');
  if (badge) { badge.dataset.i18n = 'live.badge'; badge.textContent = t('live.badge') }
  const exit = document.querySelector('.p-top .sbtn.pri');
  if (exit) { exit.dataset.i18n = 'live.signOut'; exit.textContent = t('live.signOut') }
  closeLogin(); document.getElementById('portal').classList.add('open'); document.body.style.overflow = 'hidden';
  render(); toast(t('live.welcome', { name: profile.full_name }));
}
// signed in: members also see dates that are not on the public website
async function liveReload() {
  const { data, error } = await LIVE.sb.from('events').select('id,title,note,translations,starts_on,ends_on,start_time,kind,is_public').order('starts_on').order('kind');
  if (!error && data) useRows(data);
}
async function liveSignOut() {
  try { await (await liveClient()).auth.signOut() } catch (e) {}
  location.href = portalUrl();
}
// sessions from an earlier visit, or the link in an invitation / sign-in / reset email
async function liveBoot() {
  const fromLink = LIVE_HASH.has('access_token') || LIVE_HASH.has('error_description');
  let stored = false; try { stored = !!(LIVE_SESSION && localStorage.getItem(LIVE_SESSION)) } catch (e) {}
  if (!fromLink && !stored) return;
  try {
    const sb = await liveClient();
    const { data } = await sb.auth.getSession();   // also reads the link's tokens from the URL
    const type = LIVE_HASH.get('type');
    if (fromLink) history.replaceState(null, '', location.pathname + location.search);
    if (LIVE_HASH.has('error_description')) { document.getElementById('signin').open = true; document.getElementById('siEmail').focus(); return liveMsg(t('live.linkExpired'), true) }
    if (!data.session) return;
    if (type === 'invite' || type === 'recovery') return liveSetPassword(type);
    await liveEnter(data.session.user);
  } catch (e) { /* Supabase unreachable: the demo keeps working */ }
}
liveBoot();

// ---------- the live portal views ----------
const liveIsAdmin = () => LIVE.profile && LIVE.profile.role === 'admin';
const liveIsStaff = () => LIVE.profile && LIVE.profile.role !== 'parent';
function liveNav() {
  const unread = liveIsStaff() ? 0 : LIVE.anns.filter(a => !a.read).length;
  return [['ann', liveIsStaff() ? 'postNotice' : 'announcements', 'ann', unread], ['cal', 'calendar', 'cal']];
}
function liveMe() {
  const p = LIVE.profile, av = document.getElementById('meAv');
  av.textContent = p.full_name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  av.style.background = p.role === 'admin' ? '#3a3a40' : p.role === 'teacher' ? 'var(--navy3)' : 'var(--gold)';
  av.style.color = p.role === 'parent' ? '#111' : '#fff';
  document.getElementById('meName').textContent = p.full_name;
  document.getElementById('meRole').textContent = t('live.role.' + p.role);
}
const LV = {
  ann() {
    if (liveIsStaff()) return postForm({ list: LIVE.anns, canDelete: a => liveIsAdmin() || a.authorId === LIVE.user.id });
    const unread = LIVE.anns.filter(a => !a.read);
    if (unread.length) setTimeout(() => liveMarkRead(unread), 0);   // shown in full = read
    return `<div class="box"><h2 class="sr">${esc(t('title.announcements'))}</h2>${LIVE.anns.map(a => annRow(a, true)).join('') || `<div class="empty">${esc(t('ann.empty'))}</div>`}</div>`;
  },
  cal() {
    const note = `<div class="box live-note"><b>${esc(t('live.badge'))}</b> ${esc(t(liveIsAdmin() ? 'live.noteAdmin' : 'live.note'))}</div>`;
    if (!liveIsAdmin()) return note + calView();
    return note + (LIVE.form ? liveFormBox() : `<div class="live-add"><button class="sbtn pri" onclick="liveNew()">${esc(t('live.add'))}</button></div>`) + calView(true);
  }
};

// ---------- office: add / edit / delete dates ----------
function liveNew() { LIVE.form = { id: null, title: '', note: '', starts_on: calMonth() === today().slice(0, 7) ? today() : calMonth() + '-01', ends_on: '', start_time: '', kind: 'event', is_public: true, translations: {} }; liveShowForm() }
function liveEdit(id) {
  const e = S.events.find(x => x.id === id); if (!e) return;
  const r = e.row;
  LIVE.form = { id, title: r.title, note: r.note || '', starts_on: r.starts_on, ends_on: r.ends_on || '', start_time: r.start_time ? r.start_time.slice(0, 5) : '', kind: r.kind, is_public: r.is_public !== false, translations: r.translations || {} };
  liveShowForm();
}
function liveShowForm() { render(); const f = document.getElementById('lfTitle'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus() } }
function liveCancel() { LIVE.form = null; render() }
function liveFormBox() {
  const f = LIVE.form, name = l => I18N.LANGS[l].name, tr = (l, k) => esc(((f.translations || {})[l] || {})[k] || '');
  return `<form class="box live-form" novalidate onsubmit="liveSave(event)"><h2>${esc(t(f.id ? 'live.editTitle' : 'live.newTitle'))}</h2><div class="sub">${esc(t('live.formSub'))}</div>
<label for="lfTitle">${esc(t('live.fTitle'))}</label><input id="lfTitle" value="${esc(f.title)}" maxlength="200" required>
<label for="lfNote">${esc(t('live.fNote'))}</label><input id="lfNote" value="${esc(f.note)}" maxlength="300">
<div class="row2"><div><label for="lfStart">${esc(t('live.fStart'))}</label><input id="lfStart" type="date" value="${esc(f.starts_on)}" required></div>
<div><label for="lfEnd">${esc(t('live.fEnd'))}</label><input id="lfEnd" type="date" value="${esc(f.ends_on)}"></div></div>
<div class="row2"><div><label for="lfKind">${esc(t('live.fKind'))}</label><select id="lfKind">${LIVE_KINDS.map(k => `<option value="${k}"${k === f.kind ? ' selected' : ''}>${esc(t('live.kind.' + k))}</option>`).join('')}</select></div>
<div><label for="lfTime">${esc(t('live.fTime'))}</label><input id="lfTime" type="time" value="${esc(f.start_time)}"></div></div>
<label class="chk"><input type="checkbox" id="lfPublic"${f.is_public ? ' checked' : ''}> ${esc(t('live.fPublic'))}</label>
<details class="trs"><summary>${esc(t('live.trs'))}</summary><div class="hint">${esc(t('live.trsSub'))}</div>
${TR_LANGS.map(l => `<label for="lfT_${l}">${esc(t('live.trTitle', { lang: name(l) }))}</label><input id="lfT_${l}" lang="${l}" value="${tr(l, 'title')}" maxlength="200">
<label for="lfN_${l}">${esc(t('live.trNote', { lang: name(l) }))}</label><input id="lfN_${l}" lang="${l}" value="${tr(l, 'note')}" maxlength="300">`).join('')}</details>
<p class="hint si-msg" id="lfMsg" role="status" aria-live="polite"></p>
<div class="si-row"><button class="sbtn pri" type="submit">${esc(t('live.save'))}</button><button class="sbtn" type="button" onclick="liveCancel()">${esc(t('live.cancel'))}</button></div></form>`;
}
function liveSave(ev) {
  ev.preventDefault();
  const v = id => document.getElementById(id).value.trim(), msg = k => { const m = document.getElementById('lfMsg'); m.textContent = t(k); m.classList.add('bad') };
  const row = { title: v('lfTitle'), note: v('lfNote') || null, starts_on: v('lfStart'), ends_on: v('lfEnd') || null, start_time: v('lfTime') || null,
    kind: v('lfKind'), is_public: document.getElementById('lfPublic').checked, translations: {} };
  if (!row.title || !row.starts_on) return msg('live.needTitle');
  if (row.ends_on && row.ends_on < row.starts_on) return msg('live.badRange');
  if (row.ends_on === row.starts_on) row.ends_on = null;
  for (const l of TR_LANGS) { const title = v('lfT_' + l), note = v('lfN_' + l); if (title || note) row.translations[l] = { title, note } }
  const id = LIVE.form.id;
  liveRun(async () => {
    const q = id ? LIVE.sb.from('events').update(row).eq('id', id) : LIVE.sb.from('events').insert(row);
    const { error } = await q;
    if (error) return msg('live.saveFailed');
    LIVE.form = null; S.calMonth = row.starts_on.slice(0, 7);
    await liveReload(); render();
    toast(t(row.is_public ? 'live.savedPublic' : 'live.saved'));
  });
}
function liveDelete(id) {
  const e = S.events.find(x => x.id === id); if (!e) return;
  if (!confirm(t('live.confirmDelete', { title: I18N.tr(e, 'title') }))) return;
  liveRun(async () => {
    const { error } = await LIVE.sb.from('events').delete().eq('id', id);
    if (error) return toast(t('live.saveFailed'));
    if (LIVE.form && LIVE.form.id === id) LIVE.form = null;
    await liveReload(); render(); toast(t('live.deleted'));
  });
}

// ---------- announcements (RLS: parents get only their audiences; staff post as themselves) ----------
async function liveLoadAnns() {
  const [{ data, error }, reads] = await Promise.all([
    LIVE.sb.from('announcements').select('id,author_id,title,body,translations,audience,category,created_at,author:profiles!author_id(full_name)').order('created_at', { ascending: false }).limit(100),
    LIVE.sb.from('announcement_reads').select('announcement_id').eq('user_id', LIVE.user.id)
  ]);
  if (error || !data) return;
  const read = new Set(((reads && reads.data) || []).map(r => r.announcement_id));
  LIVE.anns = data.map(r => {
    const i18n = {};
    for (const l of TR_LANGS) { const x = (r.translations || {})[l]; if (x) i18n[l] = { title: x.title || r.title, body: x.body || r.body } }
    return { id: r.id, live: true, authorId: r.author_id, author: r.author && r.author.full_name, title: r.title, body: r.body, i18n,
      date: localISO(new Date(r.created_at)).slice(0, 10), cat: r.category, aud: r.audience, read: read.has(r.id) || liveIsStaff() };
  });
}
function livePostAnn() {
  const v = id => document.getElementById(id).value.trim();
  const title = v('anT'), body = v('anB');
  if (!title || !body) return toast(t('toast.needTitle'));
  const translations = {};
  TR_LANGS.forEach(l => { const tt = v('anT_' + l), bb = v('anB_' + l); if (tt || bb) translations[l] = { title: tt || title, body: bb || body } });
  liveRun(async () => {
    const { error } = await LIVE.sb.from('announcements').insert({ author_id: LIVE.user.id, title, body, translations, audience: v('anA'), category: v('anC') });
    if (error) return toast(t('live.saveFailed'));
    await liveLoadAnns(); render(); toast(t('live.published'));
  });
}
function liveDeleteAnn(id) {
  const a = LIVE.anns.find(x => x.id === id); if (!a) return;
  if (!confirm(t('live.confirmDeleteAnn', { title: I18N.tr(a, 'title') }))) return;
  liveRun(async () => {
    const { error } = await LIVE.sb.from('announcements').delete().eq('id', id);
    if (error) return toast(t('live.saveFailed'));
    await liveLoadAnns(); render(); toast(t('live.deletedAnn'));
  });
}
async function liveMarkRead(list) {
  list.forEach(a => { a.read = true });
  renderNav();
  await LIVE.sb.from('announcement_reads').upsert(list.map(a => ({ announcement_id: a.id, user_id: LIVE.user.id })), { onConflict: 'announcement_id,user_id', ignoreDuplicates: true });
}
