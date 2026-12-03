import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';

type NewNotice={recipientId:string;eventKey:string;kind:string;title:string;body:string;targetPath:string;schoolId?:string;kitchenId?:string};
@Injectable()
export class NotificationsService {
  private readonly logger=new Logger(NotificationsService.name);
  private readonly signal=new Subject<string>();
  constructor(private readonly prisma:PrismaService){}

  stream(recipientId:string):Observable<{data:{type:string}}> {
    return merge(
      this.signal.pipe(filter(id=>id===recipientId),map(()=>({data:{type:'changed'}}))),
      interval(25000).pipe(map(()=>({data:{type:'heartbeat'}}))),
    );
  }
  /**
   * Keep expiry notices available even without a cron worker:
   * the notification bell refreshes this inbox every 30 seconds, and opening
   * the notification panel also fetches it. Event keys are unique per lot,
   * expiry date and recipient, so repeated polling never spams the inbox.
   */
  private async syncExpiredKitchenLots(user: AuthUser) {
    if (!['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role)) return;
    try {
      // A school kitchen is owned by its school and may have an older staff
      // account that has schoolId but not an explicit kitchenId yet.
      const kitchenId = user.kitchenId ??
        (user.role === 'SCHOOL_KITCHEN' && user.schoolId
          ? (await this.prisma.kitchen.findFirst({
              where: { schoolId: user.schoolId, type: 'SCHOOL', isActive: true },
              select: { id: true },
            }))?.id
          : undefined);
      if (!kitchenId) return;
      // InventoryLot.expiryDate is a date-only column; compare against today's
      // Vietnam calendar date. A lot expires *after* its stated date ends.
      const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const expiredBefore = new Date(today + 'T00:00:00.000Z');
      const lots = await this.prisma.inventoryLot.findMany({
        where: {
          kitchenId,
          remainingQty: { gt: 0 },
          expiryDate: { lt: expiredBefore },
        },
        select: {
          id: true, lotCode: true, expiryDate: true,
          ingredient: { select: { name: true } },
        },
        take: 500,
        orderBy: { expiryDate: 'desc' },
      });
      if (!lots.length) return;
      const events = lots.map(lot => ({
        recipientId: user.sub,
        eventKey: 'inventory-lot-expired:' + lot.id + ':' +
          lot.expiryDate!.toISOString().slice(0, 10) + ':' + user.sub,
        kind: 'INVENTORY_LOT_EXPIRED',
        title: 'Lô nguyên liệu đã hết hạn',
        body: lot.ingredient.name + ' · Lô ' + lot.lotCode +
          ' · Hạn sử dụng ' + lot.expiryDate!.toLocaleDateString('vi-VN', { timeZone: 'UTC' }) +
          '. Còn tồn kho, không được xuất sử dụng; cần kiểm tra và xử lý theo quy trình.',
        targetPath: '/quan-ly-kho',
        kitchenId,
      }));
      const existing = await this.prisma.userNotification.findMany({
        where: { eventKey: { in: events.map(event => event.eventKey) } },
        select: { eventKey: true },
      });
      const known = new Set(existing.map(item => item.eventKey));
      await this.send(events.filter(event => !known.has(event.eventKey)));
    } catch (error) {
      this.logger.error('Could not check expired kitchen lots for notifications', error);
    }
  }

  async list(user:AuthUser,unreadOnly:boolean=false){
    await this.syncExpiredKitchenLots(user);
    const rows=await this.prisma.userNotification.findMany({
      where:{recipientId:user.sub,...(unreadOnly?{readAt:null}:{})},
      orderBy:{createdAt:'desc'},take:100,
      select:{id:true,kind:true,title:true,body:true,targetPath:true,schoolId:true,
        kitchenId:true,readAt:true,createdAt:true},
    });
    const unread=await this.prisma.userNotification.count({where:{recipientId:user.sub,readAt:null}});
    return {items:rows,unread};
  }
  async read(user:AuthUser,id:string){
    const changed=await this.prisma.userNotification.updateMany({
      where:{id,recipientId:user.sub,readAt:null},data:{readAt:new Date()},
    });
    if(!changed.count){
      const existing=await this.prisma.userNotification.findFirst({where:{id,recipientId:user.sub},select:{id:true}});
      if(!existing)throw new NotFoundException('Không tìm thấy thông báo.');
    }
    this.signal.next(user.sub);
    return {ok:true};
  }
  async readAll(user:AuthUser){
    await this.prisma.userNotification.updateMany({where:{recipientId:user.sub,readAt:null},data:{readAt:new Date()}});
    this.signal.next(user.sub);return {ok:true};
  }
  /** A failed notification must not roll back a successfully recorded business action. */
  async send(notices:NewNotice[]){
    if(!notices.length)return;
    const unique=[...new Map(notices.map(n=>[n.eventKey,n])).values()];
    try{
      await this.prisma.userNotification.createMany({data:unique,skipDuplicates:true});
      for(const id of new Set(unique.map(n=>n.recipientId)))this.signal.next(id);
    }catch(e){this.logger.error('Unable to record business notifications',e);}
  }
  async forSchool(eventKey:string,schoolId:string,kind:string,title:string,body:string,targetPath:string,excludeId:string,recipientRole:'SCHOOL_ADMIN'|'CENTRAL_KITCHEN'|'SCHOOL_KITCHEN'='SCHOOL_ADMIN'){
    try {
    const school=await this.prisma.school.findUnique({where:{id:schoolId},select:{id:true,name:true}});
    if(!school)return;
    let ids:string[]=[];
    if(recipientRole==='SCHOOL_ADMIN'){
      const rows=await this.prisma.user.findMany({where:{schoolId,role:'SCHOOL_ADMIN',isActive:true,id:{not:excludeId}},select:{id:true}});
      ids=rows.map(x=>x.id);
    }else{
      const kitchenIds=await this.prisma.kitchenSchoolAssignment.findMany({
        where:{schoolId,isActive:true,startsAt:{lte:new Date()},OR:[{endsAt:null},{endsAt:{gte:new Date()}}]},
        select:{kitchenId:true},
      });
      const onsite=await this.prisma.kitchen.findFirst({where:{schoolId,type:'SCHOOL',isActive:true},select:{id:true}});
      const kitchens=[...new Set([...kitchenIds.map(x=>x.kitchenId),...(onsite?[onsite.id]:[])])];
      const rows=await this.prisma.user.findMany({
        where:{kitchenId:{in:kitchens},role:{in:['CENTRAL_KITCHEN','SCHOOL_KITCHEN']},isActive:true,id:{not:excludeId}},
        select:{id:true},
      });
      ids=rows.map(x=>x.id);
    }
    await this.send(ids.map(recipientId=>({recipientId,eventKey:eventKey+':'+recipientId,
      kind,title,body:body+' · '+school.name,targetPath,schoolId})));
    } catch(error) {
      this.logger.error('Could not determine notification recipients',error);
    }
  }
}
