import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';

/**
 * Parent/student linking bounded context.
 * Preserves the existing BGH scope, activation token lifecycle,
 * transactional registration and API return shapes.
 */
@Injectable()
export class GuardianManagementService {
  constructor(private readonly prisma: PrismaService) {}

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

}
