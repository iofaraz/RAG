"use client";

import { useEffect, useRef, useState } from "react";
import { askQuestion } from "@/services/api";
import { detectFocusNutrient } from "@/lib/utils";
import EmptyState from "./EmptyState";
import QuestionInput from "./QuestionInput";
import ExampleQuestions from "./ExampleQuestions";
import UserQuestion from "./UserQuestion";
import LoadingState from "./LoadingState";
import ErrorState from "./ErrorState";
import AIResponse from "./AIResponse";
import RetrievedSources from "@/components/results/RetrievedSources";
import "./chat.css";

export default function ChatInterface() {
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("idle"); // idle | loading | success | error
  const [submitted, setSubmitted] = useState("");
  const [conversation, setConversation] = useState([]);
  const [errorMessage, setErrorMessage] = useState("");
  const latestRef = useRef(null);

  const isLoading = status === "loading";

  // A question passed from the home page (/chat?q=...) is asked once on arrival.
  const askedFromUrl = useRef(false);
  useEffect(() => {
    if (askedFromUrl.current) return;
    askedFromUrl.current = true;
    const q = new URLSearchParams(window.location.search).get("q");
    if (q && q.trim()) {
      window.history.replaceState(null, "", window.location.pathname);
      ask(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bring the newest answer (or the loading / error state) into view.
  useEffect(() => {
    if (status !== "idle") {
      latestRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [status, conversation.length]);

  async function ask(text) {
    const question = text.trim();
    if (!question || isLoading) return;

    setSubmitted(question);
    setDraft("");
    setStatus("loading");
    setErrorMessage("");

    // Earlier questions as the backend understood them, for follow-ups.
    const history = conversation.map((entry) => entry.resolvedQuestion ?? entry.question);

    try {
      const result = await askQuestion(question, history);
      setConversation((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${prev.length}`,
          question,
          resolvedQuestion: result.resolvedQuestion,
          answer: result.answer,
          answerSource: result.answerSource,
          sources: result.sources,
          warnings: result.warnings,
        },
      ]);
      setStatus("success");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Please try again shortly.");
      setStatus("error");
    }
  }

  const showConversation = status !== "idle";

  return (
    <main id="main-content" className="nc-main">
      {status === "idle" && <EmptyState />}
      {status !== "idle" && <h1 className="sr-only">NutriX nutrition assistant</h1>}

      {showConversation && (
        <div className="nc-thread">
          {conversation.map((entry, index) => (
            <div
              key={entry.id}
              ref={!isLoading && status !== "error" && index === conversation.length - 1 ? latestRef : undefined}
              className="nc-turn"
            >
              <UserQuestion question={entry.question} resolvedQuestion={entry.resolvedQuestion} />
              <AIResponse answer={entry.answer} answerSource={entry.answerSource} sourceCount={entry.sources.length} />
              {entry.warnings?.length > 0 && (
                <div role="status" className="nc-warn">
                  <b>A note about this response</b>
                  <ul>
                    {entry.warnings.map((warning, warningIndex) => (
                      <li key={`${warning}-${warningIndex}`}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
              <RetrievedSources
                sources={entry.sources}
                focusNutrient={detectFocusNutrient(entry.resolvedQuestion ?? entry.question)}
              />
            </div>
          ))}

          {isLoading && (
            <div ref={latestRef} className="nc-turn">
              <UserQuestion question={submitted} />
              <LoadingState />
            </div>
          )}

          {status === "error" && (
            <div ref={latestRef} className="nc-turn">
              <UserQuestion question={submitted} />
              <ErrorState message={errorMessage} onRetry={() => ask(submitted)} />
            </div>
          )}
        </div>
      )}

      <div className={showConversation ? "nc-compose" : undefined}>
        <QuestionInput value={draft} onChange={setDraft} onSubmit={() => ask(draft)} disabled={isLoading} />
      </div>

      {status === "idle" && <ExampleQuestions onSelect={ask} disabled={isLoading} />}
      <footer className="nc-foot">
        Nutrition information for general knowledge. Retrieved records may not support every part of an AI-generated explanation.
      </footer>
    </main>
  );
}
