import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import { BadRequestException } from '@nestjs/common';
@Injectable()
export class AuthService {
 constructor(private prisma: PrismaService, private jwt: JwtService) {}
 async activateParent(token:string,password:string){
  if(!/^[a-f0-9]{64}$/.test(token)||typeof password!=='string'||password.length<8||password.length>100)
    throw new BadRequestException('Liên kết hoặc mật khẩu không hợp lệ.');
  const tokenHash=createHash('sha256').update(token).digest('hex');
  const entry=await this.prisma.parentActivationToken.findUnique({
    where:{tokenHash},include:{user:{select:{role:true}}},
  });
  if(!entry||entry.usedAt||entry.expiresAt<=new Date()||entry.user.role!=='PARENT')
    throw new BadRequestException('Liên kết kích hoạt đã hết hạn hoặc đã sử dụng.');
  const passwordHash=await bcrypt.hash(password,12);
  return this.prisma.$transaction(async tx=>{
    const consumed=await tx.parentActivationToken.updateMany({
      where:{id:entry.id,usedAt:null,expiresAt:{gt:new Date()}},data:{usedAt:new Date()},
    });
    if(consumed.count!==1)throw new BadRequestException('Liên kết đã được sử dụng.');
    await tx.user.update({where:{id:entry.userId},data:{passwordHash,isActive:true}});
    return {success:true,message:'Đã kích hoạt tài khoản. Bạn có thể đăng nhập.'};
  });
 }
 async changeOwnPassword(userId:string,currentPassword:string,newPassword:string){
  if(typeof newPassword!=='string'||newPassword.length<8||newPassword.length>100)
    throw new BadRequestException('Mật khẩu mới phải từ 8 đến 100 ký tự.');
  const user=await this.prisma.user.findUnique({where:{id:userId},select:{passwordHash:true,isActive:true}});
  if(!user?.isActive||typeof currentPassword!=='string'||!(await bcrypt.compare(currentPassword,user.passwordHash)))
    throw new BadRequestException('Mật khẩu hiện tại không đúng.');
  await this.prisma.user.update({where:{id:userId},data:{passwordHash:await bcrypt.hash(newPassword,12)}});
  return {success:true};
 }
 async parentChildren(userId:string){
  const user=await this.prisma.user.findUnique({where:{id:userId},select:{role:true,isActive:true}});
  if(!user?.isActive||user.role!=='PARENT')throw new BadRequestException('Chỉ tài khoản phụ huynh được xem học sinh liên kết.');
  return this.prisma.studentGuardianLink.findMany({
   where:{guardianId:userId,student:{status:'ACTIVE'}},
   select:{student:{select:{id:true,code:true,name:true,schoolId:true,
    school:{select:{id:true,name:true,address:true,
      onSiteKitchen:{select:{isActive:true}},
    }},classroom:{select:{name:true}}}}},
   orderBy:{verifiedAt:'asc'},
  }).then(rows=>rows.map(row=>({
     id:row.student.id,code:row.student.code,name:row.student.name,schoolId:row.student.schoolId,
     classroom:row.student.classroom,
     school:{id:row.student.school.id,name:row.student.school.name,
       address:row.student.school.address,mode:row.student.school.onSiteKitchen?.isActive?'ON_SITE':'CENTRAL_KITCHEN'},
   })));
 }
 async profile(id: string) {
  const user=await this.prisma.user.findUnique({
    where:{id},
    select:{id:true,email:true,fullName:true,role:true,schoolId:true,kitchenId:true,wardId:true,isActive:true},
  });
  if(!user?.isActive)throw new UnauthorizedException('Tài khoản không hoạt động');
  const {isActive,...profile}=user;
  return profile;
 }
 async login(email: string, password: string) {
  const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user || !user.isActive || !(await bcrypt.compare(password, user.passwordHash))) throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
  // Migrate legacy school-kitchen accounts after successful authentication.
  // CENTRAL assigned schools retain the receiving-staff workflow without kitchenId.
  let kitchenId = user.kitchenId;
  if (user.role === 'SCHOOL_KITCHEN' && user.schoolId && !kitchenId) {
    kitchenId = await this.prisma.$transaction(async tx => {
      const school = await tx.school.findUnique({
        where: { id: user.schoolId! },
        select: { id: true, name: true, wardId: true, address: true },
      });
      if (!school) return null;
      const centralAssigned = await tx.kitchenSchoolAssignment.findFirst({
        where: {
          schoolId: school.id, isActive: true, endsAt: null,
          kitchen: { type: 'CENTRAL', isActive: true },
        },
        select: { id: true },
      });
      if (centralAssigned) return null;
      const kitchen = await tx.kitchen.upsert({
        where: { schoolId: school.id },
        create: {
          code: 'SCHOOL-' + school.id, name: 'Bếp tại trường ' + school.name,
          type: 'SCHOOL', schoolId: school.id, wardId: school.wardId,
          address: school.address,
        },
        update: {},
        select: { id: true, type: true, isActive: true },
      });
      if (kitchen.type !== 'SCHOOL' || !kitchen.isActive) return null;
      await tx.user.updateMany({
        where: { id: user.id, schoolId: school.id, role: 'SCHOOL_KITCHEN', kitchenId: null },
        data: { kitchenId: kitchen.id },
      });
      return kitchen.id;
    });
  }
  const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role, schoolId: user.schoolId, kitchenId });
  return { accessToken, tokenType: 'Bearer', expiresIn: process.env.JWT_EXPIRES_IN ?? '8h', user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role, schoolId: user.schoolId, kitchenId } };
 }
}
