'use client';

import { useCallback, useEffect, useState } from 'react';
import { Phone, Calendar, CalendarClock } from 'lucide-react';
import { todayStr, formatSlot, parseSlot } from '@/lib/slot';

// 상담 예약 요청 목록 — 강사 화면과 원장 화면이 같이 쓴다.
// ownerId 의 예약만 나온다: 담임 학생의 예약(상담 대상 미지정) + 이 사람을 상담 대상으로 고른 예약.

const bookingStatusConfig: Record<string, { label: string; bg: string; text: string }> = {
  pending: { label: '검토 중', bg: 'bg-amber-100', text: 'text-amber-700' },
  confirmed: { label: '확정', bg: 'bg-emerald-100', text: 'text-emerald-700' },
  declined: { label: '거절됨', bg: 'bg-stone-200', text: 'text-slate-500' },
  cancelled: { label: '취소됨', bg: 'bg-stone-200', text: 'text-slate-500' },
};

interface AppointmentRequestItem {
  id: string;
  type: string;
  slot1: string;
  slot2: string;
  slot3: string;
  status: string;
  confirmedSlot: string | null;
  createdAt: string;
  student: { id: string; name: string };
  counselor?: { id: string; name: string; role: string } | null;
}

interface Props {
  ownerId: string;
  title?: string;
  /** 확정·변경·취소 뒤 호출. 확정했다면 그 일시를 넘겨 화면이 해당 주로 이동할 수 있게 한다 */
  onChanged?: (confirmedSlot?: string) => void;
}

