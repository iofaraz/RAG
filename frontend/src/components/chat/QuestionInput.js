import { MAX_QUESTION_LENGTH } from "@/services/api";

export default function QuestionInput({ value, onChange, onSubmit, disabled }) {
  function handleKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onSubmit();
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form onSubmit={handleSubmit} className="nc-form">
      <label htmlFor="question" className="sr-only">
        Your nutrition question
      </label>
      <textarea
        id="question"
        rows={3}
        maxLength={MAX_QUESTION_LENGTH}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Which foods are high in calcium?"
      />
      <div className="nc-form-bar">
        <p className="nc-hint">
          Enter to ask <span aria-hidden="true">·</span> Shift+Enter for a new line
          {value.length > MAX_QUESTION_LENGTH - 100 && (
            <span className="ml-2 tabular-nums" aria-live="polite">
              {" "}
              {value.length}/{MAX_QUESTION_LENGTH}
            </span>
          )}
        </p>
        <button type="submit" className="nc-btn" disabled={disabled || !value.trim()}>
          {disabled ? (
            <>
              <span className="nc-spin" aria-hidden="true" />
              <span>Thinking...</span>
            </>
          ) : (
            <>
              <span>Ask NutriX</span>
              <span aria-hidden="true">→</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
