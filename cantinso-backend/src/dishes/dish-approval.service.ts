import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DishApprovalEventType, DishApprovalStatus } from '@prisma/client';
import { AuthUser } from '../common/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * Owns school dish-approval queries, decisions and notifications.
 * The existing DishesService and controller remain backward-compatible.
 */
@Injectable()
export class DishApprovalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  private requireSchoolApprover(user: AuthUser): string {
    if (user.role !== 'SCHOOL_ADMIN' || !user.schoolId) {
      throw new ForbiddenException('Chỉ quản trị trường được phân quyền mới có thể duyệt món.');
    }
    return user.schoolId;
  }

  async listWardApproved(user: AuthUser) {
    if (user.role !== 'UBND_ADMIN' || !user.wardId) {
      throw new ForbiddenException('Tài khoản UBND chưa được gắn với phường quản lý.');
    }
    return this.prisma.dishApproval.findMany({
      where: {
        status: DishApprovalStatus.APPROVED,
        school: { wardId: user.wardId },
      },
      orderBy: [{ decidedAt: 'desc' }, { updatedAt: 'desc' }],
      include: {
        school: { select: { id: true, name: true, ward: { select: { name: true } } } },
        dishVersion: {
          include: {
            dish: { select: { id: true, code: true, name: true, category: true, kitchen: { select: { id: true, name: true, code: true } } } },
            ingredients: { include: { ingredient: { select: { id: true, code: true, name: true, unit: true } } } },
          },
        },
      },
    });
  }

  async pendingApprovals(user: AuthUser) {
    const schoolId = this.requireSchoolApprover(user);
    return this.prisma.dishApproval.findMany({
      where: { schoolId, status: DishApprovalStatus.PENDING },
      orderBy: { submittedAt: 'asc' },
      include: {
        school: { select: { id: true, name: true } },
        dishVersion: {
          include: {
            dish: {
              select: {
                id: true,
                code: true,
                name: true,
                category: true,
                kitchen: { select: { id: true, name: true, type: true } },
              },
            },
            ingredients: {
              include: { ingredient: { select: { id: true, code: true, name: true, unit: true } } },
            },
          },
        },
      },
    });
  }

  // Read-only history for the signed-in school's BGH. Never expose other schools' decisions.
  async approvedForSchool(user: AuthUser) {
    const schoolId = this.requireSchoolApprover(user);
    return this.prisma.dishApproval.findMany({
      where: { schoolId, status: DishApprovalStatus.APPROVED },
      orderBy: [{ decidedAt: 'desc' }, { updatedAt: 'desc' }],
      include: {
        school: { select: { id: true, name: true } },
        dishVersion: {
          include: {
            dish: { select: {
              id: true, code: true, name: true, category: true,
              kitchen: { select: { id: true, name: true, type: true } },
            } },
            ingredients: {
              include: { ingredient: { select: { id: true, code: true, name: true, unit: true } } },
            },
          },
        },
      },
    });
  }

  async decideApproval(
    user: AuthUser,
    approvalId: string,
    decision: 'APPROVED' | 'RETURNED',
    reason?: string,
  ) {
    const schoolId = this.requireSchoolApprover(user);
    if (decision === 'RETURNED' && !reason?.trim()) {
      throw new BadRequestException('Bắt buộc nhập lý do trả lại món.');
    }
    const approval = await this.prisma.dishApproval.findFirst({
      where: { id: approvalId, schoolId },
      select: { id: true, status: true },
    });
    if (!approval) throw new NotFoundException('Không tìm thấy yêu cầu duyệt món của trường.');
    if (approval.status !== DishApprovalStatus.PENDING) {
      throw new BadRequestException('Yêu cầu này đã được xử lý, không thể quyết định lại.');
    }

    const now = new Date();
    const status = decision === 'APPROVED'
      ? DishApprovalStatus.APPROVED
      : DishApprovalStatus.RETURNED;
    const eventType = decision === 'APPROVED'
      ? DishApprovalEventType.APPROVED
      : DishApprovalEventType.RETURNED;

    const result=await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.dishApproval.updateMany({
        where: { id: approvalId, schoolId, status: DishApprovalStatus.PENDING },
        data: {
          status,
          decidedAt: now,
          decidedById: user.sub,
          decisionNote: reason?.trim() || null,
        },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('Yêu cầu đã được xử lý bởi một thao tác khác.');
      }
      const updated = await tx.dishApproval.findUniqueOrThrow({
        where: { id: approvalId },
        include: {
          school: { select: { id: true, name: true } },
          dishVersion: {
            include: { dish: { select: { id: true, code: true, name: true } } },
          },
        },
      });
      await tx.dishApprovalEvent.create({
        data: {
          dishApprovalId: approvalId,
          eventType,
          actorId: user.sub,
          actorRole: user.role as any,
          note: reason?.trim() || null,
          occurredAt: now,
        },
      });
      return updated;
    });
    await this.notifications.forSchool('dish-decision:'+approvalId+':'+decision,result.schoolId,
      'DISH_'+decision,
      decision==='APPROVED'?'Món ăn đã được duyệt':'Món ăn cần chỉnh sửa',
      decision==='APPROVED'?'Ban Giám hiệu đã duyệt công thức '+result.dishVersion.dish.name+'.':
        'Ban Giám hiệu đã trả lại công thức '+result.dishVersion.dish.name+'.',
      '/tao-mon',user.sub,'CENTRAL_KITCHEN');
    return result;
  }
}
