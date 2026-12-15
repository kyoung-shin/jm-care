import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getCurrentAppUser } from '@/lib/auth';

/**
 * 지점 직원(강사·원장) 이름 목록 — 상담 기록의 "담당" 선택에 쓴다.
 * 원장·강사는 본인 지점, 본사는 branchId 로 지점을 고른다.
 */
export async function GET(req: NextRequest) {
  const caller = await getCurrentAppUser();
  if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['ADMIN', 'DIRECTOR', 'INSTRUCTOR'].includes(caller.role)) {
    return NextResponse.json({ error: '직원 목록을 볼 권한이 없습니다' }, { status: 403 });
  }
  const branchId = caller.role === 'ADMIN' ? new URL(req.url).searchParams.get('branchId') : caller.branchId;
  if (!branchId) return NextResponse.json([]);
  const staff = await prisma.user.findMany({
    where: { branchId, role: { in: ['DIRECTOR', 'INSTRUCTOR'] } },
    select: { id: true, name: true, role: true },
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  });
  return NextResponse.json(staff.map(s => ({
    ...s,
    label: `${s.name} ${s.role === 'DIRECTOR' ? '원장' : '강사'}`,
    isMe: s.id === caller.id,
  })));
}
