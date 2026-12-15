import { NextResponse } from 'next/server';
import { authorizeStudentAccess, studentAccessError } from '@/lib/auth';
import { prisma } from '@/lib/db';

/**
 * 이 학생의 상담을 받을 수 있는 사람 — 담임 강사와 지점 원장.
 * 학부모가 상담을 예약할 때 대상을 고르는 데 쓴다.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await authorizeStudentAccess((await params).id);
  if (!access.ok) return studentAccessError(access);
  const { id } = await params;
  const student = await prisma.student.findUnique({
    where: { id },
    select: { branchId: true, instructor: { select: { id: true, name: true } } },
  });
  if (!student) return NextResponse.json({ error: '학생을 찾을 수 없습니다' }, { status: 404 });
  const directors = await prisma.user.findMany({
    where: { role: 'DIRECTOR', branchId: student.branchId },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  return NextResponse.json([
    ...(student.instructor ? [{ ...student.instructor, role: 'INSTRUCTOR', label: `담임 강사 · ${student.instructor.name}` }] : []),
    ...directors.map(d => ({ ...d, role: 'DIRECTOR', label: `원장 · ${d.name}` })),
  ]);
}
