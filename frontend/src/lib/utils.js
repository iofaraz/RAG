export function cn(...classes) {
  return classes.filter(Boolean).join(" ");
}

// Every nutrient in the dataset, keyed exactly as the backend sends them
// (graph/schema.py). Values are per 100 g.
export const NUTRIENTS = {
  calories: { label: "Calories", unit: "kcal" },
  protein: { label: "Protein", unit: "g" },
  carbohydrates: { label: "Carbs", unit: "g" },
  fat: { label: "Fat", unit: "g" },
  fiber: { label: "Fiber", unit: "g" },
  sugar: { label: "Sugar", unit: "g" },
  saturated_fat: { label: "Saturated fat", unit: "g" },
  monounsaturated_fat: { label: "Monounsat. fat", unit: "g" },
  polyunsaturated_fat: { label: "Polyunsat. fat", unit: "g" },
  trans_fat: { label: "Trans fat", unit: "g" },
  cholesterol: { label: "Cholesterol", unit: "mg" },
  sodium: { label: "Sodium", unit: "mg" },
  potassium: { label: "Potassium", unit: "mg" },
  calcium: { label: "Calcium", unit: "mg" },
  iron: { label: "Iron", unit: "mg" },
  magnesium: { label: "Magnesium", unit: "mg" },
  zinc: { label: "Zinc", unit: "mg" },
  vitamin_a: { label: "Vitamin A", unit: "µg" },
  vitamin_c: { label: "Vitamin C", unit: "mg" },
  vitamin_d: { label: "Vitamin D", unit: "µg" },
  vitamin_e: { label: "Vitamin E", unit: "mg" },
  vitamin_k: { label: "Vitamin K", unit: "µg" },
  vitamin_b6: { label: "Vitamin B6", unit: "mg" },
  vitamin_b12: { label: "Vitamin B12", unit: "µg" },
  folate: { label: "Folate", unit: "µg" },
};

// Older / alternative spellings -> canonical key.
const KEY_ALIASES = {
  carbs: "carbohydrates",
  carbohydrate: "carbohydrates",
  fibre: "fiber",
  energy: "calories",
  kcal: "calories",
};

/** "Vitamin C", "vitamin c", "vitamin_c_mg", "carbs_g" -> "vitamin_c" / "carbohydrates". */
export function normalizeNutrientKey(key) {
  let k = String(key ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (!NUTRIENTS[k]) k = k.replace(/_(g|mg|ug|µg|kcal)$/, "");
  k = k.replace(/^vitamin_b_(6|12)$/, "vitamin_b$1");
  return KEY_ALIASES[k] ?? k;
}

// Display order for secondary stats on a card.
export const SECONDARY_ORDER = ["calories", "protein", "fat", "carbohydrates", "fiber", "sodium"];

// Longest / most specific patterns first ("saturated fat" before "fat").
const FOCUS_PATTERNS = [
  ["saturated_fat", /saturated\s+fat|sat\s+fat/i],
  ["monounsaturated_fat", /monounsaturated|\bmufa\b/i],
  ["polyunsaturated_fat", /polyunsaturated|\bpufa\b/i],
  ["trans_fat", /trans\s+fat/i],
  ["vitamin_b12", /vitamin\s*b[\s-]?12|\bb[\s-]?12\b|cobalamin/i],
  ["vitamin_b6", /vitamin\s*b[\s-]?6|\bb[\s-]?6\b/i],
  ["vitamin_a", /vitamin\s*a\b/i],
  ["vitamin_c", /vitamin\s*c\b|ascorbic/i],
  ["vitamin_d", /vitamin\s*d\b/i],
  ["vitamin_e", /vitamin\s*e\b/i],
  ["vitamin_k", /vitamin\s*k\b/i],
  ["folate", /folate|folic/i],
  ["protein", /protein/i],
  ["calcium", /calcium/i],
  ["iron", /\biron\b/i],
  ["magnesium", /magnesium/i],
  ["potassium", /potassium/i],
  ["zinc", /\bzinc\b/i],
  ["cholesterol", /cholesterol/i],
  ["fiber", /\bfib(er|re)\b/i],
  ["sodium", /sodium|\bsalt\b/i],
  ["sugar", /\bsugars?\b/i],
  ["carbohydrates", /\bcarb/i],
  ["fat", /\bfats?\b/i],
  ["calories", /calorie|kcal|\benergy\b/i],
];

// Returns the nutrient key a question is about, or null (e.g. comparisons).
export function detectFocusNutrient(question) {
  const match = FOCUS_PATTERNS.find(([, pattern]) => pattern.test(question ?? ""));
  return match ? match[0] : null;
}

export function formatValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Number(number.toFixed(2)).toString() : "–";
}

const FOOD_TYPES = {
  foundation_food: "Foundation",
  sr_legacy_food: "SR Legacy",
  survey_fndds_food: "FNDDS survey",
};

export function formatFoodType(type) {
  return FOOD_TYPES[type] ?? type;
}
