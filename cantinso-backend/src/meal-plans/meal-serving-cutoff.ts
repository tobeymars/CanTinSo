/**
 * CanTinSo weekly booking policy: Saturday at 20:00 Asia/Ho_Chi_Minh
 * for the entire following Monday–Sunday service week.
 * Dates are Prisma @db.Date UTC-midnight calendar values, NOT instants.
 */
export function mealChoiceDeadline(serviceDate: Date): Date {
  const day = new Date(Date.UTC(
    serviceDate.getUTCFullYear(), serviceDate.getUTCMonth(), serviceDate.getUTCDate(),
  ));
  // Monday = 0, Sunday = 6. Go to the Monday of the service week.
  const daysSinceMonday = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - daysSinceMonday - 2); // preceding Saturday
  day.setUTCHours(13, 0, 0, 0); // 20:00 ICT, UTC+7
  return day;
}
export const canChangeMealChoice = (serviceDate: Date, now = new Date()) =>
  now.getTime() < mealChoiceDeadline(serviceDate).getTime();
