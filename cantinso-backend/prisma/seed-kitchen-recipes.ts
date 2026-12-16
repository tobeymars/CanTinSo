import { PrismaClient, Prisma } from '@prisma/client';

/**
 * Seed a few kitchen-owned REFERENCE recipes without modifying approved dishes.
 * Usage:
 *   npx tsx prisma/seed-kitchen-recipes.ts
 *   npx tsx prisma/seed-kitchen-recipes.ts --kitchen=YOUR_KITCHEN_CODE
 *   npx tsx prisma/seed-kitchen-recipes.ts --kitchen=YOUR_KITCHEN_CODE --apply
 * The default is dry-run. Never automatically chooses a kitchen or overwrites recipes.
 */
const prisma = new PrismaClient();
type Recipe = {
  name: string; description: string;
  mealType: 'BREAKFAST' | 'LUNCH' | 'SNACK';
  ageBand: 'GRADES_1_2';
  items: Array<[string, number]>;
};

const RECIPES: Recipe[] = [
  {
    name: 'Cơm gà rau củ và canh',
    description: 'Vo gạo, nấu cơm chín. Thịt gà làm sạch, hấp hoặc kho chín kỹ; cà rốt và cải ngọt nấu mềm, dùng kèm canh rau ngót. Điều chỉnh gia vị và độ mềm phù hợp với học sinh.',
    mealType: 'LUNCH', ageBand: 'GRADES_1_2',
    items: [['MOH3958-F002', 70], ['MOH3958-F078', 65], ['MOH3958-F031', 40], ['MOH3958-F049', 35], ['MOH3958-F044', 30]],
  },
  {
    name: 'Cơm cá basa sốt cà chua',
    description: 'Nấu cơm từ gạo tẻ. Cá basa phi lê kiểm tra kỹ xương, hấp hoặc áp chảo chín; nấu sốt cà chua, ăn cùng cải xanh. Kiểm soát dị ứng với cá.',
    mealType: 'LUNCH', ageBand: 'GRADES_1_2',
    items: [['MOH3958-F002', 70], ['MOH3958-F091', 95], ['MOH3958-F030', 65], ['MOH3958-F036', 55]],
  },
  {
    name: 'Cơm đậu phụ rau xanh',
    description: 'Nấu cơm. Đậu phụ cắt miếng, nấu chín cùng cà chua; bông cải xanh hấp chín, ăn kèm canh bí ngô. Kiểm tra dị ứng đậu nành.',
    mealType: 'LUNCH', ageBand: 'GRADES_1_2',
    items: [['MOH3958-F002', 70], ['MOH3958-F025', 100], ['MOH3958-F030', 45], ['MOH3958-F049', 60], ['MOH3958-F029', 55]],
  },
  {
    name: 'Cháo thịt nạc bí ngô',
    description: 'Gạo ninh nhừ thành cháo. Thịt lợn nạc băm nhỏ, nấu chín cùng bí ngô và cà rốt; điều chỉnh độ sánh theo khả năng ăn của học sinh.',
    mealType: 'BREAKFAST', ageBand: 'GRADES_1_2',
    items: [['MOH3958-F002', 55], ['MOH3958-F067', 50], ['MOH3958-F029', 55], ['MOH3958-F031', 25]],
  },
  {
    name: 'Sữa chua và chuối tiêu',
    description: 'Chia khẩu phần sữa chua bảo quản đúng nhiệt độ và chuối chín đã sơ chế; dùng như bữa xế. Kiểm tra dị ứng sữa và điều kiện bảo quản.',
    mealType: 'SNACK', ageBand: 'GRADES_1_2',
    items: [['MOH3958-F097', 100], ['MOH3958-F053', 70]],
  },
];

async function main() {
  const arg = process.argv.find(item => item.startsWith('--kitchen='));
  const target = arg?.slice('--kitchen='.length).trim();
  const apply = process.argv.includes('--apply');
  if (!target) {
    const kitchens = await prisma.kitchen.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true, type: true },
    });
    console.log('Chọn một Bếp, sau đó chạy với --kitchen=MÃ_BẾP và --apply:');
    for (const kitchen of kitchens) console.log(`${kitchen.code} | ${kitchen.name} | ${kitchen.type} | ${kitchen.id}`);
    return;
  }
  const kitchen = await prisma.kitchen.findFirst({
    where: { OR: [{ code: target }, ...( /^[0-9a-f-]{36}$/i.test(target) ? [{ id: target }] : [] )], isActive: true },
    select: { id: true, code: true, name: true },
  });
  if (!kitchen) throw new Error('Không tìm thấy Bếp đang hoạt động với mã được chọn.');
  const codes = [...new Set(RECIPES.flatMap(recipe => recipe.items.map(item => item[0])))];
  const ingredients = await prisma.ingredient.findMany({
    where: { code: { in: codes } }, select: { id: true, code: true, name: true },
  });
  const ingredientByCode = new Map(ingredients.map(item => [item.code, item]));
  const missing = codes.filter(code => !ingredientByCode.has(code));
  if (missing.length) throw new Error(`Thiếu mã nguyên liệu: ${missing.join(', ')}. Không ghi dữ liệu.`);
  console.log(`Bếp: ${kitchen.name} (${kitchen.code})`);
  console.log(`Chế độ: ${apply ? 'GHI DỮ LIỆU' : 'XEM TRƯỚC — chưa ghi dữ liệu'}`);
  for (const recipe of RECIPES) {
    const already = await prisma.kitchenRecipeTemplate.findFirst({
      where: { kitchenId: kitchen.id, name: recipe.name, mealType: recipe.mealType, ageBand: recipe.ageBand },
      select: { id: true },
    });
    if (already) {
      console.log(`BỎ QUA (đã có): ${recipe.name}`);
      continue;
    }
    const values = recipe.items.map(([code, quantity]) => {
      const ingredient = ingredientByCode.get(code)!;
      return { ingredientId: ingredient.id, quantity, unitCode: 'g' };
    });
    if (apply) await prisma.kitchenRecipeTemplate.create({
      data: { kitchenId: kitchen.id, name: recipe.name, description: recipe.description,
        mealType: recipe.mealType, ageBand: recipe.ageBand,
        ingredients: values as Prisma.InputJsonValue },
    });
    console.log(`${apply ? 'ĐÃ THÊM' : 'SẼ THÊM'}: ${recipe.name} (${recipe.mealType}, ${values.length} nguyên liệu)`);
  }
  console.log('Định lượng chỉ để tham khảo, cần kiểm tra và phê duyệt trước khi áp dụng thực tế.');
}
main().catch(error => { console.error(error); process.exitCode = 1 })
  .finally(async () => { await prisma.$disconnect(); });
