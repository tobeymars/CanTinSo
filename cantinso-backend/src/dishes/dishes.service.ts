import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DishApprovalEventType,
  DishApprovalStatus,
  DishVersionStatus,
  Prisma,
} from '@prisma/client';
import { AuthUser } from '../common/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateDishDto } from './dto/create-dish.dto';
import { CreateDishVersionDto } from './dto/create-dish-version.dto';
import { PreviewDishNutritionDto } from './dto/preview-dish-nutrition.dto';
import { DishApprovalService } from './dish-approval.service';
import { DishNutritionService } from './dish-nutrition.service';
import { DishVersionService } from './dish-version.service';

@Injectable()
export class DishesService {
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService, private readonly approvals: DishApprovalService, private readonly nutrition: DishNutritionService, private readonly versions: DishVersionService) {}

  private requireKitchenUser(user: AuthUser): string {
    if (
      !['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role) ||
      !user.kitchenId
    ) {
      throw new ForbiddenException('Tài khoản không thuộc phạm vi vận hành của bếp.');
    }
    return user.kitchenId;
  }

  async listIngredientCatalog(user: AuthUser) {
    this.requireKitchenUser(user);
    return this.prisma.ingredient.findMany({
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
      select: {
        id: true, code: true, name: true, unit: true, category: true,
        nutritionProfiles: {
          where: { nutritionReference: { code: 'MOH-3958-QD-BYT-2025-APPENDIX-7-V1' } },
          select: { id: true }, take: 1,
        },
      },
    });
  }

  async updateMetadata(user: AuthUser, dishId: string, dto: CreateDishDto) {
    const kitchenId = this.requireKitchenUser(user);
    const dish = await this.prisma.dish.findFirst({
      where: { id: dishId, kitchenId, status: { not: 'ARCHIVED' } },
      include: { _count: { select: { versions: true, mealPlanItems: true } } },
    });
    if (!dish) throw new NotFoundException('Không tìm thấy món ăn trong phạm vi bếp.');
    // Once a recipe version exists, keep parent identity stable for audit history.
    // The edited name and instructions are stored in the next immutable version snapshot.
    if (dish._count.versions > 0 || dish._count.mealPlanItems > 0) {
      return {
        id: dish.id, code: dish.code, name: dish.name, category: dish.category,
        status: dish.status, kitchenId: dish.kitchenId, createdAt: dish.createdAt,
      };
    }
    return this.prisma.dish.update({
      where: { id: dishId },
      data: { code: dto.code.trim(), name: dto.name.trim(), category: dto.category?.trim() || null },
      select: { id: true, code: true, name: true, category: true, status: true, kitchenId: true, createdAt: true },
    });
  }

  async removeDraft(user: AuthUser, dishId: string) {
    const kitchenId = this.requireKitchenUser(user);
    const dish = await this.prisma.dish.findFirst({
      where: { id: dishId, kitchenId },
      select: { id: true, status: true },
    });
    if (!dish) throw new NotFoundException('Không tìm thấy món ăn trong phạm vi bếp.');
    if (dish.status !== 'ARCHIVED') {
      await this.prisma.dish.update({
        where: { id: dishId },
        data: { status: 'ARCHIVED' },
      });
    }
    // Archive instead of physical deletion so submitted versions and meal-plan history remain auditable.
    return { success: true, id: dishId, archived: true };
  }

  async create(user: AuthUser, dto: CreateDishDto) {
    const kitchenId = this.requireKitchenUser(user);
    const kitchen = await this.prisma.kitchen.findFirst({
      where: { id: kitchenId, isActive: true },
      select: { id: true },
    });
    if (!kitchen) throw new ForbiddenException('Bếp không tồn tại hoặc đã ngừng hoạt động.');

    return this.prisma.dish.create({
      data: {
        kitchenId,
        code: dto.code.trim(),
        name: dto.name.trim(),
        category: dto.category?.trim() || null,
      },
      select: {
        id: true,
        code: true,
        name: true,
        category: true,
        status: true,
        kitchenId: true,
        createdAt: true,
      },
    });
  }

  async listForKitchen(user: AuthUser) {
    const kitchenId = this.requireKitchenUser(user);
    return this.prisma.dish.findMany({
      where: { kitchenId, status: { not: 'ARCHIVED' } },
      orderBy: [{ createdAt: 'desc' }],
      include: {
        versions: {
          orderBy: { versionNo: 'desc' },
          take: 1,
          select: {
            id: true,
            versionNo: true,
            status: true,
            createdAt: true,
            recipeSnapshot: true,
            nutritionSnapshot: true,
            ingredients: {
              include: { ingredient: { select: { id: true, code: true, name: true, unit: true } } },
            },
            approvals: {
              select: {
                id: true,
                schoolId: true,
                status: true,
                submittedAt: true,
                decidedAt: true,
                decisionNote: true,
                school: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
  }

  async getOneForKitchen(user: AuthUser, dishId: string) {
    const kitchenId = this.requireKitchenUser(user);
    const dish = await this.prisma.dish.findFirst({
      where: { id: dishId, kitchenId },
      include: {
        versions: {
          orderBy: { versionNo: 'desc' },
          include: {
            ingredients: {
              include: { ingredient: { select: { id: true, code: true, name: true, unit: true } } },
            },
            approvals: {
              include: { school: { select: { id: true, name: true } } },
            },
          },
        },
      },
    });
    if (!dish) throw new NotFoundException('Không tìm thấy món ăn trong phạm vi bếp.');
    return dish;
  }

  // Compatibility facade: existing API routes and historical read contracts are unchanged.
  reconstructNutritionForVersion(versionId: string) {
    return this.nutrition.reconstructNutritionForVersion(versionId);
  }

  previewNutrition(user: AuthUser, dto: PreviewDishNutritionDto) {
    return this.nutrition.previewNutrition(user, dto);
  }

  createVersion(user: AuthUser, dishId: string, dto: CreateDishVersionDto) {
    return this.versions.createVersion(user, dishId, dto);
  }

  async submitVersion(
    user: AuthUser,
    dishId: string,
    versionId: string,
    schoolIds: string[],
  ) {
    const kitchenId = this.requireKitchenUser(user);
    const uniqueSchoolIds = [...new Set(schoolIds)];
    if (!uniqueSchoolIds.length) {
      throw new BadRequestException('Phải chọn ít nhất một trường nhận duyệt trước khi gửi món.');
    }
    if (uniqueSchoolIds.length !== schoolIds.length) {
      throw new BadRequestException('Danh sách trường bị trùng.');
    }

    const version = await this.prisma.dishVersion.findFirst({
      where: { id: versionId, dishId, dish: { kitchenId, status: { not: 'ARCHIVED' } } },
      select: { id: true, status: true },
    });
    if (!version) throw new NotFoundException('Không tìm thấy phiên bản món trong phạm vi bếp.');
    if (version.status !== DishVersionStatus.DRAFT) {
      throw new BadRequestException('Chỉ phiên bản DRAFT mới được gửi duyệt. Nếu cần chỉnh sửa, hãy tạo phiên bản mới.');
    }

    const now = new Date();
    const kitchen = await this.prisma.kitchen.findFirst({
      where: { id: kitchenId, isActive: true },
      select: { type: true, schoolId: true },
    });
    const assignments = await this.prisma.kitchenSchoolAssignment.findMany({
      where: {
        kitchenId,
        schoolId: { in: uniqueSchoolIds },
        isActive: true,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      },
      select: { schoolId: true },
    });
    const assignedIds = new Set(assignments.map((item) => item.schoolId));
    if (kitchen?.type === 'SCHOOL' && kitchen.schoolId) assignedIds.add(kitchen.schoolId);
    const invalidIds = uniqueSchoolIds.filter((id) => !assignedIds.has(id));
    if (invalidIds.length) {
      throw new ForbiddenException('Có trường không nằm trong phân công bếp còn hiệu lực.');
    }

    const result=await this.prisma.$transaction(async (tx) => {
      await tx.dishVersion.update({
        where: { id: versionId },
        data: { status: DishVersionStatus.SUBMITTED, submittedAt: now },
      });
      await tx.dishApproval.createMany({
        data: uniqueSchoolIds.map((schoolId) => ({
          schoolId,
          dishVersionId: versionId,
          status: DishApprovalStatus.PENDING,
          submittedAt: now,
        })),
      });
      const approvals = await tx.dishApproval.findMany({
        where: { dishVersionId: versionId },
        include: { school: { select: { id: true, name: true } } },
      });
      for (const approval of approvals) {
        await tx.dishApprovalEvent.create({
          data: {
            dishApprovalId: approval.id,
            eventType: DishApprovalEventType.SUBMITTED,
            actorId: user.sub,
            actorRole: user.role as any,
            note: null,
            occurredAt: now,
          },
        });
      }
      return approvals;
    });
    for(const approval of result){
      await this.notifications.forSchool('dish-submitted:'+approval.id,approval.schoolId,'DISH_SUBMITTED',
        'Món ăn chờ duyệt','Bếp đã gửi công thức món ăn để Ban Giám hiệu xem xét.',
        '/duyet-mon',user.sub,'SCHOOL_ADMIN');
    }
    return result;
  }

  // Compatibility facade: approval routes and response contracts are unchanged.
  listWardApproved(user: AuthUser) {
    return this.approvals.listWardApproved(user);
  }

  pendingApprovals(user: AuthUser) {
    return this.approvals.pendingApprovals(user);
  }

  approvedForSchool(user: AuthUser) {
    return this.approvals.approvedForSchool(user);
  }

  decideApproval(user: AuthUser, approvalId: string, decision: 'APPROVED' | 'RETURNED', reason?: string) {
    return this.approvals.decideApproval(user, approvalId, decision, reason);
  }

}
