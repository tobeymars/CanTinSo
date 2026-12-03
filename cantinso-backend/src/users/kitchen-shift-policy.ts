import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthUser } from '../common/current-user.decorator';

/**
 * Validates the kitchen shift checklist scope without querying or changing
 * persistence. A client's kitchen ID is never accepted: it comes from JWT.
 */
const TASKS_BY_ROLE: Readonly<Record<string, readonly string[]>> = Object.freeze({
  manager: ['manager-staff', 'manager-menu', 'manager-dispatch'],
  head_chef: ['chef-menu', 'chef-prep', 'chef-batch'],
  prep: ['prep-rice', 'prep-vegetable', 'prep-meat'],
  cook: ['cook-main', 'cook-soup', 'cook-handover'],
  packing: ['pack-label', 'pack-count', 'pack-handover'],
  dispatcher: ['dispatch-vehicle', 'dispatch-portion', 'dispatch-event'],
  sanitation: ['clean-start', 'clean-mid', 'clean-end'],
});

export function kitchenTaskScope(actor: AuthUser, date: string, role: string, taskId?: string) {
  if (actor.role !== UserRole.CENTRAL_KITCHEN || !actor.kitchenId) {
    throw new ForbiddenException('Chỉ tài khoản bếp trung tâm được cập nhật checklist.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new BadRequestException('Ngày không hợp lệ.');
  }
  const serviceDate = new Date(date + 'T00:00:00.000Z');
  if (Number.isNaN(serviceDate.getTime()) || serviceDate.toISOString().slice(0, 10) !== date) {
    throw new BadRequestException('Ngày không hợp lệ.');
  }
  if (!Object.prototype.hasOwnProperty.call(TASKS_BY_ROLE, role) ||
      (taskId !== undefined && !TASKS_BY_ROLE[role].includes(taskId))) {
    throw new BadRequestException('Vai trò hoặc công việc không hợp lệ.');
  }
  return { kitchenId: actor.kitchenId, serviceDate, role, taskId };
}
