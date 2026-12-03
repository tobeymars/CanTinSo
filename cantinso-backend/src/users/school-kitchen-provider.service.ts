import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';

/** Resolves the provider visible to the authenticated school or kitchen. */
@Injectable()
export class SchoolKitchenProviderService {
  constructor(private readonly prisma: PrismaService) {}

  async getMyKitchen(actor: AuthUser) {
    if (actor.role === UserRole.CENTRAL_KITCHEN || (actor.role === UserRole.SCHOOL_KITCHEN && !!actor.kitchenId)) {
      if (!actor.kitchenId) {
        throw new ForbiddenException("Tài khoản bếp trung tâm chưa được gắn với hồ sơ bếp.");
      }
      const now = new Date();
      const kitchen = await this.prisma.kitchen.findFirst({
        where: { id: actor.kitchenId, type: actor.role === UserRole.CENTRAL_KITCHEN ? "CENTRAL" : "SCHOOL", isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          address: true,
          contactName: true,
          phone: true,
          capacity: true,
          schoolId: true,
          ward: { select: { id: true, name: true, code: true } },
          schools: {
            where: {
              isActive: true,
              startsAt: { lte: now },
              OR: [{ endsAt: null }, { endsAt: { gte: now } }],
            },
            orderBy: { startsAt: "desc" },
            select: {
              id: true,
              startsAt: true,
              endsAt: true,
              school: { select: { id: true, name: true, code: true } },
            },
          },
        },
      });
      if (!kitchen) throw new NotFoundException("Không tìm thấy bếp trung tâm đang hoạt động được gắn với tài khoản.");
      return { providerType: actor.role === UserRole.CENTRAL_KITCHEN ? "CENTRAL" as const : "SCHOOL" as const, assignmentId: null, startsAt: null, kitchen };
    }

    if ((actor.role !== UserRole.SCHOOL_ADMIN && actor.role !== UserRole.SCHOOL_KITCHEN) || !actor.schoolId) {
      throw new ForbiddenException("Tài khoản chưa được gán trường để xem thông tin bếp phục vụ.");
    }

    const assignment = await this.prisma.kitchenSchoolAssignment.findFirst({
      where: {
        schoolId: actor.schoolId,
        isActive: true,
        endsAt: null,
        kitchen: { is: { type: "CENTRAL", isActive: true } },
      },
      include: {
        kitchen: {
          select: {
            id: true,
            code: true,
            name: true,
            type: true,
            address: true,
            contactName: true,
            phone: true,
            capacity: true,
            ward: { select: { id: true, name: true, code: true } },
          },
        },
      },
      orderBy: { startsAt: "desc" },
    });

    if (assignment) {
      return {
        providerType: "CENTRAL" as const,
        assignmentId: assignment.id,
        startsAt: assignment.startsAt,
        kitchen: assignment.kitchen,
      };
    }

    const onSiteKitchen = await this.prisma.kitchen.findFirst({
      where: {
        schoolId: actor.schoolId,
        type: "SCHOOL",
        isActive: true,
      },
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        address: true,
        contactName: true,
        phone: true,
        capacity: true,
        ward: { select: { id: true, name: true, code: true } },
      },
    });

    return onSiteKitchen
      ? { providerType: "SCHOOL" as const, assignmentId: null, startsAt: null, kitchen: onSiteKitchen }
      : null;
  }

}
