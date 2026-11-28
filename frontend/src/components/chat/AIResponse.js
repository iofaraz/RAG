import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const markdownComponents = {
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h3>{children}</h3>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="nc-table">
      <table>{children}</table>
    </div>
  ),
};

// How the backend produced the answer (QueryResponse.answer_source).
const ANSWER_ORIGIN = {
  database: {
    label: "Straight from the database",
    icon: "✓",
    color: "var(--leaf)",
    footer: "This answer was built directly from the retrieved USDA records; values are per 100 g.",
  },
  llm: {
    label: "Explained, then number-checked",
    icon: "✎",
    color: "var(--citrus)",
    footer: "AI explanation checked against the retrieved records: any figure not found in them is rejected.",
  },
  retrieved_facts: {
    label: "AI answer rejected, facts shown",
    icon: "!",
    color: "var(--saffron)",
    footer: "The AI explanation was withheld because it mentioned values not in the records; the retrieved values are listed instead.",
  },
  none: {
    label: "No matching records",
    icon: "?",
    color: "var(--cream-2)",
    footer: "No records in the dataset answered this question. Try naming a specific food or nutrient.",
  },
};

export default function AIResponse({ answer, answerSource = "llm", sourceCount }) {
  const origin = ANSWER_ORIGIN[answerSource] ?? ANSWER_ORIGIN.llm;
  return (
    <article aria-label="Assistant answer" className="nc-answer">
      <div className="nc-answer-head" style={{ "--c": origin.color }}>
        <span className="nc-badge">
          <i aria-hidden="true">{origin.icon}</i>
          {origin.label}
        </span>
        <span className="nc-count">
          {sourceCount} retrieved record{sourceCount === 1 ? "" : "s"}
        </span>
      </div>
      <div className="nc-answer-body">
        {answer ? (
          <div className="nc-md">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
              {answer}
            </ReactMarkdown>
          </div>
        ) : (
          <p>No answer was returned. Please try asking in a different way.</p>
        )}
      </div>
      <p className="nc-answer-foot">{origin.footer}</p>
    </article>
  );
}
