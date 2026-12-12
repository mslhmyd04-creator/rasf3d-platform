(() => {
  "use strict";
  const materials = Object.freeze({ PLA: 24, PETG: 28, ASA: 33 });
  const rates = Object.freeze({ printHour: 0.25, preparation: 2, overhead: 2, designHour: 8, courier: 3 });
  const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const margins = [0.2, 0.3, 0.5];

  function quote(input, settings = {}) {
    const materialRates = settings.materials || materials;
    const fees = settings.rates || rates;
    const { material, grams, hours, quantity, design, margin, delivery } = input;
    if (!Object.hasOwn(materialRates, material) ||
        !(grams >= 0.1 && grams <= 10000) ||
        !(hours >= 0.1 && hours <= 240) ||
        !(Number.isInteger(quantity) && quantity >= 1 && quantity <= 1000) ||
        !(design >= 0 && design <= 100) ||
        !margins.includes(margin) || !["pickup", "courier"].includes(delivery)) return null;

    const filament = round(materialRates[material] * (grams / 1000) * quantity);
    const machine = round(hours * fees.printHour * quantity);
    const handling = round((fees.preparation + fees.overhead) * quantity);
    const designCost = round(design * fees.designHour);
    const cost = round(filament + machine + handling + designCost);
    const postMargin = Math.ceil((cost / (1 - margin)) * 100 - 1e-8) / 100;
    const shipping = delivery === "courier" ? fees.courier : 0;
    return { filament, machine, handling, designCost, cost, postMargin, shipping, total: round(postMargin + shipping) };
  }

  const api = Object.freeze({ quote, materials, rates });
  if (typeof module === "object" && module.exports) module.exports = api;
  else window.RasfPricing = api;
})();
