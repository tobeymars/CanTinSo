import { BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { randomBytes, createHash } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { AuthUser } from "../common/current-user.decorator";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { CreateCentralKitchenDto } from "./dto/create-central-kitchen.dto";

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

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private scope(user: AuthUser) {
    if (user.role === UserRole.SUPER_ADMIN) return {};
    if (!user.schoolId) {
      throw new ForbiddenException("Tài khoản chưa được gán trường.");
    }
    return { schoolId: user.schoolId };
  }

  /** BGH can manage only links to students of its own school. */
  private guardianSchool(actor:AuthUser):string {
    if(actor.role!==UserRole.SCHOOL_ADMIN||!actor.schoolId)
      throw new ForbiddenException('Chỉ BGH trường được quản lý liên kết phụ huynh.');
    return actor.schoolId;
  }

  async eligibleGuardianStudents(actor:AuthUser){
    const schoolId=this.guardianSchool(actor);
    return this.prisma.student.findMany({
      where:{schoolId,status:'ACTIVE'},
      select:{id:true,code:true,name:true,classroom:{select:{name:true}}},
      orderBy:[{name:'asc'},{code:'asc'}],take:3000,
    });
  }

  async parentRoster(actor:AuthUser){
    const schoolId=this.guardianSchool(actor);
    return this.prisma.studentGuardianLink.findMany({
      where:{student:{schoolId}},
      select:{
        id:true,studentId:true,guardianId:true,verifiedAt:true,
        student:{select:{id:true,code:true,name:true,status:true,classroom:{select:{name:true}}}},
        guardian:{select:{id:true,email:true,fullName:true,isActive:true}},
      },
      orderBy:{verifiedAt:'desc'},take:500,
    });
  }

  async registerGuardian(actor:AuthUser,input:{email?:string;fullName?:string;studentIds?:string[]}){
    const schoolId=this.guardianSchool(actor);
    const email=typeof input?.email==='string'?input.email.trim().toLowerCase():'';
    const name=typeof input?.fullName==='string'?input.fullName.trim():'';
    const ids=input?.studentIds;
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||name.length<2||name.length>120)
      throw new BadRequestException('Cần họ tên và email phụ huynh hợp lệ.');
    if(!Array.isArray(ids)||!ids.length||ids.length>20||ids.some(id=>typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))||new Set(ids).size!==ids.length)
      throw new BadRequestException('Chọn 1–20 học sinh hợp lệ, không trùng.');
    const students=await this.prisma.student.findMany({where:{id:{in:ids},schoolId,status:'ACTIVE'},select:{id:true}});
    if(students.length!==ids.length)throw new ForbiddenException('Có học sinh không thuộc trường hoặc không còn đang học.');
    const found=await this.prisma.user.findUnique({where:{email},select:{id:true,role:true,isActive:true,fullName:true}});
    if(found&&found.role!==UserRole.PARENT)
      throw new ConflictException('Email đã thuộc tài khoản vai trò khác, không thể tự động chuyển thành phụ huynh.');
    const secret=found?.isActive?null:randomBytes(32).toString('hex');
    const result=await this.prisma.$transaction(async tx=>{
      const guardian=found??await tx.user.create({
        data:{email,fullName:name,passwordHash:await bcrypt.hash(randomBytes(32).toString('hex'),12),role:UserRole.PARENT,isActive:false,schoolId:null,wardId:null,kitchenId:null},
        select:{id:true,role:true,isActive:true,fullName:true},
      });
      await tx.studentGuardianLink.createMany({data:ids.map(studentId=>({studentId,guardianId:guardian.id,verifiedById:actor.sub})),skipDuplicates:true});
      if(secret){
       await tx.parentActivationToken.deleteMany({where:{userId:guardian.id,usedAt:null}});
       await tx.parentActivationToken.create({data:{
        userId:guardian.id,tokenHash:createHash('sha256').update(secret).digest('hex'),
        expiresAt:new Date(Date.now()+48*60*60*1000),
      }});
      }
      return {guardian:{id:guardian.id,email,fullName:guardian.fullName,isActive:guardian.isActive},linked:ids.length};
    });
    return {...result,activationToken:secret,activationExpiresHours:secret?48:null,
      message:secret?'Tài khoản chưa kích hoạt. Chuyển riêng liên kết kích hoạt cho phụ huynh; hệ thống chưa tự gửi email.':'Đã liên kết thêm học sinh với tài khoản phụ huynh hiện có.'};
  }

  async unlinkGuardian(actor:AuthUser,linkId:string){
    const schoolId=this.guardianSchool(actor);
    const record=await this.prisma.studentGuardianLink.findFirst({where:{id:linkId,student:{schoolId}},select:{id:true}});
    if(!record)throw new NotFoundException('Không thấy liên kết trong trường được quản lý.');
    await this.prisma.studentGuardianLink.delete({where:{id:linkId}});
    return {success:true};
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
              wardId: school.wardId,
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

  /** Dữ liệu checklist của đúng bếp đăng nhập, không tin kitchenId do client gửi lên. */
  private kitchenTaskScope(actor:AuthUser,date:string,role:string,taskId?:string) {
    if (actor.role!==UserRole.CENTRAL_KITCHEN || !actor.kitchenId)
      throw new ForbiddenException("Chỉ tài khoản bếp trung tâm được cập nhật checklist.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new BadRequestException("Ngày không hợp lệ.");
    const serviceDate=new Date(date+'T00:00:00.000Z');
    if(Number.isNaN(serviceDate.getTime()) || serviceDate.toISOString().slice(0,10)!==date)
      throw new BadRequestException("Ngày không hợp lệ.");
    const tasks:Record<string,string[]>={
      manager:['manager-staff','manager-menu','manager-dispatch'],
      head_chef:['chef-menu','chef-prep','chef-batch'],
      prep:['prep-rice','prep-vegetable','prep-meat'],
      cook:['cook-main','cook-soup','cook-handover'],
      packing:['pack-label','pack-count','pack-handover'],
      dispatcher:['dispatch-vehicle','dispatch-portion','dispatch-event'],
      sanitation:['clean-start','clean-mid','clean-end'],
    };
    if(!Object.prototype.hasOwnProperty.call(tasks,role)|| (taskId!==undefined&&!tasks[role].includes(taskId)))
      throw new BadRequestException("Vai trò hoặc công việc không hợp lệ.");
    return {kitchenId:actor.kitchenId,serviceDate,role,taskId};
  }

  async readKitchenShiftTasks(actor:AuthUser,date:string,role:string) {
    const scope=this.kitchenTaskScope(actor,date,role);
    const rows=await this.prisma.kitchenShiftTask.findMany({
      where:{kitchenId:scope.kitchenId,serviceDate:scope.serviceDate,role:scope.role},
      select:{taskId:true,completed:true,updatedAt:true},
    });
    return rows;
  }

  async updateKitchenShiftTask(actor:AuthUser,date:string,role:string,taskId:string,body:{completed?:unknown}) {
    const scope=this.kitchenTaskScope(actor,date,role,taskId);
    if(typeof body?.completed!=='boolean')throw new BadRequestException("Trạng thái công việc phải đúng/sai.");
    return this.prisma.kitchenShiftTask.upsert({
      where:{kitchenId_serviceDate_role_taskId:{kitchenId:scope.kitchenId,serviceDate:scope.serviceDate,role,taskId}},
      create:{kitchenId:scope.kitchenId,serviceDate:scope.serviceDate,role,taskId,completed:body.completed,updatedById:actor.sub},
      update:{completed:body.completed,updatedById:actor.sub},
      select:{taskId:true,completed:true,updatedAt:true},
    });
  }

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
