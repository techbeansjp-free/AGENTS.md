import {selectProducts, selectCategory, selectStock} from './db.mjs';

export async function listProducts() {
  const products = await selectProducts();
  const out = [];
  for (const p of products) {
    out.push({...p, category: await selectCategory(p.categoryId), stock: await selectStock(p.id)});
  }
  return out;
}
