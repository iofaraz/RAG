export default function UserQuestion({ question, resolvedQuestion }) {
  return (
    <section aria-label="Your question" className="nc-q">
      <h2>{question}</h2>
      {resolvedQuestion && resolvedQuestion !== question && (
        <p>
          Interpreted as: <b>{resolvedQuestion}</b>
        </p>
      )}
    </section>
  );
}
