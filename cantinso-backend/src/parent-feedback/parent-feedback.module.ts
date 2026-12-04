import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { ParentFeedbackService } from './parent-feedback.service';
import { ParentFeedbackController } from './parent-feedback.controller';
@Module({imports:[NotificationsModule],controllers:[ParentFeedbackController],providers:[ParentFeedbackService]})
export class ParentFeedbackModule {}
