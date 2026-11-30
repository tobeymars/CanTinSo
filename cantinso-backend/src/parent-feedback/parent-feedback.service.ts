import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthUser } from '../common/current-user.decorator';

type Attachment={id:string;name:string;mimeType:'image/jpeg';size:number;dataUrl:string};
type NewFeedback={schoolId?:string;kind?:string;content?:string;attachments?:unknown};
@Injectable()
export class ParentFeedbackService {
 constructor(private readonly prisma:PrismaService,private readonly notifications:NotificationsService){}
 private requireRole(actor:AuthUser,role:UserRole){
  if(actor.role!==role)throw new ForbiddenException('Tài khoản không có quyền thực hiện thao tác.');
 }
 private async canSend(actor:AuthUser,schoolId:string){
  this.requireRole(actor,UserRole.PARENT);
  if(!/^[0-9a-f-]{36}$/i.test(schoolId))throw new BadRequestException('Trường không hợp lệ.');
  const link=await this.prisma.studentGuardianLink.findFirst({
   where:{guardianId:actor.sub,student:{schoolId,status:'ACTIVE'}},select:{id:true},
  });
  if(!link)throw new ForbiddenException('Bạn chưa được nhà trường xác minh quan hệ với học sinh tại trường này.');
 }
 private schoolOfAdmin(actor:AuthUser):string{
  this.requireRole(actor,UserRole.SCHOOL_ADMIN);
  if(!actor.schoolId)throw new ForbiddenException('Tài khoản BGH chưa được gán trường.');
  return actor.schoolId;
 }
 private validatePhotos(raw:unknown):Attachment[]{
  if(raw===undefined)return [];
  if(!Array.isArray(raw)||raw.length>3)throw new BadRequestException('Tối đa 3 ảnh.');
  let total=0;
  return raw.map((item:unknown)=>{
   if(!item||typeof item!=='object')throw new BadRequestException('Ảnh không hợp lệ.');
   const photo=item as Record<string,unknown>;
   if(typeof photo.id!=='string'||!/^[-0-9a-f]{36}$/i.test(photo.id)
    ||typeof photo.name!=='string'||photo.name.length>180
    ||photo.mimeType!=='image/jpeg'||typeof photo.size!=='number'
    ||!Number.isInteger(photo.size)||photo.size<=0||photo.size>5*1024*1024
    ||typeof photo.dataUrl!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo.dataUrl))
    throw new BadRequestException('Ảnh đính kèm không đúng định dạng JPEG.');
   const encoded=photo.dataUrl.slice('data:image/jpeg;base64,'.length);
   const bytes=Buffer.from(encoded,'base64');
   if(!bytes.length||bytes.length!==photo.size||bytes.length>5*1024*1024
     ||bytes[0]!==0xff||bytes[1]!==0xd8||bytes[bytes.length-2]!==0xff||bytes[bytes.length-1]!==0xd9)
    throw new BadRequestException('Ảnh JPEG không hợp lệ.');
   total+=bytes.length;
   if(total>8*1024*1024)throw new BadRequestException('Tổng dung lượng ảnh vượt quá 8 MB.');
   return {id:photo.id,name:photo.name,mimeType:'image/jpeg',size:photo.size,dataUrl:photo.dataUrl} as Attachment;
  });
 }
 private static present(record:{
  id:string;schoolId:string;kind:string;content:string;attachments:Prisma.JsonValue;
  status:string;reply:string|null;createdAt:Date;repliedAt:Date|null;
 }){
  const attachments=Array.isArray(record.attachments)?record.attachments:[];
  return {...record,attachments};
 }
 async submit(actor:AuthUser,data:NewFeedback){
  const schoolId=typeof data?.schoolId==='string'?data.schoolId:'';
  await this.canSend(actor,schoolId);
  const kind=data?.kind;
  const content=typeof data?.content==='string'?data.content.trim():'';
  if(!['MENU_SUGGESTION','MEAL_QUALITY_REPORT'].includes(kind??''))
   throw new BadRequestException('Loại ý kiến không hợp lệ.');
  if(content.length<10||content.length>3000)throw new BadRequestException('Nội dung cần từ 10 đến 3.000 ký tự.');
  const attachments=this.validatePhotos(data?.attachments);
  const record=await this.prisma.parentSchoolFeedback.create({
   data:{schoolId,parentId:actor.sub,kind:kind!,content,attachments:attachments as unknown as Prisma.InputJsonValue},
  });
  await this.notifications.forSchool('parent-feedback:'+record.id,schoolId,'PARENT_FEEDBACK',
   'Phụ huynh gửi ý kiến mới','Nhà trường có ý kiến mới cần tiếp nhận và phản hồi.',
   '/phan-anh',actor.sub,'SCHOOL_ADMIN');
  return ParentFeedbackService.present(record);
 }
 async listParent(actor:AuthUser){
  this.requireRole(actor,UserRole.PARENT);
  const records=await this.prisma.parentSchoolFeedback.findMany({
   where:{parentId:actor.sub},orderBy:{createdAt:'desc'},take:100,
  });
  return records.map(ParentFeedbackService.present);
 }
 async listSchool(actor:AuthUser){
  const schoolId=this.schoolOfAdmin(actor);
  const records=await this.prisma.parentSchoolFeedback.findMany({
   where:{schoolId},orderBy:{createdAt:'desc'},take:150,
  });
  return records.map(ParentFeedbackService.present);
 }
 async reply(actor:AuthUser,id:string,text:unknown){
  const schoolId=this.schoolOfAdmin(actor);
  const reply=typeof text==='string'?text.trim():'';
  if(reply.length<5||reply.length>3000)throw new BadRequestException('Phản hồi phải từ 5 đến 3.000 ký tự.');
  const changed=await this.prisma.parentSchoolFeedback.updateMany({
   where:{id,schoolId,status:'RECEIVED'},
   data:{reply,status:'REPLIED',repliedAt:new Date(),repliedById:actor.sub},
  });
  if(changed.count!==1)throw new NotFoundException('Ý kiến không tồn tại, đã phản hồi hoặc không thuộc trường.');
  const record=await this.prisma.parentSchoolFeedback.findUniqueOrThrow({where:{id}});
  await this.notifications.send([{
   eventKey:'parent-feedback-replied:'+id+':'+record.parentId,
   recipientId:record.parentId,schoolId,kind:'PARENT_FEEDBACK_REPLY',
   title:'Nhà trường đã phản hồi ý kiến',
   body:'Ý kiến của bạn đã có phản hồi từ Ban Giám hiệu.',
   targetPath:'/phan-anh',
  }]);
  return ParentFeedbackService.present(record);
 }
}
