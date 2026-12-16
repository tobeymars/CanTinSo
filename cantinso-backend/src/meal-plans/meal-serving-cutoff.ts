/**
 * Deadline policy for school menu orders.
 * 15:00 Asia/Ho_Chi_Minh on the previous working day.
 * Monday and weekend services close on Friday. This is an application policy,
 * not a claimed statutory deadline.
 */
export function mealChoiceDeadline(serviceDate: Date): Date {
  const day = new Date(Date.UTC(serviceDate.getUTCFullYear(), serviceDate.getUTCMonth(), serviceDate.getUTCDate()));
  do {
    day.setUTCDate(day.getUTCDate() - 1);
  } while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
  day.setUTCHours(8, 0, 0, 0); // 15:00 UTC+07:00
  return day;
}
export const canChangeMealChoice = (serviceDate: Date, now = new Date()) =>
  now.getTime() < mealChoiceDeadline(serviceDate).getTime();
