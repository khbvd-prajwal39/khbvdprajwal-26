import { useState } from 'react';
import { fetchWrittenAnswer } from '@/lib/course-question-service';
import type { WrittenQuestionPrompt } from '@/lib/types';

interface CourseWrittenSetProps {
  questions: WrittenQuestionPrompt[];
  assignment: boolean;
  onNext: (responses: Record<string, string>) => Promise<void>;
  loadingNext: boolean;
   courseId: string;
   subject: string;
   pucYear?: 1 | 2;
}

interface WrittenAnswer {
  answer: string;
  explanation: string | null;
}

  export function CourseWrittenSet({questions,assignment,onNext,loadingNext,courseId,subject,pucYear,
  }: CourseWrittenSetProps) {
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [answers, setAnswers] = useState<Record<string, WrittenAnswer>>({});
  const [studentResponses, setStudentResponses] = useState<Record<string, string>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const toggleAnswer = async (questionId: string) => {
    if (revealedIds.has(questionId)) {
      setRevealedIds((current) => {
        const next = new Set(current);
        next.delete(questionId);
        return next;
      });
      return;
    }
    if (answers[questionId]) {
      setRevealedIds((current) => new Set(current).add(questionId));
      return;
    }
    setLoadingId(questionId);
    setError('');
    try {
      const answer = await fetchWrittenAnswer(questionId,courseId,subject,pucYear);
      setAnswers((current) => ({ ...current, [questionId]: answer }));
      setRevealedIds((current) => new Set(current).add(questionId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The model answer could not be loaded.');
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {questions.map((question, index) => {
        const isRevealed = revealedIds.has(question.id);
        const modelAnswer = answers[question.id];
        return (
          <article key={question.id} className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <h2 className="font-heading font-semibold text-slate-900 leading-relaxed">
                <span className="text-slate-500 mr-2">{index + 1}.</span>{question.question_text}
              </h2>
              <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                {question.marks} {question.marks === 1 ? 'mark' : 'marks'}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-500">{question.topic}</p>
            {assignment && <p className="mt-2 text-xs font-semibold uppercase text-slate-500">{question.difficulty}</p>}
            {assignment && (
              <label className="block mt-4">
                <span className="text-sm font-medium text-slate-700">Your answer</span>
                <textarea
                  value={studentResponses[question.id] ?? ''}
                  onChange={(event) => setStudentResponses((current) => ({ ...current, [question.id]: event.target.value }))}
                  rows={3}
                  className="input-field mt-1 min-h-24"
                  placeholder="Write your answer here"
                />
              </label>
            )}
            <button
              type="button"
              aria-expanded={isRevealed}
              disabled={loadingId === question.id}
              onClick={() => void toggleAnswer(question.id)}
              className="btn-secondary mt-4 text-sm disabled:opacity-50"
            >
              {loadingId === question.id ? 'Loading…' : isRevealed ? 'Show Less' : 'Show Answer'}
            </button>
            {isRevealed && modelAnswer && (
              <div className="mt-4 border-l-4 border-teal-600 bg-teal-50 p-4" aria-live="polite">
                <h3 className="text-sm font-semibold text-teal-900">Model answer</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{modelAnswer.answer}</p>
                {modelAnswer.explanation && (
                  <>
                    <h3 className="mt-4 text-sm font-semibold text-teal-900">Explanation</h3>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{modelAnswer.explanation}</p>
                  </>
                )}
              </div>
            )}
          </article>
        );
      })}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end">
        <button
          type="button"
          className="btn-primary"
          disabled={loadingNext || loadingId !== null}
          onClick={() => void onNext(studentResponses)}
        >
          {loadingNext ? 'Loading next set…' : 'Next 5 Questions'}
        </button>
      </div>
    </div>
  );
}
