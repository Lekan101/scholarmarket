export function collectionTotals(materials = []) {
  return materials.reduce((totals, material) => {
    const price = Number(material.price);
    const currency = material.assetCode || material.currency || "XLM";
    if (Number.isFinite(price) && price >= 0) totals[currency] = (totals[currency] || 0) + price;
    return totals;
  }, Object.create(null));
}

export default function CollectionTotal({ materials = [] }) {
  const totals = Object.entries(collectionTotals(materials));
  return <p className="font-semibold">Total price: {totals.length ? totals.map(([currency, price]) => `${Number(price.toFixed(7))} ${currency}`).join(" + ") : "0 XLM"}</p>;
}
