import { NUTRIENTS, SECONDARY_ORDER, formatFoodType, formatValue } from "@/lib/utils";

const ACCENTS = ["#ff4a2b", "#ffb21f", "#ff5aa5", "#b98cff", "#ffe14d", "#3ccf6e"];

// `maxes` = the largest value of each nutrient among all records shown, so the mini gauges compare the cards.
export default function SourceCard({ source, rank, focusNutrient, maxes = {} }) {
  const { food_name, name, food_id, food_type, nutrition = {}, detail, score } = source;
  const displayName = food_name ?? name ?? "Nutrition source";
  const accent = ACCENTS[(rank - 1) % ACCENTS.length];

  const primaryKey = focusNutrient && nutrition[focusNutrient] != null ? focusNutrient : null;
  const secondaryKeys = SECONDARY_ORDER.filter((key) => key !== primaryKey && nutrition[key] != null).slice(0, primaryKey ? 3 : 4);
  const primary = primaryKey ? NUTRIENTS[primaryKey] : null;
  const bar = (key) => {
    const max = maxes[key];
    return max ? Math.max(0.04, Math.min(1, Number(nutrition[key]) / max)) : 0;
  };

  return (
    <li className="nc-src" style={{ "--c": accent, "--i": rank - 1 }}>
      <div className="nc-src-top">
        <h4>{displayName}</h4>
        <span className="nc-rank">{rank}</span>
      </div>

      {(food_type || food_id != null) && (
        <p className="nc-src-meta">
          {food_type && <span className="nc-tag">{formatFoodType(food_type)}</span>}
          {food_id != null && <span>FDC {food_id}</span>}
          {score != null && <span title="Semantic similarity between the question and this record (0 to 1)">match {Number(score).toFixed(2)}</span>}
        </p>
      )}

      {detail && <p className="nc-detail">{detail}</p>}

      {primary && (
        <div className="nc-focus">
          <span className="nc-focus-name">{primary.label}</span>
          <span className="nc-focus-val">
            {formatValue(nutrition[primaryKey])}
            <small>{primary.unit}</small>
          </span>
          <span className="nc-bar" aria-hidden="true">
            <i style={{ width: `${bar(primaryKey) * 100}%` }} />
          </span>
        </div>
      )}

      {secondaryKeys.length > 0 && (
        <dl className="nc-gauges">
          {secondaryKeys.map((key) => (
            <div key={key} className="nc-gauge">
              <dt>{NUTRIENTS[key].label}</dt>
              <dd>
                {formatValue(nutrition[key])} {NUTRIENTS[key].unit}
              </dd>
              <span className="nc-bar" aria-hidden="true">
                <i style={{ width: `${bar(key) * 100}%` }} />
              </span>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
