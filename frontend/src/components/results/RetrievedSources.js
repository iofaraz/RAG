import SourceCard from "./SourceCard";

export default function RetrievedSources({ sources, focusNutrient }) {
  const maxes = {};
  for (const source of sources) {
    for (const [key, value] of Object.entries(source.nutrition ?? {})) {
      const n = Number(value);
      if (Number.isFinite(n) && n > (maxes[key] ?? 0)) maxes[key] = n;
    }
  }

  return (
    <section aria-labelledby="supporting-data-heading" className="nc-sources">
      <h3 id="supporting-data-heading">
        Records behind this answer
        <span>
          {sources.length} record{sources.length === 1 ? "" : "s"}
        </span>
      </h3>
      <p>USDA FoodData Central. Nutrient values are per 100 g; bars compare the records shown.</p>

      {sources.length > 0 ? (
        <ol className="nc-src-grid">
          {sources.map((source, index) => (
            <SourceCard
              key={source.key ?? `${source.food_name ?? source.name}-${index}`}
              source={source}
              rank={index + 1}
              focusNutrient={focusNutrient}
              maxes={maxes}
            />
          ))}
        </ol>
      ) : (
        <p className="nc-empty-src">No supporting nutrition records were returned for this answer.</p>
      )}
    </section>
  );
}
