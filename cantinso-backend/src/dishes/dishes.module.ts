import { NotificationsModule } from '../notifications/notifications.module';
import { Module } from '@nestjs/common';
import { DishesController } from './dishes.controller';
import { DishesService } from './dishes.service';
import { DishApprovalService } from './dish-approval.service';
import { DishNutritionService } from './dish-nutrition.service';
import { DishVersionService } from './dish-version.service';
import { AiDishSuggestionsService } from './ai-dish-suggestions.service';

@Module({
  imports: [NotificationsModule],
  controllers: [DishesController],
  providers: [DishesService, DishApprovalService, DishNutritionService, DishVersionService, AiDishSuggestionsService],
  exports: [DishesService],
})
export class DishesModule {}
