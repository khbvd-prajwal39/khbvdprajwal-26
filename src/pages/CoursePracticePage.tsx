import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, ClipboardList, Clock } from 'lucide-react';
import { navigate } from '@/App';
import { useAuth } from '@/lib/auth-context';
import { AppHeader } from '@/components/AppHeader';
import { CourseMockTest } from '@/components/practice/CourseMockTest';
import { CourseWrittenSet } from '@/components/practice/CourseWrittenSet';
import { completeWrittenSet, fetchWrittenSet, startMockTest } from '@/lib/course-question-service';
import { supabase } from '@/lib/supabase';
import type { MockQuestionPrompt, WrittenQuestionPrompt } from '@/lib/types';

interface CoursePracticePageProps {
  courseId: string;
  mode: string;
  subject?: string;
}

const MODE_TABS = [
  { id: 'daily', label: 'Learn', icon: BookOpen },
  { id: 'assignment', label: 'Assignment', icon: ClipboardList },
  { id: 'mock', label: 'Mock Test', icon: Clock },
];

const COURSE_LABELS: Record<string, string> = {
  cet: 'CET',
  neet: 'NEET',
  jee: 'JEE',
  'degree-it': 'BE / B.Tech IT',
  'degree-nonit': 'BE / B.Tech Non-IT',
  'business-hr': 'Business Postgraduate HR',
  'business-operations': 'MBA & Business · Operations',
  'business-finance': 'MBA & Business · Finance',
  'business-product': 'MBA & Business · Product',
  'business-management': 'Business Management',
  diploma: 'Diploma',
  'puc-pcmb': 'PUC PCMB',
  'puc-pcm': 'PUC PCM',
  degree: 'Degree',
};

function courseHomePath(courseId: string): string {
  if (courseId === 'cet' || courseId === 'neet' || courseId === 'jee') return `/learn/puc/${courseId}`;
  if (courseId.startsWith('puc-')) return `/learn/puc/${courseId.slice('puc-'.length)}`;
  if (courseId === 'business-finance' || courseId === 'business-product' || courseId === 'diploma') {
    return `/learn/course-bank/${courseId}`;
  }
  if (courseId.startsWith('business-') || courseId.startsWith('degree-') || courseId.startsWith('diploma-')) {
    return `/learn/course-bank/${courseId}`;
  }
  if (courseId === 'degree-it') return '/learn/degree/engineering/it';
  if (courseId === 'degree-nonit') return '/learn/degree/engineering/nonit';
  if (courseId.startsWith('business-')) return `/learn/degree/business/${courseId.slice('business-'.length)}`;
  if (courseId === 'diploma') return '/learn/course-bank/diploma';
  return '/learn/degree';
}

function errorMessage(caught: unknown): string {
  return caught instanceof Error ? caught.message : 'The question service could not be reached.';
}

