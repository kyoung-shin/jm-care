// 모의고사 회차를 "시험 날짜" 순으로 맞춘다.
// 날짜는 입력 방식에 따라 "2026.03.24" · "20260930" · "2026-03-24" 가 섞여 있다.
// 예전에는 입력한 순서(createdAt)로 정렬해, 지난 시험을 나중에 넣으면 순서가 뒤섞였다.

/** 날짜 문자열 → 20260324 같은 정렬 키. 읽을 수 없으면 null */
export function examDateKey(date?: string | null): number | null {
  const m = (date ?? '').trim().match(/^(\d{4})\D?(\d{1,2})\D?(\d{1,2})/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return y * 10000 + mo * 100 + d;
}

/** 화면 표기용 "2026.03.24". 읽을 수 없으면 원래 값 */
export function formatExamDate(date?: string | null): string {
  const k = examDateKey(date);
  if (k === null) return date ?? '';
  const s = String(k);
  return `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)}`;
}

/** 그래프 눈금용 짧은 표기 "26.03" */
export function shortExamDate(date?: string | null): string {
  const k = examDateKey(date);
  if (k === null) return '';
  const s = String(k);
  return `${s.slice(2, 4)}.${s.slice(4, 6)}`;
}

/**
 * 오래된 시험 → 최신 시험 순으로 정렬한 새 배열.
 * 날짜를 읽을 수 없는 회차는 맨 뒤에 입력 순서대로 둔다.
 */
export function sortExamsChronologically<T extends { date: string; createdAt?: Date | string }>(exams: T[]): T[] {
  const created = (e: T) => (e.createdAt ? new Date(e.createdAt).getTime() : 0);
  return [...exams].sort((a, b) => {
    const ka = examDateKey(a.date);
    const kb = examDateKey(b.date);
    if (ka !== null && kb !== null && ka !== kb) return ka - kb;
    if (ka === null && kb !== null) return 1;
    if (ka !== null && kb === null) return -1;
    return created(a) - created(b);
  });
}
