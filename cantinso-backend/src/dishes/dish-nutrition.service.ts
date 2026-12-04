import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthUser } from '../common/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { PreviewDishNutritionDto } from './dto/preview-dish-nutrition.dto';
import { buildNutritionSnapshot } from './dish-nutrition-calculator';

/** Nutrition previews and historical reconstructions never write approved snapshots. */
@Injectable()
export class DishNutritionService {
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

  /**
   * Read-only nutrition preview for historical dish versions whose immutable snapshot
   * predates Annex 7 calculations. Never overwrite the approved version.
   */
  async reconstructNutritionForVersion(versionId: string) {
    const version = await this.prisma.dishVersion.findUnique({
      where: { id: versionId },
      select: { ingredients: { select: { ingredientId: true, quantity: true, unitCode: true } } },
    });
    if (!version || !version.ingredients.length) return null;
    const ingredientIds = version.ingredients.map(item => item.ingredientId);
    const catalogIngredients = await this.prisma.ingredient.findMany({
      where: { id: { in: ingredientIds } },
      include: { nutritionProfiles: {
        where: { nutritionReference: { code: 'MOH-3958-QD-BYT-2025-APPENDIX-7-V1' } },
        include: { nutritionReference: { select: {
          code: true, title: true, documentNo: true, appendix: true, sourceUrl: true, effectiveAt: true,
        } } },
      } },
    });
    const snapshot = buildNutritionSnapshot(
      version.ingredients.map(item => ({
        ingredientId: item.ingredientId,
        quantity: Number(item.quantity),
        unitCode: item.unitCode,
      })),
      catalogIngredients,
    );
    return { ...snapshot, reconstructed: true,
      reconstructionNotice: 'Số liệu tính lại từ hồ sơ dinh dưỡng hiện có; không phải dữ liệu dinh dưỡng đã lưu tại thời điểm duyệt món.' };
  }

  async previewNutrition(user: AuthUser, dto: PreviewDishNutritionDto) {
    this.requireKitchenUser(user);
    const ingredientIds = [...new Set(dto.ingredients.map((item) => item.ingredientId))];
    if (ingredientIds.length !== dto.ingredients.length) {
      throw new BadRequestException('Mỗi nguyên liệu chỉ được chọn một lần trong công thức.');
    }

    // Resolve by canonical Ingredient.id, never by display-name matching.
    // Include ingredients without profiles so the response can identify missing nutrition data explicitly.
    const catalogIngredients = await this.prisma.ingredient.findMany({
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
    if (catalogIngredients.length !== ingredientIds.length) {
      throw new BadRequestException('Có nguyên liệu không tồn tại trong danh mục chuẩn. Vui lòng tải lại danh mục.');
    }

    const snapshot = buildNutritionSnapshot(
      dto.ingredients.map((item) => ({
        ingredientId: item.ingredientId,
        quantity: item.quantity,
        unitCode: item.unitCode,
      })),
      catalogIngredients,
    );
    return {
      ...snapshot,
      ingredients: (snapshot.ingredients as Array<Record<string, unknown>>).map((detail) => {
        const ingredient = catalogIngredients.find((item) => item.id === detail.ingredientId);
        return { ...detail, ingredientName: ingredient?.name ?? 'Nguyên liệu' };
      }),
    };
  }

}
