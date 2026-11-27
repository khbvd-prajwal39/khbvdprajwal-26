import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Briefcase, Building2, ClipboardList, Clock, GraduationCap, Landmark } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { navigate } from '@/App';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { useSSLCLanguages } from '@/lib/use-sslc-languages';
import { SSLC_FIRST_LANGUAGES } from '@/lib/sslc-content';
import type { PracticeTrack } from '@/lib/types';

interface LearningHubPageProps {
  segments: string[];
}

interface CatalogCourse {
  id: string;
  name: string;
}

function CourseBankCatalog({ profile, courseId }: { profile: ReturnType<typeof useAuth>['profile']; courseId?: string }) {
  const [courses, setCourses] = useState<CatalogCourse[]>([]);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subjectsLoading, setSubjectsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const loadCourses = async () => {
      setLoading(true);
      setError('');
      const { data, error: queryError } = await supabase.from('question_courses').select('id, name').order('name');
      if (!active) return;
      if (queryError) {
        setError(`Course catalog could not be loaded (${queryError.code ?? 'database error'}).`);
        setCourses([]);
      } else {
        const ids = profile?.user_type === 'puc'
          ? profile.puc_group === 'pcmb' ? ['puc-pcmb'] : profile.puc_group === 'pcm' ? ['puc-pcm'] : []
          : [];
        setCourses((data ?? []).filter((course) => ids.includes(course.id)) as CatalogCourse[]);
      }
      setLoading(false);
    };
    void loadCourses();
    return () => { active = false; };
  }, [profile?.degree_type, profile?.puc_group, profile?.user_type]);

  useEffect(() => {
    let active = true;
    if (!courseId || !courses.some((course) => course.id === courseId)) {
      setSubjects([]);
      setSubjectsLoading(false);
      return () => { active = false; };
    }
    const loadSubjects = async () => {
      setSubjectsLoading(true);
      setError('');
      const { data, error: queryError } = await supabase.from('question_subjects')
        .select('name').eq('course_id', courseId).order('name');
      if (!active) return;
      if (queryError) {
        setError(`Course subjects could not be loaded (${queryError.code ?? 'database error'}).`);
        setSubjects([]);
      } else setSubjects((data ?? []).map((subject) => subject.name));
      setSubjectsLoading(false);
    };
    void loadSubjects();
    return () => { active = false; };
  }, [courseId, courses]);

  const selectedCourse = courses.find((course) => course.id === courseId);
  const label = (course: CatalogCourse) => {
    if (course.id === 'puc-pcmb' || course.id === 'puc-pcm') {
      const group = course.id.endsWith('pcmb') ? 'PCMB' : 'PCM';
      return `PUC Year ${profile?.puc_year ?? '—'} · ${group}`;
    }
    return course.name;
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <button type="button" onClick={() => navigate(courseId ? '/learn/course-bank' : '/learn')} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 mb-6">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">KHBV.D Learning</p>
        <h1 className="text-2xl font-heading font-bold text-slate-900 mt-1 mb-6">{selectedCourse ? label(selectedCourse) : 'Your Question Bank Courses'}</h1>
        {error && <p role="alert" className="mb-5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {!courseId && loading && <p className="card p-5 text-sm text-slate-600">Loading courses…</p>}
        {!courseId && !loading && courses.length === 0 && !error && <p className="card p-5 text-sm text-slate-600">No course bank is available for this profile yet. Confirm your course selection or ask an administrator to configure the catalog.</p>}
        {!courseId && !loading && courses.length > 0 && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {courses.map((course) => (
              <button key={course.id} type="button" className="card p-5 text-left hover:border-teal-300" onClick={() => navigate(`/learn/course-bank/${encodeURIComponent(course.id)}`)}>
                <BookOpen className="w-6 h-6 text-teal-700 mb-3" />
                <h2 className="font-heading font-bold text-slate-900">{label(course)}</h2>
                <p className="mt-1 text-sm text-slate-600">View subjects and start learning</p>
              </button>
            ))}
          </div>
        )}
        {courseId && subjectsLoading && <p className="card p-5 text-sm text-slate-600">Loading subjects…</p>}
        {courseId && !subjectsLoading && subjects.length === 0 && !error && <p className="card p-5 text-sm text-slate-600">No subjects are configured for this course yet.</p>}
        {courseId && !subjectsLoading && subjects.length > 0 && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {subjects.map((subject) => (
              <button key={subject} type="button" className="card p-5 text-left hover:border-teal-300" onClick={() => navigate(`/practice/${encodeURIComponent(courseId)}/daily/${encodeURIComponent(subject)}`)}>
                <BookOpen className="w-6 h-6 text-teal-700 mb-3" />
                <h2 className="font-heading font-bold text-slate-900">{subject}</h2>
                <p className="mt-1 text-sm text-slate-600">Learn, assignment, and mock test</p>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

const PUC_SUBJECTS: Record<string, string[]> = {
  cet: ['Physics', 'Chemistry', 'Mathematics', 'Biology'],
  neet: ['Physics', 'Chemistry', 'Mathematics', 'Biology'],
  jee: ['Physics', 'Chemistry', 'Mathematics', 'Biology'],
};

const PUC_GROUP_SUBJECTS: Record<string, string[]> = {
  pcmb: ['Physics', 'Chemistry', 'Mathematics', 'Biology'],
  pcm: ['Physics', 'Chemistry', 'Mathematics'],
};
const PUC_GROUP_LABELS: Record<string, string> = {
  pcmb: 'Science · PCMB',
  pcm: 'Science · PCM',
};

const IT_SUBJECTS = [
  'C', 'C++', 'Java', 'Python', 'JavaScript', 'HTML/CSS', 'SQL',
  'Data Structures and Algorithms', 'DBMS', 'Operating Systems', 'Computer Networks', 'Software Engineering',
];

const NON_IT_SUBJECTS = [
  'Civil Engineering', 'Mechanical Engineering', 'Electrical Engineering',
  'Electronics and Communication', 'Chemical Engineering', 'Production Engineering', 'Biotechnology',
];

const BUSINESS_AREAS: Record<string, string[]> = {
  hr: ['Human Resource Management', 'Recruitment and Selection', 'Training and Development', 'Payroll', 'Employee Relations', 'Performance Management', 'Labour Laws', 'HR Analytics'],
  operations: ['Operations Management', 'Supply Chain Management', 'Inventory Management', 'Quality Management', 'Logistics', 'Production Planning', 'Process Improvement', 'Operations Analytics'],
  management: ['Principles of Management', 'Marketing Management', 'Financial Management', 'Business Strategy', 'Entrepreneurship', 'Business Communication', 'Business Analytics', 'Leadership and Decision Making'],
};
const SSLC_LANGUAGE_GROUPS = [
  { id: 'first-language', title: 'First Language', profileKey: 'first_language' as const },
  { id: 'second-language', title: 'Second Language', profileKey: 'second_language' as const },
  { id: 'third-language', title: 'Third Language', profileKey: 'third_language' as const },
];
const SSLC_CORE_SUBJECTS = ['Mathematics', 'Science', 'Social Science'];

const PUC_LABELS: Record<string, string> = { cet: 'CET', neet: 'NEET', jee: 'JEE' };
const TRACK_LABELS: Record<string, string> = {
  sslc: 'SSLC', cet: 'CET', neet: 'NEET', jee: 'JEE',
  'degree-it': 'BE / B.Tech · IT',
  'degree-nonit': 'BE / B.Tech · Non-IT',
  'business-hr': 'Business Postgraduate · HR',
  'business-operations': 'Business Postgraduate · Operations',
  'business-management': 'Business Postgraduate · Business Management',
};

function StudyCard({ title, description, onClick, icon: Icon = BookOpen }: {
  title: string;
  description: string;
  onClick: () => void;
  icon?: typeof BookOpen;
}) {
  return (
    <button type="button" onClick={onClick} className="card p-5 text-left hover:border-teal-300 hover:shadow-md transition-all group">
      <div className="flex items-center justify-between mb-3">
        <span className="w-10 h-10 rounded-lg bg-teal-50 flex items-center justify-center"><Icon className="w-5 h-5 text-teal-700" /></span>
        <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-teal-700" />
      </div>
      <h2 className="font-heading font-bold text-base text-slate-900">{title}</h2>
      <p className="text-sm text-slate-500 mt-1">{description}</p>
    </button>
  );
}

export function LearningHubPage({ segments }: LearningHubPageProps) {
  const { profile } = useAuth();
  const { languagesByCategory, error: sslcLanguageError } = useSSLCLanguages();
  const requestedSection = segments[0] ?? '';
  const section = requestedSection === 'sslc' || requestedSection === 'degree' ? '' : requestedSection;
  if (section === 'course-bank') return <CourseBankCatalog profile={profile} courseId={segments[1]} />;
  const second = segments[1] ?? '';
  const third = segments[2] ?? '';
  const backSegments = segments.slice(0, -1);
  const backPath = backSegments.length ? `/learn/${backSegments.join('/')}` : '/learn';

  let title = 'Learning Areas';
  let items: { id: string; title: string; description: string; icon: typeof BookOpen; onClick: () => void }[] = [];
  let selectedTrack: PracticeTrack | null = null;
  let selectedSubject = '';

  if (!section) {
    items = [
      { id: 'puc', title: 'PUC', description: 'CET, NEET and JEE preparation', icon: BookOpen, onClick: () => navigate('/learn/puc') },
      ...(profile?.user_type === 'puc' ? [
        { id: 'course-bank', title: 'Course Question Bank', description: 'Select your enrolled PUC course and its managed subjects', icon: ClipboardList, onClick: () => navigate('/learn/course-bank') },
      ] : []),
    ];
  } else if (section === 'sslc' && segments.length === 1) {
    title = 'Karnataka SSLC Subjects';
    items = [
      ...SSLC_LANGUAGE_GROUPS.map(({ id, title: languageTitle }) => ({
        id,
        title: languageTitle,
        description: 'Choose your configured language to view its lessons',
        icon: BookOpen,
        onClick: () => navigate(`/learn/sslc/${id}`),
      })),
      ...SSLC_CORE_SUBJECTS.map((subject) => ({
        id: subject,
        title: subject,
        description: 'Learn, assignment and mock test',
        icon: BookOpen,
        onClick: () => navigate(`/learn/sslc/${encodeURIComponent(subject)}`),
      })),
    ];
  } else if (section === 'sslc' && SSLC_LANGUAGE_GROUPS.some(({ id }) => id === second) && segments.length === 2) {
    const languageGroup = SSLC_LANGUAGE_GROUPS.find(({ id }) => id === second)!;
    const configuredLanguage = profile?.[languageGroup.profileKey];
    const languages = languageGroup.profileKey === 'first_language'
      ? SSLC_FIRST_LANGUAGES
      : configuredLanguage ? [configuredLanguage] : languagesByCategory[languageGroup.profileKey];
    title = languageGroup.title;
    items = languages.map((language) => ({
      id: language,
      title: language,
      description: 'View available lessons and learning material in this language',
      icon: BookOpen,
      onClick: () => navigate(`/subject/${languageGroup.id}/${encodeURIComponent(language)}`),
    }));
  } else if (section === 'puc' && segments.length === 1) {
    title = 'PUC Courses and Entrance Exams';
    items = [
      ...Object.entries(PUC_GROUP_LABELS).map(([id, label]) => ({
        id: `group-${id}`, title: label, description: `${PUC_GROUP_SUBJECTS[id].join(', ')}`, icon: BookOpen,
        onClick: () => navigate(`/learn/puc/${id}`),
      })),
      ...Object.entries(PUC_LABELS).map(([id, label]) => ({
        id: `exam-${id}`, title: `${label} Entrance Practice`, description: 'Physics, Chemistry, Mathematics and Biology', icon: GraduationCap,
        onClick: () => navigate(`/learn/puc/${id}`),
      })),
    ];
  } else if (section === 'puc' && segments.length === 2 && PUC_GROUP_SUBJECTS[second]) {
    title = `${PUC_GROUP_LABELS[second]} · Subjects`;
    items = PUC_GROUP_SUBJECTS[second].map((subject) => ({
      id: subject, title: subject, description: `Learn, assignment, and mock test for ${subject}`, icon: BookOpen,
      onClick: () => navigate(`/learn/puc/${second}/${encodeURIComponent(subject)}`),
    }));
  } else if (section === 'puc' && segments.length === 2 && PUC_SUBJECTS[second]) {
    title = `${PUC_LABELS[second]} · PCMB Subjects`;
    items = PUC_SUBJECTS[second].map((subject) => ({
      id: subject, title: subject, description: `Study ${subject} for ${PUC_LABELS[second]} PCMB preparation`, icon: BookOpen,
      onClick: () => navigate(`/learn/puc/${second}/${encodeURIComponent(subject)}`),
    }));
  } else if (section === 'degree' && segments.length === 1) {
    title = 'Degree Programs';
    items = [
      { id: 'engineering', title: 'BE / B.Tech', description: 'IT and Non-IT engineering preparation', icon: Building2, onClick: () => navigate('/learn/degree/engineering') },
      { id: 'business', title: 'Business Postgraduate / Management', description: 'HR, Operations and Business Management', icon: Landmark, onClick: () => navigate('/learn/degree/business') },
    ];
  } else if (section === 'degree' && second === 'engineering' && segments.length === 2) {
    title = 'BE / B.Tech';
    items = [
      { id: 'it', title: 'IT', description: 'Programming, computer science and company preparation', icon: BookOpen, onClick: () => navigate('/learn/degree/engineering/it') },
      { id: 'nonit', title: 'Non-IT', description: 'Engineering branches and career preparation', icon: Building2, onClick: () => navigate('/learn/degree/engineering/nonit') },
    ];
  } else if (section === 'degree' && second === 'engineering' && segments.length === 3) {
    const isIt = third === 'it';
    selectedTrack = isIt ? 'degree-it' : 'degree-nonit';
    title = isIt ? 'IT Learning Subjects' : 'Non-IT Engineering Branches';
    items = (isIt ? IT_SUBJECTS : NON_IT_SUBJECTS).map((subject) => ({
      id: subject, title: subject, description: isIt ? 'Learn, assignment and mock test' : 'Branch knowledge and career preparation', icon: BookOpen,
      onClick: () => navigate(`/learn/degree/engineering/${third}/${encodeURIComponent(subject)}`),
    }));
  } else if (section === 'degree' && second === 'business' && segments.length === 2) {
    title = 'Business Postgraduate';
    items = [
      { id: 'hr', title: 'HR', description: 'People operations, recruitment and analytics', icon: Briefcase, onClick: () => navigate('/learn/degree/business/hr') },
      { id: 'operations', title: 'Operations', description: 'Supply chains, quality and process improvement', icon: Building2, onClick: () => navigate('/learn/degree/business/operations') },
      { id: 'management', title: 'Business Management', description: 'Strategy, marketing, finance and leadership', icon: Landmark, onClick: () => navigate('/learn/degree/business/management') },
    ];
  } else if (section === 'degree' && second === 'business' && segments.length === 3 && BUSINESS_AREAS[third]) {
    selectedTrack = `business-${third}` as PracticeTrack;
    title = `${third === 'hr' ? 'HR' : third === 'operations' ? 'Operations' : 'Business Management'} Topics`;
    items = BUSINESS_AREAS[third].map((subject) => ({
      id: subject, title: subject, description: 'Learn, assignment and mock test', icon: BookOpen,
      onClick: () => navigate(`/learn/degree/business/${third}/${encodeURIComponent(subject)}`),
    }));
  } else if (section === 'sslc' && segments.length === 2 && SSLC_CORE_SUBJECTS.includes(second)) {
    selectedTrack = 'sslc';
    selectedSubject = second;
    title = `${second} · SSLC`;
  } else if (section === 'puc' && segments.length === 3 && PUC_SUBJECTS[second]?.includes(third)) {
    selectedTrack = second as PracticeTrack;
    selectedSubject = third;
    title = `${second.toUpperCase()} · PCMB · ${third}`;
  } else if (section === 'puc' && segments.length === 3 && PUC_GROUP_SUBJECTS[second]?.includes(third)) {
    selectedTrack = `puc-${second}` as PracticeTrack;
    selectedSubject = third;
    title = `${PUC_GROUP_LABELS[second]} · ${third}`;
  } else if (section === 'degree' && second === 'engineering' && segments.length === 4) {
    selectedTrack = third === 'it' ? 'degree-it' : 'degree-nonit';
    selectedSubject = segments[3];
    title = `${selectedSubject} · ${third.toUpperCase()}`;
  } else if (section === 'degree' && second === 'business' && segments.length === 4 && BUSINESS_AREAS[third]) {
    selectedTrack = `business-${third}` as PracticeTrack;
    selectedSubject = segments[3];
    title = `${selectedSubject} · ${third === 'hr' ? 'HR' : third === 'operations' ? 'Operations' : 'Business Management'}`;
  }

  if (selectedTrack && selectedSubject) {
    const modes = [
      { id: 'daily', title: 'Learn', description: 'Five questions with answers and explanations', icon: BookOpen },
      { id: 'assignment', title: 'Assignment', description: 'Practice and review your score', icon: ClipboardList },
      { id: 'mock', title: 'Mock Test', description: '20 timed questions with detailed results', icon: Clock },
    ];
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader />
        <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
          <button type="button" onClick={() => navigate(backPath)} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 mb-6">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <div className="card p-6 mb-6 gradient-hero text-white">
            <p className="text-sm text-teal-100">{TRACK_LABELS[selectedTrack]}</p>
            <h1 className="text-2xl font-heading font-bold mt-1">{title}</h1>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            {modes.map((mode) => <StudyCard key={mode.id} title={mode.title} description={mode.description} icon={mode.icon} onClick={() => navigate(`/practice/${selectedTrack}/${mode.id}/${encodeURIComponent(selectedSubject)}`)} />)}
          </div>
          <button type="button" onClick={() => navigate(`/scores/${selectedTrack}`)} className="btn-secondary mt-6">View score dashboard</button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        {sslcLanguageError && section === 'sslc' && (
          <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{sslcLanguageError}</div>
        )}
        {segments.length > 0 && (
          <button type="button" onClick={() => navigate(backPath)} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 mb-6">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
        )}
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">KHBV.D Learning</p>
            <h1 className="text-2xl font-heading font-bold text-slate-900 mt-1">{title}</h1>
          </div>
          {section && !(section === 'degree' && selectedTrack) && <button type="button" onClick={() => navigate(`/scores/${section === 'puc' ? second || 'cet' : section === 'degree' ? 'degree' : 'sslc'}`)} className="btn-secondary text-sm">Scores</button>}
        </div>
        {items.length > 0 ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => <StudyCard key={item.id} title={item.title} description={item.description} icon={item.icon} onClick={item.onClick} />)}
          </div>
        ) : (
          <div className="card p-8 text-center">
            <p className="font-semibold text-slate-800">
              {section === 'sslc' && SSLC_LANGUAGE_GROUPS.some(({ id }) => id === second)
                ? 'No syllabus lessons are currently populated for this configured language.'
                : 'This learning section is not available.'}
            </p>
            <button type="button" onClick={() => navigate('/learn')} className="btn-primary mt-4">Learning areas</button>
          </div>
        )}
        {selectedTrack === 'degree-it' && (
          <button type="button" onClick={() => navigate('/companies')} className="btn-secondary mt-6">Company catalogue</button>
        )}
      </main>
    </div>
  );
}