import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../common/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { CreateDishVersionDto } from './dto/create-dish-version.dto';
import { buildNutritionSnapshot } from './dish-nutrition-calculator';

/** Creates immutable dish recipe versions and their nutrition snapshots atomically. */
@Injectable()
export class DishVersionService {
  constructor(private readonly prisma: PrismaService) {}

  private requireKitchenUser(user: AuthUser): string {
    if (
      !['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role) ||
      !user.kitchenId
    ) {
      throw new ForbiddenException('Tài khoản không thuộc phạm vi vận hành của bếp.');
    }
    return user.kitchenId;
  }

  async createVersion(user: AuthUser, dishId: string, dto: CreateDishVersionDto) {
    const kitchenId = this.requireKitchenUser(user);
    const dish = await this.prisma.dish.findFirst({
      where: { id: dishId, kitchenId, status: { not: 'ARCHIVED' } },
      select: { id: true },
    });
    if (!dish) throw new NotFoundException('Không tìm thấy món ăn trong phạm vi bếp.');

    const ingredientIds = dto.ingredients.map((item) => item.ingredientId);
    if (new Set(ingredientIds).size !== ingredientIds.length) {
      throw new BadRequestException('Mỗi nguyên liệu chỉ được khai báo một lần trong một phiên bản công thức.');
    }
    const foundIngredients = await this.prisma.ingredient.findMany({
      where: { id: { in: ingredientIds } },
      include: {
        nutritionProfiles: {
          where: {
            nutritionReference: {
              code: 'MOH-3958-QD-BYT-2025-APPENDIX-7-V1',
            },
          },
          include: {
            nutritionReference: {
              select: {
                code: true,
                title: true,
                documentNo: true,
                appendix: true,
                sourceUrl: true,
                effectiveAt: true,
              },
            },
          },
        },
      },
    });
    if (foundIngredients.length !== ingredientIds.length) {
      throw new BadRequestException('Có nguyên liệu không tồn tại trong danh mục chuẩn.');
    }

    // Never certify a new recipe as nutritionally analyzable if any ingredient
    // lacks the standardized Appendix 7 profile or its quantity/unit is unsupported.
    const missing = foundIngredients.filter(item => item.nutritionProfiles.length === 0);
    if (missing.length) {
      throw new BadRequestException(
        'Nguyên liệu chưa có dữ liệu dinh dưỡng Phụ lục 7: ' +
        missing.map(item => item.name).join(', ') + '. Vui lòng chọn nguyên liệu khác.',
      );
    }
    const nutritionSnapshot = buildNutritionSnapshot(dto.ingredients, foundIngredients);
    if (!(nutritionSnapshot.coverage as { complete: boolean }).complete) {
      throw new BadRequestException(
        'Chưa thể phân tích đầy đủ dinh dưỡng từ nguyên liệu và đơn vị đã chọn. ' +
        'Vui lòng kiểm tra lại đơn vị g/ml và hồ sơ chuẩn.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const latest = await tx.dishVersion.findFirst({
        where: { dishId },
        orderBy: { versionNo: 'desc' },
        select: { versionNo: true },
      });
      const version = await tx.dishVersion.create({
        data: {
          dishId,
          versionNo: (latest?.versionNo ?? 0) + 1,
          createdById: user.sub,
          recipeSnapshot: dto.recipeSnapshot as Prisma.InputJsonValue,
          nutritionSnapshot: nutritionSnapshot as Prisma.InputJsonValue,
          allergenSnapshot: dto.allergenSnapshot as Prisma.InputJsonValue | undefined,
        },
      });
      await tx.dishIngredient.createMany({
        data: dto.ingredients.map((item) => ({
          dishVersionId: version.id,
          ingredientId: item.ingredientId,
          quantity: new Prisma.Decimal(item.quantity),
          unitCode: item.unitCode.trim(),
          preparationNote: item.preparationNote?.trim() || null,
        })),
      });
      return tx.dishVersion.findUnique({
        where: { id: version.id },
        include: {
          ingredients: {
            include: { ingredient: { select: { id: true, code: true, name: true, unit: true } } },
          },
        },
      });
    });
  }

}
