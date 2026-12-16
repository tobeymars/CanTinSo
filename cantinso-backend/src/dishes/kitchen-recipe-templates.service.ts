import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';

export type RecipeTemplateInput = {
  name?: string;
  description?: string;
  mealType?: string;
  ageBand?: string;
  ingredients?: Array<{ ingredientId: string; quantity: number; unitCode: string }>;
};

@Injectable()
export class KitchenRecipeTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  private kitchenId(user: AuthUser): string {
    if (!['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role) || !user.kitchenId)
      throw new ForbiddenException('Chỉ tài khoản Bếp được quản lý công thức của bếp mình.');
    return user.kitchenId;
  }

  private async validate(input: RecipeTemplateInput) {
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    const description = typeof input?.description === 'string' ? input.description.trim() : '';
    const mealType = input?.mealType;
    const ageBand = input?.ageBand;
    if (!name || name.length > 120 || !description || description.length > 2000)
      throw new BadRequestException('Nhập tên công thức (tối đa 120 ký tự) và hướng dẫn chế biến (tối đa 2000 ký tự).');
    if (!['BREAKFAST', 'LUNCH', 'SNACK'].includes(mealType ?? '') ||
        !['GRADES_1_2','GRADES_3_4','GRADES_5','GRADES_3_5','AGES_10_11','GRADES_6_9','GRADES_10_12','KINDERGARTEN_UNSPECIFIED'].includes(ageBand ?? ''))
      throw new BadRequestException('Bữa ăn hoặc nhóm lớp không hợp lệ.');
    if (!Array.isArray(input.ingredients) || !input.ingredients.length || input.ingredients.length > 100)
      throw new BadRequestException('Công thức phải có từ 1 đến 100 nguyên liệu.');
    const ingredients = input.ingredients.map(item => ({
      ingredientId: item?.ingredientId,
      quantity: Number(item?.quantity),
      unitCode: item?.unitCode,
    }));
    if (ingredients.some(item => !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(item.ingredientId ?? '') ||
        !Number.isFinite(item.quantity) || item.quantity <= 0 || !['g','ml'].includes(item.unitCode ?? '')) ||
        new Set(ingredients.map(row => row.ingredientId)).size !== ingredients.length)
      throw new BadRequestException('Mỗi nguyên liệu cần mã hợp lệ, định lượng dương và không bị trùng.');
    const known = await this.prisma.ingredient.count({ where: { id: { in: ingredients.map(row => row.ingredientId) } } });
    if (known !== ingredients.length)
      throw new BadRequestException('Có nguyên liệu không thuộc danh mục nguyên liệu hệ thống.');
    return { name, description, mealType: mealType!, ageBand: ageBand!, ingredients };
  }

  async list(user: AuthUser) {
    return this.prisma.kitchenRecipeTemplate.findMany({
      where: { kitchenId: this.kitchenId(user) },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async create(user: AuthUser, input: RecipeTemplateInput) {
    const kitchenId = this.kitchenId(user);
    const validated = await this.validate(input);
    return this.prisma.kitchenRecipeTemplate.create({
      data: { ...validated, kitchenId, ingredients: validated.ingredients as unknown as Prisma.InputJsonValue },
    });
  }

  async update(user: AuthUser, id: string, input: RecipeTemplateInput) {
    const kitchenId = this.kitchenId(user);
    const validated = await this.validate(input);
    const result = await this.prisma.kitchenRecipeTemplate.updateMany({
      where: { id, kitchenId },
      data: { ...validated, ingredients: validated.ingredients as unknown as Prisma.InputJsonValue },
    });
    if (!result.count) throw new NotFoundException('Không tìm thấy công thức thuộc Bếp.');
    return this.prisma.kitchenRecipeTemplate.findFirst({ where: { id, kitchenId } });
  }

  async remove(user: AuthUser, id: string) {
    const result = await this.prisma.kitchenRecipeTemplate.deleteMany({
      where: { id, kitchenId: this.kitchenId(user) },
    });
    if (!result.count) throw new NotFoundException('Không tìm thấy công thức thuộc Bếp.');
    return { success: true };
  }
}
