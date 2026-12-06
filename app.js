// DOM 바인딩·이벤트·렌더링. 계산은 calc.js, 숫자 상수는 RULES에서만 가져온다.
import { RULES, computeAll, toWon, clampDonation } from './calc.js';

const STORAGE_KEY = 'ye2026:inputs';
const STORAGE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FIELDS = Object.keys(RULES.inputs);
const nf = new Intl.NumberFormat('ko-KR');
const $ = (id) => document.getElementById(id);

// 단일 상태: 만 원 단위 숫자, 미입력은 null
const state = {};

// ─── 포맷 ─────────────────────────────────────────────────
function man(won) {
  if (won === null || won === undefined) return '—';
  if (won === 0) return '0원';
  const sign = won < 0 ? '−' : '';
  const a = Math.abs(won);
  if (a < RULES.manwon / 10) return `${sign}${nf.format(a)}원`;
  const eokUnit = RULES.manwon * RULES.manwon;
  if (a >= eokUnit) {
    const eok = Math.floor(a / eokUnit);
    const rest = Math.round((a % eokUnit) / RULES.manwon);
    return `${sign}${nf.format(eok)}억${rest ? ` ${nf.format(rest)}만` : ''} 원`;
  }
  const v = Math.round(a / (RULES.manwon / 10)) / 10;
  return `${sign}${nf.format(v)}만 원`;
}
const signed = (won) => (won > 0 ? `+${man(won)}` : man(won));
const short = (s) => s.replace(/만 원$/, '만');
const won = (n) => `${nf.format(n)}원`;
const pctText = (r) => `${(Math.round(r * 1000) / 10).toFixed(1)}%`;

// ─── 입력 처리 ────────────────────────────────────────────
function parseField(raw) {
  const cleaned = raw.replace(/,/g, '').trim();
  if (cleaned === '') return { value: null, invalid: false };
  if (!/^-?\d*\.?\d*$/.test(cleaned) || cleaned === '-' || cleaned === '.') return { value: null, invalid: true };
  return { value: Number(cleaned), invalid: false };
}

function formatField(v) {
  if (v === null) return '';
  const [i, d] = String(v).split('.');
  return nf.format(Number(i)) + (d !== undefined ? `.${d}` : '');
}

function setMsg(id, text) {
  const el = $(`${id}-msg`);
  if (el.textContent !== text) el.textContent = text;
  $(id).setAttribute('aria-invalid', text && text.startsWith('⚠') ? 'true' : 'false');
}

/** 입력값 검증·클램프 후 state 갱신. 경고 문자열 반환 */
function readField(id, el) {
  const spec = RULES.inputs[id];
  const { value, invalid } = parseField(el.value);
  let v = value;
  let warn = '';
  if (invalid) {
    v = state[id] ?? null;
    warn = '⚠ 숫자만 입력해 주세요.';
  } else if (v !== null && v < spec.min) {
    v = spec.min;
    warn = '⚠ 0보다 작은 값은 입력할 수 없어요.';
  } else if (v !== null && v > spec.max) {
    v = spec.max;
    warn =
      id === 'donation'
        ? `⚠ 연간 기부 한도 ${man(RULES.donationAnnualCap)}까지만 계산돼요.`
        : `⚠ 최대 ${nf.format(spec.max)}만 원까지 입력할 수 있어요.`;
  }
  state[id] = v;
  return { v, warn, changed: invalid || v !== value };
}

function reformatKeepingCaret(el, v) {
  const caret = el.selectionStart ?? el.value.length;
  const digitsBefore = el.value.slice(0, caret).replace(/[^\d.]/g, '').length;
  const next = formatField(v);
  if (next === el.value) return;
  el.value = next;
  let pos = 0;
  let seen = 0;
  while (pos < next.length && seen < digitsBefore) {
    if (/[\d.]/.test(next[pos])) seen++;
    pos++;
  }
  if (document.activeElement === el) el.setSelectionRange(pos, pos);
}

