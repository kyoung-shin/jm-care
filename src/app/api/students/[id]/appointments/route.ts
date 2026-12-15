import { NextRequest, NextResponse } from 'next/server';
import { authorizeStudentAccess, studentAccessError } from '@/lib/auth';
import { prisma } from '@/lib/db';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await authorizeStudentAccess((await params).id);
  if (!access.ok) return studentAccessError(access);

  const { id } = await params;
  try {
    const requests = await prisma.appointmentRequest.findMany({
      where: { studentId: id },
      include: { counselor: { select: { id: true, name: true, role: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json(requests);
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch appointment requests' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await authorizeStudentAccess((await params).id);
  if (!access.ok) return studentAccessError(access);

  const { id } = await params;
  try {
    const { type, slot1, slot2, slot3, requestedBy, counselorId } = await req.json();
    if (!type || !slot1 || !slot2 || !slot3) {
      return NextResponse.json({ error: '유형과 3개의 희망 일시를 모두 입력해 주세요' }, { status: 400 });
    }
    // 상담 대상은 담임 강사 또는 같은 지점 원장만 고를 수 있다. 담임이면 비워 둔다.
    let counselor: string | null = null;
    if (typeof counselorId === 'string' && counselorId && counselorId !== access.student.instructorId) {
      const target = await prisma.user.findUnique({ where: { id: counselorId }, select: { role: true, branchId: true } });
      if (!target || target.role !== 'DIRECTOR' || target.branchId !== access.student.branchId) {
        return NextResponse.json({ error: '상담 대상은 담임 강사 또는 지점 원장만 고를 수 있습니다' }, { status: 400 });
      }
      counselor = counselorId;
    }
    const request = await prisma.appointmentRequest.create({
      data: { studentId: id, type, slot1, slot2, slot3, requestedBy, counselorId: counselor },
    });
    return NextResponse.json(request, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to create appointment request' }, { status: 500 });
  }
}
