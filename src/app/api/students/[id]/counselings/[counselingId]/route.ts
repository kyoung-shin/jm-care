import { authorizeStudentAccess, studentAccessError, writeForbidden } from '@/lib/auth';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** 예전 상담 기록을 불러와 고친다. 허용된 칸만 바꾸고, 다른 학생의 기록은 고칠 수 없다. */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string; counselingId: string }> }
) {
  try {
    const access = await authorizeStudentAccess((await params).id);
    if (!access.ok) return studentAccessError(access);
    if (!access.canWrite) return writeForbidden();
    const { id, counselingId } = await params;
    const existing = await prisma.counseling.findUnique({ where: { id: counselingId }, select: { studentId: true } });
    if (!existing || existing.studentId !== id) {
      return NextResponse.json({ error: '상담 기록을 찾을 수 없습니다' }, { status: 404 });
    }
    const body = await req.json();
    const data: Record<string, string | null> = {};
    for (const k of ['date', 'type', 'topic', 'summary'] as const) {
      const v = str(body[k])?.trim();
      if (v) data[k] = v;
    }
    for (const k of ['internalMemo', 'parentShare'] as const) {
      if (typeof body[k] === 'string') data[k] = body[k].trim() || null;
    }
    const action = body.action && typeof body.action === 'object' ? body.action : null;
    if (action) {
      if (typeof action.name === 'string') data.actionName = action.name.trim() || null;
      if (typeof action.owner === 'string') data.actionOwner = action.owner.trim() || null;
      if (typeof action.deadline === 'string') data.actionDeadline = action.deadline.trim() || null;
      if (typeof action.status === 'string' && action.status) data.actionStatus = action.status;
    }
    if (Object.keys(data).length === 0) return NextResponse.json({ error: '수정할 내용이 없습니다' }, { status: 400 });
    const updated = await prisma.counseling.update({ where: { id: counselingId }, data });
    return NextResponse.json(updated);
  } catch (e) {
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string; counselingId: string }> }
) {
  try {
    const access = await authorizeStudentAccess((await params).id);
    if (!access.ok) return studentAccessError(access);
    if (!access.canWrite) return writeForbidden();
    const { id, counselingId } = await params;
    const existing = await prisma.counseling.findUnique({ where: { id: counselingId }, select: { studentId: true } });
    if (!existing || existing.studentId !== id) {
      return NextResponse.json({ error: '상담 기록을 찾을 수 없습니다' }, { status: 404 });
    }
    await prisma.counseling.delete({ where: { id: counselingId } });
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