function onInput(e) {
  const el = e.target;
  const id = el.id === 'grossSalary-range' ? 'grossSalary' : el.id;
  if (!FIELDS.includes(id)) return;
  if (el.type === 'range') {
    state.grossSalary = Number(el.value);
    $('grossSalary').value = formatField(state.grossSalary);
    setMsg('grossSalary', '');
  } else {
    const { v, warn } = readField(id, el);
    reformatKeepingCaret(el, v);
    setMsg(id, warn);
    if (id === 'grossSalary') $('grossSalary-range').value = String(v ?? 0);
  }
  scheduleRender();
}

// ─── 렌더링 ───────────────────────────────────────────────
let raf = 0;
function scheduleRender() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    render();
    save();
  });
}

const text = (id, t) => {
  const el = $(id);
  if (el.textContent !== t) el.textContent = t;
};

function toWonInputs() {
  const o = {};
  for (const k of FIELDS) o[k] = state[k] === null || state[k] === undefined ? null : toWon(state[k]);
  return o;
}

function render() {
  const inputs = toWonInputs();
  const r = computeAll(inputs);
  document.body.classList.toggle('not-ready', !r.ready);
  $('empty-state').hidden = r.ready;
  $('result-body').hidden = !r.ready || r.finalTax === 0;
  $('zero-tax').hidden = !(r.ready && r.finalTax === 0);
  $('finaltax-help').hidden = inputs.finalTax !== null;

  renderFieldNotes(inputs);
  if (!r.ready) {
    renderCompare(null);
    clearPanels();
    return;
  }
  renderSummary(r);
  renderCompare(r);
  renderPension(r);
  renderCard(r);
}

function renderFieldNotes(inputs) {
  const pen = inputs.pension ?? 0;
  const irp = inputs.irp ?? 0;
  if (pen > RULES.pensionSelfCap && !$('pension-msg').textContent.startsWith('⚠')) {
    setMsg('pension', `연금저축은 ${man(RULES.pensionSelfCap)}까지만 공제돼요. 초과분 ${man(pen - RULES.pensionSelfCap)}은 공제에서 빠져요.`);
  } else if (pen <= RULES.pensionSelfCap && !$('pension-msg').textContent.startsWith('⚠')) {
    setMsg('pension', '');
  }
  const eligiblePen = Math.min(pen, RULES.pensionSelfCap);
  const over = eligiblePen + irp - RULES.pensionTotalCap;
  if (!$('irp-msg').textContent.startsWith('⚠')) {
    setMsg('irp', over > 0 && irp > 0 ? `연금저축과 합쳐 ${man(RULES.pensionTotalCap)}을 넘는 ${man(Math.min(over, irp))}은 공제에서 빠져요.` : '');
  }
  if (inputs.donation !== null && clampDonation(inputs.donation).clamped) {
    setMsg('donation', `⚠ 연간 기부 한도 ${man(RULES.donationAnnualCap)}까지만 계산돼요.`);
  }
}

