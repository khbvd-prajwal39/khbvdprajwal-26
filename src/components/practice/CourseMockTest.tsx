import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Medal } from 'lucide-react';
import { saveMockResponses, submitMockTest, type MockQuestionResult } from '@/lib/course-question-service';
import type { MockQuestionPrompt } from '@/lib/types';

const SECONDS_PER_QUESTION = 20;

  interface CourseMockTestProps {
  attemptId: string;
  questions: MockQuestionPrompt[];
  deadlineAt: string;
  onExit: () => void;
  }

  export function CourseMockTest({
  attemptId,
  questions,
  deadlineAt,
  onExit,
  }: CourseMockTestProps) {
  const [index, setIndex] = useState(0);
  const [seconds, setSeconds] = useState(SECONDS_PER_QUESTION);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [saveWarning, setSaveWarning] = useState('');
  const [result, setResult] = useState<MockQuestionResult | null>(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [showExplanation, setShowExplanation] = useState(false);
  const responsesRef = useRef<Record<string, number | null>>({});
  const selectedRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const question = questions[index];

    const queueResponseSave = useCallback((responses: Record<string, number | null>) => {
    const answeredResponses = Object.fromEntries(
      Object.entries(responses).filter(
        (entry): entry is [string, number] => entry[1] !== null,
      ),
    );

    saveQueue.current = saveQueue.current
      .then(() => saveMockResponses(attemptId, answeredResponses))
      .then(() => setSaveWarning(''))
      .catch(() => setSaveWarning('Some answers could not be autosaved; submission will retry them.'));
    }, [attemptId]);

     const submitResponses = useCallback(async () => {
    if (finishedRef.current || submitting) return;

    finishedRef.current = true;
    setSubmitting(true);
    setError('');

    try {
      await saveQueue.current;

      const answeredResponses = Object.fromEntries(
        Object.entries(responsesRef.current).filter(
          (entry): entry is [string, number] => entry[1] !== null,
        ),
      );

      await saveMockResponses(attemptId, answeredResponses);

      const completed = await submitMockTest(
        attemptId,
        responsesRef.current,
      );

      setResult(completed);
    } catch (caught) {
      finishedRef.current = false;
      setError(
        caught instanceof Error
          ? caught.message
          : 'The mock test could not be submitted.',
      );
    } finally {
      setSubmitting(false);
    }
    }, [attemptId, submitting]);

  const advance = useCallback(() => {
    if (finishedRef.current || result || submitting) return;
    responsesRef.current = { ...responsesRef.current, [question.id]: selectedRef.current };
    queueResponseSave(responsesRef.current);
    if (index + 1 === questions.length) {
      void submitResponses();
      return;
    }
    selectedRef.current = null;
    setSelectedOption(null);
    setIndex((current) => current + 1);
    setSeconds(SECONDS_PER_QUESTION);
  }, [index, question.id, queueResponseSave, questions.length, result, submitResponses, submitting]);

  useEffect(() => {
    if (result || submitting || error) return;
    const timer = window.setInterval(() => {
      setSeconds((current) => {
        if (current <= 1) {
          window.clearInterval(timer);
          window.setTimeout(advance, 0);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [advance, error, result, submitting, index]);

    useEffect(() => {
    if (result || submitting || error || finishedRef.current) return;

    const remainingMilliseconds = Math.max(
      0,
      Date.parse(deadlineAt) - Date.now(),
    );

    const deadlineTimer = window.setTimeout(() => {
      void submitResponses();
    }, remainingMilliseconds);

    return () => window.clearTimeout(deadlineTimer);
    }, [deadlineAt, error, result, submitting, submitResponses]);

  const selectOption = (option: number) => {
    selectedRef.current = option;
    setSelectedOption(option);
    responsesRef.current = { ...responsesRef.current, [question.id]: option };
    queueResponseSave(responsesRef.current);
  };

  if (result) {
    const review = result.review[reviewIndex];
    const selectedLetter = review.selected_option === null ? null : String.fromCharCode(65 + review.selected_option);
    const correctLetter = String.fromCharCode(65 + review.correct_option);
    const reviewOptionStyle = (optionIndex: number) => {
      if (optionIndex === review.correct_option) return 'border-emerald-500 bg-emerald-50 text-emerald-900';
      if (optionIndex === review.selected_option) return 'border-rose-500 bg-rose-50 text-rose-900';
      return 'border-slate-200 bg-white text-slate-700';
    };

    return (
      <div className="space-y-4">
        <section className="card p-5 text-center" aria-live="polite">
          <Medal className="w-8 h-8 text-amber-600 mx-auto mb-2" />
          <h2 className="text-xl font-heading font-bold text-slate-900">Mock test complete</h2>
          <p className="text-2xl font-heading font-bold text-teal-800 mt-2">{result.score} / {result.total} · {result.percentage}%</p>
          <p className="text-sm text-slate-600 mt-1">{result.correct} correct · {result.incorrect} wrong · {result.unanswered} unanswered</p>
        </section>

        <section className="card p-5" aria-label={`Review question ${reviewIndex + 1} of ${result.total}`}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <p className="text-sm font-semibold text-slate-600">Question {reviewIndex + 1} of {result.total}</p>
            <p className={`text-sm font-semibold ${review.is_correct ? 'text-emerald-700' : review.selected_option === null ? 'text-slate-500' : 'text-rose-700'}`}>
              {review.is_correct ? 'Correct' : review.selected_option === null ? 'Unanswered' : 'Incorrect'}
            </p>
          </div>
          <h3 className="font-heading font-semibold text-slate-900 leading-relaxed">{review.question_text}</h3>
          <p className="mt-2 text-xs text-slate-500">{review.topic}</p>
          <p className="text-xs text-slate-500 mt-1">{review.marks} {review.marks === 1 ? 'mark' : 'marks'}</p>
          <div className="space-y-2 mt-4">
            {review.options.map((option, optionIndex) => (
              <div key={`${review.id}-${optionIndex}`} className={`w-full rounded-lg border-2 p-3 flex items-start gap-3 text-sm ${reviewOptionStyle(optionIndex)}`}>
                <span className="font-bold">{String.fromCharCode(65 + optionIndex)}.</span>
                <span className="flex-1">{option}</span>
                {optionIndex === review.correct_option && <span className="font-semibold">Correct answer</span>}
                {optionIndex === review.selected_option && optionIndex !== review.correct_option && <span className="font-semibold">Your answer</span>}
              </div>
            ))}
          </div>
          <p className="text-sm text-slate-600 mt-3">
            Your answer: {selectedLetter ?? 'Unanswered'} · Correct answer: {correctLetter}
          </p>
          {review.answer_explanation && (
            <div className="mt-4">
              <button type="button" className="btn-secondary text-sm" aria-expanded={showExplanation} onClick={() => setShowExplanation((shown) => !shown)}>
                {showExplanation ? 'Show Less' : 'Show More'}
              </button>
              {showExplanation && <p className="mt-3 rounded-lg bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">{review.answer_explanation}</p>}
            </div>
          )}
        </section>
        <nav className="flex items-center justify-between gap-3" aria-label="Mock test review navigation">
          <button type="button" className="btn-secondary" disabled={reviewIndex === 0} onClick={() => { setReviewIndex((current) => current - 1); setShowExplanation(false); }}>Previous</button>
          <button type="button" className="btn-secondary" disabled={reviewIndex === result.total - 1} onClick={() => { setReviewIndex((current) => current + 1); setShowExplanation(false); }}>Next</button>
          <button type="button" className="btn-primary" onClick={onExit}>Back to Practice</button>
        </nav>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="card p-4" aria-label="Mock test progress">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-semibold text-slate-700">Question {index + 1} of {questions.length}</span>
          <span className={`flex items-center gap-2 font-semibold ${seconds <= 5 ? 'text-rose-700' : 'text-teal-800'}`} aria-live="polite">
            <Clock className="w-4 h-4" /> {seconds}s
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full bg-teal-600 transition-all" style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
        </div>
      </section>
      <section className="card p-5" aria-label={`Question ${index + 1}`}>
        <h2 className="font-heading font-semibold text-slate-900 leading-relaxed">{question.question_text}</h2>
        <p className="mt-2 text-xs text-slate-500">{question.topic}</p>
        <p className="text-xs text-slate-500 mt-1">{question.marks} {question.marks === 1 ? 'mark' : 'marks'}</p>
        <div className="space-y-2 mt-4">
          {question.options.map((option, optionIndex) => (
            <button
              key={`${question.id}-${optionIndex}`}
              type="button"
              aria-pressed={selectedOption === optionIndex}
              onClick={() => selectOption(optionIndex)}
              className={`w-full rounded-lg border-2 p-3 text-left text-sm flex items-start gap-3 ${selectedOption === optionIndex ? 'border-teal-600 bg-teal-50 text-teal-900' : 'border-slate-200 bg-white text-slate-700 hover:border-teal-300'}`}
            >
              <span className="font-bold">{String.fromCharCode(65 + optionIndex)}.</span><span>{option}</span>
            </button>
          ))}
        </div>
      </section>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {saveWarning && <p role="status" className="text-xs text-amber-800">{saveWarning}</p>}
      {error && (
        <button type="button" className="btn-primary" disabled={submitting} onClick={() => void submitResponses()}>
          {submitting ? 'Submitting…' : 'Retry submission'}
        </button>
      )}
      <div className="flex items-center justify-between gap-3">
        <button type="button" className="btn-ghost text-sm" onClick={onExit}>Leave test</button>
        <button type="button" className="btn-primary" disabled={selectedOption === null || submitting} onClick={advance}>
          {submitting ? 'Submitting…' : index === questions.length - 1 ? 'Submit Test' : 'Next'}
        </button>
      </div>
    </div>
  );
}
