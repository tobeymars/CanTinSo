import { Body, Controller, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthUser } from '../common/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { ParentFeedbackService } from './parent-feedback.service';
import type { Response } from 'express';
@Controller('parent-feedback')
@UseGuards(JwtAuthGuard,RolesGuard)
export class ParentFeedbackController {
 constructor(private readonly service:ParentFeedbackService){}
 @Get('mine') @Roles('PARENT')
 mine(@CurrentUser() actor:AuthUser){return this.service.listParent(actor);}
 @Post() @Roles('PARENT')
 send(@CurrentUser() actor:AuthUser,@Body() body:{schoolId:string;kind:string;content:string;attachments:unknown}){
  return this.service.submit(actor,body);
 }
 @Get('school') @Roles('SCHOOL_ADMIN')
 school(@CurrentUser() actor:AuthUser){return this.service.listSchool(actor);}
 @Get('kitchen') @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
 kitchen(@CurrentUser() actor:AuthUser,@Query() query:{
  page?:string;pageSize?:string;schoolId?:string;kind?:string;status?:string;
  q?:string;from?:string;to?:string;
 }){return this.service.listKitchen(actor,query);}
 @Get('kitchen/:id') @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
 kitchenDetail(@CurrentUser() actor:AuthUser,@Param('id') id:string){
  return this.service.kitchenDetail(actor,id);
 }
 @Post('kitchen/:id/explanation') @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
 explainKitchen(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() body:unknown){
  return this.service.explainKitchen(actor,id,body);
 }
 @Get('explanations/:id/document') @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN','SCHOOL_ADMIN','UBND_ADMIN')
 async explanationDocument(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Res() response:Response){
  const file=await this.service.downloadExplanation(actor,id);
  response.setHeader('Content-Type',file.mimeType);
  response.setHeader('X-Content-Type-Options','nosniff');
  response.setHeader('Cache-Control','private, no-store');
  response.setHeader('Content-Disposition',`attachment; filename="giai-trinh.docx"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  response.send(file.fileData);
 }
 @Get('ward') @Roles('UBND_ADMIN')
 ward(@CurrentUser() actor:AuthUser,@Query() query:{
  page?:string;pageSize?:string;schoolId?:string;kind?:string;status?:string;
  q?:string;from?:string;to?:string;
 }){return this.service.listWard(actor,query);}
 @Get('ward/:id') @Roles('UBND_ADMIN')
 wardDetail(@CurrentUser() actor:AuthUser,@Param('id') id:string){
  return this.service.wardDetail(actor,id);
 }
 @Patch(':id/reply') @Roles('SCHOOL_ADMIN')
 reply(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() body:{reply:string}){
  return this.service.reply(actor,id,body?.reply);
 }
}
