'use client';

import { useState, useEffect } from 'react';
import {
  X, FileText, Printer, Download, Send,
  TrendingUp, MessageSquare, BookOpen, ShieldCheck,
  Check, Edit3, Clock, Target, CheckCircle2,
} from 'lucide-react';
import { LineChart, Line, ResponsiveContainer, CartesianGrid, XAxis, YAxis, Tooltip, ReferenceLine } from 'recharts';
import { statusConfig, actionStatusConfig } from '@/lib/dummy-data';
import { buildReportModel, formatPeriodLabel, resolveCriteria, resolveReportRoadmap,
  type CriteriaRow, type RoadmapRow } from '@/lib/report-data';
import { subjectsForGrade, subjectTooltipOrder } from '@/lib/subjects';
import { computeScoreDomain, isWithinDomain } from '@/lib/chart-scale';

interface Props {
  mode: 'director' | 'parent';
  onClose: () => void;
  studentId?: string;
  studentName?: string;
  reportId?: string;
  onSent?: () => void;
  /** 학부모 모드에서 열람 기록을 남길지 (원장 미리보기에서는 남기지 않는다) */
  recordView?: boolean;
  /** 넘기면 헤더에서 리포트 대상 학생을 바꿀 수 있다 (원장·강사 화면) */
  students?: Array<{ id: string; name: string; grade?: string }>;
}

interface RealMockExam {
  id: string;
  name: string;
  date: string;
  korean: number | null;
  english: number | null;
  math: number | null;
  social: number | null;
  science: number | null;
  avg: number | null;
  percentile: string | null;
}

interface RealCounseling {
  id: string;
  date: string;
  actionName: string | null;
  actionOwner: string | null;
  actionDeadline: string | null;
  actionStatus: string;
}

interface RealStudentData {
  id: string;
  name: string;
  grade: string;
  school: string;
  enrolledMonths: number;
  finalGoalSchool: string | null;
  finalGoalDetail: string | null;
  finalGoalTrack: string | null;
  daysUntilCSAT: number | null;
  subjectTargets: Record<string, number> | null;
  roadmap?: unknown;
  instructor: { name: string } | null;
  branch: { name: string } | null;
  mockExams: RealMockExam[];
  counselings: RealCounseling[];
}

// Content-Disposition 의 RFC 5987 형식(filename*=UTF-8''...)에서 한글 파일명을 꺼낸다.
// 값이 없거나 형식이 다르면 null 을 돌려 호출 측 기본값을 쓰게 한다.
function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (star) {
    try { return decodeURIComponent(star[1]); } catch { /* 잘못된 인코딩은 무시 */ }
  }
  const plain = header.match(/filename="([^"]+)"/i);
  return plain ? plain[1] : null;
}

