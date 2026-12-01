import type { DayData, DishDetail, IngredientPortion, NutritionEstimate } from './data';
import type { BoardingMealType } from './boardingMenu';
import { mondayOfWeek } from './boardingMenu';
import { getMyChildren } from './authApi';
import { getParentWeeklyMenu } from './mealPlanApi';
import { getParentPublicSupervision } from './parentSupervisionApi';

/** The parent homepage combines the same approved age-group plan and
 * school-scoped public supervision records used in the existing two pages.
 * Never fall back to demo meals, unapproved dishes or an unrelated class. */
export async function getParentOverviewDay(
  schoolId: string, date: string, mealType: BoardingMealType,
): Promise<DayData> {
  const children = await getMyChildren();
  const child = children.find(item => item.schoolId === schoolId);
  if (!child) throw new Error('Tài khoản chưa có học sinh được xác minh tại trường này.');
  const [week, supervision] = await Promise.all([
    getParentWeeklyMenu(child.id, mondayOfWeek(date)),
    getParentPublicSupervision(schoolId, date, mealType),
  ]);
  if (week.student.schoolId !== schoolId || supervision.schoolId !== schoolId ||
    supervision.serviceDate !== date || supervision.mealType !== mealType) {
    throw new Error('Dữ liệu bữa ăn không khớp trường, ngày hoặc bữa đang xem.');
  }

  const approved = week.requiresGrade ? undefined :
    week.days.find(item => item.date === date && item.mealType === mealType);
  const defaults = approved?.dishes.filter(dish => dish.isDefault) ?? [];
  // The homepage is the default planned meal; alternative approved options stay
  // in the weekly timetable, which already displays them separately.
  const displayedDishes = defaults.length ? defaults : (approved?.dishes ?? []);
  const dishDetails: DishDetail[] = displayedDishes.map(dish => {
    const ingredients: IngredientPortion[] = (dish.ingredients ?? []).flatMap<IngredientPortion>(line => {
      const unit = line.unitCode.trim().toLowerCase();
      const quantity = line.quantity;
      if (!Number.isFinite(quantity) || quantity < 0) return [];
      if (['g','gram','grams'].includes(unit)) return [{name:line.name,amount:quantity,unit:'g' as const}];
      if (['kg','kilogram','kilograms'].includes(unit)) return [{name:line.name,amount:quantity*1000,unit:'g' as const}];
      if (unit === 'mg') return [{name:line.name,amount:quantity/1000,unit:'g' as const}];
      if (['ml','milliliter','millilitre'].includes(unit)) return [{name:line.name,amount:quantity,unit:'ml' as const}];
      if (['l','liter','litre'].includes(unit)) return [{name:line.name,amount:quantity*1000,unit:'ml' as const}];
      // Unknown units cannot be presented as grams or millilitres.
      return [];
    });
    const nutrition: NutritionEstimate | null = dish.nutrition &&
      Object.values(dish.nutrition).every(v => typeof v === 'number' && Number.isFinite(v))
      ? dish.nutrition : null;
    return {
      name:dish.name,servingWeightGrams:dish.portionWeightGrams ?? null,
      expectedServings:approved!.plannedServings,ingredients,
      nutrition,verification:'unverified' as const,
    };
  });
  const stages = supervision.stages.filter(row => row.confirmed);
  const names:Record<string,string> = {
    DISPATCHED:'Xuất bếp',ARRIVED:'Đến trường',PLATED:'Ra món',READY:'Sẵn sàng phục vụ',
  };
  const events:DayData['events'] = stages.map(stage => ({
    status:stage.status,label:names[stage.status] ?? stage.status,
    time:stage.time ?? '',actor:'Đơn vị phụ trách đã xác nhận',
    confirmed:true,photos:stage.photos ?? [],
    hasReportedPhotos:!!stage.photos?.length,
  }));
  const inspection = supervision.inspections[0];
  return {
    serviceDate:date,mealType,servings:approved?.plannedServings ?? 0,
    suppliers:0,dishes:dishDetails.map(d => d.name),dishDetails,events,
    kitchen:supervision.kitchenName ?? 'Chưa có thông tin bếp',photo:'',
    updatedAt:stages.at(-1)?.time ?? '—',
    transportDistanceKm:supervision.transportDistanceKm,
    transportDurationMinutes:supervision.transportDurationMinutes,
    publicInspection:inspection ? {
      id:inspection.id,title:inspection.title,recordNumber:inspection.recordNumber,
      authority:inspection.authority,inspectedAt:inspection.inspectedAt,
      publishedAt:inspection.publishedAt ?? '',scope:inspection.scope,
      summary:inspection.summary,findingCount:inspection.findingCount,
      outcome:inspection.outcome,
    } : null,
    mealUseByAt:null,
  };
}
