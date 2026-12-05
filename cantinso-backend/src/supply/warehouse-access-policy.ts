import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../common/current-user.decorator';

/** Authorization for a kitchen's *internal* warehouse, not its meal delivery data. */
export type WarehouseKitchenScope = {
  id: string;
  type: string;
  schoolId: string | null;
  wardId: string | null;
};

export function isWarehouseOperator(user: AuthUser): boolean {
  return user.role === 'CENTRAL_KITCHEN' || user.role === 'SCHOOL_KITCHEN';
}

/** Apply only after the kitchen has been resolved and confirmed active. */
export function assertWarehouseAccess(
  user: AuthUser,
  kitchen: WarehouseKitchenScope,
  write = false,
): void {
  if (write && !isWarehouseOperator(user))
    throw new ForbiddenException('Chỉ tài khoản bếp được ghi nhận kho.');

  if (isWarehouseOperator(user)) {
    if (!user.kitchenId || user.kitchenId !== kitchen.id)
      throw new ForbiddenException('Không thuộc bếp này.');
    return;
  }

  if (user.role === 'SCHOOL_ADMIN') {
    // A school may inspect its on-site kitchen inventory ONLY, never the
    // stock or suppliers of a central kitchen serving its students.
    if (!user.schoolId || kitchen.type !== 'SCHOOL' || kitchen.schoolId !== user.schoolId)
      throw new ForbiddenException('BGH chỉ được xem kho của bếp tại chính trường mình, không được truy cập kho bếp trung tâm.');
    return;
  }

  if (user.role === 'UBND_ADMIN') {
    if (!user.wardId || kitchen.wardId !== user.wardId)
      throw new ForbiddenException('Không thuộc địa bàn quản lý.');
    return;
  }

  throw new ForbiddenException();
}
