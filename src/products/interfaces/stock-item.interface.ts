export interface StockItem {
  productId: string;
  quantity: number;
}

/** What a stock movement belongs to (an order, a checkout group...). */
export interface StockReference {
  type: 'ORDER' | 'CHECKOUT_GROUP' | 'MANUAL';
  id: string | null;
}
