import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import { CreateCentralKitchenDto } from './dto/create-central-kitchen.dto';

/**
 * Central kitchen management: ward-scoped discovery, creation and school
 * assignments. Preserves existing permission checks and atomic transactions.
 */
@Injectable()
export class CentralKitchenManagementService {
  constructor(private readonly prisma: PrismaService) {}

  async listCentralKitchens(actor: AuthUser) {
    if (actor.role !== UserRole.SUPER_ADMIN && actor.role !== UserRole.UBND_ADMIN) {
      throw new ForbiddenException("Bạn không có quyền quản lý bếp trung tâm.");
    }
    if (actor.role === UserRole.UBND_ADMIN && !actor.wardId) {
      throw new ForbiddenException("Tài khoản UBND chưa được gán phường.");
    }
    return this.prisma.kitchen.findMany({
      where: {
        type: "CENTRAL",
        ...(actor.role === UserRole.UBND_ADMIN ? { wardId: actor.wardId! } : {}),
      },
      include: {
        ward: { select: { id: true, name: true, code: true } },
        schools: {
          where: { isActive: true, endsAt: null },
          include: { school: { select: { id: true, name: true, code: true } } },
        },
        users: {
          where: { role: UserRole.CENTRAL_KITCHEN },
          select: { id: true, email: true, fullName: true, isActive: true, createdAt: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /** Bổ sung trường cho bếp đã tồn tại, không tạo bếp hoặc tài khoản mới. */
  async assignCentralKitchenSchools(actor: AuthUser, kitchenId: string, schoolIds: unknown) {
    if (actor.role !== UserRole.UBND_ADMIN && actor.role !== UserRole.SUPER_ADMIN)
      throw new ForbiddenException("Không có quyền phân công trường.");
    if (actor.role === UserRole.UBND_ADMIN && !actor.wardId)
      throw new ForbiddenException("Tài khoản UBND chưa được gán phường.");
    if (!Array.isArray(schoolIds) || schoolIds.length < 1 || schoolIds.length > 100 ||
        schoolIds.some(id => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) ||
        new Set(schoolIds).size !== schoolIds.length)
      throw new BadRequestException("Danh sách trường không hợp lệ hoặc bị trùng.");
    return this.prisma.$transaction(async tx => {
      const kitchen = await tx.kitchen.findUnique({
        where:{id:kitchenId},select:{id:true,type:true,wardId:true,isActive:true},
      });
      if (!kitchen || kitchen.type !== 'CENTRAL') throw new NotFoundException("Không tìm thấy bếp trung tâm.");
      if (!kitchen.isActive) throw new ConflictException("Bếp đang bị khóa.");
      if (!kitchen.wardId || (actor.role === UserRole.UBND_ADMIN && actor.wardId !== kitchen.wardId))
        throw new ForbiddenException("Bếp không thuộc phường quản lý.");
      const schools = await tx.school.findMany({
        where:{id:{in:schoolIds},wardId:kitchen.wardId},
        select:{id:true,name:true},
      });
      if(schools.length !== schoolIds.length)
        throw new ForbiddenException("Có trường không thuộc cùng phường hoặc không tồn tại.");
      const assigned=await tx.kitchenSchoolAssignment.findMany({
        where:{schoolId:{in:schoolIds},isActive:true,endsAt:null},
        include:{school:{select:{name:true}},kitchen:{select:{name:true}}},
      });
      if(assigned.length)
        throw new ConflictException('Trường "'+assigned[0].school.name+'" đang được phân công cho "'+assigned[0].kitchen.name+'".');
      const onsite=await tx.kitchen.findFirst({
        where:{schoolId:{in:schoolIds},type:'SCHOOL',isActive:true},select:{schoolId:true},
      });
      if(onsite) throw new ConflictException("Có trường đang có bếp tại trường hoạt động.");
      await tx.kitchenSchoolAssignment.createMany({
        data:schoolIds.map((schoolId:string)=>({kitchenId,schoolId,isActive:true})),
      });
      return {success:true,assigned:schoolIds.length};
    });
  }

  /** End one current school assignment, preserving the original record for audit. */
  async unassignCentralKitchenSchool(actor: AuthUser, kitchenId: string, schoolId: string) {
    if (actor.role !== UserRole.UBND_ADMIN && actor.role !== UserRole.SUPER_ADMIN)
      throw new ForbiddenException('Không có quyền hủy phân công trường.');
    if (actor.role === UserRole.UBND_ADMIN && !actor.wardId)
      throw new ForbiddenException('Tài khoản UBND chưa được gán phường.');
    return this.prisma.$transaction(async tx => {
      const kitchen = await tx.kitchen.findUnique({
        where: { id: kitchenId },
        select: { id: true, name: true, type: true, wardId: true },
      });
      if (!kitchen || kitchen.type !== 'CENTRAL')
        throw new NotFoundException('Không tìm thấy bếp trung tâm.');
      if (!kitchen.wardId || (actor.role === UserRole.UBND_ADMIN && kitchen.wardId !== actor.wardId))
        throw new ForbiddenException('Bếp không thuộc phường quản lý.');
      const school = await tx.school.findUnique({
        where: { id: schoolId }, select: { id: true, name: true, wardId: true },
      });
      if (!school || school.wardId !== kitchen.wardId)
        throw new ForbiddenException('Trường không thuộc cùng phường với bếp.');
      const active = await tx.kitchenSchoolAssignment.findMany({
        where: { kitchenId, schoolId, isActive: true, endsAt: null },
        select: { id: true },
      });
      if (!active.length)
        throw new ConflictException('Trường hiện không còn được phân công cho bếp này.');
      const now = new Date();
      const updated = await tx.kitchenSchoolAssignment.updateMany({
        where: { id: { in: active.map(row => row.id) }, kitchenId, schoolId, isActive: true, endsAt: null },
        data: { isActive: false, endsAt: now },
      });
      if (updated.count !== active.length)
        throw new ConflictException('Phân công vừa được thay đổi. Vui lòng tải lại danh sách.');
      return { success: true, ended: updated.count, schoolName: school.name, kitchenName: kitchen.name, endedAt: now };
    });
  }

  async createCentralKitchen(actor: AuthUser, dto: CreateCentralKitchenDto) {
    if (actor.role !== UserRole.SUPER_ADMIN && actor.role !== UserRole.UBND_ADMIN) {
      throw new ForbiddenException("Bạn không có quyền tạo bếp trung tâm.");
    }
    if (actor.role === UserRole.UBND_ADMIN && !actor.wardId) {
      throw new ForbiddenException("Tài khoản UBND chưa được gán phường.");
    }
    const schoolIds = [...new Set(dto.schoolIds)];
    if (schoolIds.length !== dto.schoolIds.length) {
      throw new ConflictException("Danh sách trường bị trùng.");
    }
    const email = dto.adminEmail.toLowerCase().trim();
    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) throw new ConflictException("Email quản trị bếp đã được sử dụng.");
    const existingKitchen = await this.prisma.kitchen.findUnique({ where: { code: dto.code.trim().toUpperCase() } });
    if (existingKitchen) throw new ConflictException("Mã bếp trung tâm đã tồn tại.");
    const passwordHash = await bcrypt.hash(dto.password, 12);

    return this.prisma.$transaction(async (tx) => {
      const schools = await tx.school.findMany({
        where: {
          id: { in: schoolIds },
          ...(actor.role === UserRole.UBND_ADMIN ? { wardId: actor.wardId! } : {}),
        },
        select: { id: true, wardId: true, name: true },
      });
      if (schools.length !== schoolIds.length) {
        throw new ForbiddenException(
          "Có trường không tồn tại, chưa được gán phường hoặc nằm ngoài phạm vi quản lý của bạn.",
        );
      }
      const wardIds = [...new Set(schools.map((school) => school.wardId).filter((id): id is string => !!id))];
      if (schools.some((school) => !school.wardId) || wardIds.length !== 1) {
        throw new ConflictException(
          "Các trường được chọn phải cùng thuộc một phường và đã được gán phường.",
        );
      }
      const kitchenWardId = wardIds[0];
      if (actor.role === UserRole.UBND_ADMIN && kitchenWardId !== actor.wardId) {
        throw new ForbiddenException("Không được tạo bếp cho phường khác.");
      }
      const alreadyAssigned = await tx.kitchenSchoolAssignment.findMany({
        where: { schoolId: { in: schoolIds }, isActive: true, endsAt: null },
        include: { kitchen: { select: { name: true } }, school: { select: { name: true } } },
      });
      const schoolsWithOnSiteKitchen = await tx.kitchen.findMany({
        where: { type: "SCHOOL", isActive: true, schoolId: { in: schoolIds } },
        select: { schoolId: true },
      });
      if (schoolsWithOnSiteKitchen.length) {
        throw new ConflictException(
          "Có trường đang sử dụng bếp tại trường. Hãy kết thúc mô hình bếp hiện tại trước khi gán bếp trung tâm.",
        );
      }
      if (alreadyAssigned.length) {
        throw new ConflictException(
          `Trường "${alreadyAssigned[0].school.name}" đã được gán cho bếp "${alreadyAssigned[0].kitchen.name}". Hãy kết thúc phân công cũ trước.`,
        );
      }

      const kitchen = await tx.kitchen.create({
        data: {
          code: dto.code.trim().toUpperCase(),
          name: dto.name.trim(),
          address: dto.address?.trim() || null,
          contactName: dto.contactName.trim(),
          phone: dto.phone?.trim() || null,
          capacity: dto.capacity ?? null,
          type: "CENTRAL",
          wardId: kitchenWardId,
          schools: {
            create: schoolIds.map((schoolId) => ({ schoolId })),
          },
        },
      });
      const admin = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName: dto.adminFullName.trim(),
          role: UserRole.CENTRAL_KITCHEN,
          kitchenId: kitchen.id,
          schoolId: null,
          wardId: null,
        },
        select: { id: true, email: true, fullName: true, role: true, isActive: true },
      });
      return { ...kitchen, admin };
    });
  }

}