function renderSummary(r) {
  const rec = r.recommend;
  const parts = [];
  if (rec.donationAdd > 0) {
    parts.push(r.donation.donation > 0 ? `고향사랑기부 ${man(rec.donationAdd)} 더` : `고향사랑기부 ${man(rec.donation)}`);
  }
  if (rec.pensionAdd > 0) parts.push(`${r.pension.roomPension > 0 ? '연금저축·IRP' : 'IRP'} ${man(rec.pensionAdd)}`);

  let headline;
  if (parts.length && rec.saving > 0) {
    headline = `지금 ${parts.join(' + ')} 넣으면 세금 약 ${man(rec.saving)} 줄어요`;
  } else {
    headline = `지금 입력 기준으로 세금이 약 ${man(r.current.total)} 줄어요`;
  }
  if (rec.donationIsOptional && rec.donationAdd > 0) headline += ' (20만 원은 여유가 있으면)';
  text('headline', headline);

  text('subline', r.finalTax === null ? '결정세액 미입력 — 최대 절세액 기준' : `결정세액 ${man(r.finalTax)} 한도 내`);
  const badge = $('cap-badge');
  badge.hidden = !rec.capped;
  if (rec.capped) {
    text('cap-badge', `결정세액 한도 초과 ${man(rec.excess)}`);
    badge.title = '한도를 넘는 공제는 이월되지 않아 사라집니다.';
  }

  const donationLine = rec.donationGain > 0 ? `${signed(rec.donationGain)} (${man(rec.donation)} 기부 시)` : `${man(r.donation.credit.total)} (현재)`;
  text('d-donation', donationLine);
  text('d-pension', rec.pensionGain > 0 ? `${signed(rec.pensionGain)} (${man(rec.pensionAdd)} 추가 시)` : `${man(r.pension.credit)} (현재)`);
  const c = r.card;
  text('d-card', c.remaining === null ? `문턱 ${man(c.threshold)}부터 공제` : c.remaining > 0 ? `문턱까지 ${man(c.remaining)} 남음` : `문턱 초과 ${man(c.excess)}`);

  const ex = $('excess-line');
  ex.hidden = !rec.capped;
  if (rec.capped) text('excess-line', `한도를 넘어 사라지는 공제 ${man(rec.excess)} (이월되지 않아요)`);

  text('current-line', `지금 입력한 기부·납입만으로도 세액공제 약 ${man(r.current.total)}${r.current.capped ? ' (결정세액 한도 적용)' : ''}`);

  const dl = $('exact-list');
  const rows = [
    ['권장 고향사랑기부액', won(rec.donation)],
    ['권장 연금 추가 납입액', won(rec.pensionAdd)],
    ['고향사랑 세액공제(권장 시)', won(rec.after.donationApplied)],
    ['연금 세액공제(권장 시)', won(rec.after.pensionApplied)],
    ['세액공제 합계(권장 시)', won(rec.after.total)],
    ['현재 세액공제 합계', won(r.current.total)],
    ['추가 절세액', won(rec.saving)],
  ];
  if (rec.capped) rows.push(['결정세액 한도 초과', won(rec.excess)]);
  dl.replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      return [dt, dd];
    }),
  );
}

function cell(tag, content, cls) {
  const el = document.createElement(tag);
  el.textContent = content;
  if (cls) el.className = cls;
  return el;
}

function renderCompare(r) {
  const rows = r ? r.comparison : null;
  const body = $('compare-body');
  const exact = $('compare-exact');
  if (!rows) return;
  body.replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement('tr');
      if (row.best) tr.className = 'best';
      const th = cell('th', row.mine ? `내 기부 ${short(man(row.donation))}` : short(man(row.donation)));
      th.scope = 'row';
      if (row.best) th.append(cell('span', '가성비 1위', 'badge badge-green'));
      tr.append(
        th,
        cell('td', short(man(row.credit.total))),
        cell('td', pctText(row.effectiveRate)),
        cell('td', short(man(row.gift))),
        cell('td', short(man(row.totalBenefit))),
        cell('td', short(signed(row.netBenefit)), row.netBenefit > 0 ? 'pos' : 'neg'),
      );
      return tr;
    }),
  );
  exact.replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement('tr');
      const th = cell('th', won(row.donation));
      th.scope = 'row';
      tr.append(
        th,
        cell('td', won(row.credit.incomeTax)),
        cell('td', won(row.credit.localTax)),
        cell('td', won(row.credit.total)),
        cell('td', (row.netBenefit > 0 ? '+' : '') + won(row.netBenefit)),
      );
      return tr;
    }),
  );
}

