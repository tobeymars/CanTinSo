import { NotificationsModule } from '../notifications/notifications.module';
import { Module } from '@nestjs/common';
import { DishesController } from './dishes.controller';
import { DishesService } from './dishes.service';
import { DishApprovalService } from './dish-approval.service';

@Module({
  imports: [NotificationsModule],
  controllers: [DishesController],
  providers: [DishesService, DishApprovalService],
  exports: [DishesService],
})
export class DishesModule {}
