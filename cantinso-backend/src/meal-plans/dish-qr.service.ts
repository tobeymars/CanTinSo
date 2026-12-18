import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AuthUser } from '../common/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { DishesService } from '../dishes/dishes.service';

@Injectable()
export class DishQrService {
  constructor(private readonly prisma: PrismaService, private readonly dishesService: DishesService) {}

  private async scopedPlan(user: AuthUser, planId: string) {
    if (!['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN', 'SCHOOL_ADMIN', 'UBND_ADMIN'].includes(user.role)) throw new ForbiddenException('Không có quyền xem QR.');
    if (user.role === 'SCHOOL_ADMIN' && !user.schoolId) throw new ForbiddenException('Tài khoản chưa được gắn trường.');
    if (user.role === 'UBND_ADMIN' && !user.wardId) throw new ForbiddenException('Tài khoản chưa được gắn phường.');
    if (['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role) && !user.kitchenId) throw new ForbiddenException('Tài khoản chưa được gắn bếp.');
    const plan = await this.prisma.mealPlan.findFirst({
      where: { id: planId,
        ...(user.role === 'SCHOOL_ADMIN' ? { schoolId: user.schoolId! } :
          user.role === 'UBND_ADMIN' ? { school: { wardId: user.wardId! } } :
          { kitchenId: user.kitchenId! }) },
      include: { school: { select: { id: true, name: true, wardId: true } }, kitchen: { select: { id: true, name: true, isActive: true } },
        revisions: { orderBy: { revisionNo: 'desc' }, take: 1,
          include: { ageGroups: { include: { ageGroup: true } }, items: { include: { portions: true, dishVersion: { include: {
            dish: { select: { id: true, name: true, kitchenId: true } },
            ingredients: { include: { ingredient: { select: { id: true, code: true, name: true, category: true, unit: true } } } },
          } } } } } } },
    });
    if (!plan) throw new NotFoundException('Không tìm thấy thực đơn thuộc phạm vi tài khoản.');
    return plan;
  }

  private async activeAssignment(kitchenId: string, schoolId: string) {
    const now = new Date();
    const assignment = await this.prisma.kitchenSchoolAssignment.findFirst({
      where: { kitchenId, schoolId, isActive: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
    });
    if (!assignment) throw new ForbiddenException('Bếp không còn được phân công phục vụ trường.');
  }

  async list(user: AuthUser, planId: string) {
    const plan = await this.scopedPlan(user, planId);
    const records = await this.prisma.dishQr.findMany({
      where: { mealPlanId: plan.id }, orderBy: { issuedAt: 'asc' },
      include: { ageGroup: { select: { name: true, code: true } },
        revisionItem: { include: { dishVersion: { include: { dish: { select: { name: true } } } } } } },
    });
    const latest = plan.revisions[0];
    const expected = latest?.items.flatMap(item => latest.ageGroups.filter(group => group.plannedServings > 0 && (!item.portions.length || item.portions.some(portion => portion.ageGroupId === group.ageGroupId))).map(group => ({ itemId: item.id, groupId: group.ageGroupId }))) ?? [];
    const currentKeys = new Set(records.filter(row => row.revisionId === latest?.id && !row.revokedAt).map(row => `${row.revisionItemId}:${row.ageGroupId}`));
    const missing = latest?.status === 'APPROVED' ? expected.filter(pair => !currentKeys.has(`${pair.itemId}:${pair.groupId}`)).length : 0;
    return { expectedCount: expected.length, missingCount: missing, approvedDishNames: latest?.items.map(item => item.dishVersion.dish.name) ?? [], plan: { id: plan.id, schoolName: plan.school.name, kitchenName: plan.kitchen?.name ?? '',
      serviceDate: plan.serviceDate, mealType: plan.mealType, revisionId: latest?.id ?? null, status: latest?.status ?? 'DRAFT' },
      records: records.map(row => ({ id: row.id, token: row.publicToken, dishName: row.revisionItem.dishVersion.dish.name,
        ageGroup: row.ageGroup.name, ageGroupCode: row.ageGroup.code, revisionId: row.revisionId,
        issuedAt: row.issuedAt, revokedAt: row.revokedAt, revokeReason: row.revokeReason,
        state: row.revokedAt || row.revisionId !== latest?.id || latest?.status !== 'APPROVED' ? 'REVOKED' : 'ACTIVE' })) };
  }

  async issue(user: AuthUser, planId: string) {
    if (!['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role) || !user.kitchenId) throw new ForbiddenException('Chỉ bếp được phân công có quyền phát hành QR.');
    const plan = await this.scopedPlan(user, planId);
    if (!plan.kitchen?.isActive || plan.kitchen.id !== user.kitchenId) throw new ForbiddenException('Bếp không hoạt động hoặc không đúng phạm vi.');
    await this.activeAssignment(user.kitchenId, plan.schoolId);
    const revision = plan.revisions[0];
    if (!revision || revision.status !== 'APPROVED') throw new BadRequestException('Chỉ phát hành QR cho phiên bản thực đơn mới nhất đã được BGH duyệt.');
    if (!revision.items.length || !revision.ageGroups.length) throw new BadRequestException('Thực đơn thiếu món hoặc nhóm tuổi.');
    const pairs = revision.items.flatMap(item => revision.ageGroups.filter(group => group.plannedServings > 0 &&
      (!item.portions.length || item.portions.some(portion => portion.ageGroupId === group.ageGroupId)))
      .map(group => ({ item, group })));
    if (!pairs.length) throw new BadRequestException('Không có món phù hợp nhóm tuổi để phát hành.');
    if (revision.items.some(item => item.dishVersion.dish.kitchenId !== user.kitchenId))
      throw new BadRequestException('Thực đơn chứa món không thuộc bếp được phân công.');
    return this.prisma.$transaction(async tx => {
      const current = await tx.mealPlanRevision.findFirst({ where: { mealPlanId: plan.id }, orderBy: { revisionNo: 'desc' }, select: { id: true, status: true } });
      if (current?.id !== revision.id || current.status !== 'APPROVED') throw new BadRequestException('Thực đơn vừa thay đổi. Hãy tải lại.');
      const existing = await tx.dishQr.findMany({ where: { revisionId: revision.id } });
      if (existing.some(row => row.revokedAt)) throw new BadRequestException('QR đã thu hồi không được phát hành lại cho cùng phiên bản. Cần tạo phiên bản thực đơn mới.');
      const existingKeys = new Set(existing.map(row => `${row.revisionItemId}:${row.ageGroupId}`));
      const missingPairs = pairs.filter(({ item, group }) => !existingKeys.has(`${item.id}:${group.ageGroupId}`));
      if (missingPairs.length) {
        await tx.dishQr.createMany({ data: missingPairs.map(({ item, group }) => ({
          publicToken: randomBytes(24).toString('base64url'), schoolId: plan.schoolId,
          kitchenId: user.kitchenId!, mealPlanId: plan.id, revisionId: revision.id,
          revisionItemId: item.id, ageGroupId: group.ageGroupId, issuedById: user.sub,
        })) });
      }
      return { issued: missingPairs.length, total: existing.length + missingPairs.length, revisionId: revision.id };
    });
  }

  async revoke(user: AuthUser, planId: string, reason: string) {
    if (!['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role) || !user.kitchenId) throw new ForbiddenException('Chỉ bếp được phân công có quyền thu hồi QR.');
    if (typeof reason !== 'string' || reason.trim().length < 8 || reason.length > 300) throw new BadRequestException('Lý do thu hồi phải có từ 8 đến 300 ký tự.');
    const plan = await this.scopedPlan(user, planId);
    await this.activeAssignment(user.kitchenId, plan.schoolId);
    const latest = plan.revisions[0];
    if (!latest) throw new BadRequestException('Chưa có phiên bản thực đơn.');
    const result = await this.prisma.dishQr.updateMany({
      where: { mealPlanId: plan.id, revisionId: latest.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedById: user.sub, revokeReason: reason.trim() },
    });
    return { revoked: result.count };
  }

  /**
   * Stock vouchers are linked to school/day/meal, not to a particular dish.
   * Only expose documented lots actually issued for that meal, with explicit
   * attribution limits. Never substitute a supplier catalogue record for proof.
   */
  private async issuedMealIngredientOrigins(input: {
    kitchenId: string | null; schoolId: string; serviceDate: Date;
    mealType: string; ingredientIds: string[];
  }) {
    const empty = new Map<string, Array<{
      lotCode: string; supplierName: string; supplierAddress: string | null;
      receivedAt: Date; expiryDate: Date | null; receiptNumber: string | null;
      invoiceNumber: string | null; issuedQuantity: number; unit: string;
      voucherNumbers: string[];
    }>>();
    if (!input.kitchenId || !input.ingredientIds.length) return empty;
    const vouchers = await this.prisma.stockVoucher.findMany({
      where: {
        kitchenId: input.kitchenId, schoolId: input.schoolId,
        serviceDate: input.serviceDate, mealType: input.mealType,
        status: 'POSTED', kind: { in: ['ISSUE', 'RETURN'] }, lotId: { not: null },
      },
      select: { lotId: true, kind: true, quantity: true, number: true },
    });
    const lotIds = [...new Set(vouchers.map(v => v.lotId).filter((id): id is string => !!id))];
    if (!lotIds.length) return empty;
    const lots = await this.prisma.inventoryLot.findMany({
      where: { id: { in: lotIds }, kitchenId: input.kitchenId,
        ingredientId: { in: input.ingredientIds } },
      select: {
        id: true, ingredientId: true, lotCode: true, unit: true,
        receivedAt: true, expiryDate: true,
        supplier: { select: { name: true, address: true } },
        purchaseReceiptLines: {
          take: 1,
          select: { receipt: { select: { number: true, invoiceNumber: true } } },
        },
      },
    });
    for (const lot of lots) {
      const movements = vouchers.filter(v => v.lotId === lot.id);
      const net = movements.reduce((sum,v) =>
        sum + (v.kind === 'RETURN' ? -1 : 1) * Number(v.quantity ?? 0), 0);
      if (net <= 0) continue;
      const existing = empty.get(lot.ingredientId) ?? [];
      existing.push({
        lotCode: lot.lotCode, supplierName: lot.supplier.name,
        supplierAddress: lot.supplier.address,
        receivedAt: lot.receivedAt, expiryDate: lot.expiryDate,
        receiptNumber: lot.purchaseReceiptLines[0]?.receipt.number ?? null,
        invoiceNumber: lot.purchaseReceiptLines[0]?.receipt.invoiceNumber ?? null,
        issuedQuantity: Math.round(net * 1000) / 1000, unit: lot.unit,
        voucherNumbers: movements.filter(v => v.kind === 'ISSUE').map(v => v.number),
      });
      empty.set(lot.ingredientId, existing);
    }
    return empty;
  }

  /** Only already-public supervision statuses and published regulator records.
   * No internal remarks, actor names, photographs or raw JSON are exposed.
   */
  private async publicMealSafety(schoolId: string, serviceDate: Date, mealType: string) {
    const [record, inspections] = await Promise.all([
      this.prisma.supervisionMeal.findUnique({
        where: { schoolId_serviceDate_mealType: { schoolId, serviceDate, mealType } },
        select: { checks: true, stages: true },
      }),
      this.prisma.publicInspectionRecord.findMany({
        where: { schoolId, serviceDate, mealType, status: 'PUBLISHED' },
        orderBy: { publishedAt: 'desc' },
        take: 10,
        select: {
          title: true, recordNumber: true, authority: true,
          inspectedAt: true, outcome: true, summary: true,
        },
      }),
    ]);
    const obj=(raw: unknown): Record<string, unknown> =>
      raw !== null && typeof raw === 'object' && !Array.isArray(raw)
        ? raw as Record<string, unknown> : {};
    const checks = obj(record?.checks);
    const stageRows = obj(record?.stages);
    const checkIds = ['ingredient_receipt','processing','before_serving','food_sample'];
    const checkNames:Record<string,string> = {
      ingredient_receipt:'Kiểm thực bước 1',processing:'Kiểm thực bước 2',
      before_serving:'Kiểm thực bước 3',food_sample:'Lưu mẫu thức ăn',
    };
    const stageNames:Record<string,string> = {
      DISPATCHED:'Xuất bếp',ARRIVED:'Đến trường',
      PLATED:'Ra món',READY:'Sẵn sàng phục vụ',
    };
    return {
      checks: checkIds.map(id => {
        const raw = obj(checks[id]);
        return {
          id, label: checkNames[id],
          status: raw.status === 'confirmed' || raw.status === 'CONFIRMED' ? 'confirmed'
            : raw.status === 'reported' ? 'needs_attention'
            : raw.status === 'revision_requested' ? 'revision_requested' : 'not_reported',
        };
      }),
      stages: Object.entries(stageNames).map(([id,label]) => {
        const stage=obj(stageRows[id]);
        return { id,label,confirmed:stage.confirmed === true &&
          stage.revisionRequested !== true && stage.needsAttention !== true };
      }),
      inspections: inspections.map(row => ({
        title: row.title, recordNumber: row.recordNumber, authority: row.authority,
        inspectedAt: row.inspectedAt, outcome: row.outcome, summary: row.summary,
      })),
    };
  }

  /** Read-only trace of an explicitly published menu dish for its age group.
   * The URL contains only opaque menu/age-group UUIDs: never a student,
   * guardian, choice, inventory lot, or internal unpublished record.
   * A public QR is not an attestation of an actual ingredient batch.
   */
  async publicMenuDish(revisionItemId: string, ageGroupId: string) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(revisionItemId) || !uuid.test(ageGroupId))
      throw new NotFoundException('Đường dẫn truy xuất món ăn không hợp lệ.');
    const item = await this.prisma.mealPlanRevisionItem.findUnique({
      where: { id: revisionItemId },
      include: {
        portions: { select: { ageGroupId: true, portionFactor: true } },
        revision: {
          include: {
            mealPlan: {
              select: {
                id: true, schoolId: true, kitchenId: true, serviceDate: true, mealType: true,
                school: { select: { name: true } },
                kitchen: { select: { name: true } },
              },
            },
            ageGroups: {
              where: { ageGroupId },
              include: { ageGroup: { select: { name: true, code: true } } },
            },
          },
        },
        dishVersion: {
          include: {
            dish: { select: { name: true } },
            ingredients: { include: { ingredient: { select: { id: true, code: true, name: true, category: true, unit: true } } } },
          },
        },
      },
    });
    if (!item || item.revision.status !== 'APPROVED' || !item.revision.ageGroups.length ||
      (item.portions.length > 0 && !item.portions.some(p => p.ageGroupId === ageGroupId)))
      throw new NotFoundException('Món ăn chưa được công bố cho nhóm tuổi này.');
    const current = await this.prisma.mealPlanRevision.findFirst({
      where: { mealPlanId: item.revision.mealPlanId, status: 'APPROVED',
        ageGroups: { some: { ageGroupId } } },
      orderBy: { revisionNo: 'desc' }, select: { id: true },
    });
    if (current?.id !== item.revisionId)
      throw new NotFoundException('Phiên bản món ăn này không còn trong thực đơn hiện hành.');
    const version = item.dishVersion;
    const saved = version.nutritionSnapshot;
    const complete = saved && typeof saved === 'object' && !Array.isArray(saved) &&
      (Object.keys(saved).some(key => ['energyKcal','proteinG','energy','protein'].includes(key)) ||
      ('totals' in saved && saved.totals !== null && typeof saved.totals === 'object' &&
       !Array.isArray(saved.totals) && Object.keys(saved.totals).length > 0));
    const nutrition = complete ? saved : await this.dishesService.reconstructNutritionForVersion(version.id);
    const plan = item.revision.mealPlan;
    const [origins, safety] = await Promise.all([
      this.issuedMealIngredientOrigins({
        kitchenId: plan.kitchenId, schoolId: plan.schoolId,
        serviceDate: plan.serviceDate, mealType: plan.mealType,
        ingredientIds: version.ingredients.map(i => i.ingredientId),
      }),
      this.publicMealSafety(plan.schoolId, plan.serviceDate, plan.mealType),
    ]);
    const age = item.revision.ageGroups[0]!.ageGroup;
    return {
      state: 'ACTIVE' as const, revokeReason: null,
      schoolName: plan.school.name, kitchenName: plan.kitchen?.name ?? 'Chưa phân công',
      serviceDate: plan.serviceDate, mealType: plan.mealType,
      dishName: version.dish.name, ageGroup: age.name, ageGroupCode: age.code,
      recipe: version.recipeSnapshot, nutrition,
      allergen: version.allergenSnapshot, recipeVersion: version.versionNo, safety,
      traceLevel: 'MEAL_ISSUE' as const,
      portionFactor: item.portions.find(p => p.ageGroupId === ageGroupId)?.portionFactor ?? 1,
      ingredients: version.ingredients.map(i => ({
        code: i.ingredient.code, name: i.ingredient.name,
        category: i.ingredient.category, quantity: i.quantity, unit: i.unitCode,
        preparationNote: i.preparationNote,
        origins: origins.get(i.ingredientId) ?? [],
      })),
      issuedAt: item.revision.decidedAt ?? item.revision.createdAt,
      note: 'Lô và nhà cung cấp (nếu có) được đối chiếu theo phiếu xuất của cả bữa ăn, chưa xác nhận lô cụ thể đã dùng trong riêng món này. Định lượng là công thức dự kiến, không phải kết quả cân thực tế.',
    };
  }

  async publicDetail(token: string) {
    if (!/^[A-Za-z0-9_-]{32}$/.test(token)) throw new NotFoundException('Mã QR không hợp lệ.');
    const row = await this.prisma.dishQr.findUnique({ where: { publicToken: token },
      include: { school: { select: { name: true } }, kitchen: { select: { name: true } },
        mealPlan: { select: { serviceDate: true, mealType: true } },
        ageGroup: { select: { name: true, code: true } },
        revisionItem: { include: { dishVersion: { include: { dish: { select: { name: true } },
          ingredients: { include: { ingredient: { select: { id: true, code: true, name: true, category: true, unit: true } } } } } },
          portions: true } } },
    });
    if (!row) throw new NotFoundException('Không tìm thấy mã QR.');
    const latest = await this.prisma.mealPlanRevision.findFirst({
      where: { mealPlanId: row.mealPlanId }, orderBy: { revisionNo: 'desc' }, select: { id: true, status: true },
    });
    const valid = !row.revokedAt && latest?.id === row.revisionId && latest.status === 'APPROVED';
    const version = row.revisionItem.dishVersion;
    const storedNutrition = version.nutritionSnapshot;
    const hasStoredTotals = storedNutrition && typeof storedNutrition === 'object' && !Array.isArray(storedNutrition) && (Object.keys(storedNutrition).some(key => ['energyKcal', 'proteinG', 'energy', 'protein'].includes(key)) || ('totals' in storedNutrition && storedNutrition.totals !== null && typeof storedNutrition.totals === 'object' && !Array.isArray(storedNutrition.totals) && Object.keys(storedNutrition.totals).length > 0));
    const nutrition = hasStoredTotals ? storedNutrition : await this.dishesService.reconstructNutritionForVersion(version.id);
    const [origins, safety] = await Promise.all([
      this.issuedMealIngredientOrigins({
        kitchenId: row.kitchenId, schoolId: row.schoolId,
        serviceDate: row.mealPlan.serviceDate, mealType: row.mealPlan.mealType,
        ingredientIds: version.ingredients.map(i => i.ingredientId),
      }),
      this.publicMealSafety(row.schoolId, row.mealPlan.serviceDate, row.mealPlan.mealType),
    ]);
    return { state: valid ? 'ACTIVE' : 'REVOKED', revokeReason: row.revokeReason,
      schoolName: row.school.name, kitchenName: row.kitchen.name,
      serviceDate: row.mealPlan.serviceDate, mealType: row.mealPlan.mealType,
      dishName: version.dish.name, ageGroup: row.ageGroup.name, ageGroupCode: row.ageGroup.code,
      recipe: version.recipeSnapshot, nutrition,
      allergen: version.allergenSnapshot, recipeVersion: version.versionNo, safety,
      traceLevel: 'MEAL_ISSUE' as const,
      portionFactor: row.revisionItem.portions.find(p => p.ageGroupId === row.ageGroupId)?.portionFactor ?? 1,
      ingredients: version.ingredients.map(i => ({
        code: i.ingredient.code, name: i.ingredient.name,
        category: i.ingredient.category, quantity: i.quantity, unit: i.unitCode,
        preparationNote: i.preparationNote,
        origins: origins.get(i.ingredientId) ?? [],
      })),
      issuedAt: row.issuedAt, note: 'Nguồn gốc lô nguyên liệu (nếu có) dựa trên phiếu xuất theo bữa, chưa chứng minh lô đó đã được dùng cho riêng món này. Định lượng dựa trên công thức, không phải cân thực tế.' };
  }
}
