import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

const SCHOOL_ADMIN_CREATABLE_ROLES: UserRole[] = [
  UserRole.SCHOOL_KITCHEN,
  UserRole.SCHOOL_STAFF,
];
const SCHOOL_SCOPED_ROLES: UserRole[] = [
  UserRole.SCHOOL_ADMIN,
  UserRole.SCHOOL_STAFF,
  UserRole.SCHOOL_KITCHEN,
  UserRole.KITCHEN_MANAGER,
  UserRole.NUTRITIONIST,
  UserRole.WAREHOUSE_STAFF,
  UserRole.PARENT,
];
const UNASSIGNED_ORG_ROLES: UserRole[] = [UserRole.CENTRAL_KITCHEN];

/**
 * Scoped account administration: listing, creation, updating and password reset.
 * All existing permission checks, transactions, selections and return values
 * are preserved here; UsersService remains an API-compatible facade.
 */
@Injectable()
export class AccountManagementService {
  constructor(private readonly prisma: PrismaService) {}

  private scope(user: AuthUser) {
    if (user.role === UserRole.SUPER_ADMIN) return {};
    if (!user.schoolId) {
      throw new ForbiddenException("Tài khoản chưa được gán trường.");
    }
    return { schoolId: user.schoolId };
  }

  async list(user: AuthUser) {
    if (
      user.role !== UserRole.SUPER_ADMIN &&
      user.role !== UserRole.SCHOOL_ADMIN
    ) {
      throw new ForbiddenException("Bạn không có quyền quản lý tài khoản.");
    }

    return this.prisma.user.findMany({
      where: this.scope(user),
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        schoolId: true,
        wardId: true,
        kitchenId: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async create(actor: AuthUser, dto: CreateUserDto) {
    if (
      actor.role !== UserRole.SUPER_ADMIN &&
      actor.role !== UserRole.SCHOOL_ADMIN
    ) {
      throw new ForbiddenException("Bạn không có quyền tạo tài khoản.");
    }

    if (actor.role === UserRole.SCHOOL_ADMIN) {
      if (!SCHOOL_ADMIN_CREATABLE_ROLES.includes(dto.role)) {
        throw new ForbiddenException(
          "Ban Giám Hiệu chỉ được tạo tài khoản Bếp tại trường hoặc Nhân viên trường.",
        );
      }
      if (!actor.schoolId) {
        throw new ForbiddenException(
          "Tài khoản Ban Giám Hiệu chưa được gán trường.",
        );
      }
      if (dto.wardId) {
        throw new ForbiddenException(
          "Ban Giám Hiệu không được gán tài khoản vào phường.",
        );
      }
      dto.schoolId = actor.schoolId;
    } else {
      if (SCHOOL_SCOPED_ROLES.includes(dto.role) && !dto.schoolId) {
        throw new ConflictException("Vai trò này cần được gán schoolId.");
      }

      if (dto.role === UserRole.UBND_ADMIN) {
        if (!dto.wardId) {
          throw new ConflictException(
            "Tài khoản UBND_ADMIN cần được gán wardId.",
          );
        }
        if (dto.schoolId) {
          throw new ConflictException(
            "Tài khoản UBND_ADMIN không được gán trực tiếp vào trường.",
          );
        }

        const ward = await this.prisma.ward.findUnique({
          where: { id: dto.wardId },
          select: { id: true },
        });
        if (!ward) {
          throw new NotFoundException("Không tìm thấy phường được gán.");
        }
      } else {
        if (dto.wardId) {
          throw new ConflictException(
            "Chỉ tài khoản UBND_ADMIN mới được gán wardId.",
          );
        }
        if (UNASSIGNED_ORG_ROLES.includes(dto.role)) {
          throw new ForbiddenException(
            "Chưa hỗ trợ tạo tài khoản Bếp trung tâm khi chưa có mô hình gán đơn vị quản lý.",
          );
        }
      }
    }

    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException("Email đã được sử dụng.");
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    return this.prisma.$transaction(async tx => {
      let kitchenId: string | null = null;
      // SCHOOL_KITCHEN at a school cooking on site belongs to that school.
      // No ward/UBND kitchen-school assignment is required. Where a CENTRAL kitchen
      // is already assigned, preserve the existing receiving-staff workflow.
      if (dto.role === UserRole.SCHOOL_KITCHEN && dto.schoolId) {
        const school = await tx.school.findUnique({
          where: { id: dto.schoolId },
          select: { id: true, name: true, wardId: true, address: true },
        });
        if (!school) throw new NotFoundException('Không tìm thấy trường được gán.');
        const centralAssignment = await tx.kitchenSchoolAssignment.findFirst({
          where: { schoolId: school.id, isActive: true, endsAt: null, kitchen: { type: 'CENTRAL', isActive: true } },
          select: { id: true },
        });
        if (!centralAssignment) {
          const kitchen = await tx.kitchen.upsert({
            where: { schoolId: school.id },
            create: {
              code: 'SCHOOL-' + school.id,
              name: 'Bếp tại trường ' + school.name,
              type: 'SCHOOL',
              schoolId: school.id,
              // On-site kitchen belongs to its school. The ward is derived through
              // school.wardId; kitchens_type_ward_school_check requires NULL here.
              wardId: null,
              address: school.address,
            },
            update: {},
            select: { id: true, isActive: true, type: true },
          });
          if (kitchen.type !== 'SCHOOL' || !kitchen.isActive)
            throw new ConflictException('Bếp tại trường đã ngừng hoạt động hoặc không đúng loại.');
          kitchenId = kitchen.id;
        }
      }
      return tx.user.create({
        data: {
          email,
          passwordHash,
          fullName: dto.fullName.trim(),
          role: dto.role,
          schoolId: dto.role === UserRole.UBND_ADMIN ? null : dto.schoolId ?? null,
          wardId: dto.role === UserRole.UBND_ADMIN ? dto.wardId! : null,
          kitchenId,
        },
        select: {
          id: true, email: true, fullName: true, role: true, isActive: true,
          schoolId: true, wardId: true, kitchenId: true, createdAt: true,
        },
      });
    });
  }


  private async findManagedUser(actor: AuthUser, id: string) {
    const target = await this.prisma.user.findUnique({
      where: { id },
      include: { kitchen: { select: { wardId: true } } },
    });
    if (!target) {
      throw new NotFoundException("Không tìm thấy tài khoản.");
    }

    const isWardKitchenAdmin =
      actor.role === UserRole.UBND_ADMIN &&
      target.role === UserRole.CENTRAL_KITCHEN &&
      !!actor.wardId &&
      target.kitchen?.wardId === actor.wardId;
    const isSchoolManaged =
      actor.role === UserRole.SCHOOL_ADMIN &&
      !!actor.schoolId &&
      target.schoolId === actor.schoolId;

    if (actor.role !== UserRole.SUPER_ADMIN && !isWardKitchenAdmin && !isSchoolManaged) {
      throw new ForbiddenException("Bạn không có quyền quản lý tài khoản này.");
    }

    if (
      actor.role === UserRole.SCHOOL_ADMIN &&
      !SCHOOL_ADMIN_CREATABLE_ROLES.includes(target.role)
    ) {
      throw new ForbiddenException(
        "Ban Giám Hiệu không được thay đổi tài khoản có vai trò này.",
      );
    }

    return target;
  }

  async update(actor: AuthUser, id: string, dto: UpdateUserDto) {
    const target = await this.findManagedUser(actor, id);

    if (actor.role === UserRole.UBND_ADMIN) {
      if (target.role !== UserRole.CENTRAL_KITCHEN || dto.role !== undefined ||
          dto.schoolId !== undefined) {
        throw new ForbiddenException("UBND chỉ được quản lý thông tin và trạng thái tài khoản bếp thuộc phường mình.");
      }
    }

    if (actor.role === UserRole.SCHOOL_ADMIN) {
      if (dto.role && !SCHOOL_ADMIN_CREATABLE_ROLES.includes(dto.role)) {
        throw new ForbiddenException(
          "Ban Giám Hiệu không được gán vai trò này.",
        );
      }
      if (dto.schoolId !== undefined && dto.schoolId !== actor.schoolId) {
        throw new ForbiddenException(
          "Không được chuyển tài khoản sang trường khác.",
        );
      }
    }

    const nextRole = dto.role ?? target.role;
    const nextSchoolId =
      dto.schoolId !== undefined ? dto.schoolId : target.schoolId;

    if (SCHOOL_SCOPED_ROLES.includes(nextRole) && !nextSchoolId) {
      throw new ConflictException("Vai trò này cần được gán schoolId.");
    }
    if (nextRole === UserRole.CENTRAL_KITCHEN && !target.kitchenId) {
      throw new ConflictException("Tài khoản Bếp trung tâm phải được gắn với hồ sơ bếp.");
    }
    if (nextRole === UserRole.UBND_ADMIN) {
      if (!target.wardId || nextSchoolId) {
        throw new ConflictException(
          "Tài khoản UBND_ADMIN phải được tạo và gán phường hợp lệ.",
        );
      }
    }

    if (dto.email) {
      const email = dto.email.toLowerCase().trim();
      const duplicate = await this.prisma.user.findUnique({ where: { email } });
      if (duplicate && duplicate.id !== target.id) {
        throw new ConflictException("Email đã được sử dụng.");
      }
      dto.email = email;
    }

    return this.prisma.user.update({
      where: { id },
      data: {
        ...dto,
        fullName: dto.fullName?.trim(),
        wardId: nextRole === UserRole.UBND_ADMIN ? target.wardId : null,
        kitchenId: nextRole === UserRole.CENTRAL_KITCHEN ? target.kitchenId : null,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        schoolId: true,
        wardId: true,
        kitchenId: true,
        updatedAt: true,
      },
    });
  }

  async resetPassword(actor: AuthUser, id: string, password: string) {
    await this.findManagedUser(actor, id);
    const passwordHash = await bcrypt.hash(password, 12);
    await this.prisma.user.update({ where: { id }, data: { passwordHash } });
    return { success: true, message: "Đã đặt lại mật khẩu." };
  }
}
