import {defaultPrices} from '../public/pricing.js';

export async function readPrices(db) {
 const saved = await db.get('SELECT * FROM booking_prices WHERE id=?',1);
 return saved ? JSON.parse(saved.prices) : {all:defaultPrices,byDevice:{}};
}
