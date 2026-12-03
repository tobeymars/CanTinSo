import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import { kitchenTaskScope } from './kitchen-shift-policy';

/** Kitchen shift checklist persistence; scope validation is a pure policy. */
@Injectable()
export class KitchenShiftTasksService {
  constructor(private readonly prisma: PrismaService) {}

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

}
