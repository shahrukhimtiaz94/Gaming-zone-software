export const defaultPrices = Object.freeze({15:50,30:100,60:150,180:400});
export const priceDurations = [15,30,60,120,180];

export function stationPrices(config, station) {
 if (station?.kind !== 'PC') return {};
 return config?.byDevice?.[station.id] ?? config?.all ?? defaultPrices;
}

export function bookingPrice(prices, minutes, hourlyRate) {
 const fixed = prices?.[minutes];
 if (fixed != null) return fixed;
 if (minutes === 120 && prices?.[60] != null) return prices[60] * 2;
 return minutes / 60 * hourlyRate;
}

export function sessionBill(session) {
 return session.booked_total ?? (session.end-session.start)/3600000*session.rate;
}