function renderPension(r) {
  const p = r.pension;
  text('p-eligible', man(p.total));
  $('p-gauge').value = p.total;
  $('p-gauge').textContent = pctText(p.total / RULES.pensionTotalCap);
  text('p-rate', `${p.rate}%`);
  text('p-credit', man(p.credit));
  text('p-room-pension', man(p.roomPension));
  text('p-room-total', p.roomTotal > 0 ? `${man(p.roomTotal)}${p.roomPension === 0 ? ' (IRP로만)' : ''}` : '0원 (한도 다 채움)');
  text('p-add', p.roomTotal > 0 ? `약 ${man(p.additionalSaving)}` : '0원');
  const notes = [];
  if (p.pensionExcess > 0) notes.push(`연금저축 초과분 ${man(p.pensionExcess)}은 공제 제외예요.`);
  if (p.irpExcess > 0) notes.push(`합산 한도를 넘는 IRP ${man(p.irpExcess)}은 공제 제외예요.`);
  notes.push(`900만 원을 모두 채우면 최대 약 ${man(p.maxCredit)}의 세금이 줄어요.`);
  text('p-note', notes.join(' '));
}

function renderCard(r) {
  const c = r.card;
  text('c-threshold', man(c.threshold));
  text('c-remaining', c.remaining === null ? '—' : man(c.remaining));
  text('c-excess', c.excess === null ? '—' : man(c.excess));
  text('c-limit', man(c.baseLimit));
}

function clearPanels() {
  for (const id of ['p-eligible', 'p-rate', 'p-credit', 'p-room-pension', 'p-room-total', 'p-add', 'c-threshold', 'c-remaining', 'c-excess', 'c-limit']) text(id, '—');
  text('p-note', '');
  $('p-gauge').value = 0;
}

// ─── 저장·복원 ────────────────────────────────────────────
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ t: Date.now(), v: state }));
  } catch {
    /* 사생활 보호 모드 등: 조용히 무시 */
  }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    if (!t || Date.now() - t > STORAGE_TTL_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return v;
  } catch {
    return null;
  }
}

function applyState(values) {
  for (const k of FIELDS) {
    const spec = RULES.inputs[k];
    let v = values && k in values ? values[k] : spec.def;
    if (v !== null && (typeof v !== 'number' || !Number.isFinite(v))) v = spec.def;
    if (v !== null) v = Math.min(spec.max, Math.max(spec.min, v));
    state[k] = v;
    $(k).value = formatField(v);
    setMsg(k, '');
  }
  $('grossSalary-range').value = String(state.grossSalary ?? 0);
}

function reset() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 무시 */
  }
  applyState(null);
  render();
  $('grossSalary').focus();
}

// ─── 기타 UI ──────────────────────────────────────────────
async function copyLink() {
  const url = location.origin + location.pathname;
  let ok = false;
  try {
    await navigator.clipboard.writeText(url);
    ok = true;
  } catch {
    ok = false;
  }
  text('copy-status', ok ? '링크를 복사했어요.' : url);
}

function setupAds() {
  // 승인 전(data-ads="off")에는 아무것도 로드하지 않는다. 결과 카드가 보인 뒤 지연 로드.
  if (document.documentElement.dataset.ads !== 'on') return;
  const client = document.querySelector('meta[name="ads-client"]')?.content ?? '';
  if (!/^ca-pub-\d{16}$/.test(client)) return;
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`;
    s.crossOrigin = 'anonymous';
    document.head.append(s);
    document.querySelectorAll('ins.adsbygoogle').forEach(() => (window.adsbygoogle = window.adsbygoogle || []).push({}));
  });
  io.observe($('summary'));
}

// ─── 시작 ─────────────────────────────────────────────────
function init() {
  const range = $('grossSalary-range');
  const g = RULES.inputs.grossSalary;
  range.min = String(g.min);
  range.max = String(g.max);
  range.step = String(g.step);
  applyState(load());
  document.addEventListener('input', onInput);
  $('reset').addEventListener('click', reset);
  $('copy-link').addEventListener('click', copyLink);
  render();
  setupAds();
}

init();