export default function AppointmentRequestsPanel({ ownerId, title = '상담 예약 요청', onChanged }: Props) {
  const [appointments, setAppointments] = useState<AppointmentRequestItem[]>([]);
  // 확정된 예약의 일시를 바꾸는 중인 항목
  const [reschedule, setReschedule] = useState<string | null>(null);
  const [customSlot, setCustomSlot] = useState<Record<string, { date: string; time: string }>>({});
  const [apptError, setApptError] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    fetch(`/api/instructors/${ownerId}/appointments`)
      .then(r => r.json())
      .then(d => { if (Array.isArray(d)) setAppointments(d); })
      .catch(() => {});
  }, [ownerId]);

  useEffect(() => { load(); }, [load]);

  const decide = async (id: string, status: 'confirmed' | 'declined' | 'cancelled', confirmedSlot?: string) => {
    setApptError(e => ({ ...e, [id]: '' }));
    try {
      const res = await fetch(`/api/appointments/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, confirmedSlot }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setApptError(e => ({ ...e, [id]: d.error || '처리에 실패했습니다' }));
        return;
      }
      setReschedule(null);
      load();
      onChanged?.(status === 'confirmed' ? confirmedSlot : undefined);
    } catch {
      setApptError(e => ({ ...e, [id]: '네트워크 오류가 발생했습니다' }));
    }
  };

  const pendingCount = appointments.filter(a => a.status === 'pending').length;

  return (
    <div className="bg-white border border-stone-200 rounded-xl p-6 mb-4" data-appointments-panel={ownerId}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2"><Phone size={14} className="text-slate-700" /><div className="serif-ko text-base font-bold text-slate-900">{title}</div></div>
        {pendingCount > 0 && (
          <div className="text-[10px] px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-bold">대기 {pendingCount}건</div>
        )}
      </div>
      {appointments.length === 0 ? (
        <div className="text-xs text-slate-400 text-center py-6">등록된 예약 요청이 없습니다</div>
      ) : (
        <div className="space-y-2.5">
          {appointments.map(a => {
            const cfg = bookingStatusConfig[a.status] ?? bookingStatusConfig.pending;
            const slots = [a.slot1, a.slot2, a.slot3];
            const editing = a.status === 'pending' || reschedule === a.id;
            // 확정된 예약을 고치는 중이면 "예약 취소", 아직 검토 중이면 "거절"
            const isCancel = reschedule === a.id && a.status === 'confirmed';
            return (
              <div key={a.id} data-appointment-id={a.id} className="border border-stone-200 rounded-lg p-4">
                <div className="flex items-start justify-between mb-2.5">
                  <div className="flex items-center gap-2">
                    {a.type === 'phone' ? <Phone size={13} className="text-slate-500" /> : <Calendar size={13} className="text-slate-500" />}
                    <div className="text-sm font-bold text-slate-900">{a.student.name}</div>
                    <div className="text-[11px] text-slate-500">{a.type === 'phone' ? '상담 전화 예약' : '대면 상담 예약'}</div>
                    {a.counselor?.role === 'DIRECTOR' && (
                      <div className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-white font-semibold">원장 상담</div>
                    )}
                  </div>
                  <div className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${cfg.bg} ${cfg.text}`}>{cfg.label}</div>
                </div>
                {editing ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      {slots.map((slot, i) => (
                        <button
                          key={i}
                          onClick={() => decide(a.id, 'confirmed', slot)}
                          className={`text-[11px] num px-2.5 py-1.5 border rounded-lg font-semibold transition-colors ${
                            a.confirmedSlot === slot
                              ? 'border-emerald-400 bg-emerald-50 text-emerald-700'
                              : 'border-stone-300 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700'
                          }`}
                        >
                          {slot} {reschedule === a.id ? '으로 변경' : '확정'}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {/* 달력·시간 선택으로 일시를 고른다. 서버가 받는 "2026.09.28(월) 14:00" 형식은 formatSlot 이 조립한다 */}
                      <input
                        type="date"
                        aria-label="직접 선택 날짜"
                        value={customSlot[a.id]?.date ?? ''}
                        min={todayStr()}
                        onChange={e => setCustomSlot(c => ({ ...c, [a.id]: { date: e.target.value, time: c[a.id]?.time ?? '' } }))}
                        className="text-[11px] num border border-stone-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-slate-300"
                      />
                      <input
                        type="time"
                        aria-label="직접 선택 시간"
                        step={600}
                        value={customSlot[a.id]?.time ?? ''}
                        onChange={e => setCustomSlot(c => ({ ...c, [a.id]: { date: c[a.id]?.date ?? '', time: e.target.value } }))}
                        className="text-[11px] num border border-stone-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-slate-300"
                      />
                      <button
                        onClick={() => decide(a.id, 'confirmed', formatSlot(customSlot[a.id]?.date ?? '', customSlot[a.id]?.time ?? ''))}
                        disabled={!customSlot[a.id]?.date || !customSlot[a.id]?.time}
                        className="text-[11px] px-2.5 py-1.5 bg-slate-900 text-white rounded-lg font-semibold hover:bg-slate-800 disabled:opacity-40"
                      >
                        이 일시로 확정
                      </button>
                      <button
                        onClick={() => decide(a.id, isCancel ? 'cancelled' : 'declined')}
                        className="text-[11px] px-2.5 py-1.5 border border-red-300 rounded-lg bg-white text-red-600 hover:bg-red-50 font-semibold transition-colors"
                      >
                        {isCancel ? '예약 취소' : '거절'}
                      </button>
                      {reschedule === a.id && (
                        <button onClick={() => setReschedule(null)} className="text-[11px] px-2 py-1.5 text-slate-500 hover:text-slate-800">닫기</button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-[11px] text-slate-600 num">
                      {a.status === 'confirmed' ? `확정 일시 · ${a.confirmedSlot}` : `요청 일시 · ${slots.join(' / ')}`}
                      {a.status === 'confirmed' && <span className="text-slate-400 ml-1.5">· 주간 일정에 표시됩니다</span>}
                    </div>
                    <button
                      onClick={() => {
                        setReschedule(a.id);
                        // 지금 확정된 일시를 달력에 미리 띄워 두고 바꿀 부분만 고르게 한다
                        const current = parseSlot(a.confirmedSlot);
                        if (current.date) setCustomSlot(c => ({ ...c, [a.id]: current }));
                      }}
                      className="flex items-center gap-1 text-[11px] px-2.5 py-1.5 border border-stone-300 rounded-lg text-slate-700 hover:bg-stone-50 shrink-0"
                    >
                      <CalendarClock size={11} /> {a.status === 'confirmed' ? '일시 변경' : '다시 처리'}
                    </button>
                  </div>
                )}
                {apptError[a.id] && (
                  <div className="mt-2 text-[11px] text-red-600 font-semibold">{apptError[a.id]}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
