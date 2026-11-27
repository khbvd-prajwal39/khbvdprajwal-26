import { supabase } from '@/lib/supabase';
import type { CourseQuestionReview, MockQuestionPrompt, WrittenQuestionPrompt } from '@/lib/types';

export interface MockQuestionResult {
  total: number;
  score: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  percentage: number;
  review: CourseQuestionReview[];
}

async function invokeQuestionBank<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('question-bank', { body });
  if (error) throw new Error(error.message || 'The question service could not be reached.');
  if (!data) throw new Error('The question service returned no data.');
  return data;
}

export async function fetchWrittenSet(
  courseId: string,
  subject: string,
  mode: 'learn' | 'assignment',
  excludedIds: string[],
  pucYear?: 1 | 2,
  ): Promise<WrittenQuestionPrompt[]> {
  const result = await invokeQuestionBank<{ questions?: WrittenQuestionPrompt[]; error?: string }>({
    action: 'written-set',
    course_id: courseId,
    subject,
    mode,
    excluded_ids: excludedIds,
  ...(pucYear !== undefined ? { puc_year: pucYear } : {}),
  });
  if (result.error) throw new Error(result.error);
  if (!Array.isArray(result.questions) || result.questions.length !== 5) {
    throw new Error('The service did not return a complete five-question set.');
  }
  return result.questions;
}

     export async function fetchWrittenAnswer(
    questionId: string,
    courseId: string,
    subject: string,
    pucYear?: 1 | 2,
     ): Promise<{ answer: string; explanation: string | null }> {
    const result = await invokeQuestionBank<{
    answer?: string;
    explanation?: string | null;
    error?: string;
    }>({
    action: 'reveal-answer',
    question_id: questionId,
    course_id: courseId,
    subject,
    ...(pucYear !== undefined ? { puc_year: pucYear } : {}),
    });

   if (result.error || typeof result.answer !== 'string') {
    throw new Error(result.error ?? 'The written answer is incomplete.');
    }

     return {
    answer: result.answer,
    explanation: result.explanation ?? null,
    };
    }

export async function completeWrittenSet(
  courseId: string,
  subject: string,
  mode: 'learn' | 'assignment',
  questionIds: string[],
  responses: Record<string, string>,
  pucYear?:1|2,
): Promise<void> {
  const result = await invokeQuestionBank<{ completed?: boolean; error?: string }>({
    action: 'written-complete',
    course_id: courseId,
    subject,
    mode,
    question_ids: questionIds,
    responses,
    ...(pucYear !== undefined ? { puc_year: pucYear } : {}),
  });
  if (result.error || !result.completed) throw new Error(result.error ?? 'Question progress could not be saved.');
}

   export async function startMockTest(
  courseId: string,
  subject: string,
  pucYear?: 1 | 2,
): Promise<{
  attemptId: string;
  questions: MockQuestionPrompt[];
  deadlineAt: string;
}> {
  const result = await invokeQuestionBank<{
    attempt_id?: string;
    questions?: MockQuestionPrompt[];
    deadline_at?: string;
    error?: string;
  }>({
    action: 'mock-start',
    course_id: courseId,
    subject,
    ...(pucYear !== undefined ? { puc_year: pucYear } : {}),
  });

  if (result.error) throw new Error(result.error);

  if (
    !result.attempt_id ||
    !Array.isArray(result.questions) ||
    result.questions.length !== 20 ||
    !result.deadline_at ||
    !Number.isFinite(Date.parse(result.deadline_at))
  ) {
    throw new Error('The service did not return a complete mock test with a valid deadline.');
  }

  return {
    attemptId: result.attempt_id,
    questions: result.questions,
    deadlineAt: result.deadline_at,
  };
  }

export async function saveMockResponses(
  attemptId: string,
  responses: Record<string, number | null>,
): Promise<void> {
  const result = await invokeQuestionBank<{ saved?: boolean; error?: string }>({
    action: 'mock-save',
    attempt_id: attemptId,
    responses,
  });
  if (result.error || !result.saved) throw new Error(result.error ?? 'Mock responses could not be saved.');
}

export async function submitMockTest(
  attemptId: string,
  responses: Record<string, number | null>,
): Promise<MockQuestionResult> {
  const result = await invokeQuestionBank<MockQuestionResult & { error?: string }>({
    action: 'mock-submit',
    attempt_id: attemptId,
    responses,
  });
  if ('error' in result && result.error) throw new Error(result.error);
  if (!Array.isArray(result.review) || result.review.length !== 20) {
    throw new Error('The service did not return a complete test review.');
  }
  return result;
}
