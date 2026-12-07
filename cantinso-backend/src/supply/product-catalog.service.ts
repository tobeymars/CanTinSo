import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import { SupplyService } from './supply.service';
import { str, uuid } from './supply-input-policy';
import { warehouseCodeOrGenerate } from './warehouse-code';

type ProductInput = {
  code: string;
  name: string;
  ingredientId: string;
  brand?: string | null;
  specification?: string | null;
  barcode?: string | null;
  packagingQuantity?: number | null;
  packagingUnit?: string | null;
};

function parseProduct(value: unknown): ProductInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Thông tin sản phẩm không hợp lệ.');
  const body = value as Record<string, unknown>;
  const ingredientId = body.ingredientId;
  if (!uuid(ingredientId)) throw new BadRequestException('Mã nguyên liệu không hợp lệ.');
  const packagingQuantity = body.packagingQuantity === null || body.packagingQuantity === undefined || body.packagingQuantity === ''
    ? null : Number(body.packagingQuantity);
  if (packagingQuantity !== null && (!Number.isFinite(packagingQuantity) || packagingQuantity <= 0 || packagingQuantity > 999999999
    || Math.abs(packagingQuantity * 1000 - Math.round(packagingQuantity * 1000)) > 0.000001))
    throw new BadRequestException('Quy cách đóng gói phải là số dương có tối đa ba chữ số thập phân.');
  const packagingUnit = str(body.packagingUnit, 'Đơn vị đóng gói', 40, false) || null;
  if ((packagingQuantity === null) !== (packagingUnit === null))
    throw new BadRequestException('Phải nhập cả số lượng và đơn vị đóng gói.');
  return {
    code: str(warehouseCodeOrGenerate(body.code,'product'), 'Mã sản phẩm', 60),
    name: str(body.name, 'Tên sản phẩm', 200),
    ingredientId,
    brand: str(body.brand, 'Thương hiệu', 120, false) || null,
    specification: str(body.specification, 'Quy cách', 250, false) || null,
    barcode: str(body.barcode, 'Mã vạch', 100, false) || null,
    packagingQuantity,
    packagingUnit,
  };
}

/** Kitchen-specific purchasable products; never replaces the shared ingredient/nutrition catalog. */
@Injectable()
export class ProductCatalogService {
  constructor(private readonly prisma: PrismaService, private readonly supply: SupplyService) {}

  async list(user: AuthUser, kitchenId: string) {
    await this.supply.permitted(user, kitchenId);
    return this.prisma.product.findMany({
      where: { kitchenId },
      include: { ingredient: { select: { id: true, code: true, name: true, unit: true, category: true } } },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      take: 1000,
    });
  }

  async save(user: AuthUser, kitchenId: string, input: unknown, productId?: string) {
    await this.supply.permitted(user, kitchenId, true);
    const body = parseProduct(input);
    const ingredient = await this.prisma.ingredient.findUnique({
      where: { id: body.ingredientId }, select: { id: true },
    });
    if (!ingredient) throw new NotFoundException('Nguyên liệu chuẩn không tồn tại.');

    if (productId) {
      if (!uuid(productId)) throw new BadRequestException('Mã sản phẩm không hợp lệ.');
      const existing = await this.prisma.product.findFirst({ where: { id: productId, kitchenId },
        select: { id: true, ingredientId: true } });
      if (!existing) throw new NotFoundException('Không tìm thấy sản phẩm thuộc bếp.');
      if (existing.ingredientId !== body.ingredientId) {
        const used = await this.prisma.inventoryLot.count({ where: { productId } });
        if (used > 0) throw new ConflictException('Sản phẩm đã có lô kho; không thể thay đổi nguyên liệu chuẩn.');
      }
    }
    try {
      const data = { ...body };
      return await (productId
        ? this.prisma.product.update({ where: { id: productId }, data })
        : this.prisma.product.create({ data: { ...data, kitchenId } }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('Mã sản phẩm đã tồn tại trong bếp.');
      throw error;
    }
  }

  async setStatus(user: AuthUser, kitchenId: string, productId: string, isActive: unknown) {
    await this.supply.permitted(user, kitchenId, true);
    if (!uuid(productId) || typeof isActive !== 'boolean')
      throw new BadRequestException('Mã hoặc trạng thái sản phẩm không hợp lệ.');
    const product = await this.prisma.product.findFirst({ where: { id: productId, kitchenId }, select: { id: true } });
    if (!product) throw new NotFoundException('Không tìm thấy sản phẩm thuộc bếp.');
    return this.prisma.product.update({ where: { id: productId }, data: { isActive } });
  }
}
