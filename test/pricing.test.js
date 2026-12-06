import assert from 'node:assert/strict';
import test from 'node:test';
import {bookingPrice, defaultPrices, sessionBill, stationPrices} from '../public/pricing.js';

test('PC packages apply by exact duration, with independent overrides and PS5 fallback', () => {
 const pc = {id:1,kind:'PC'};
 const other = {id:2,kind:'PC'};
 const ps5 = {id:3,kind:'PS5'};
 const config = {all:defaultPrices,byDevice:{1:{...defaultPrices,30:120,120:260}}};

 assert.deepEqual([15,30,60,120,180].map(minutes =>
  bookingPrice(stationPrices(config,other),minutes,300)),[50,100,150,300,400]);
 assert.equal(bookingPrice(stationPrices(config,pc),30,300),120);
 assert.equal(bookingPrice(stationPrices(config,pc),120,300),260);
 assert.equal(bookingPrice(stationPrices(config,pc),45,300),225);
 assert.equal(bookingPrice(stationPrices(config,ps5),60,500),500);
});

test('session totals retain the saved package price and support older sessions', () => {
 const session = {start:0,end:3600000,rate:300};
 assert.equal(sessionBill(session),300);
 assert.equal(sessionBill({...session,booked_total:150}),150);
});
