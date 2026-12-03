import { BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AuthUser } from "../common/current-user.decorator";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { CreateCentralKitchenDto } from "./dto/create-central-kitchen.dto";
import { GuardianManagementService } from "./guardian-management.service";
import { CentralKitchenManagementService } from "./central-kitchen-management.service";
import { AccountManagementService } from "./account-management.service";
import { kitchenTaskScope } from "./kitchen-shift-policy";

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, private readonly guardians: GuardianManagementService, private readonly centralKitchens: CentralKitchenManagementService, private readonly accounts: AccountManagementService) {}

  // Compatibility facade: existing UsersController endpoints and response
  // contracts remain unchanged while guardian workflows live in their own service.
  eligibleGuardianStudents(actor: AuthUser) {
    return this.guardians.eligibleGuardianStudents(actor);
  }

  parentRoster(actor: AuthUser) {
    return this.guardians.parentRoster(actor);
  }

  registerGuardian(actor: AuthUser, input: { email?: string; fullName?: string; studentIds?: string[] }) {
    return this.guardians.registerGuardian(actor, input);
  }

  unlinkGuardian(actor: AuthUser, linkId: string) {
    return this.guardians.unlinkGuardian(actor, linkId);
  }

  list(user: AuthUser) {
    return this.accounts.list(user);
  }

  create(actor: AuthUser, dto: CreateUserDto) {
    return this.accounts.create(actor, dto);
  }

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

  async readKitchenShiftTasks(actor:AuthUser,date:string,role:string) {
    const scope=kitchenTaskScope(actor,date,role);
    const rows=await this.prisma.kitchenShiftTask.findMany({
      where:{kitchenId:scope.kitchenId,serviceDate:scope.serviceDate,role:scope.role},
      select:{taskId:true,completed:true,updatedAt:true},
    });
    return rows;
  }

  async updateKitchenShiftTask(actor:AuthUser,date:string,role:string,taskId:string,body:{completed?:unknown}) {
    const scope=kitchenTaskScope(actor,date,role,taskId);
    if(typeof body?.completed!=='boolean')throw new BadRequestException("Trạng thái công việc phải đúng/sai.");
    return this.prisma.kitchenShiftTask.upsert({
      where:{kitchenId_serviceDate_role_taskId:{kitchenId:scope.kitchenId,serviceDate:scope.serviceDate,role,taskId}},
      create:{kitchenId:scope.kitchenId,serviceDate:scope.serviceDate,role,taskId,completed:body.completed,updatedById:actor.sub},
      update:{completed:body.completed,updatedById:actor.sub},
      select:{taskId:true,completed:true,updatedAt:true},
    });
  }

  // Compatibility facade: public controller methods and API contracts remain intact.
  listCentralKitchens(actor: AuthUser) {
    return this.centralKitchens.listCentralKitchens(actor);
  }

  assignCentralKitchenSchools(actor: AuthUser, kitchenId: string, schoolIds: unknown) {
    return this.centralKitchens.assignCentralKitchenSchools(actor, kitchenId, schoolIds);
  }

  unassignCentralKitchenSchool(actor: AuthUser, kitchenId: string, schoolId: string) {
    return this.centralKitchens.unassignCentralKitchenSchool(actor, kitchenId, schoolId);
  }

  createCentralKitchen(actor: AuthUser, dto: CreateCentralKitchenDto) {
    return this.centralKitchens.createCentralKitchen(actor, dto);
  }

  // Existing UsersController endpoints keep their signatures; account rules
  // now live in the dedicated, independently testable service.
  update(actor: AuthUser, id: string, dto: UpdateUserDto) {
    return this.accounts.update(actor, id, dto);
  }

  resetPassword(actor: AuthUser, id: string, password: string) {
    return this.accounts.resetPassword(actor, id, password);
  }

}