function formatGeneratedAt(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function SentState({ onClose, studentName, period, sentAtLabel }: { onClose: () => void; studentName: string; period: string; sentAtLabel: string }) {
  return (
    <div className="h-full flex items-center justify-center p-12">
      <div className="text-center max-w-md">
        <div className="w-20 h-20 rounded-full bg-emerald-100 mx-auto flex items-center justify-center mb-5">
          <Check size={36} className="text-emerald-600" strokeWidth={3} />
        </div>
        <div className="serif-ko text-2xl font-bold text-slate-900 mb-2">발송 완료</div>
        <div className="text-sm text-slate-600 leading-relaxed mb-6">
          {studentName} 학부모님께 <span className="font-semibold text-slate-900">{period} 학습 리포트</span>가 발송되었습니다.
        </div>
        <div className="bg-stone-50 rounded-lg p-4 text-left text-xs text-slate-600 space-y-1.5 mb-6 border border-stone-200">
          <div className="flex justify-between"><span>발송 시각</span><span className="num font-semibold text-slate-900">{sentAtLabel}</span></div>
        </div>
        <div className="flex gap-2 justify-center">
          <button onClick={onClose} className="px-5 py-2 text-xs bg-slate-900 text-white rounded font-bold hover:bg-slate-800">완료</button>
        </div>
      </div>
    </div>
  );
}

function defaultMessage(name?: string | null) {
  return `안녕하세요, ${name ?? '학생'} 학부모님. 담임 강사입니다.\n\n` +
    `이번 리포트에는 그동안의 성장을 함께 담았습니다. 궁금하신 점은 언제든 연락 주십시오.`;
}

export default function ReportModal({ mode, onClose, studentId: initialStudentId, studentName, reportId, onSent, students, recordView = true }: Props) {
  const isDirector = mode === 'director';
  const [step, setStep] = useState<'review' | 'sent'>(isDirector ? 'review' : 'review');
  const [parentPeriod, setParentPeriod] = useState('');
  const [includeGrades, setIncludeGrades] = useState(true);
  const [editingMessage, setEditingMessage] = useState(false);
  // 헤더의 학생 선택으로 바뀔 수 있다
  const [studentId, setStudentId] = useState(initialStudentId);
  const [message, setMessage] = useState(() => defaultMessage(studentName));
  // 강사가 직접 고친 메시지는 학생을 바꿔도 덮어쓰지 않는다
  const [messageEdited, setMessageEdited] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [sentAt, setSentAt] = useState<Date | null>(null);
  const [generatedAt] = useState(() => new Date());

  const [realStudent, setRealStudent] = useState<RealStudentData | null>(null);
  const [selectedExamIdx, setSelectedExamIdx] = useState(-1);
  // 본사가 업로드한 판정 기준표·학년 로드맵
  const [criteriaRows, setCriteriaRows] = useState<CriteriaRow[]>([]);
  const [roadmapRows, setRoadmapRows] = useState<RoadmapRow[]>([]);

  // 실제 학생 데이터(목표·모의고사 성적 등) 로드
  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    fetch(`/api/students/${studentId}`).then(r => r.json()).then(d => {
      if (!cancelled && !d.error) setRealStudent(d);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [studentId]);

  const switchStudent = (id: string) => {
    if (id === studentId) return;
    setStudentId(id);
    setRealStudent(null);
    setSelectedExamIdx(-1);
    setSendError('');
    setPdfError('');
    if (!messageEdited) setMessage(defaultMessage(students?.find(s => s.id === id)?.name));
  };

  // 본사 기준표·로드맵 (없으면 해당 섹션을 그리지 않는다)
  useEffect(() => {
    Promise.all([
      fetch('/api/admin/admission-criteria').then(r => (r.ok ? r.json() : [])).catch(() => []),
      fetch('/api/admin/goal-roadmaps').then(r => (r.ok ? r.json() : [])).catch(() => []),
    ]).then(([c, r]) => {
      if (Array.isArray(c)) setCriteriaRows(c);
      if (Array.isArray(r)) setRoadmapRows(r);
    });
  }, []);

  // 학부모 모드: 실제 리포트 내용(기간/메시지)을 불러오고, 조회 시각을 기록
  useEffect(() => {
    if (isDirector || !studentId || !reportId) return;
    fetch(`/api/students/${studentId}/reports`).then(r => r.json()).then((reports: { id: string; period: string; message: string | null; includeGrades?: boolean }[]) => {
      const real = Array.isArray(reports) ? reports.find(r => r.id === reportId) : null;
      if (real) {
        setParentPeriod(real.period);
        if (real.message) setMessage(real.message);
        // 원장이 발송 시 고른 공개 범위를 학부모 화면에도 그대로 적용한다
        setIncludeGrades(real.includeGrades !== false);
      }
    }).catch(() => {});
    if (recordView) fetch(`/api/students/${studentId}/reports/${reportId}/view`, { method: 'POST' }).catch(() => {});
  }, [isDirector, studentId, reportId, recordView]);

  // 상단에서 선택한 시점(=모의고사 회차)까지의 데이터로 리포트를 구성. 아직 선택하지 않았다면 최신 회차 기준.
  // 수치 계산은 PDF 출력과 공유하는 buildReportModel 에서만 한다.
  const model = realStudent ? buildReportModel(realStudent, selectedExamIdx) : null;
  const effectiveExamIdx = model?.effectiveExamIdx ?? -1;
  const visibleExams = model?.visibleExams ?? [];
  const period = isDirector ? (model?.period ?? '') : parentPeriod;
  const subjectDefs = subjectsForGrade(realStudent?.grade);
  const criteria = resolveCriteria(model?.latestExam?.avg ?? null, criteriaRows);
  // 담임이 학생별로 입력한 로드맵이 있으면 그것을, 없으면 본사 목표별 표를 쓴다 (PDF 와 같은 규칙)
  const roadmapPlan = realStudent ? resolveReportRoadmap(realStudent, roadmapRows) : null;

  const handleSend = async () => {
    if (!studentId) { setSendError('발송 대상 학생 정보를 찾을 수 없습니다'); return; }
    setSending(true);
    setSendError('');
    try {
      const now = new Date();
      const res = await fetch(`/api/students/${studentId}/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ period, message, includeGrades, sentAt: now.toISOString() }),
      });
      if (!res.ok) throw new Error('발송에 실패했습니다');
      setSentAt(now);
      onSent?.();
      setStep('sent');
    } catch (e) {
      setSendError(e instanceof Error ? e.message : '발송에 실패했습니다');
    } finally {
      setSending(false);
    }
  };

  // 학생 데이터가 오기 전에 누르면 선택 회차·옵션이 반영되지 않으므로 버튼을 잠가 둔다
  const pdfReady = !!studentId && !!realStudent;

  // 리포트 PDF 내려받기. 화면에서 고른 회차·옵션을 그대로 서버에 넘긴다.
  const handleDownloadPdf = async () => {
    if (!studentId) { setPdfError('학생 정보를 찾을 수 없습니다'); return; }
    if (!realStudent) { setPdfError('학생 정보를 불러오는 중입니다. 잠시 후 다시 시도해 주세요'); return; }
    setDownloading(true);
    setPdfError('');
    try {
      const qs = new URLSearchParams({
        examIdx: String(effectiveExamIdx),
        includeGrades: includeGrades ? '1' : '0',
      });
      if (reportId) qs.set('reportId', reportId);
      const res = await fetch(`/api/students/${studentId}/reports/pdf?${qs}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'PDF 생성에 실패했습니다');
      }
      const blob = await res.blob();
      // 파일명은 서버가 Content-Disposition 으로 내려준 값을 쓴다.
      // 클라이언트에서 조립하면 학생 데이터 로딩 전에 눌렀을 때 기간이 빠진 이름이 나온다.
      const name = filenameFromDisposition(res.headers.get('content-disposition'))
        ?? `JM-CARE_학습리포트_${displayName}${period ? `_${period}` : ''}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // 다운로드가 시작될 시간을 준 뒤 해제
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : 'PDF 생성에 실패했습니다');
    } finally {
      setDownloading(false);
    }
  };

  const chartData = visibleExams.map(e => {
    const row: Record<string, string | number | null> = { name: e.name, avg: e.avg };
    for (const s of subjectDefs) row[s.label] = e[s.field];
    return row;
  });

  // 실제 점수 구간에 맞춰 Y축을 좁혀 변화가 드러나게 한다
  const plotted = visibleExams.flatMap(e => [
    e.avg,
    ...(includeGrades ? subjectDefs.map(s => e[s.field]) : []),
  ]);
  const { domain: scoreDomain, ticks: scoreTicks } = computeScoreDomain(plotted);

  const growthStats = model?.stats ?? [];
  const subjectRows = model?.subjects ?? [];

  const displayName = realStudent?.name ?? studentName ?? '학생';
  const instructorName = realStudent?.instructor?.name ?? '담임 강사';
  const branchName = realStudent?.branch?.name ?? '';

  const actionItems = realStudent?.counselings.filter(c => c.actionName && c.actionName !== '(액션 미설정)').slice(0, 6) ?? [];

  return (
    <div className="fixed inset-0 z-50 ko-sans">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
      <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col pointer-events-auto overflow-hidden">

          <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center"><FileText size={16} /></div>
              <div>
                <div className="serif-ko text-lg font-bold text-slate-900">{isDirector ? '학부모 리포트 생성' : '월간 학습 리포트'}</div>
                <div className="text-xs text-slate-500">
                  {isDirector ? '자동 조립된 내용을 검수한 후 발송하실 수 있습니다' : `${period} · ${instructorName} 작성`}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isDirector && step === 'review' && students && students.length > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  학생 선택
                  <select
                    aria-label="리포트 대상 학생"
                    value={studentId ?? ''}
                    onChange={e => switchStudent(e.target.value)}
                    className="text-xs border border-stone-300 rounded px-2 py-1.5 bg-white font-semibold text-slate-900"
                  >
                    {students.map(s => (
                      <option key={s.id} value={s.id}>{s.name}{s.grade ? ` · ${s.grade}` : ''}</option>
                    ))}
                  </select>
                </label>
              )}
              {isDirector && step === 'review' && (
                <select
                  aria-label="리포트 기준 회차"
                  value={effectiveExamIdx}
                  onChange={e => setSelectedExamIdx(Number(e.target.value))}
                  disabled={!realStudent || realStudent.mockExams.length === 0}
                  className="text-xs border border-stone-300 rounded px-2 py-1.5 bg-white disabled:opacity-50"
                >
                  {realStudent && realStudent.mockExams.length > 0
                    ? realStudent.mockExams.map((e, i) => <option key={e.id} value={i}>{formatPeriodLabel(e.date)}</option>)
                    : <option>데이터 없음</option>}
                </select>
              )}
              {!isDirector && (
                <button
                  onClick={handleDownloadPdf}
                  disabled={downloading || !pdfReady}
                  className="text-xs px-3 py-1.5 bg-white border border-stone-300 rounded hover:bg-stone-50 flex items-center gap-1 disabled:opacity-50"
                >
                  <Printer size={11} /> {downloading ? '생성 중...' : 'PDF로 저장'}
                </button>
              )}
              <button onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-stone-200 flex items-center justify-center text-slate-600"><X size={16} /></button>
            </div>
          </div>

          <div className="flex-1 overflow-hidden flex">
            {isDirector && step === 'review' && (
              <div className="w-64 shrink-0 border-r border-stone-200 bg-stone-50/50 p-5 overflow-y-auto">
                <div className="text-[10px] uppercase tracking-widest text-slate-500 font-semibold mb-3">발송 옵션</div>
                <div className="space-y-3 text-xs">
                  {[
                    { label: '구체적 백분위 포함', desc: '학부모 화면에는 신호등만, 리포트에는 숫자 포함', checked: includeGrades, onChange: setIncludeGrades },
                  ].map((opt, i) => (
                    <label key={i} className="flex items-start gap-2 cursor-pointer">
                      <input type="checkbox" checked={opt.checked} onChange={e => opt.onChange(e.target.checked)} className="mt-0.5" />
                      <div>
                        <div className="font-semibold text-slate-900">{opt.label}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{opt.desc}</div>
                      </div>
                    </label>
                  ))}
                  {['1년 성장 비교 포함', '합격생 평균 경로 비교', '진행 중 액션플랜 포함'].map((label, i) => (
                    <label key={i} className="flex items-start gap-2 cursor-pointer">
                      <input type="checkbox" defaultChecked className="mt-0.5" />
                      <div className="font-semibold text-slate-900 text-xs">{label}</div>
                    </label>
                  ))}
                </div>
                <div className="mt-6 pt-5 border-t border-stone-200 text-[10px] text-slate-500 leading-relaxed flex items-start gap-1.5">
                  <ShieldCheck size={11} className="text-emerald-600 mt-0.5 shrink-0" />
                  <span>내부 메모, 위험 신호, 다른 학생 정보는 자동으로 제외됩니다.</span>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto bg-stone-100/40">
              {step === 'sent' ? (
                <SentState
                  onClose={onClose}
                  studentName={displayName}
                  period={period}
                  sentAtLabel={sentAt ? sentAt.toLocaleString('ko-KR') : ''}
                />
              ) : (
                <div className="p-8">
                  <div className="max-w-3xl mx-auto bg-white rounded-xl shadow-sm border border-stone-200 overflow-hidden">
                    <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white px-8 py-6 relative overflow-hidden">
                      <div className="absolute top-0 right-0 w-40 h-40 rounded-full bg-amber-400/10 -translate-y-12 translate-x-12 blur-2xl" />
                      <div className="relative flex justify-between items-start">
                        <div>
                          <div className="text-[10px] uppercase tracking-[0.25em] text-amber-300 mb-2">JONGRO M-SCHOOL · Monthly Report</div>
                          <div className="serif-ko text-3xl font-black leading-tight">월간 학습 리포트</div>
                          <div className="text-sm text-slate-300 mt-2">{period} · {displayName} 학생</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-slate-400">생성일</div>
                          <div className="text-xs num font-semibold mt-0.5">{formatGeneratedAt(generatedAt)}</div>
                          <div className="text-[10px] text-slate-400 mt-2">{instructorName}</div>
                        </div>
                      </div>
                    </div>

                    <div className="p-8 space-y-8">
                      <section>
                        <div className="grid grid-cols-2 gap-6">
                          <div>
                            <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">학생</div>
                            <div className="serif-ko text-2xl font-bold text-slate-900">{displayName}</div>
                            <div className="text-sm text-slate-600 mt-1">{realStudent?.grade ?? ''} · {realStudent?.school ?? ''}</div>
                            <div className="text-[11px] text-slate-500 mt-1">재원 {realStudent?.enrolledMonths ?? 0}개월 · 담임 {instructorName}</div>
                          </div>
                          <div className="border-l border-stone-200 pl-6">
                            <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1"><Target size={10} /> 최종 진학 목표</div>
                            <div className="serif-ko text-lg font-bold text-slate-900 leading-snug">{realStudent?.finalGoalSchool ?? '목표 미설정'}</div>
                            {realStudent?.finalGoalDetail && <div className="text-xs text-slate-600 mt-0.5">{realStudent.finalGoalDetail}</div>}
                            {realStudent?.finalGoalTrack && <div className="text-xs text-slate-500 mt-0.5">{realStudent.finalGoalTrack}</div>}
                            {realStudent?.daysUntilCSAT != null && (
                              <div className="text-[11px] text-slate-500 mt-2 flex items-center gap-1"><Clock size={10} /> 수능까지 D-<span className="num font-semibold">{realStudent.daysUntilCSAT.toLocaleString()}</span></div>
                            )}
                          </div>
                        </div>
                      </section>

                      <section className="bg-gradient-to-br from-emerald-50/60 to-stone-50 rounded-xl p-6 border border-emerald-200">
                        <div className="text-[10px] uppercase tracking-widest text-emerald-700 mb-3 flex items-center gap-1.5 font-bold">
                          <TrendingUp size={11} /> 선택 시점까지의 성장 — 전국 학력평가 {visibleExams.length}회 누적
                        </div>
                        <div className="h-44 mb-3">
                          {chartData.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
                                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                <YAxis domain={scoreDomain} ticks={scoreTicks} allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                <Tooltip itemSorter={subjectTooltipOrder} contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                                {isWithinDomain(90, scoreDomain) && <ReferenceLine y={90} stroke="#94a3b8" strokeDasharray="4 4" />}
                                <Line type="monotone" dataKey="avg" name="종합" stroke="#0f172a" strokeWidth={3} dot={{ r: 4 }} />
                                {includeGrades && subjectDefs.map(sd => (
                                  <Line key={sd.label} type="monotone" dataKey={sd.label} stroke={sd.color} strokeWidth={1.4} dot={{ r: 2.5 }} />
                                ))}
                              </LineChart>
                            </ResponsiveContainer>
                          ) : (
                            <div className="h-full flex items-center justify-center text-xs text-slate-400">등록된 모의고사 성적이 없습니다</div>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-3 text-center">
                          {growthStats.map((item, i) => (
                            <div key={i} className="bg-white rounded-lg border border-stone-200 p-3">
                              <div className="text-[10px] text-slate-500">{item.label}</div>
                              <div className="num font-black text-slate-900 text-lg">{item.value}</div>
                              <div className="text-[10px] text-emerald-700 font-bold">{item.delta}</div>
                            </div>
                          ))}
                        </div>
                      </section>

                      {criteria && (
                        <section className="bg-white border border-stone-200 rounded-xl p-5">
                          <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-1.5 font-bold">
                            <Target size={11} /> 목표 대비 전국 위치
                          </div>
                          <div className="flex items-end gap-6">
                            <div>
                              <div className="text-[11px] text-slate-500 mb-1">현재 위치</div>
                              <div className="serif-ko text-2xl font-bold text-slate-900">{criteria.tierLabel}</div>
                            </div>
                            {!criteria.below && (
                              <>
                                <div>
                                  <div className="text-[11px] text-slate-500 mb-1">기준 백분위</div>
                                  <div className="text-lg font-bold num text-slate-700">{criteria.percentile} 이상</div>
                                </div>
                                {criteria.verdict && (
                                  <div>
                                    <div className="text-[11px] text-slate-500 mb-1">판정</div>
                                    <div className="text-lg font-bold text-amber-700">{criteria.verdict}</div>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </section>
                      )}

                      {roadmapPlan && roadmapPlan.steps.length > 0 && (
                        <section className="bg-white border border-stone-200 rounded-xl p-5">
                          <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-1.5 font-bold">
                            <BookOpen size={11} /> 학년별 학습 로드맵 — {roadmapPlan.goal}
                          </div>
                          <div className="space-y-2.5">
                            {roadmapPlan.steps.map((step, i) => {
                              const isNow = i === roadmapPlan.currentIdx;
                              return (
                                <div key={step.stage} className={`flex gap-3 rounded-lg p-3 border ${isNow ? 'border-amber-300 bg-amber-50/50' : 'border-stone-200'}`}>
                                  <div className={`text-xs font-bold shrink-0 w-20 ${isNow ? 'text-amber-800' : 'text-slate-500'}`}>
                                    {step.stage}
                                    {isNow && <div className="text-[9px] font-semibold mt-0.5">현재 단계</div>}
                                  </div>
                                  <div className={`text-xs leading-relaxed ${isNow ? 'text-slate-900' : 'text-slate-600'}`}>{step.content}</div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      )}

                      <section>
                        <div className="flex items-center justify-between mb-3">
                          <div className="serif-ko text-base font-bold text-slate-900 flex items-center gap-2">
                            <MessageSquare size={14} className="text-slate-700" /> 담임 강사 메시지
                          </div>
                          {isDirector && (
                            <button onClick={() => setEditingMessage(!editingMessage)} className="text-[10px] px-2 py-1 bg-stone-100 border border-stone-300 rounded hover:bg-stone-200 flex items-center gap-1">
                              <Edit3 size={10} /> {editingMessage ? '편집 완료' : '편집'}
                            </button>
                          )}
                        </div>
                        <div className="bg-stone-50/70 rounded-lg border border-stone-200 p-5">
                          {editingMessage ? (
                            <textarea value={message} onChange={e => { setMessage(e.target.value); setMessageEdited(true); }} className="w-full min-h-[220px] text-sm text-slate-700 leading-relaxed bg-white border border-stone-300 rounded p-3 resize-y" />
                          ) : (
                            <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{message}</div>
                          )}
                          <div className="mt-4 pt-3 border-t border-stone-200 flex items-center gap-2 text-[11px] text-slate-500">
                            <div className="w-7 h-7 rounded-full bg-slate-900 text-white serif-ko flex items-center justify-center font-bold text-xs">{instructorName.charAt(0)}</div>
                            <div>
                              <div className="text-slate-900 font-semibold">{instructorName}</div>
                              <div className="text-[10px]">{branchName} · {displayName} 학생 담당 · {realStudent?.enrolledMonths ?? 0}개월째</div>
                            </div>
                          </div>
                        </div>
                      </section>

                      <section>
                        <div className="serif-ko text-base font-bold text-slate-900 mb-3 flex items-center gap-2"><BookOpen size={14} /> 과목별 학습 현황</div>
                        <div className="overflow-hidden rounded-lg border border-stone-200">
                          <table className="w-full text-sm">
                            <thead className="bg-stone-50 text-[11px] text-slate-600">
                              <tr>
                                <th className="px-4 py-2.5 text-left font-semibold">과목</th>
                                <th className="px-4 py-2.5 text-left font-semibold">상태</th>
                                {includeGrades && <th className="px-4 py-2.5 text-center font-semibold">현재 / 기준</th>}
                                <th className="px-4 py-2.5 text-left font-semibold">학원의 진단 및 관리 방향</th>
                              </tr>
                            </thead>
                            <tbody>
                              {subjectRows.map((s, i) => {
                                const cfg = s.status ? statusConfig[s.status] : null;
                                return (
                                  <tr key={i} className="border-t border-stone-200">
                                    <td className="px-4 py-3 font-bold text-slate-900 serif-ko">{s.name}</td>
                                    <td className="px-4 py-3">
                                      {cfg ? (
                                        <div className={`inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-full ${cfg.bg} ${cfg.text} border ${cfg.border} font-semibold`}>
                                          <div className={`w-1.5 h-1.5 rounded-full ${cfg.soft}`} /> {cfg.label}
                                        </div>
                                      ) : (
                                        <div className="inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-full bg-stone-100 text-slate-500 border border-stone-200 font-semibold">—</div>
                                      )}
                                    </td>
                                    {includeGrades && (
                                      <td className="px-4 py-3 text-center">
                                        <span className="text-lg font-black num text-slate-900">{s.current ?? '—'}</span>
                                        <span className="text-xs text-slate-500 mx-1">/</span>
                                        <span className="text-xs text-slate-500 num">{s.target ?? '—'}</span>
                                      </td>
                                    )}
                                    <td className="px-4 py-3 text-[12px] text-slate-700 leading-relaxed">{s.note}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </section>

                      <section>
                        <div className="serif-ko text-base font-bold text-slate-900 mb-3 flex items-center gap-2"><ShieldCheck size={14} className="text-amber-700" /> 학원이 약속한 학습 관리 진행 현황</div>
                        <div className="space-y-2">
                          {actionItems.length === 0 && (
                            <div className="text-xs text-slate-400 text-center py-6 border border-dashed border-stone-300 rounded-lg">등록된 액션플랜이 없습니다</div>
                          )}
                          {actionItems.map(c => {
                            const cfg = actionStatusConfig[c.actionStatus] ?? actionStatusConfig['in-progress'];
                            return (
                              <div key={c.id} className="border border-stone-200 rounded-lg p-4 bg-white">
                                <div className="flex items-start justify-between mb-2">
                                  <div>
                                    <div className="font-semibold text-slate-900 text-sm">{c.actionName}</div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      담당 {c.actionOwner || '—'} · <span className="num">{c.date}</span> 합의
                                      {c.actionDeadline && <> · 기한 <span className="num">{c.actionDeadline}</span></>}
                                    </div>
                                  </div>
                                  <div className={`text-[10px] px-2 py-1 rounded-full font-bold shrink-0 ${cfg.bg} ${cfg.text}`}>{cfg.label}</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>

                      <div className="pt-6 border-t border-stone-200 text-center">
                        <div className="serif-ko text-base font-bold text-slate-900">종로엠스쿨{branchName ? ` ${branchName}` : ''}</div>
                        <div className="text-[11px] text-slate-500 mt-1">학생 한 명의 진학 성공을 위해, 매월 정성껏 안내드립니다.</div>
                        <div className="text-[10px] text-slate-400 mt-3 num">JM-CARE Report · {formatGeneratedAt(generatedAt)} 자동 생성 + 강사 검수 완료</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {isDirector && step === 'review' && (
            <div className="border-t border-stone-200 bg-white px-6 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                {sendError || pdfError ? (
                  <span className="text-red-600 font-semibold">{sendError || pdfError}</span>
                ) : (
                  <>
                    <CheckCircle2 size={12} className="text-emerald-600" />
                    <span>강사 메시지 작성 완료 · 발송 전 한번 더 확인하세요</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button onClick={onClose} className="px-4 py-2 text-xs text-slate-700 hover:bg-stone-100 rounded">취소</button>
                <button
                  onClick={handleDownloadPdf}
                  disabled={downloading || !pdfReady}
                  className="px-4 py-2 text-xs bg-white border border-stone-300 rounded hover:bg-stone-50 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download size={12} /> {downloading ? '생성 중...' : 'PDF 내려받기'}
                </button>
                <button
                  onClick={handleSend}
                  disabled={sending}
                  className="px-5 py-2 text-xs bg-amber-500 hover:bg-amber-600 text-white rounded font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                >
                  <Send size={12} /> {sending ? '발송 중...' : '학부모께 발송하기'}
                </button>
              </div>
            </div>
          )}

          {!isDirector && (
            <div className="border-t border-stone-200 bg-white px-6 py-4 flex items-center justify-between shrink-0">
              <div className="text-[11px] text-slate-500">
                {pdfError
                  ? <span className="text-red-600 font-semibold">{pdfError}</span>
                  : '자녀 정보만 노출되며 내부 운영 메모는 표시되지 않습니다'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleDownloadPdf}
                  disabled={downloading || !pdfReady}
                  className="px-4 py-2 text-xs bg-white border border-stone-300 rounded hover:bg-stone-50 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download size={12} /> {downloading ? '생성 중...' : 'PDF 저장'}
                </button>
                <button onClick={onClose} className="px-5 py-2 text-xs bg-slate-900 text-white rounded font-bold hover:bg-slate-800">확인</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
