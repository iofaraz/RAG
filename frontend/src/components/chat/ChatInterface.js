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

export default function ChatInterface() {
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("idle"); // idle | loading | success | error
  const [submitted, setSubmitted] = useState("");
  const [conversation, setConversation] = useState([]);
  const [errorMessage, setErrorMessage] = useState("");
  const latestRef = useRef(null);

  const isLoading = status === "loading";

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
    <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 pb-14 pt-8 sm:px-7 sm:pb-20 sm:pt-12 lg:px-10">
      {status === "idle" && <EmptyState />}
      {status !== "idle" && <h1 className="sr-only">Nutrix nutrition assistant</h1>}

      {showConversation && (
        <div className="space-y-8">
          {conversation.map((entry, index) => (
            <div
              key={entry.id}
              ref={!isLoading && status !== "error" && index === conversation.length - 1 ? latestRef : undefined}
              className="scroll-mt-6 space-y-5 rounded-[1.75rem] border border-line/80 bg-white/55 p-4 sm:p-7"
            >
              <UserQuestion question={entry.question} resolvedQuestion={entry.resolvedQuestion} />
              <AIResponse answer={entry.answer} answerSource={entry.answerSource} sourceCount={entry.sources.length} />
              {entry.warnings?.length > 0 && (
                <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
                  <p className="font-semibold">A note about this response</p>
                  <ul className="mt-1 list-inside list-disc">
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
            <div ref={latestRef} className="scroll-mt-6 space-y-4">
              <UserQuestion question={submitted} />
              <LoadingState />
            </div>
          )}

          {status === "error" && (
            <div ref={latestRef} className="scroll-mt-6 space-y-4">
              <UserQuestion question={submitted} />
              <ErrorState message={errorMessage} onRetry={() => ask(submitted)} />
            </div>
          )}
        </div>
      )}

      <div className="mt-8">
        <QuestionInput
          value={draft}
          onChange={setDraft}
          onSubmit={() => ask(draft)}
          disabled={isLoading}
        />
      </div>

      {status === "idle" && <ExampleQuestions onSelect={ask} disabled={isLoading} />}
      <footer className="mt-12 border-t border-line/80 pt-5 text-center text-xs leading-5 text-muted">
        Nutrition information for general knowledge. Retrieved records may not support every part of an AI-generated explanation.
      </footer>
    </main>
  );
}
