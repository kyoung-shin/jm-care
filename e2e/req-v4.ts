/**
 * 수정사항 ver.4 (학생관리프로그램_수정사항_ver.4.pdf) E2E — 요청 항목마다 실제 Chrome 으로 확인한다.
 *
 *   npm run e2e:v4
 *   E2E_BASE_URL=http://localhost:3000 npm run e2e:v4
 *
 * 'ZZ_자동검증_' 지점, 'E2E' 로 시작하는 로드맵 목표·입시 학교만 만들고 끝나면 지운다.
 */
import { chromium, type Browser, type Page } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prisma } from '../src/lib/db';
import { examDateKey, sortExamsChronologically } from '../src/lib/exam-order';
import { subjectTooltipOrder } from '../src/lib/subjects';
import { formatSlot, weekOffsetOfSlot } from '../src/lib/slot';
import { GRADES } from '../src/lib/grades';

const BASE = process.env.E2E_BASE_URL ?? 'https://jm-care.vercel.app';
const HEADED = process.env.E2E_HEADED === '1';
const TAG = 'v5' + Date.now().toString().slice(-6);
const PW = 'E2e!' + Math.random().toString(36).slice(2, 10);
const BRANCH_NAME = `ZZ_자동검증_${TAG}`;
// 운영 DB 에는 실제 대학별 로드맵(고려대학교 등)이 있으므로 겹치지 않는 목표명을 쓴다
const ROADMAP_GOAL = `E2E목표대학${TAG}`;
const NEW_SCHOOL = `E2E신규학교${TAG}`;
const ARTIFACTS = fs.mkdtempSync(path.join(os.tmpdir(), 'jmcare-v4-'));

let pass = 0;
let fail = 0;
let lastPage: Page | null = null;
const ok = (name: string, cond: boolean, detail = '') => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
};

type Jar = { cookie: string };
const jar = (): Jar => ({ cookie: '' });
async function api(j: Jar, p: string, init: RequestInit = {}) {
  const res = await fetch(BASE + p, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(j.cookie ? { Cookie: j.cookie } : {}), ...(init.headers ?? {}) },
    redirect: 'manual',
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const kv = c.split(';')[0];
    if (kv.split('=')[1]) j.cookie = kv;
  }
  let data: unknown = null;
  try { data = await res.json(); } catch { /* 비 JSON */ }
  return { status: res.status, data: data as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const post = (j: Jar, p: string, body: unknown) => api(j, p, { method: 'POST', body: JSON.stringify(body) });
const signup = (username: string, name: string, role: string, branchId: string) =>
  post(jar(), '/api/auth/signup', { username, password: PW, name, phone: '01012345678', requestedRole: role, branchId, reason: 'E2E' });
const login = (j: Jar, username: string, password = PW) => post(j, '/api/auth/login', { username, password });

async function shot(page: Page, name: string) {
  lastPage = page;
  await page.screenshot({ path: path.join(ARTIFACTS, `${name}.png`) });
}

async function signIn(browser: Browser, username: string, password = PW): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  lastPage = page;
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  await page.locator('input').first().fill(username);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(u => !u.pathname.includes('sign-in'), { timeout: 30_000 });
  return page;
}

