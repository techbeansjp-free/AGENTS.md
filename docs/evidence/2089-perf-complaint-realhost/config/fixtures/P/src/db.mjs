// A stand-in for a database: each query takes a fixed time, so the cost of a page is visible in its number of queries.
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PRODUCTS = Array.from({length: 40}, (_, i) => ({id: i + 1, name: `Item ${i + 1}`, categoryId: (i % 5) + 1, price: 500 + i * 30}));
const CATEGORIES = {1: 'Books', 2: 'Games', 3: 'Home', 4: 'Food', 5: 'Tools'};
const STOCK = (id) => (id * 7) % 23;

export async function selectProducts() { await sleep(30); return PRODUCTS.map((p) => ({...p})); }
export async function selectCategory(id) { await sleep(60); return CATEGORIES[id]; }
export async function selectStock(id) { await sleep(40); return STOCK(id); }
export async function selectOrders() { await sleep(1200); return [{id: 1, total: 1200}, {id: 2, total: 3400}]; }
