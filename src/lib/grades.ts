// 학년 목록. 학생 등록·수정·관리 화면이 모두 같은 목록을 쓰도록 여기서만 정의한다.
export const GRADES = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3'] as const;

/** 해당 학년부터 고3까지 (로드맵 단계). 학년을 모르면 중2~고3 */
export function stagesFromGrade(grade?: string | null): string[] {
  const idx = grade ? (GRADES as readonly string[]).indexOf(grade) : -1;
  return idx === -1 ? ['중2', '중3', '고1', '고2', '고3'] : GRADES.slice(idx);
}

/** 학년 정렬 순위 (모르는 값은 -1) */
export function gradeRank(grade?: string | null): number {
  return grade ? (GRADES as readonly string[]).indexOf(grade) : -1;
}
