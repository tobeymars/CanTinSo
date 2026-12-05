import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { canonicalQuantity } from './quantity-units';
import { uuid } from './supply-input-policy';

/** Scoped warehouse queries and minimum-stock persistence. Caller authorizes kitchen scope first. */
export async function listStockMinimums(prisma:PrismaService,kitchenId:string){
  return prisma.kitchenStockMinimum.findMany({
    where:{kitchenId},
    select:{ingredientId:true,minimumQty:true,ingredient:{select:{name:true,unit:true}}},
    orderBy:{ingredient:{name:'asc'}},
  });
}

export async function saveStockMinimum(prisma:PrismaService,kitchenId:string,ingredientId:string,body:any,actorId:string){
  if(!uuid(ingredientId))throw new BadRequestException('Nguyên liệu không hợp lệ.');
  const item=await prisma.ingredient.findUnique({where:{id:ingredientId},select:{id:true,unit:true}});
  if(!item)throw new NotFoundException('Không tìm thấy nguyên liệu.');
  const value=canonicalQuantity(body?.minimumQty,body?.unit,item.unit,{allowZero:true}).quantity;
  return prisma.kitchenStockMinimum.upsert({
    where:{kitchenId_ingredientId:{kitchenId,ingredientId}},
    create:{kitchenId,ingredientId,minimumQty:value,updatedById:actorId},
    update:{minimumQty:value,updatedById:actorId},
  });
}

export async function listInventoryLots(prisma:PrismaService,kitchenId:string){
  const lots=await prisma.inventoryLot.findMany({
    where:{kitchenId},
    include:{ingredient:{select:{id:true,name:true,unit:true}},supplier:{select:{id:true,name:true,contactName:true,phone:true}}},
    orderBy:{receivedAt:'desc'},
    take:500,
  });
  return lots.map(l=>({...l,quantity:Number(l.quantity),remainingQty:Number(l.remainingQty)}));
}