export function CoursePracticePage({ courseId, mode, subject: subjectParam }: CoursePracticePageProps) {
  const { profile, loading: profileLoading } = useAuth();

   const isPucCourse = ['cet', 'neet', 'jee', 'puc-pcmb', 'puc-pcm'].includes(courseId);
   const pucYear = isPucCourse && (profile?.puc_year === 1 || profile?.puc_year === 2)
  ? profile.puc_year
  : undefined;
  const [subject, setSubject] = useState(subjectParam ?? '');
  const [subjects, setSubjects] = useState<string[]>([]);
  const [questions, setQuestions] = useState<WrittenQuestionPrompt[]>([]);
  const [mockAttempt, setMockAttempt] = useState<{
  id: string;
  questions: MockQuestionPrompt[];
  deadlineAt: string;
   } | null>(null);
  const [loading, setLoading] = useState(false);
  const [startingMock, setStartingMock] = useState(false);
  const [error, setError] = useState('');
  const [nextError, setNextError] = useState('');
  const [loadingNext, setLoadingNext] = useState(false);
  const seenIds = useRef<string[]>([]);

  const writtenMode = mode === 'assignment' ? 'assignment' : 'learn';
  const loadWrittenSet = useCallback(async () => {
  if (isPucCourse && profileLoading) return;

  if (isPucCourse && !pucYear) {
    setError('Your PUC year is missing. Please update your profile.');
    return;
  }

    if (!subject || mode === 'mock') return;
    setLoading(true);
    setError('');
    setNextError('');
    try {
      const next = await fetchWrittenSet(courseId, subject, writtenMode,seenIds.current, pucYear);
      setQuestions(next);
      seenIds.current = [...new Set([...seenIds.current, ...next.map((question) => question.id)])];
    } catch (caught) {
      setQuestions([]);
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [courseId, mode, subject, writtenMode,pucYear,isPucCourse,profileLoading]);

  useEffect(() => {
    let active = true;
    const loadSubjects = async () => {
      const { data, error: subjectError } = await supabase.from('question_subjects')
        .select('name')
        .eq('course_id', courseId)
        .order('name');
      if (!active) return;
      if (subjectError) {
        setError(`Course subjects could not be loaded (${subjectError.code ?? 'database error'}).`);
        setSubjects([]);
        return;
      }
      const availableSubjects = [...new Set((data ?? []).map((row) => row.name))];
      setSubjects(availableSubjects);
      if (!subjectParam && availableSubjects.length === 1) setSubject(availableSubjects[0]);
    };
    void loadSubjects();
    return () => { active = false; };
  }, [courseId, subjectParam]);

  useEffect(() => {
    setSubject(subjectParam ?? '');
    seenIds.current = [];
    setQuestions([]);
    setMockAttempt(null);
  }, [courseId, subjectParam]);

  useEffect(() => {
    seenIds.current = [];
    setQuestions([]);
    setMockAttempt(null);
  }, [mode, subject]);

  useEffect(() => {
    void loadWrittenSet();
  }, [loadWrittenSet]);

  const nextSet = async (responses: Record<string, string>) => {
    if (questions.length !== 5) return;
    setLoadingNext(true);
    setNextError('');
    try {
      await completeWrittenSet(
     courseId,
      subject,
      writtenMode,
      questions.map((question) => question.id),
       responses,
      pucYear,
    );
      await loadWrittenSet();
    } catch (caught) {
      setNextError(errorMessage(caught));
    } finally {
      setLoadingNext(false);
    }
  };


const beginMock = async () => {
  if (isPucCourse && profileLoading) return;

  if (isPucCourse && !pucYear) {
    setError('Your PUC year is missing. Please update your profile.');
    return;
  }

  if (!subject) return;

  setStartingMock(true);
  setError('');

  try {
    const started = await startMockTest(courseId, subject, pucYear);
    setMockAttempt({
  id: started.attemptId,
  questions: started.questions,
  deadlineAt: started.deadlineAt,
  });
  } catch (caught) {
    setError(errorMessage(caught));
  } finally {
    setStartingMock(false);
  }
  };
  const selectedMode = MODE_TABS.some((tab) => tab.id === mode) ? mode : 'daily';
  const courseLabel = COURSE_LABELS[courseId] ?? courseId;
  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <button type="button" onClick={() => navigate(courseHomePath(courseId))} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 mb-6">
          <ArrowLeft className="w-4 h-4" /> Back to subjects
        </button>
        <header className="mb-6">
          <p className="text-sm font-semibold text-teal-700">{courseLabel}</p>
          <h1 className="text-2xl font-heading font-bold text-slate-900 mt-1">{subject || 'Choose a subject'}</h1>
        </header>

        <div className="grid grid-cols-3 gap-2 mb-6">
          {MODE_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={selectedMode === id ? 'page' : undefined}
              onClick={() => navigate(`/practice/${courseId}/${id}${subject ? `/${encodeURIComponent(subject)}` : ''}`)}
              className={`p-3 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 ${selectedMode === id ? 'bg-white border-2 border-teal-700 text-teal-900' : 'bg-white border border-slate-200 text-slate-600'}`}
            >
              <Icon className="w-4 h-4" />{label}
            </button>
          ))}
        </div>

        {!subject && (
          <label className="block mb-5">
            <span className="text-sm font-semibold text-slate-700">Subject</span>
            <select className="input-field mt-1" value={subject} onChange={(event) => setSubject(event.target.value)}>
              <option value="">Select a subject</option>
              {subjects.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        )}

        {loading && <div className="card p-8 text-center text-sm text-slate-600">Loading questions…</div>}
        {error && !loading && <p role="alert" className="card p-5 text-sm text-rose-800">{error}</p>}
        {nextError && <p role="alert" className="mb-4 text-sm text-rose-800">{nextError}</p>}

        {selectedMode === 'mock' && subject && !mockAttempt && !loading && !error && (
          <section className="card p-6">
            <h2 className="font-heading font-bold text-lg text-slate-900">20-question mock test</h2>
            <p className="text-sm text-slate-600 mt-2">20 seconds per question · 10 difficult · 5 medium · 5 easy</p>
            <button type="button" className="btn-primary mt-5" disabled={startingMock||profileLoading||(isPucCourse&&!pucYear)} onClick={() => void beginMock()}>
              {startingMock ? 'Preparing test…' : 'Start Mock Test'}
            </button>
          </section>
        )}

        {selectedMode === 'mock' && mockAttempt && (
          <CourseMockTest
         attemptId={mockAttempt.id}
         questions={mockAttempt.questions}
         deadlineAt={mockAttempt.deadlineAt}
         onExit={() => setMockAttempt(null)}
           />
         )}

        {selectedMode !== 'mock' && !loading && !error && questions.length === 5 && (
         <CourseWrittenSet
         questions={questions}
          assignment={selectedMode === 'assignment'}
          onNext={nextSet}
          loadingNext={loadingNext}
          courseId={courseId}
          subject={subject}
           pucYear={pucYear}
           />
           )}
          </main>
        </div>
        );
       }
