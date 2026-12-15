import { NextResponse } from 'next/server';
import { authorizeInstructorAccess, studentAccessError } from '@/lib/auth';
import { prisma } from '@/lib/db';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await authorizeInstructorAccess((await params).id);
  if (!access.ok) return studentAccessError(access);

  const { id } = await params;
  try {
    const requests = await prisma.appointmentRequest.findMany({
      // 담임 학생의 예약(상담 대상 미지정) + 이 사람을 상담 대상으로 고른 예약(원장 등)
      where: {
        OR: [
          { student: { instructorId: id }, counselorId: null },
          { counselorId: id },
        ],
      },
      include: {
        student: { select: { id: true, name: true } },
        counselor: { select: { id: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json(requests);
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch appointment requests' }, { status: 500 });
  }
}
