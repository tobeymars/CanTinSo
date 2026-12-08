import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';

/** Read-only, scoped disclosure of an ingredient's provenance; never expose inventory quantities or evidence blobs. */
@Injectable()
export class IngredientPublicTraceService {
  constructor(private readonly prisma: PrismaService) {}

  async find(user: AuthUser, rawLotCode: string, rawIngredient: string) {
    const lotCode = typeof rawLotCode === 'string' ? rawLotCode.trim() : '';
    const ingredientName = typeof rawIngredient === 'string' ? rawIngredient.trim() : '';
    if (!lotCode || lotCode.length > 120 || !ingredientName || ingredientName.length > 200)
      throw new BadRequestException('Cần mã lô và tên nguyên liệu hợp lệ.');

    let schoolIds: string[] = [];
    if (user.role === 'PARENT') {
      const links = await this.prisma.studentGuardianLink.findMany({
        where: { guardianId: user.sub, student: { status: 'ACTIVE' } },
        select: { student: { select: { schoolId: true } } },
      });
      schoolIds = [...new Set(links.map(x => x.student.schoolId))];
    } else if (user.role === 'SCHOOL_ADMIN' && user.schoolId) {
      schoolIds = [user.schoolId];
    } else if (user.role === 'UBND_ADMIN' && user.wardId) {
      const schools = await this.prisma.school.findMany({
        where: { wardId: user.wardId }, select: { id: true },
      });
      schoolIds = schools.map(x => x.id);
    } else if (['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role) && user.kitchenId) {
      const assignments = await this.prisma.kitchenSchoolAssignment.findMany({
        where: { kitchenId: user.kitchenId, isActive: true },
        select: { schoolId: true },
      });
      const kitchen = await this.prisma.kitchen.findUnique({
        where: { id: user.kitchenId }, select: { schoolId: true },
      });
      schoolIds = [...new Set([...assignments.map(x => x.schoolId), ...(kitchen?.schoolId ? [kitchen.schoolId] : [])])];
    } else {
      throw new ForbiddenException('Không có quyền truy xuất nguyên liệu.');
    }
    if (schoolIds.length === 0) return { status: 'NOT_FOUND' as const };

    const issued = await this.prisma.stockVoucher.findMany({
      where: { kind: 'ISSUE', status: 'POSTED', schoolId: { in: schoolIds }, lotId: { not: null } },
      select: { lotId: true, kitchenId: true },
      orderBy: { postedAt: 'desc' }, take: 3000,
    });
    const issuedLotIds = [...new Set(issued.flatMap(x => x.lotId ? [x.lotId] : []))];
    if (issuedLotIds.length === 0) return { status: 'NOT_FOUND' as const };

    const lots = await this.prisma.inventoryLot.findMany({
      where: { id: { in: issuedLotIds }, lotCode, ingredient: { name: ingredientName } },
      select: {
        id: true, lotCode: true, receivedAt: true, expiryDate: true,
        ingredient: { select: { name: true, code: true } },
        kitchen: { select: { name: true } },
        supplier: { select: {
          id: true, code: true, name: true, address: true, phone: true,
          documents: { where: { isArchived: false, category: 'food_safety' },
            orderBy: { createdAt: 'desc' }, take: 1,
            select: { filename: true, documentNumber: true, issuer: true, issuedAt: true, expiresAt: true } },
        } },
      },
    });
    // An arbitrary code/name pair is not sufficient to identify a unique source lot.
    if (lots.length !== 1) return { status: lots.length > 1 ? 'AMBIGUOUS' as const : 'NOT_FOUND' as const };
    const lot = lots[0];
    return {
      status: 'FOUND' as const,
      lot: { lotCode: lot.lotCode, receivedAt: lot.receivedAt, expiryDate: lot.expiryDate,
        ingredientName: lot.ingredient.name, ingredientCode: lot.ingredient.code,
        kitchenName: lot.kitchen?.name ?? null },
      supplier: { name: lot.supplier.name, code: lot.supplier.code, address: lot.supplier.address, phone: lot.supplier.phone },
      certificate: lot.supplier.documents[0] ?? null,
      note: 'Thông tin truy xuất dựa trên phiếu xuất kho đã ghi nhận. Không xác nhận đã dùng lô để chế biến món cụ thể hoặc tính hợp lệ của giấy phép.',
    };
  }
}
