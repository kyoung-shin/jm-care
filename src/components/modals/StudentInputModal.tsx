'use client';

import { useState, useEffect } from 'react';
import { X, Target, Activity, TrendingUp, Map, Save, NotebookPen } from 'lucide-react';
import { subjectsForGrade, averageOfSubjects, type SubjectField } from '@/lib/subjects';
import { formatExamDate } from '@/lib/exam-order';
import { stagesFromGrade } from '@/lib/grades';
import { buildStudentRoadmap, type RoadmapRow } from '@/lib/report-data';

interface Props {
  studentId: string;
  studentName: string;
  grade?: string;
  onClose: () => void;
  onSaved?: () => void;
}

const RISK_LABELS = ['출결', '과제 수행률', '학습 태도', '종합 이탈위험'] as const;

interface RoadmapEntry { stage: string; label?: string; desc?: string; status?: string }
interface RiskEntry { label: string; value?: string; detail?: string; tone?: string }

const inputCls = 'w-full text-sm border border-stone-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-slate-300';

export default function StudentInputModal({ studentId, studentName, grade, onClose, onSaved }: Props) {
  const ROADMAP_STAGES = stagesFromGrade(grade);
  // 입력 과목은 학년에 따라 달라진다 (초·중 5과목 / 고 4과목)
  const subjects = subjectsForGrade(grade);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);

  // 목표
  const [goal, setGoal] = useState({
    finalGoalSchool: '', finalGoalDetail: '', finalGoalTrack: '',
    midGoalSchool: '', midGoalDetail: '', midGoalTrack: '', reason: '',
  });

  // 준비도
  const [overallReadiness, setOverallReadiness] = useState('');
  const [peerAverage, setPeerAverage] = useState('');
  const [enrolledMonths, setEnrolledMonths] = useState('');

  // 과목별 목표점수
  const [targets, setTargets] = useState<Record<string, string>>({});

  // 최근 점수 (새 모의고사)
  const [addExam, setAddExam] = useState(false);
  const [exam, setExam] = useState({ name: '', date: '', fullName: '' });
  const [examScores, setExamScores] = useState<Record<string, string>>({});

  // 로드맵 — 단계별 제목/설명 + 현재 단계
  const [currentStage, setCurrentStage] = useState('');
  const [roadmapStages, setRoadmapStages] = useState<Record<string, { label: string; desc: string }>>({});
  // 불러온 로드맵 — 바뀐 게 있을 때만 저장해 쓸데없는 이력이 쌓이지 않게 한다
  const [loadedRoadmap, setLoadedRoadmap] = useState('');
  // 목표별 기본 로드맵 (비워 둔 단계에 대신 표시된다)
  const [roadmapRows, setRoadmapRows] = useState<RoadmapRow[]>([]);
  useEffect(() => {
    fetch('/api/admin/goal-roadmaps').then(r => (r.ok ? r.json() : [])).then(d => { if (Array.isArray(d)) setRoadmapRows(d); }).catch(() => {});
  }, []);
  const updateRoadmapStage = (stage: string, field: 'label' | 'desc', value: string) => {
    setRoadmapStages(prev => {
      const current = prev[stage] ?? { label: '', desc: '' };
      return { ...prev, [stage]: { ...current, [field]: value } };
    });
  };

  // 학생부 기록란 — 불러온 값과 달라졌을 때만 저장한다
  const [recordSpecialNotes, setRecordSpecialNotes] = useState('');
  const [recordRemarks, setRecordRemarks] = useState('');
  const [loadedRecord, setLoadedRecord] = useState({ special: '', remarks: '' });

  // 지금 입력된 목표로 찾은 기본 로드맵 (담임 입력을 뺀 상태)
  const defaultRoadmap = buildStudentRoadmap(
    { roadmap: [], grade, finalGoalSchool: goal.finalGoalSchool, finalGoalDetail: goal.finalGoalDetail },
    roadmapRows
  );
  // (이 파일에서 Map 은 lucide 아이콘 이름이라 일반 객체로 둔다)
  const defaultByStage: Record<string, string> = Object.fromEntries(
    defaultRoadmap.steps.filter(st => st.source === 'template').map(st => [st.stage, st.content])
  );

  // 과목별 목표점수의 종합(평균). 입력된 과목만으로 계산한다.
  const targetAverage = averageOfSubjects(
    Object.fromEntries(subjects.map(sd => [sd.field, targets[sd.label]?.trim() ? Number(targets[sd.label]) : null])),
    grade
  );
  const examAverage = averageOfSubjects(
    Object.fromEntries(subjects.map(sd => [sd.field, examScores[sd.label]?.trim() ? Number(examScores[sd.label]) : null])),
    grade
  );

  // 위험 신호
  const [risk, setRisk] = useState<Record<string, { value: string; detail: string; tone: 'good' | 'risk' }>>({});

  const setRiskField = (label: string, field: 'value' | 'detail' | 'tone', value: string) => {
    setRisk(prev => {
      const current = prev[label] ?? { value: '', detail: '', tone: 'good' as const };
      const next = { ...current };
      if (field === 'tone') next.tone = value === 'risk' ? 'risk' : 'good';
      else next[field] = value;
      return { ...prev, [label]: next };
    });
  };

  // 지금 값을 채워 놓고 바꿀 부분만 고치게 한다.
  // 저장은 여전히 새 기록으로 쌓이므로(additive) 이력은 그대로 남는다.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/students/${studentId}`)
      .then(r => r.json())
      .then((d) => {
        if (cancelled || !d || d.error) return;
        setGoal({
          finalGoalSchool: d.finalGoalSchool ?? '',
          finalGoalDetail: d.finalGoalDetail ?? '',
          finalGoalTrack: d.finalGoalTrack ?? '',
          midGoalSchool: d.midGoalSchool ?? '',
          midGoalDetail: d.midGoalDetail ?? '',
          midGoalTrack: d.midGoalTrack ?? '',
          reason: '',
        });
        setOverallReadiness(d.overallReadiness != null ? String(d.overallReadiness) : '');
        setPeerAverage(d.peerAverage != null ? String(d.peerAverage) : '');
        setEnrolledMonths(d.enrolledMonths != null ? String(d.enrolledMonths) : '');

        const t = (d.subjectTargets ?? {}) as Record<string, number>;
        setTargets(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, String(v)])));

        const roadmap = Array.isArray(d.roadmap) ? d.roadmap as RoadmapEntry[] : [];
        setLoadedRoadmap(JSON.stringify(roadmap.map(r => [r.stage, (r.label ?? '').trim(), (r.desc ?? '').trim(), r.status === 'current'])));
        if (roadmap.length > 0) {
          setRoadmapStages(Object.fromEntries(
            roadmap.map(r => [r.stage, { label: r.label ?? '', desc: r.desc ?? '' }])
          ));
          const cur = roadmap.find(r => r.status === 'current');
          if (cur) setCurrentStage(cur.stage);
        }

        setRecordSpecialNotes(d.recordSpecialNotes ?? '');
        setRecordRemarks(d.recordRemarks ?? '');
        setLoadedRecord({ special: d.recordSpecialNotes ?? '', remarks: d.recordRemarks ?? '' });

        const signals = Array.isArray(d.riskSignals) ? d.riskSignals as RiskEntry[] : [];
        if (signals.length > 0) {
          setRisk(Object.fromEntries(
            signals.map(r => [r.label, { value: r.value ?? '', detail: r.detail ?? '', tone: r.tone === 'risk' ? 'risk' as const : 'good' as const }])
          ));
        }
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [studentId]);

  const handleSubmit = async () => {
    setSaving(true);
    setError('');
    try {
      // 1. 목표 (있으면 기존 additive 엔드포인트로)
      const goalTouched = Object.entries(goal).some(([k, v]) => k !== 'reason' && v.trim());
      if (goalTouched) {
        const res = await fetch(`/api/students/${studentId}/goals`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(goal),
        });
        if (!res.ok) throw new Error('목표 저장 실패');
      }

      // 2. 최근 점수 (새 모의고사 — additive)
      if (addExam && exam.name.trim() && exam.date.trim()) {
        const scores = subjects.reduce((acc, sd) => {
          const v = examScores[sd.label];
          if (v && v.trim()) acc[sd.field] = Number(v);
          return acc;
        }, {} as Partial<Record<SubjectField, number>>);
        const avg = averageOfSubjects(scores, grade) ?? undefined;
        const res = await fetch(`/api/students/${studentId}/mock-exams`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // 달력 값 "2026-05-16" 을 화면 표기 "2026.05.16" 으로 저장한다 (정렬은 날짜 기준)
          body: JSON.stringify({ ...exam, date: formatExamDate(exam.date), ...scores, avg }),
        });
        if (!res.ok) throw new Error('모의고사 점수 저장 실패');
      }

      // 3. 준비도/과목목표/로드맵/위험신호 — additive status-update
      const subjectTargets = subjects.reduce((acc, sd) => {
        const v = targets[sd.label];
        if (v && v.trim()) acc[sd.label] = Number(v);
        return acc;
      }, {} as Record<string, number>);

      const currentIdx = ROADMAP_STAGES.indexOf(currentStage);
      const lastIdx = ROADMAP_STAGES.length - 1;
      // 단계 내용만 적고 '현재'를 고르지 않아도 저장한다.
      // 내용을 모두 지우고 저장하면 빈 로드맵이 저장되어 기본 로드맵으로 돌아간다.
      const hasRoadmapText = ROADMAP_STAGES.some(st => roadmapStages[st]?.label?.trim() || roadmapStages[st]?.desc?.trim());
      const roadmapChanged = JSON.stringify(ROADMAP_STAGES
        .filter(st => currentStage === st || roadmapStages[st]?.label?.trim() || roadmapStages[st]?.desc?.trim())
        .map(st => [st, roadmapStages[st]?.label?.trim() ?? '', roadmapStages[st]?.desc?.trim() ?? '', currentStage === st]))
        !== JSON.stringify(JSON.parse(loadedRoadmap || '[]').filter((r: [string, string, string, boolean]) => r[1] || r[2] || r[3]));
      const roadmap = roadmapChanged && (currentStage || hasRoadmapText)
        ? ROADMAP_STAGES.map((stage, i) => ({
            stage,
            period: i === currentIdx ? '현재' : '',
            label: roadmapStages[stage]?.label?.trim() ?? '',
            desc: roadmapStages[stage]?.desc?.trim() ?? '',
            status: i === lastIdx ? 'goal' as const
              : currentIdx >= 0 && i === currentIdx ? 'current' as const
              : currentIdx >= 0 && i < currentIdx ? 'done' as const
              : 'upcoming' as const,
          }))
        : roadmapChanged ? [] : undefined;

      const riskSignals = RISK_LABELS
        .filter(label => risk[label]?.value?.trim())
        .map(label => ({ label, value: risk[label].value, detail: risk[label].detail || '', tone: risk[label].tone || 'good' }));

      const statusPayload: Record<string, unknown> = {};
      if (overallReadiness.trim()) statusPayload.overallReadiness = Number(overallReadiness);
      if (peerAverage.trim()) statusPayload.peerAverage = Number(peerAverage);
      if (enrolledMonths.trim()) statusPayload.enrolledMonths = Number(enrolledMonths);
      if (Object.keys(subjectTargets).length > 0) statusPayload.subjectTargets = subjectTargets;
      if (roadmap) statusPayload.roadmap = roadmap;
      if (riskSignals.length > 0) statusPayload.riskSignals = riskSignals;
      if (recordSpecialNotes.trim() !== loadedRecord.special.trim()) statusPayload.recordSpecialNotes = recordSpecialNotes;
      if (recordRemarks.trim() !== loadedRecord.remarks.trim()) statusPayload.recordRemarks = recordRemarks;

      if (Object.keys(statusPayload).length > 0) {
        const res = await fetch(`/api/students/${studentId}/status-updates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(statusPayload),
        });
        if (!res.ok) throw new Error('현황 저장 실패');
      }

      setSaved(true);
      onSaved?.();
      setTimeout(onClose, 900);
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장에 실패했습니다');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 ko-sans">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
      <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col pointer-events-auto overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50 shrink-0">
            <div>
              <div className="serif-ko text-lg font-bold text-slate-900">{studentName} · 종합 현황 입력</div>
              <div className="text-xs text-slate-500">현재 값이 채워져 있습니다. 바꿀 부분만 고치면 됩니다 — 저장하면 새 기록으로 쌓여 이력이 남습니다</div>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={20} /></button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {loading && (
              <div className="py-16 text-center text-sm text-slate-400">현재 값을 불러오는 중...</div>
            )}
            {!loading && (
            <>
            {/* 목표 */}
            <section>
              <div className="flex items-center gap-2 mb-3"><Target size={14} className="text-amber-600" /><div className="text-sm font-bold text-slate-900">목표 구조</div></div>
              <div className="grid grid-cols-2 gap-3">
                <input className={inputCls} placeholder="최종 목표 학교" value={goal.finalGoalSchool} onChange={e => setGoal(g => ({ ...g, finalGoalSchool: e.target.value }))} />
                <input className={inputCls} placeholder="최종 목표 상세" value={goal.finalGoalDetail} onChange={e => setGoal(g => ({ ...g, finalGoalDetail: e.target.value }))} />
                <input className={inputCls} placeholder="최종 목표 트랙" value={goal.finalGoalTrack} onChange={e => setGoal(g => ({ ...g, finalGoalTrack: e.target.value }))} />
                <input className={inputCls} placeholder="중간 목표 학교" value={goal.midGoalSchool} onChange={e => setGoal(g => ({ ...g, midGoalSchool: e.target.value }))} />
                <input className={inputCls} placeholder="중간 목표 상세" value={goal.midGoalDetail} onChange={e => setGoal(g => ({ ...g, midGoalDetail: e.target.value }))} />
                <input className={inputCls} placeholder="중간 목표 트랙" value={goal.midGoalTrack} onChange={e => setGoal(g => ({ ...g, midGoalTrack: e.target.value }))} />
                <input className={`${inputCls} col-span-2`} placeholder="목표 변경 사유 (선택)" value={goal.reason} onChange={e => setGoal(g => ({ ...g, reason: e.target.value }))} />
              </div>
            </section>

            {/* 준비도 */}
            <section>
              <div className="flex items-center gap-2 mb-3"><Activity size={14} className="text-slate-700" /><div className="text-sm font-bold text-slate-900">종합 준비도</div></div>
              <div className="grid grid-cols-2 gap-3">
                <input className={inputCls} type="number" placeholder="전체 준비도 (%)" value={overallReadiness} onChange={e => setOverallReadiness(e.target.value)} />
                <input className={inputCls} type="number" placeholder="합격생 평균 경로 (%)" value={peerAverage} onChange={e => setPeerAverage(e.target.value)} />
                <input className={inputCls} type="number" placeholder="재원 개월수" value={enrolledMonths} onChange={e => setEnrolledMonths(e.target.value)} />
              </div>
            </section>

            {/* 과목별 목표점수 + 최근점수 */}
            <section>
              <div className="flex items-center gap-2 mb-3"><TrendingUp size={14} className="text-slate-700" /><div className="text-sm font-bold text-slate-900">과목별 목표점수</div></div>
              <div className={`grid gap-3 mb-4 ${subjects.length === 5 ? 'grid-cols-6' : 'grid-cols-5'}`}>
                {subjects.map(sd => (
                  <div key={sd.field}>
                    <label className="text-[11px] text-slate-500 mb-1 block">{sd.label} 목표</label>
                    <input className={inputCls} type="number" value={targets[sd.label] ?? ''} onChange={e => setTargets(t => ({ ...t, [sd.label]: e.target.value }))} />
                  </div>
                ))}
                <div>
                  <label className="text-[11px] text-slate-500 mb-1 block">종합점수 (평균)</label>
                  <div data-testid="target-average" className="w-full text-sm border border-stone-200 bg-stone-50 rounded-lg px-3 py-2 num font-bold text-slate-900">
                    {targetAverage ?? '—'}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 mb-3">
                <input type="checkbox" checked={addExam} onChange={e => setAddExam(e.target.checked)} />
                최근 모의고사 점수 추가
              </label>
              {addExam && (
                <div className="bg-stone-50 border border-stone-200 rounded-lg p-4 space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    <input className={inputCls} placeholder="회차 (예: 5차)" value={exam.name} onChange={e => setExam(x => ({ ...x, name: e.target.value }))} />
                    <input className={inputCls} type="date" aria-label="시험 날짜" value={exam.date} onChange={e => setExam(x => ({ ...x, date: e.target.value }))} />
                    <input className={inputCls} placeholder="시험명" value={exam.fullName} onChange={e => setExam(x => ({ ...x, fullName: e.target.value }))} />
                  </div>
                  <div className={`grid gap-3 ${subjects.length === 5 ? 'grid-cols-6' : 'grid-cols-5'}`}>
                    {subjects.map(sd => (
                      <div key={sd.field}>
                        <label className="text-[11px] text-slate-500 mb-1 block">{sd.label} 점수</label>
                        <input className={inputCls} type="number" value={examScores[sd.label] ?? ''} onChange={e => setExamScores(x => ({ ...x, [sd.label]: e.target.value }))} />
                      </div>
                    ))}
                    <div>
                      <label className="text-[11px] text-slate-500 mb-1 block">종합 (평균)</label>
                      <div className="w-full text-sm border border-stone-200 bg-white rounded-lg px-3 py-2 num font-bold text-slate-900">{examAverage ?? '—'}</div>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 로드맵 */}
            <section>
              <div className="flex items-center gap-2 mb-3"><Map size={14} className="text-slate-700" /><div className="text-sm font-bold text-slate-900">장기 로드맵</div></div>
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="text-[11px] text-slate-500">
                  단계별 제목·설명을 입력하고 현재 단계를 표시하세요. 비워 둔 단계는 목표에 맞는 <span className="font-semibold">기본 로드맵</span>(흐린 글씨)이 표시됩니다.
                  {defaultRoadmap.templateGoal && <> · 기본: {defaultRoadmap.templateGoal}</>}
                </div>
                <button
                  type="button"
                  onClick={() => setRoadmapStages({})}
                  disabled={!ROADMAP_STAGES.some(st => roadmapStages[st]?.label || roadmapStages[st]?.desc)}
                  className="shrink-0 text-[11px] px-2 py-1 border border-stone-300 rounded-lg text-slate-600 hover:bg-stone-50 disabled:opacity-40"
                >
                  기본 로드맵으로 되돌리기
                </button>
              </div>
              <div className="space-y-2">
                {ROADMAP_STAGES.map(stage => (
                  <div key={stage} className="grid grid-cols-[52px_1fr_1fr_60px] gap-2 items-center">
                    <div className="text-xs font-bold text-slate-700">{stage}</div>
                    <input
                      className={inputCls}
                      placeholder={defaultByStage[stage] ? `기본: ${defaultByStage[stage]}` : '단계 제목 (예: 기초 역량 완성)'}
                      title={defaultByStage[stage] ?? undefined}
                      value={roadmapStages[stage]?.label ?? ''}
                      onChange={e => updateRoadmapStage(stage, 'label', e.target.value)}
                    />
                    <input
                      className={inputCls}
                      placeholder="세부 설명"
                      value={roadmapStages[stage]?.desc ?? ''}
                      onChange={e => updateRoadmapStage(stage, 'desc', e.target.value)}
                    />
                    <label className="flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                      <input type="radio" name="currentStage" checked={currentStage === stage} onChange={() => setCurrentStage(stage)} /> 현재
                    </label>
                  </div>
                ))}
              </div>
            </section>

            {/* 학생부 기록란 */}
            <section>
              <div className="flex items-center gap-2 mb-3"><NotebookPen size={14} className="text-slate-700" /><div className="text-sm font-bold text-slate-900">학생부 기록</div></div>
              <div className="space-y-3">
                <div>
                  <label className="text-[11px] text-slate-500 mb-1 block">세특사항 (세부능력 및 특기사항)</label>
                  <textarea
                    aria-label="세특사항"
                    className={`${inputCls} min-h-[72px] resize-y leading-relaxed`}
                    placeholder="예: 수학 — 함수의 극한 탐구 보고서 작성, 발표에서 논리 전개가 돋보임"
                    value={recordSpecialNotes}
                    onChange={e => setRecordSpecialNotes(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 mb-1 block">학생부 특이사항</label>
                  <textarea
                    aria-label="학생부 특이사항"
                    className={`${inputCls} min-h-[72px] resize-y leading-relaxed`}
                    placeholder="예: 2학년 1학기 학급 부회장, 교내 수학경시 장려상"
                    value={recordRemarks}
                    onChange={e => setRecordRemarks(e.target.value)}
                  />
                </div>
              </div>
            </section>

            {/* 위험 신호 */}
            <section>
              <div className="flex items-center gap-2 mb-3"><Activity size={14} className="text-red-600" /><div className="text-sm font-bold text-slate-900">위험 신호</div></div>
              <div className="space-y-2">
                {RISK_LABELS.map(label => (
                  <div key={label} className="grid grid-cols-[80px_1fr_1fr_90px] gap-2 items-center">
                    <div className="text-xs text-slate-600">{label}</div>
                    <input className={inputCls} placeholder="값 (예: 정상, 88%)" value={risk[label]?.value ?? ''} onChange={e => setRiskField(label, 'value', e.target.value)} />
                    <input className={inputCls} placeholder="상세" value={risk[label]?.detail ?? ''} onChange={e => setRiskField(label, 'detail', e.target.value)} />
                    <select className={inputCls} value={risk[label]?.tone ?? 'good'} onChange={e => setRiskField(label, 'tone', e.target.value)}>
                      <option value="good">양호</option>
                      <option value="risk">위험</option>
                    </select>
                  </div>
                ))}
              </div>
            </section>

            </>
            )}
            {error && <div className="text-xs text-red-600">{error}</div>}
            {saved && <div className="text-xs text-emerald-600 font-semibold">저장되었습니다</div>}
          </div>

          <div className="flex gap-2 px-6 py-4 border-t border-stone-200 bg-stone-50 shrink-0">
            <button onClick={onClose} disabled={saving} className="flex-1 py-2.5 text-sm border border-stone-300 rounded-lg text-slate-600 hover:bg-stone-100 disabled:opacity-50">
              취소
            </button>
            <button
              onClick={handleSubmit}
              disabled={saving}
              className="flex-1 py-2.5 text-sm bg-slate-900 text-white rounded-lg font-semibold hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <Save size={14} /> {saving ? '저장 중...' : '저장'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
