import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lockedMealDemand } from './locked-serving-demand';

test('supervision reads two frozen servings even when menu plannedServings are zero',()=>{
  const demand=lockedMealDemand({snapshot:{
    totalSelected:2,
    items:[
      {revisionItemId:'option-a',servings:1},
      {revisionItemId:'option-b',servings:1},
      {revisionItemId:'option-c',servings:0},
    ],
    ingredients:[
      {ingredientId:'rice',name:'Gạo',quantity:20,unitCode:'g'},
      {ingredientId:'chicken',name:'Gà',quantity:30,unitCode:'g'},
    ],
  }});
  assert.equal(demand.locked,true);
  assert.equal(demand.servings,2);
  assert.deepEqual(demand.items.map(row=>row.servings),[1,1,0]);
  assert.equal(demand.ingredients[1]?.quantity,30);
});
test('unlocked menu has no officially confirmed serving count',()=>{
  assert.deepEqual(lockedMealDemand(null),{locked:false,servings:0,items:[],ingredients:[]});
});
test('saved locked totals are immutable independent of later menu edits',()=>{
  const snapshot={totalSelected:2,items:[{revisionItemId:'a',servings:2}],ingredients:[]};
  const frozen=lockedMealDemand({snapshot});
  assert.equal(frozen.servings,2);
  assert.equal(frozen.items[0]?.servings,2);
});
