import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthUser } from '../common/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { ParentFeedbackService } from './parent-feedback.service';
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
 @Patch(':id/reply') @Roles('SCHOOL_ADMIN')
 reply(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() body:{reply:string}){
  return this.service.reply(actor,id,body?.reply);
 }
}
