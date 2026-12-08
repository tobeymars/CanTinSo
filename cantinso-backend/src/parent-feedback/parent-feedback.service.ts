import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthUser } from '../common/current-user.decorator';

type Attachment={id:string;name:string;mimeType:'image/jpeg';size:number;dataUrl:string};
type NewFeedback={schoolId?:string;kind?:string;content?:string;attachments?:unknown};

function parsePositiveInteger(input:string|undefined,defaultValue:number,max:number){
 if(!input)return defaultValue;
 if(!/^\d+$/.test(input))throw new BadRequestException('Thông số phân trang không hợp lệ.');
 const value=Number(input);
 if(!Number.isSafeInteger(value)||value<1||value>max)
  throw new BadRequestException('Thông số phân trang ngoài giới hạn.');
 return value;
}
function parseLocalDay(raw:string|undefined,exclusiveEnd:boolean):Date|undefined{
 if(!raw)return undefined;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))
  throw new BadRequestException('Ngày lọc không hợp lệ.');
 const date=new Date(raw+'T00:00:00.000Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==raw)
  throw new BadRequestException('Ngày lọc không hợp lệ.');
 // Local calendar days are Asia/Ho_Chi_Minh (UTC+07:00).
 return new Date(date.getTime()+((exclusiveEnd?24:0)-7)*3600000);
}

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
  if(kind==='MEAL_QUALITY_REPORT'){
   await this.notifications.forSchool('parent-feedback-kitchen:'+record.id,schoolId,
    'PARENT_FEEDBACK_KITCHEN','Có phản ánh về chất lượng bữa ăn',
    'Có phản ánh liên quan đến hoạt động bữa ăn của trường đang phục vụ; bếp có thể kiểm tra và gửi giải trình nghiệp vụ.',
    '/phan-anh',actor.sub,'CENTRAL_KITCHEN');
  }
  return ParentFeedbackService.present(record);
 }

 /** Kitchen receives only feedback for schools that it currently serves.
  * It cannot change parent feedback status or reply to the parent. */
 private async kitchenScope(actor:AuthUser) {
  if(actor.role!==UserRole.CENTRAL_KITCHEN&&actor.role!==UserRole.SCHOOL_KITCHEN)
   throw new ForbiddenException('Chỉ tài khoản bếp mới được sử dụng.');
  const kitchen=await this.prisma.kitchen.findFirst({
   where:{
    isActive:true,
    ...(actor.role===UserRole.CENTRAL_KITCHEN?{type:'CENTRAL'}:{type:'SCHOOL'}),
    OR:[
     ...(actor.kitchenId?[{id:actor.kitchenId}]:[]),
     ...(actor.role===UserRole.SCHOOL_KITCHEN&&actor.schoolId?[{schoolId:actor.schoolId}]:[]),
    ],
   },
   select:{id:true,name:true,schoolId:true,type:true},
  });
  if(!kitchen)throw new ForbiddenException('Chưa xác định được bếp đang quản lý.');
  let schoolIds:string[]=[];
  if(kitchen.type==='SCHOOL'){
   if(!kitchen.schoolId || (actor.schoolId&&actor.schoolId!==kitchen.schoolId))
    throw new ForbiddenException('Bếp tại trường chưa được liên kết đúng trường.');
   schoolIds=[kitchen.schoolId];
  }else{
   const now=new Date();
   const assignments=await this.prisma.kitchenSchoolAssignment.findMany({
    where:{kitchenId:kitchen.id,isActive:true,startsAt:{lte:now},
     OR:[{endsAt:null},{endsAt:{gte:now}}]},
    select:{schoolId:true},
   });
   schoolIds=assignments.map(row=>row.schoolId);
  }
  return {kitchen,schoolIds};
 }
 async listKitchen(actor:AuthUser,filters:{
  page?:string;pageSize?:string;schoolId?:string;kind?:string;status?:string;q?:string;from?:string;to?:string;
 }){
  const {kitchen,schoolIds}=await this.kitchenScope(actor);
  const page=parsePositiveInteger(filters.page,1,100000);
  const pageSize=parsePositiveInteger(filters.pageSize,10,50);
  const schoolId=filters.schoolId?.trim()||'';
  if(schoolId&&!schoolIds.includes(schoolId))throw new ForbiddenException('Trường không do bếp phục vụ.');
  const kind=filters.kind?.trim()||'';
  if(kind&&!['MENU_SUGGESTION','MEAL_QUALITY_REPORT'].includes(kind))
   throw new BadRequestException('Loại ý kiến không hợp lệ.');
  const status=filters.status?.trim()||'';
  if(status&&!['RECEIVED','REPLIED'].includes(status))
   throw new BadRequestException('Trạng thái không hợp lệ.');
  const q=filters.q?.trim()??'';
  if(q.length>120)throw new BadRequestException('Từ khóa tìm kiếm quá dài.');
  const from=parseLocalDay(filters.from,false),to=parseLocalDay(filters.to,true);
  if(from&&to&&from>=to)throw new BadRequestException('Khoảng ngày không hợp lệ.');
  const where:Prisma.ParentSchoolFeedbackWhereInput={
   schoolId:{in:schoolId?[schoolId]:schoolIds},
   ...(kind?{kind}:{}),...(status?{status}:{}),
   ...(q?{OR:[{content:{contains:q,mode:'insensitive'}},
     {school:{name:{contains:q,mode:'insensitive'}}}]}:{}),
   ...(from||to?{createdAt:{...(from?{gte:from}:{}),...(to?{lt:to}:{})}}:{}),
  };
  const [total,received,replied,schools,records]=await this.prisma.$transaction([
   this.prisma.parentSchoolFeedback.count({where}),
   this.prisma.parentSchoolFeedback.count({where:{...where,status:'RECEIVED'}}),
   this.prisma.parentSchoolFeedback.count({where:{...where,status:'REPLIED'}}),
   this.prisma.school.findMany({where:{id:{in:schoolIds}},select:{id:true,name:true},orderBy:{name:'asc'}}),
   this.prisma.parentSchoolFeedback.findMany({
    where,orderBy:[{createdAt:'desc'},{id:'desc'}],
    skip:(page-1)*pageSize,take:pageSize,
    select:{id:true,schoolId:true,kind:true,content:true,status:true,createdAt:true,
     repliedAt:true,reply:true,school:{select:{name:true}},
     kitchenExplanations:{where:{kitchenId:kitchen.id},select:{id:true}}},
   }),
  ]);
  return {kitchen:{id:kitchen.id,name:kitchen.name},schools,total,received,replied,page,pageSize,
   pages:Math.max(1,Math.ceil(total/pageSize)),
   items:records.map(row=>({id:row.id,schoolId:row.schoolId,schoolName:row.school.name,
    kind:row.kind,content:row.content,status:row.status,
    createdAt:row.createdAt,repliedAt:row.repliedAt,reply:row.reply,
    explained:row.kitchenExplanations.length>0}))};
 }
 async kitchenDetail(actor:AuthUser,id:string){
  const {kitchen,schoolIds}=await this.kitchenScope(actor);
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new BadRequestException('Mã phản ánh không hợp lệ.');
  const row=await this.prisma.parentSchoolFeedback.findFirst({
   where:{id,schoolId:{in:schoolIds}},
   select:{
    id:true,schoolId:true,kind:true,content:true,status:true,createdAt:true,
    repliedAt:true,reply:true,school:{select:{name:true}},
    kitchenExplanations:{
     where:{kitchenId:kitchen.id},
     select:{
      id:true,content:true,fileName:true,fileSize:true,createdAt:true,
      kitchen:{select:{name:true}},
      author:{select:{fullName:true}},
     },
    },
   },
  });
  if(!row)throw new NotFoundException('Phản ánh không thuộc trường bếp đang phục vụ.');
  return {id:row.id,schoolId:row.schoolId,schoolName:row.school.name,
   kind:row.kind,content:row.content,status:row.status,createdAt:row.createdAt,
   repliedAt:row.repliedAt,reply:row.reply,explanation:row.kitchenExplanations[0]??null};
 }
 private explainDocument(input:unknown){
  if(!input||typeof input!=='object')throw new BadRequestException('Vui lòng đính kèm tệp Word.');
  const data=input as Record<string,unknown>;
  const content=typeof data.note==='string'?data.note.trim():'';
  if(content.length>500)throw new BadRequestException('Ghi chú tối đa 500 ký tự.');
  const fileName=typeof data.fileName==='string'?data.fileName.trim():'';
  if(fileName.length<6||fileName.length>180||!/^([^\\/\u0000-\u001f]+)\.docx$/i.test(fileName))
   throw new BadRequestException('Chỉ hỗ trợ tệp Word .docx, tên tệp tối đa 180 ký tự.');
  const fileBase64=data.fileBase64;
  if(typeof fileBase64!=='string'||!fileBase64||fileBase64.length>4_200_000
    ||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(fileBase64))
   throw new BadRequestException('Dữ liệu tệp Word không hợp lệ hoặc vượt quá 3 MB.');
  const bytes=Buffer.from(fileBase64,'base64');
  if(!bytes.length||bytes.length>3*1024*1024||bytes[0]!==0x50||bytes[1]!==0x4b
    ||bytes[2]!==0x03||bytes[3]!==0x04
    ||!bytes.includes(Buffer.from('[Content_Types].xml'))
    ||!bytes.includes(Buffer.from('word/document.xml'))
    ||bytes.includes(Buffer.from('vbaProject.bin')))
   throw new BadRequestException('Tệp phải là tài liệu Word .docx không chứa macro, tối đa 3 MB.');
  return {content,fileName,fileData:bytes,fileMime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',fileSize:bytes.length};
 }
 async downloadExplanation(actor:AuthUser,id:string){
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new BadRequestException('Mã giải trình không hợp lệ.');
  const record=await this.prisma.kitchenFeedbackExplanation.findUnique({
   where:{id},select:{id:true,kitchenId:true,schoolId:true,fileData:true,fileName:true,fileMime:true},
  });
  if(!record||!record.fileData||!record.fileName)throw new NotFoundException('Không tìm thấy tệp Word giải trình.');
  if(actor.role===UserRole.SCHOOL_ADMIN){
   if(!actor.schoolId||actor.schoolId!==record.schoolId)throw new ForbiddenException('Không có quyền xem văn bản.');
  }else if(actor.role===UserRole.UBND_ADMIN){
   if(!actor.wardId)throw new ForbiddenException('Tài khoản chưa được gán địa bàn.');
   const school=await this.prisma.school.findFirst({
    where:{id:record.schoolId,wardId:actor.wardId},select:{id:true},
   });
   if(!school)throw new ForbiddenException('Văn bản không thuộc phường quản lý.');
  }else if(actor.role===UserRole.CENTRAL_KITCHEN||actor.role===UserRole.SCHOOL_KITCHEN){
   const {kitchen,schoolIds}=await this.kitchenScope(actor);
   if(kitchen.id!==record.kitchenId||!schoolIds.includes(record.schoolId))
    throw new ForbiddenException('Văn bản không thuộc phạm vi bếp.');
  }else throw new ForbiddenException('Tài khoản không có quyền tải văn bản.');
  return {fileName:record.fileName,fileData:Buffer.from(record.fileData),mimeType:record.fileMime!};
 }
 async explainKitchen(actor:AuthUser,id:string,input:unknown){
  const {kitchen,schoolIds}=await this.kitchenScope(actor);
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new BadRequestException('Mã phản ánh không hợp lệ.');
  const {content,fileName,fileData,fileMime,fileSize}=this.explainDocument(input);
  const record=await this.prisma.parentSchoolFeedback.findFirst({
   where:{id,schoolId:{in:schoolIds}},select:{id:true,schoolId:true},
  });
  if(!record)throw new NotFoundException('Phản ánh không thuộc trường bếp đang phục vụ.');
  try{
   await this.prisma.kitchenFeedbackExplanation.create({
    data:{feedbackId:id,schoolId:record.schoolId,kitchenId:kitchen.id,
     authorId:actor.sub,content,fileName,fileData,fileMime,fileSize},
   });
  }catch(error){
   if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')
    throw new ConflictException('Bếp đã gửi giải trình cho phản ánh này. Nội dung đã được lưu trong hồ sơ.');
   throw error;
  }
  await this.notifications.forSchool('kitchen-feedback-explanation:'+id+':'+kitchen.id,
   record.schoolId,'KITCHEN_FEEDBACK_EXPLANATION','Bếp đã gửi giải trình phản ánh',
   'Có giải trình nghiệp vụ từ bếp '+kitchen.name+' để BGH xem xét.',
   '/phan-anh',actor.sub,'SCHOOL_ADMIN');
  return this.kitchenDetail(actor,id);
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
   include:{kitchenExplanations:{
    select:{id:true,content:true,fileName:true,fileSize:true,createdAt:true,
     kitchen:{select:{name:true}},author:{select:{fullName:true}}},
    orderBy:{createdAt:'asc'},
   }},
  });
  return records.map(record=>({...ParentFeedbackService.present(record),
   kitchenExplanations:record.kitchenExplanations}));
 }

 /** UBND oversight: ward-scoped, read-only feedback with server-side pagination.
  * Names of parents are deliberately not exposed to ward-wide listings.
  */
 async listWard(actor:AuthUser,filters:{
  page?:string;pageSize?:string;schoolId?:string;kind?:string;status?:string;
  q?:string;from?:string;to?:string;
 }){
  this.requireRole(actor,UserRole.UBND_ADMIN);
  if(!actor.wardId)throw new ForbiddenException('Tài khoản UBND chưa có phường quản lý.');
  const page=parsePositiveInteger(filters.page,1,100000);
  const pageSize=parsePositiveInteger(filters.pageSize,10,50);
  const schoolId=filters.schoolId?.trim()||'';
  if(schoolId && !/^[0-9a-f-]{36}$/i.test(schoolId))
   throw new BadRequestException('Mã trường không hợp lệ.');
  const kind=filters.kind?.trim()||'';
  if(kind&&!['MENU_SUGGESTION','MEAL_QUALITY_REPORT'].includes(kind))
   throw new BadRequestException('Loại phản ánh không hợp lệ.');
  const status=filters.status?.trim()||'';
  if(status&&!['RECEIVED','REPLIED'].includes(status))
   throw new BadRequestException('Trạng thái phản ánh không hợp lệ.');
  const q=filters.q?.trim()??'';
  if(q.length>120)throw new BadRequestException('Từ khóa tìm kiếm quá dài.');
  const from=parseLocalDay(filters.from,false);
  const to=parseLocalDay(filters.to,true);
  if(from&&to&&from>to)throw new BadRequestException('Khoảng ngày không hợp lệ.');
  const scope:Prisma.ParentSchoolFeedbackWhereInput={
   school:{wardId:actor.wardId},
   ...(schoolId?{schoolId}:{}),
   ...(kind?{kind}:{}),
   ...(status?{status}:{}),
   ...(q?{OR:[{content:{contains:q,mode:'insensitive'}},{school:{name:{contains:q,mode:'insensitive'},wardId:actor.wardId}}]}:{}),
   ...(from||to?{createdAt:{...(from?{gte:from}:{}),...(to?{lt:to}:{})}}:{}),
  };
  const [schools,total,received,replied,records]=await this.prisma.$transaction([
   this.prisma.school.findMany({where:{wardId:actor.wardId},select:{id:true,name:true},orderBy:{name:'asc'}}),
   this.prisma.parentSchoolFeedback.count({where:scope}),
   this.prisma.parentSchoolFeedback.count({where:{...scope,status:'RECEIVED'}}),
   this.prisma.parentSchoolFeedback.count({where:{...scope,status:'REPLIED'}}),
   this.prisma.parentSchoolFeedback.findMany({
    where:scope,orderBy:[{createdAt:'desc'},{id:'desc'}],
    skip:(page-1)*pageSize,take:pageSize,
    select:{id:true,schoolId:true,kind:true,content:true,status:true,
     createdAt:true,repliedAt:true,reply:true,
     school:{select:{name:true}},
     // Do not transfer embedded JPEG blobs in paginated list.
     attachments:true},
   }),
  ]);
  const items=records.map(row=>({
   id:row.id,schoolId:row.schoolId,schoolName:row.school.name,
   kind:row.kind,content:row.content,status:row.status,createdAt:row.createdAt,
   repliedAt:row.repliedAt,reply:row.reply,
   attachmentCount:Array.isArray(row.attachments)?row.attachments.length:0,
  }));
  return {items,schools,total,received,replied,page,pageSize,pages:Math.max(1,Math.ceil(total/pageSize))};
 }
 async wardDetail(actor:AuthUser,id:string){
  this.requireRole(actor,UserRole.UBND_ADMIN);
  if(!actor.wardId)throw new ForbiddenException('Tài khoản UBND chưa có phường quản lý.');
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new BadRequestException('Mã phản ánh không hợp lệ.');
  const record=await this.prisma.parentSchoolFeedback.findFirst({
   where:{id,school:{wardId:actor.wardId}},
   select:{id:true,schoolId:true,kind:true,content:true,attachments:true,
    status:true,reply:true,createdAt:true,repliedAt:true,school:{select:{name:true}}},
  });
  if(!record)throw new NotFoundException('Không tìm thấy phản ánh trong phường quản lý.');
  return {id:record.id,schoolId:record.schoolId,schoolName:record.school.name,
   kind:record.kind,content:record.content,status:record.status,
   reply:record.reply,createdAt:record.createdAt,repliedAt:record.repliedAt,
   attachments:Array.isArray(record.attachments)?record.attachments:[],
   kitchenExplanations:await this.prisma.kitchenFeedbackExplanation.findMany({
    where:{feedbackId:id,school:{wardId:actor.wardId}},
    select:{id:true,content:true,fileName:true,fileSize:true,createdAt:true,
     kitchen:{select:{name:true}},author:{select:{fullName:true}}},
    orderBy:{createdAt:'asc'},
   })};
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
