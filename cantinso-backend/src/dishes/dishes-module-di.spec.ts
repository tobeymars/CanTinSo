import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { DishesModule } from './dishes.module';
import { DishesController } from './dishes.controller';
import { DishesService } from './dishes.service';
import { AiDishSuggestionsService } from './ai-dish-suggestions.service';

test('DishesModule resolves the full controller dependency graph on startup', async () => {
  // Do not open a real database connection; this test checks Nest DI wiring.
  const testing = await Test.createTestingModule({
    imports: [PrismaModule, DishesModule],
  })
    .overrideProvider(PrismaService)
    .useValue({})
    .compile();

  try {
    const controller = testing.get(DishesController);
    assert.ok(controller instanceof DishesController);
    assert.ok(testing.get(DishesService) instanceof DishesService);
    assert.ok(testing.get(AiDishSuggestionsService) instanceof AiDishSuggestionsService);
  } finally {
    await testing.close();
  }
});