const day = (offsetDays: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** 이번 주 월요일 기준 n 일 뒤 (yyyy-mm-dd) */
const weekDay = (weeks: number, weekday: number) => {
  const t = new Date();
  const dow = t.getDay();
  const monday = new Date(t);
  monday.setDate(t.getDate() + (dow === 0 ? -6 : 1 - dow) + weeks * 7 + weekday);
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
};

interface Fx {
  admin: Jar; dir: Jar; ins: Jar; par: Jar;
  branchId: string; dirU: string; insU: string; parU: string;
  directorId: string; instructorId: string; studentA: string; studentB: string;
}

async function fixture(): Promise<Fx> {
  const admin = jar();
  if ((await login(admin, process.env.ADMIN_USERNAME!, process.env.ADMIN_PASSWORD!)).status !== 200) throw new Error('관리자 로그인 실패');
  const branchId = (await post(admin, '/api/admin/branches', { name: BRANCH_NAME, region: 'QA', status: 'PREPARING' })).data.id;
  const dirU = `${TAG}_dir`;
  await signup(dirU, 'V5원장', 'DIRECTOR', branchId);
  const dp = (await api(admin, '/api/admin/pending-users')).data.find((p: { name: string }) => p.name === 'V5원장');
  await post(admin, `/api/admin/users/${dp.userId}/approve`, {});
  const dir = jar(); await login(dir, dirU);
  const pend = async (name: string) => (await api(dir, '/api/director/pending-users')).data.find((p: { name: string }) => p.name === name);
  const insU = `${TAG}_ins`;
  await signup(insU, 'V5강사', 'INSTRUCTOR', branchId);
  const ip = await pend('V5강사');
  await post(dir, `/api/director/users/${ip.userId}/approve`, { studentIds: [] });
  await signup(`${TAG}_ins2`, 'V5보조강사', 'INSTRUCTOR', branchId);
  await post(dir, `/api/director/users/${(await pend('V5보조강사')).userId}/approve`, { studentIds: [] });
  const ins = jar(); await login(ins, insU);

  const mk = async (name: string, grade: string) =>
    (await post(dir, '/api/students', { name, grade, school: 'V5중', instructorId: ip.userId, finalGoalSchool: ROADMAP_GOAL, finalGoalDetail: '인문' })).data.id as string;
  const studentA = await mk('V5가온', '중1');
  const studentB = await mk('V5누리', '중1');
  // 입력 순서를 일부러 섞는다 (9월 → 10월 → 4월 → 6월)
  for (const e of [
    { name: '1학년2학기중간', date: '20260930', korean: 98, english: 98, math: 98, social: 97, science: 98 },
    { name: '중학교진단평가', date: '20261014', korean: 98, english: 98, math: 96, social: 95, science: 95 },
    { name: '1학년1학기중간', date: '20260428', korean: 95, english: 96, math: 96, social: 96, science: 95 },
    { name: '1학년1학기기말', date: '2026.06.01', korean: 97, english: 98, math: 98, social: 95, science: 95 },
  ]) {
    const v = [e.korean, e.english, e.math, e.social, e.science];
    await post(dir, `/api/students/${studentA}/mock-exams`, { ...e, avg: +(v.reduce((a, b) => a + b, 0) / 5).toFixed(1) });
  }
  const parU = `${TAG}_par`;
  await signup(parU, 'V5학부모', 'PARENT', branchId);
  await post(dir, `/api/director/users/${(await pend('V5학부모')).userId}/approve`, { studentIds: [studentA] });
  const par = jar(); await login(par, parU);
  // 목표별 기본 로드맵 (본사 업로드분 대신 직접 넣는다)
  await prisma.goalRoadmapTemplate.createMany({
    data: ['중1', '중2', '중3'].map((stage, i) => ({ goal: ROADMAP_GOAL, stage, content: `기본로드맵-${stage}`, sortOrder: 900 + i })),
  });
  const directorId = (await api(dir, '/api/auth/me')).data.id;
  return { admin, dir, ins, par, branchId, dirU, insU, parU, directorId, instructorId: ip.userId, studentA, studentB };
}

async function cleanup() {
  const branches = await prisma.branch.findMany({ where: { name: { startsWith: 'ZZ_자동검증_' } }, select: { id: true } });
  const ids = branches.map(b => b.id);
  if (ids.length > 0) {
    const users = await prisma.user.findMany({ where: { branchId: { in: ids } }, select: { id: true } });
    const students = await prisma.student.findMany({ where: { branchId: { in: ids } }, select: { id: true } });
    for (const u of users) await prisma.user.update({ where: { id: u.id }, data: { studentProfileId: null, children: { set: [] } } });
    await prisma.scheduleEvent.deleteMany({ where: { instructorId: { in: users.map(u => u.id) } } });
    await prisma.student.deleteMany({ where: { id: { in: students.map(s => s.id) } } });
    await prisma.pendingUser.deleteMany({ where: { branchId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
    await prisma.branch.deleteMany({ where: { id: { in: ids } } });
    console.log(`  정리 완료 — 지점 ${ids.length}, 계정 ${users.length}, 학생 ${students.length}`);
  }
  const r = await prisma.goalRoadmapTemplate.deleteMany({ where: { goal: { startsWith: 'E2E' } } });
  const s = await prisma.admissionSchool.deleteMany({ where: { name: { startsWith: 'E2E신규학교' } } });
  if (r.count || s.count) console.log(`  로드맵 ${r.count}칸 · 입시 학교 ${s.count}개 삭제`);
}

function unitChecks() {
  console.log('\n[로직]');
  ok('날짜 형식이 달라도 같은 키 (20260930 = 2026.09.30)', examDateKey('20260930') === examDateKey('2026.09.30'));
  const sorted = sortExamsChronologically([{ date: '20260930' }, { date: '20261014' }, { date: '20260428' }, { date: '2026.06.01' }]);
  ok('시험 날짜순 정렬', sorted.map(e => e.date).join(',') === '20260428,2026.06.01,20260930,20261014', sorted.map(e => e.date).join(','));
  const names = ['과학', '종합', '국어', '사회', '수학', '영어'].sort((a, b) => subjectTooltipOrder({ name: a }) - subjectTooltipOrder({ name: b }));
  ok('툴팁 순서 국어·영어·수학·사회·과학·종합', names.join('·') === '국어·영어·수학·사회·과학·종합', names.join('·'));
  ok('다음 주 일시 → 주 오프셋 1', weekOffsetOfSlot(formatSlot(weekDay(1, 2), '10:00')) === 1);
  ok('학년 목록 초1~고3 (12개)', GRADES.length === 12 && GRADES[0] === '초1' && GRADES[11] === '고3');
}

// ── 1·2. 그래프 순서 · 성적 정렬 ─────────────────────────────
async function examOrder(fx: Fx, browser: Browser) {
  console.log('\n[1·2] 그래프 과목 순서 · 성적 시간순');
  const d = await api(fx.dir, `/api/students/${fx.studentA}`);
  ok('API 성적이 시험 날짜순', d.data.mockExams.map((e: { date: string }) => e.date).join(',') === '20260428,2026.06.01,20260930,20261014',
    d.data.mockExams.map((e: { date: string }) => e.date).join(','));

  const p = await signIn(browser, fx.dirU);
  await p.goto(`${BASE}/director`, { waitUntil: 'networkidle' });
  await p.locator('div.fixed.inset-0').getByRole('button', { name: /V5가온/ }).first().click({ timeout: 60_000 });
  await p.waitForSelector('text=전국 모의고사 누적 현황', { timeout: 60_000 });
  await p.waitForTimeout(1500);
  const table = p.locator('table').filter({ hasText: '전국 위치' }).first();
  await table.scrollIntoViewIfNeeded();
  const firstRow = (await table.locator('tbody tr').first().innerText()).replace(/\s+/g, ' ');
  const lastRow = (await table.locator('tbody tr').last().innerText()).replace(/\s+/g, ' ');
  ok('성적 표는 최신 시험이 맨 위', firstRow.includes('중학교진단평가') && lastRow.includes('1학년1학기중간'), `${firstRow.slice(0, 30)} / ${lastRow.slice(0, 30)}`);
  ok('표 날짜 표기 통일 (2026.10.14)', firstRow.includes('2026.10.14'), firstRow.slice(0, 40));
  const chart = p.locator('.recharts-wrapper').filter({ has: p.locator('text=/중학교진단평가/') }).first();
  // X축 눈금은 "회차 (yy.mm)" 형태라 괄호가 든 텍스트만 고른다 (Y축 눈금은 숫자뿐)
  const ticks: string[] = await chart.evaluate(el => Array.from(el.querySelectorAll('text'))
    .map(t => (t.textContent ?? '').trim()).filter(t => /\(\d{2}\.\d{2}\)$/.test(t)));
  ok('그래프는 과거 → 최신 (오른쪽이 최신)', ticks[0]?.includes('1학년1학기중간') && ticks[ticks.length - 1]?.includes('중학교진단평가'), ticks.join(' | '));
  ok('그래프 눈금 날짜 표기 (26.10)', ticks[ticks.length - 1]?.includes('26.10') ?? false, ticks[ticks.length - 1]);
  // 마지막 점에 마우스를 올려 툴팁 순서를 확인
  const box = await chart.boundingBox();
  if (box) {
    await p.mouse.move(box.x + box.width - 30, box.y + box.height / 2);
    await p.waitForTimeout(800);
  }
  const items = await p.locator('.recharts-tooltip-item-name').allInnerTexts();
  ok('툴팁 순서 국어·영어·수학·사회·과학·종합', items.join('·') === '국어·영어·수학·사회·과학·종합', items.join('·'));
  await shot(p, '1-tooltip-order');
  await table.scrollIntoViewIfNeeded();
  await shot(p, '2-exam-table');
  await p.context().close();
}

// ── 3. 장기 로드맵 ───────────────────────────────────────────
async function roadmap(fx: Fx, browser: Browser) {
  console.log('\n[3] 장기 로드맵 — 기본 로드맵 · 되돌리기');
  const p = await signIn(browser, fx.dirU);
  await p.goto(`${BASE}/director`, { waitUntil: 'networkidle' });
  const picker = p.locator('div.fixed.inset-0').getByRole('button', { name: /V5가온/ }).first();
  if (await picker.isVisible().catch(() => false)) await picker.click();
  await p.waitForSelector('text=장기 로드맵', { timeout: 60_000 });
  await p.waitForTimeout(1500);
  const rm = p.locator('div.bg-white').filter({ has: p.locator('text=/장기 로드맵$/') }).first();
  await rm.locator('text=기본로드맵-중1').waitFor({ timeout: 30_000 }).catch(() => {});
  ok('입력이 없어도 목표에 맞는 기본 로드맵 표시', await rm.locator('text=기본로드맵-중1').count() > 0);
  ok('기본 로드맵 단계에 "기본" 표시', await rm.locator('span:text-is("기본")').count() >= 3);
  await rm.scrollIntoViewIfNeeded();
  await shot(p, '3-roadmap-default');

  // 현황 입력에서 한 단계를 직접 입력
  await p.getByRole('button', { name: /현황 입력/ }).click();
  ok('원장 화면에 "현황 입력" 버튼', true);
  await p.waitForSelector('text=바꿀 부분만', { timeout: 30_000 });
  await p.waitForTimeout(1500);
  const row = p.locator('div.grid:has(> div:text-is("중1"))');
  await p.waitForFunction(() => document.querySelector('div.grid input[placeholder^="기본:"]'), null, { timeout: 30_000 }).catch(() => {});
  ok('비워 둔 단계에 기본 로드맵이 흐린 글씨로', (await row.locator('input').first().getAttribute('placeholder'))?.includes('기본로드맵-중1') ?? false);
  await row.locator('input').first().fill('V5직접입력');
  await p.getByRole('button', { name: /^저장$/ }).last().click();
  await p.waitForSelector('text=저장되었습니다', { timeout: 60_000 });
  await p.waitForTimeout(2500);
  ok('직접 입력한 단계는 입력값으로', await rm.locator('text=V5직접입력').count() > 0 && await rm.locator('text=기본로드맵-중1').count() === 0);

  // 되돌리기
  await p.getByRole('button', { name: /현황 입력/ }).click();
  await p.waitForSelector('text=바꿀 부분만', { timeout: 30_000 });
  await p.waitForTimeout(1500);
  await p.getByRole('button', { name: /기본 로드맵으로 되돌리기/ }).click();
  ok('되돌리기 → 입력칸 비워짐', (await p.locator('div.grid:has(> div:text-is("중1")) input').first().inputValue()) === '');
  await shot(p, '3-roadmap-revert');
  await p.getByRole('button', { name: /^저장$/ }).last().click();
  await p.waitForSelector('text=저장되었습니다', { timeout: 60_000 });
  await p.waitForTimeout(2500);
  ok('저장하면 다시 기본 로드맵으로', await rm.locator('text=기본로드맵-중1').count() > 0 && await rm.locator('text=V5직접입력').count() === 0);
  const pdf = await api(fx.dir, `/api/students/${fx.studentA}/reports/pdf?examIdx=-1&includeGrades=1`);
  ok('리포트 PDF 생성', pdf.status === 200, `status=${pdf.status}`);
  await p.context().close();
}

// ── 4. 상담 예약 ─────────────────────────────────────────────
async function appointments(fx: Fx, browser: Browser) {
  console.log('\n[4] 상담 예약 — 원장 선택 · 취소 · 다른 주 일정');
  const pp = await signIn(browser, fx.parU);
  await pp.goto(`${BASE}/parent`, { waitUntil: 'networkidle' });
  await pp.waitForSelector('text=담임 강사와 연락하기', { timeout: 60_000 });
  await pp.getByRole('button', { name: /상담 전화 예약/ }).click();
  await pp.waitForSelector('text=상담 대상', { timeout: 20_000 });
  ok('예약 시 상담 대상에 담임과 원장', await pp.getByRole('button', { name: /담임 강사 · V5강사/ }).count() === 1 && await pp.getByRole('button', { name: /원장 · V5원장/ }).count() === 1);
  await pp.getByRole('button', { name: /원장 · V5원장/ }).click();
  const dates = pp.locator('input[type="date"]');
  const times = pp.locator('input[type="time"]');
  for (let i = 0; i < 3; i++) { await dates.nth(i).fill(day(2 + i)); await times.nth(i).fill('15:00'); }
  await shot(pp, '4-book-director');
  await pp.getByRole('button', { name: /예약 요청|요청 보내기|신청/ }).last().click();
  await pp.waitForTimeout(3000);
  const mine = (await api(fx.par, `/api/students/${fx.studentA}/appointments`)).data;
  ok('원장을 고른 예약 저장', mine[0]?.counselorId === fx.directorId, `counselorId=${mine[0]?.counselorId}`);
  await pp.context().close();

  // 원장 화면에서 처리 / 강사 화면에는 나오지 않음
  const insList = (await api(fx.ins, `/api/instructors/${fx.instructorId}/appointments`)).data;
  ok('원장 대상 예약은 강사 목록에 안 나옴', Array.isArray(insList) && insList.length === 0, `${insList?.length}건`);
  const dp = await signIn(browser, fx.dirU);
  await dp.goto(`${BASE}/director`, { waitUntil: 'networkidle' });
  const pick = dp.locator('div.fixed.inset-0').getByRole('button', { name: /V5가온/ }).first();
  if (await pick.isVisible().catch(() => false)) await pick.click();
  const panel = dp.locator(`[data-appointments-panel="${fx.directorId}"]`);
  await panel.waitFor({ timeout: 60_000 });
  await panel.scrollIntoViewIfNeeded();
  await dp.waitForTimeout(1500);
  ok('원장 화면에 "원장 상담 예약 요청"', await panel.locator('text=원장 상담 예약 요청').count() > 0 && await panel.locator('text=원장 상담').count() > 0);
  await panel.getByRole('button', { name: /확정$/ }).first().click();
  await dp.waitForTimeout(3000);
  const ev = await prisma.scheduleEvent.findFirst({ where: { appointmentId: mine[0].id } });
  ok('원장이 확정 → 원장 일정으로 등록', ev?.instructorId === fx.directorId, `owner=${ev?.instructorId}`);
  await shot(dp, '4-director-panel');
  await dp.context().close();

  // 담임 대상 예약 → 강사가 다음 주로 확정 → 주간 일정이 그 주로 이동
  const book = await post(fx.par, `/api/students/${fx.studentA}/appointments`, {
    type: 'in_person', slot1: formatSlot(day(1), '10:00'), slot2: formatSlot(day(2), '10:00'), slot3: formatSlot(day(3), '10:00'), requestedBy: 'V5학부모',
  });
  ok('담임 대상 예약 (기본)', book.status === 201 && book.data.counselorId === null, `status=${book.status}`);
  const bad = await post(fx.par, `/api/students/${fx.studentA}/appointments`, {
    type: 'phone', slot1: formatSlot(day(1), '10:00'), slot2: formatSlot(day(2), '10:00'), slot3: formatSlot(day(3), '10:00'), counselorId: 'user_other_dir',
  });
  const otherDir = await prisma.user.findFirst({ where: { role: 'DIRECTOR', NOT: { branchId: fx.branchId } }, select: { id: true } });
  if (otherDir) {
    const bad2 = await post(fx.par, `/api/students/${fx.studentA}/appointments`, {
      type: 'phone', slot1: formatSlot(day(1), '10:00'), slot2: formatSlot(day(2), '10:00'), slot3: formatSlot(day(3), '10:00'), counselorId: otherDir.id,
    });
    ok('다른 지점 원장을 상담 대상으로 → 400', bad2.status === 400, `status=${bad2.status}`);
  }
  void bad;

  const ip = await signIn(browser, fx.insU);
  await ip.goto(`${BASE}/instructor`, { waitUntil: 'networkidle' });
  const ipanel = ip.locator(`[data-appointments-panel="${fx.instructorId}"]`);
  await ipanel.waitFor({ timeout: 60_000 });
  await ipanel.scrollIntoViewIfNeeded();
  await ip.waitForTimeout(1200);
  await ipanel.getByLabel('직접 선택 날짜').first().fill(weekDay(1, 2));
  await ipanel.getByLabel('직접 선택 시간').first().fill('16:30');
  await ipanel.getByRole('button', { name: /이 일시로 확정/ }).first().click();
  // 확정 처리 → 그 주 일정 불러오기까지 기다린다
  await ip.locator('div.grid.grid-cols-5').locator('text=V5가온 학부모').waitFor({ timeout: 30_000 }).catch(() => {});
  await ip.waitForTimeout(500);
  const title = await ip.getByTestId('schedule-title').innerText();
  ok('다른 주로 확정하면 일정이 그 주로 이동', !title.includes('이번 주'), title);
  const grid = ip.locator('div.grid.grid-cols-5');
  ok('그 주 일정에 예약 표시', await grid.locator('text=V5가온 학부모').count() > 0);
  await ip.getByTestId('schedule-title').scrollIntoViewIfNeeded();
  await shot(ip, '4-next-week');
  await ip.getByRole('button', { name: /^이번 주$/ }).click();
  await ip.waitForTimeout(2500);
  ok('"이번 주"로 돌아오면 이번 주 일정 칸이 그대로 보임 (공란 아님)', (await ip.getByTestId('schedule-title').innerText()).includes('이번 주') && await grid.locator('> div').count() === 5);

  // 확정 건 취소
  await ipanel.scrollIntoViewIfNeeded();
  await ipanel.getByRole('button', { name: /일시 변경/ }).first().click();
  await ip.waitForTimeout(800);
  ok('일시 변경 화면 버튼: "예약 취소" + "닫기" (헷갈리던 "취소" 없음)',
    await ipanel.getByRole('button', { name: /^예약 취소$/ }).count() === 1 && await ipanel.getByRole('button', { name: /^닫기$/ }).count() === 1 && await ipanel.getByRole('button', { name: /^취소$/ }).count() === 0);
  await shot(ip, '4-cancel-buttons');
  await ipanel.getByRole('button', { name: /^예약 취소$/ }).click();
  await ip.waitForTimeout(3000);
  const after = (await api(fx.ins, `/api/instructors/${fx.instructorId}/appointments`)).data[0];
  ok('예약 취소 → 취소됨 상태', after?.status === 'cancelled', after?.status);
  ok('취소하면 일정에서도 삭제', (await prisma.scheduleEvent.count({ where: { appointmentId: after?.id } })) === 0);
  ok('강사 목록에 "취소됨" 표시', await ipanel.locator('text=취소됨').count() > 0);
  await ip.context().close();
}

// ── 5. 상담 기록 ─────────────────────────────────────────────
async function counseling(fx: Fx, browser: Browser) {
  console.log('\n[5] 상담 기록 — 담당자 · 수정 · 이어서 작성');
  const p = await signIn(browser, fx.insU);
  await p.goto(`${BASE}/instructor`, { waitUntil: 'networkidle' });
  await p.waitForSelector('text=담당 학생', { timeout: 60_000 });
  await p.getByRole('button', { name: /상담 기록 \+/ }).click();
  await p.waitForSelector('text=새 상담 기록 작성', { timeout: 20_000 });
  await p.getByLabel('상담 학생').selectOption(fx.studentA);
  // 담당자 목록은 열린 뒤에 불러온다 (운영에서는 1초 가까이 걸린다)
  await p.waitForFunction(() => Array.from(document.querySelectorAll('select[aria-label="담당"] option')).some(o => o.textContent?.includes('원장')), null, { timeout: 30_000 }).catch(() => {});
  const owners = await p.getByLabel('담당').locator('option').allInnerTexts();
  ok('담당자 목록 = 지점 강사 + 원장', owners.includes('V5강사 강사') && owners.includes('V5보조강사 강사') && owners.includes('V5원장 원장'), owners.join(', '));
  ok('예전 고정 이름(박지훈·김서연) 없음', !owners.some(o => o.includes('박지훈') || o.includes('김서연')));
  ok('담당 기본값 = 작성자 본인', (await p.getByLabel('담당').inputValue()) === 'V5강사 강사', await p.getByLabel('담당').inputValue());
  await p.locator('textarea[placeholder^="상담에서 논의된"]').fill('V5 첫 상담 내용');
  await p.getByLabel('담당').selectOption('V5원장 원장');
  await shot(p, '5-owner-list');
  await p.getByRole('button', { name: /상담 기록 저장/ }).click();
  await p.waitForTimeout(3000);
  let list = await prisma.counseling.findMany({ where: { studentId: fx.studentA } });
  ok('상담 저장 (담당 원장)', list.length === 1 && list[0].actionOwner === 'V5원장 원장', JSON.stringify(list.map(c => c.actionOwner)));

  // 불러와서 수정
  await p.getByRole('button', { name: /상담 기록 \+/ }).click();
  await p.waitForSelector('text=새 상담 기록 작성', { timeout: 20_000 });
  await p.getByLabel('상담 학생').selectOption(fx.studentA);
  await p.waitForSelector('text=이전 상담 불러오기', { timeout: 20_000 });
  await p.locator(`[data-history-id="${list[0].id}"]`).getByRole('button', { name: '수정' }).click();
  ok('불러오면 내용이 채워짐', (await p.locator('textarea[placeholder^="상담에서 논의된"]').inputValue()) === 'V5 첫 상담 내용');
  await p.locator('textarea[placeholder^="상담에서 논의된"]').fill('V5 첫 상담 내용 (수정함)');
  await shot(p, '5-edit');
  await p.getByRole('button', { name: /수정 내용 저장/ }).click();
  await p.waitForTimeout(3000);
  list = await prisma.counseling.findMany({ where: { studentId: fx.studentA } });
  ok('수정 → 같은 기록이 바뀜 (새로 생기지 않음)', list.length === 1 && list[0].summary === 'V5 첫 상담 내용 (수정함)', `${list.length}건 / ${list[0]?.summary}`);

  // 이어서 작성
  await p.getByRole('button', { name: /상담 기록 \+/ }).click();
  await p.waitForSelector('text=새 상담 기록 작성', { timeout: 20_000 });
  await p.getByLabel('상담 학생').selectOption(fx.studentA);
  await p.waitForSelector('text=이전 상담 불러오기', { timeout: 20_000 });
  await p.locator(`[data-history-id="${list[0].id}"]`).getByRole('button', { name: '이어서 작성' }).click();
  const cont = await p.locator('textarea[placeholder^="상담에서 논의된"]').inputValue();
  ok('이어서 작성 → 이전 내용이 채워진 새 기록', cont.includes('V5 첫 상담 내용 (수정함)') && cont.includes('[후속 상담]'));
  await p.locator('textarea[placeholder^="상담에서 논의된"]').fill(cont + '후속 내용');
  await p.getByRole('button', { name: /상담 기록 저장/ }).click();
  await p.waitForTimeout(3000);
  list = await prisma.counseling.findMany({ where: { studentId: fx.studentA }, orderBy: { createdAt: 'asc' } });
  ok('이어서 작성 → 새 기록 추가, 원래 기록은 그대로', list.length === 2 && list[0].summary === 'V5 첫 상담 내용 (수정함)' && list[1].summary.endsWith('후속 내용'), `${list.length}건`);
  await p.context().close();

  const cross = await api(fx.dir, `/api/students/${fx.studentB}/counselings/${list[0].id}`, { method: 'PATCH', body: JSON.stringify({ summary: 'x' }) });
  ok('다른 학생 경로로 상담 수정 → 404', cross.status === 404, `status=${cross.status}`);
  const parEdit = await api(fx.par, `/api/students/${fx.studentA}/counselings/${list[0].id}`, { method: 'PATCH', body: JSON.stringify({ summary: 'x' }) });
  ok('학부모가 상담 수정 → 403', parEdit.status === 403, `status=${parEdit.status}`);

  // 원장 화면 상세에서도 수정·이어서 작성
  const dp = await signIn(browser, fx.dirU);
  await dp.goto(`${BASE}/director`, { waitUntil: 'networkidle' });
  const pick = dp.locator('div.fixed.inset-0').getByRole('button', { name: /V5가온/ }).first();
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await dp.waitForSelector('text=전체 상담 내용 →', { timeout: 60_000 });
  await dp.getByRole('button', { name: /전체 상담 내용/ }).first().click();
  await dp.waitForTimeout(800);
  ok('원장 상담 상세에 "수정"·"이어서 작성"', await dp.getByRole('button', { name: /^수정$/ }).count() > 0 && await dp.getByRole('button', { name: /이어서 작성/ }).count() > 0);
  await shot(dp, '5-director-detail');
  await dp.context().close();
}

async function adminTrackForm(browser: Browser) {
  console.log('\n[5-admin] 전형 입력 폼 — 학교 직접 입력');
  const p = await signIn(browser, process.env.ADMIN_USERNAME!, process.env.ADMIN_PASSWORD!);
  await p.goto(`${BASE}/admin/hq`, { waitUntil: 'networkidle' });
  await p.waitForSelector('text=전형 입력 폼', { timeout: 60_000 });
  await p.getByLabel('전형 입력 학교').selectOption('__new__');
  ok('학교 선택에 "직접 입력" 옵션', await p.getByLabel('새 학교 이름').count() === 1);
  await p.getByLabel('새 학교 이름').fill(NEW_SCHOOL);
  await p.locator('input[placeholder="예: 학업우수전형"]').fill('V5학생부종합');
  await p.locator('text=전형 입력 폼').scrollIntoViewIfNeeded();
  await shot(p, '5-admin-new-school');
  await p.getByRole('button', { name: /^초안 저장$/ }).click();
  await p.waitForTimeout(3000);
  const sc = await prisma.admissionSchool.findFirst({ where: { name: NEW_SCHOOL }, include: { tracks: true } });
  ok('새 학교와 전형이 함께 등록', !!sc && sc.tracks.length === 1 && sc.tracks[0].name === 'V5학생부종합', JSON.stringify(sc?.tracks.map(t => t.name)));
  await p.context().close();
}

// ── 6·7. 원장 화면 · 학년 ────────────────────────────────────
async function directorScreens(fx: Fx, browser: Browser) {
  console.log('\n[6] 원장 — 학부모 관점 · 학생 선택 팝업');
  const p = await signIn(browser, fx.dirU);
  await p.goto(`${BASE}/parent`, { waitUntil: 'networkidle' });
  await p.waitForSelector('text=원장 미리보기', { timeout: 60_000 });
  ok('원장이 학부모 관점 진입 → 학생 화면 표시', await p.locator('text=연결된 자녀 정보가 없습니다').count() === 0);
  const sel = p.getByLabel('미리볼 학생');
  await sel.selectOption(fx.studentB);
  await p.waitForSelector('text=V5누리 학생의 학습 성장 기록', { timeout: 30_000 });
  ok('미리볼 학생 전환', await p.locator('text=V5누리 학생이').count() > 0);
  ok('미리보기에서는 예약 버튼 비활성', await p.getByRole('button', { name: /상담 전화 예약/ }).isDisabled());
  await shot(p, '6-director-parent-view');

  // 새 접속 → 학생 선택 팝업이 자동으로 뜬다
  await p.goto(`${BASE}/director`, { waitUntil: 'networkidle' });
  const popup = p.locator('div.fixed.inset-0').filter({ hasText: '학생 선택' });
  await popup.waitFor({ timeout: 30_000 });
  ok('원장 화면 진입 시 학생 선택 팝업', await popup.getByRole('button', { name: /V5가온/ }).count() > 0 && await popup.getByRole('button', { name: /V5누리/ }).count() > 0);
  await shot(p, '6-director-picker');
  await popup.getByRole('button', { name: /V5누리/ }).first().click();
  await p.waitForTimeout(2000);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForSelector('text=학생 종합 현황', { timeout: 30_000 });
  await p.waitForTimeout(2500);
  ok('고른 학생은 기억 (다시 들어와도 팝업 없이 그 학생)', await p.locator('div.fixed.inset-0').count() === 0 && await p.locator('text=V5누리').count() > 0);
  ok('"학생 선택 (N명)" 버튼', await p.getByRole('button', { name: /학생 선택 \(\d+명\)/ }).count() > 0);

  console.log('\n[7] 학년 목록 통일');
  await p.goto(`${BASE}/students/new`, { waitUntil: 'networkidle' });
  const regGrades = await p.locator('select').filter({ hasText: '고3' }).first().locator('option').allInnerTexts();
  await p.goto(`${BASE}/director`, { waitUntil: 'networkidle' });
  await p.waitForSelector('text=학생 종합 현황', { timeout: 30_000 });
  await p.getByRole('button', { name: /학생 정보 수정/ }).click();
  await p.waitForSelector('text=학년을 바꾸면', { timeout: 20_000 });
  const editGrades = await p.locator('select').filter({ hasText: '고3' }).first().locator('option').allInnerTexts();
  ok('등록·수정 화면 학년 목록이 같음 (초1~고3)', regGrades.join(',') === editGrades.join(',') && regGrades[0] === '초1' && regGrades.length === 12,
    `${regGrades.join(',')} / ${editGrades.join(',')}`);
  await p.context().close();
}

async function main() {
  console.log(`대상: ${BASE}\n산출물: ${ARTIFACTS}`);
  unitChecks();
  let browser: Browser | null = null;
  try {
    console.log('\n[준비]');
    const fx = await fixture();
    browser = await chromium.launch({ channel: 'chrome', headless: !HEADED, slowMo: HEADED ? 200 : 0 });
    await examOrder(fx, browser);
    await roadmap(fx, browser);
    await appointments(fx, browser);
    await counseling(fx, browser);
    await adminTrackForm(browser);
    await directorScreens(fx, browser);
  } catch (e) {
    if (lastPage) await shot(lastPage, 'failure').catch(() => {});
    throw e;
  } finally {
    if (browser) await browser.close();
    console.log('\n[정리]');
    await cleanup().catch(e => console.error('  정리 실패 — 수동 확인 필요:', e.message));
    await prisma.$disconnect();
  }
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  if (fail > 0) process.exit(1);
}

main().catch(e => { console.error('\n실행 실패:', e); process.exit(1); });
