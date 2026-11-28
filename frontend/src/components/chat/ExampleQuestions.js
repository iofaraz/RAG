const EXAMPLES = [
  "What foods are high in protein?",
  "Which foods are rich in calcium?",
  "Compare salmon and chicken.",
  "Which foods contain vitamin C?",
];

export default function ExampleQuestions({ onSelect, disabled }) {
  return (
    <section aria-labelledby="examples-heading" className="nc-examples">
      <h2 id="examples-heading">Try one</h2>
      <ul>
        {EXAMPLES.map((example) => (
          <li key={example}>
            <button type="button" className="nc-chip" disabled={disabled} onClick={() => onSelect(example)}>
              {example}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
