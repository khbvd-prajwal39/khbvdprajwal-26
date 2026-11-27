import { FormEvent, useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { CourseQuestionDifficulty } from '@/lib/types';

interface CourseRow { id: string; name: string }
interface SubjectRow { id: string; name: string }
interface CatalogCount {
  course_id: string;
  course_name: string;
  subject_id: string;
  subject_name: string;
  valid_question_count: number;
}
interface QuestionRow {
  id: string;
  puc_year: 1 | 2 | null;
  question_number: number;
  topic: string;
  question_text: string;
  written_answer: string | null;
  answer_explanation: string | null;
  options: string[] | null;
  correct_option: number | null;
  difficulty: CourseQuestionDifficulty;
  marks: number;
  language: string;
  question_type: 'written' | 'mcq';
}

const emptyForm = {
  questionNumber: '1',
  topic: '',
  questionText: '',
  writtenAnswer: '',
  explanation: '',
  options: '',
  correctOption: '0',
  difficulty: 'easy' as CourseQuestionDifficulty,
  marks: '1',
  language: 'English',
  questionType: 'written' as 'written' | 'mcq',
};

export function CourseQuestionBankAdmin() {
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [catalogCounts, setCatalogCounts] = useState<CatalogCount[]>([]);
  const [courseId, setCourseId] = useState('');
  const [pucYear, setPucYear] = useState<1 | 2>(1);
  const [subjectId, setSubjectId] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [courseName, setCourseName] = useState('');
  const [courseKey, setCourseKey] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editingCatalogName, setEditingCatalogName] = useState('');
  const [search, setSearch] = useState('');
  const [questionTypeFilter, setQuestionTypeFilter] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('');
  const [questionCount, setQuestionCount] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadCatalogCounts = useCallback(async () => {
    const { data, error: countError } = await supabase.rpc('question_bank_admin_counts');
    if (countError) {
      setError(`Course-subject counts could not be loaded (${countError.code ?? 'database error'}).`);
      setCatalogCounts([]);
      return;
    }
    setCatalogCounts((data ?? []) as CatalogCount[]);
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: courseError } = await supabase.from('question_courses').select('id, name').order('name');
    if (courseError) {
      setError(`Course catalog could not be loaded (${courseError.code ?? 'database error'}). Apply the course-question migration after reviewing it.`);
      setCourses([]);
      setSubjects([]);
      setLoading(false);
      return;
    }
    const nextCourses = (data ?? []) as CourseRow[];
    setCourses(nextCourses);
    const nextCourseId = nextCourses.some((course) => course.id === courseId) ? courseId : nextCourses[0]?.id ?? '';
    setCourseId(nextCourseId);
    if (!nextCourseId) {
      setSubjects([]);
      setLoading(false);
      return;
    }
    const { data: subjectData, error: subjectError } = await supabase.from('question_subjects')
      .select('id, name').eq('course_id', nextCourseId).order('name');
    if (subjectError) {
      setError(`Subject catalog could not be loaded (${subjectError.code ?? 'database error'}).`);
      setSubjects([]);
    } else {
      const nextSubjects = (subjectData ?? []) as SubjectRow[];
      setSubjects(nextSubjects);
      setSubjectId((current) => nextSubjects.some((subject) => subject.id === current) ? current : nextSubjects[0]?.id ?? '');
    }
    setLoading(false);
  }, [courseId]);

  const loadQuestions = useCallback(async () => {
    if (!subjectId) {
      setQuestions([]);
      setQuestionCount(0);
      return;
    }
    let questionQuery = supabase.from('question_bank_questions')
      .select('id, puc_year, question_number, topic, question_text, written_answer, answer_explanation, options, correct_option, difficulty, marks, language, question_type', { count: 'exact' })
      .eq('subject_id', subjectId);
    if (courseId === 'puc-pcmb' || courseId === 'puc-pcm') {
      questionQuery = questionQuery.eq('puc_year', pucYear);
    } else {
      questionQuery = questionQuery.is('puc_year', null);
    }
    if (search.trim()) questionQuery = questionQuery.ilike('question_text', `%${search.trim()}%`);
    if (questionTypeFilter) questionQuery = questionQuery.eq('question_type', questionTypeFilter);
    if (difficultyFilter) questionQuery = questionQuery.eq('difficulty', difficultyFilter);
    let newestQuery = supabase.from('question_bank_questions').select('question_number')
      .eq('subject_id', subjectId);
    if (courseId === 'puc-pcmb' || courseId === 'puc-pcm') newestQuery = newestQuery.eq('puc_year', pucYear);
    else newestQuery = newestQuery.is('puc_year', null);
    const [{ data, error: queryError, count }, { data: newest, error: newestError }] = await Promise.all([
      questionQuery.order('question_number').range(0, 499),
      newestQuery.order('question_number', { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (queryError || newestError) {
      setError(`Questions could not be loaded (${queryError?.code ?? newestError?.code ?? 'database error'}).`);
      setQuestions([]);
      return;
    }
    setQuestions((data ?? []) as QuestionRow[]);
    setQuestionCount(count ?? 0);
    const newestQuestionNumber = newest?.question_number ?? 0;
    setForm((current) => ({
      ...current,
      questionNumber: editingId ? current.questionNumber : String(newestQuestionNumber + 1),
    }));
  }, [courseId, difficultyFilter, editingId, pucYear, questionTypeFilter, search, subjectId]);

  useEffect(() => { void loadCatalog(); }, [loadCatalog]);
  useEffect(() => { void loadQuestions(); }, [loadQuestions]);
  useEffect(() => { void loadCatalogCounts(); }, [loadCatalogCounts]);

  const addCourse = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const id = courseKey.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    if (!id || !courseName.trim()) {
      setError('Enter a course name and a valid course key.');
      setBusy(false);
      return;
    }
    const { error: insertError } = await supabase.from('question_courses').insert({ id, name: courseName.trim() });
    if (insertError) setError(`Course could not be added (${insertError.code === '23505' ? 'that course key or name already exists' : insertError.message}).`);
    else {
      setCourseKey('');
      setCourseName('');
      setNotice('Course added.');
      await loadCatalog();
      await loadCatalogCounts();
    }
    setBusy(false);
  };

  const addSubject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!courseId) return;
    setBusy(true);
    setError('');
    setNotice('');
    if (!subjectName.trim()) {
      setError('Enter a subject name.');
      setBusy(false);
      return;
    }
    const { error: insertError } = await supabase.from('question_subjects').insert({ course_id: courseId, name: subjectName.trim() });
    if (insertError) setError(`Subject could not be added (${insertError.code === '23505' ? 'that subject already exists in this course' : insertError.message}).`);
    else {
      setSubjectName('');
      setNotice('Subject added.');
      await loadCatalog();
      await loadCatalogCounts();
    }
    setBusy(false);
  };

  const saveCatalogName = async (table: 'question_courses' | 'question_subjects', id: string) => {
    const name = editingCatalogName.trim();
    if (!name) {
      setError('Names cannot be empty.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    const query = table === 'question_courses'
      ? supabase.from('question_courses').update({ name }).eq('id', id)
      : supabase.from('question_subjects').update({ name }).eq('id', id);
    const { error: updateError } = await query;
    if (updateError) setError(`Name could not be updated (${updateError.code === '23505' ? 'that name already exists' : updateError.message}).`);
    else {
      setEditingCatalogName('');
      setEditingCourseId(null);
      setEditingSubjectId(null);
      setNotice('Name updated.');
      await loadCatalog();
      await loadCatalogCounts();
    }
    setBusy(false);
  };

  const editQuestion = (question: QuestionRow) => {
    setEditingId(question.id);
    setForm({
      questionNumber: String(question.question_number),
      topic: question.topic,
      questionText: question.question_text,
      writtenAnswer: question.written_answer ?? '',
      explanation: question.answer_explanation ?? '',
      options: question.options?.join('\n') ?? '',
      correctOption: String(question.correct_option ?? 0),
      difficulty: question.difficulty,
      marks: String(question.marks),
      language: question.language,
      questionType: question.question_type,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!subjectId) return;
    setBusy(true);
    setError('');
    setNotice('');
    const options = form.questionType === 'mcq' ? form.options.split('\n').map((option) => option.trim()) : null;
    if (form.questionType === 'mcq' && (!options || options.length !== 4 || options.some((option) => !option))) {
      setError('A mock question must have exactly four non-empty options, one per line.');
      setBusy(false);
      return;
    }
    if (form.questionType === 'written' && !form.writtenAnswer.trim()) {
      setError('A written question requires a model answer.');
      setBusy(false);
      return;
    }
    if (form.questionType === 'mcq' && !form.explanation.trim()) {
      setError('A mock question requires an explanation for answer review.');
      setBusy(false);
      return;
    }
    const isPucCourse = courseId === 'puc-pcmb' || courseId === 'puc-pcm';
    const payload = {
      subject_id: subjectId,
      puc_year: isPucCourse ? pucYear : null,
      question_number: Number(form.questionNumber),
      topic: form.topic.trim(),
      question_text: form.questionText.trim(),
      written_answer: form.questionType === 'written' ? form.writtenAnswer.trim() : null,
      answer_explanation: form.explanation.trim() || null,
      options,
      correct_option: form.questionType === 'mcq' ? Number(form.correctOption) : null,
      difficulty: form.difficulty,
      marks: Number(form.marks),
      language: form.language.trim(),
      question_type: form.questionType,
    };
    if (!Number.isInteger(payload.question_number) || payload.question_number < 1 || !Number.isFinite(payload.marks) || payload.marks <= 0) {
      setError('Question number and marks must be valid positive numbers.');
      setBusy(false);
      return;
    }
    if (!payload.topic) {
      setError('A topic is required.');
      setBusy(false);
      return;
    }
    let duplicateQuery = supabase.from('question_bank_questions')
      .select('id')
      .eq('subject_id', subjectId)
      .ilike('question_text', payload.question_text)
      .neq('id', editingId ?? '00000000-0000-0000-0000-000000000000');
    duplicateQuery = isPucCourse ? duplicateQuery.eq('puc_year', pucYear) : duplicateQuery.is('puc_year', null);
    const { data: duplicate, error: duplicateError } = await duplicateQuery.maybeSingle();
    if (duplicateError) {
      setError(`Duplicate check failed (${duplicateError.message}).`);
      setBusy(false);
      return;
    }
    if (duplicate) {
      setError('A question with the same text already exists for this subject and year.');
      setBusy(false);
      return;
    }
    const result = editingId
      ? await supabase.from('question_bank_questions').update(payload).eq('id', editingId)
      : await supabase.from('question_bank_questions').insert(payload);
    if (result.error) setError(`Question could not be saved (${result.error.code === '23505' ? 'a question with the same text or number already exists for this subject and year' : result.error.message}).`);
    else {
      setNotice(editingId ? 'Question updated.' : 'Question added.');
      setEditingId(null);
      setForm({ ...emptyForm, questionNumber: String((questionCount ?? 0) + 1) });
      await loadQuestions();
      await loadCatalogCounts();
    }
    setBusy(false);
  };

  const deleteQuestion = async (question: QuestionRow) => {
    if (!window.confirm(`Delete question #${question.question_number}?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    const { error: deleteError } = await supabase.from('question_bank_questions').delete().eq('id', question.id);
    if (deleteError) setError(`Question could not be deleted (${deleteError.message}).`);
    else {
      setNotice('Question deleted.');
      await loadQuestions();
      await loadCatalogCounts();
    }
    setBusy(false);
  };

  return (
    <section className="space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase text-teal-700">Course question bank</p>
        <h2 className="text-xl font-heading font-bold text-slate-900 mt-1">Manage courses, subjects, and questions</h2>
      </header>
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
      {loading ? <p className="card p-5 text-sm text-slate-600">Loading course catalog…</p> : (
        <>
          <div className="grid lg:grid-cols-2 gap-4">
            <form onSubmit={addCourse} className="card p-4 space-y-3">
              <h3 className="font-semibold text-slate-900">Add course</h3>
              <input required className="input-field" placeholder="Course name" value={courseName} onChange={(event) => setCourseName(event.target.value)} />
              <input required pattern="[A-Za-z0-9-]+" className="input-field" placeholder="Course key (e.g. degree-it)" value={courseKey} onChange={(event) => setCourseKey(event.target.value)} />
              <p className="text-xs text-slate-500">Use degree-*, business-*, or diploma-* keys for new student-selectable programs. PUC records use the existing PCMB/PCM course and a separate year.</p>
              <button type="submit" disabled={busy} className="btn-secondary">Add Course</button>
            </form>
            <form onSubmit={addSubject} className="card p-4 space-y-3">
              <h3 className="font-semibold text-slate-900">Add subject</h3>
              <select className="input-field" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
                {courses.map((course) => <option key={course.id} value={course.id}>{course.id === 'puc-pcmb' || course.id === 'puc-pcm' ? `PUC · ${course.name}` : course.name}</option>)}
              </select>
              <input required className="input-field" placeholder="Subject name" value={subjectName} onChange={(event) => setSubjectName(event.target.value)} />
              <button type="submit" disabled={busy || !courseId} className="btn-secondary">Add Subject</button>
            </form>
          </div>

          <section className="card overflow-x-auto" aria-label="Question totals by course and subject">
            <div className="p-4 border-b border-slate-200">
              <h3 className="font-heading font-bold text-lg text-slate-900">Question coverage</h3>
              <p className="text-sm text-slate-600 mt-1">Question records in the managed catalog</p>
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-100 text-slate-700"><tr><th className="p-3">Course</th><th className="p-3">Subject</th><th className="p-3">Valid</th><th className="p-3">Remaining</th></tr></thead>
              <tbody>
                {catalogCounts.map((item) => {
                  const count = Number(item.valid_question_count);
                  return <tr key={item.subject_id} className="border-t border-slate-100">
                    <td className="p-3">{item.course_name}</td>
                    <td className="p-3">{item.subject_name}</td>
                    <td className="p-3">{count}</td>
                    <td className="p-3">{Math.max(500 - count, 0)}</td>
                  </tr>;
                })}
                {catalogCounts.length === 0 && <tr><td className="p-3 text-slate-500" colSpan={4}>No course-subject rows are available.</td></tr>}
              </tbody>
            </table>
          </section>

          <div className="card p-4 flex flex-col sm:flex-row gap-3 sm:items-end">
            <label className="flex-1">
              <span className="text-sm font-semibold text-slate-700">Course</span>
              <select className="input-field mt-1" value={courseId} onChange={(event) => { setCourseId(event.target.value); setSubjectId(''); }}>
                {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
              </select>
            </label>
            <label className="flex-1">
              <span className="text-sm font-semibold text-slate-700">Subject</span>
              <select className="input-field mt-1" value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>
                {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              </select>
            </label>
            {(courseId === 'puc-pcmb' || courseId === 'puc-pcm') && (
              <label className="flex-1">
                <span className="text-sm font-semibold text-slate-700">PUC year</span>
                <select className="input-field mt-1" value={pucYear} onChange={(event) => setPucYear(Number(event.target.value) as 1 | 2)}>
                  <option value={1}>Year 1</option><option value={2}>Year 2</option>
                </select>
              </label>
            )}
            <p className="text-sm font-semibold text-slate-700">{questionCount ?? 0} matching records</p>
          </div>

          <section className="card p-4 space-y-3">
            <h3 className="font-semibold text-slate-900">Edit catalog names</h3>
            <div className="grid md:grid-cols-2 gap-3">
              <label className="text-sm font-medium text-slate-700">Course
                <select className="input-field mt-1" value={editingCourseId ?? ''} onChange={(event) => {
                  const selected = courses.find((course) => course.id === event.target.value);
                  setEditingCourseId(selected?.id ?? null);
                  setEditingSubjectId(null);
                  setEditingCatalogName(selected?.name ?? '');
                }}>
                  <option value="">Select a course</option>
                  {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">Subject
                <select className="input-field mt-1" value={editingSubjectId ?? ''} onChange={(event) => {
                  const selected = subjects.find((subject) => subject.id === event.target.value);
                  setEditingSubjectId(selected?.id ?? null);
                  setEditingCourseId(null);
                  setEditingCatalogName(selected?.name ?? '');
                }}>
                  <option value="">Select a subject</option>
                  {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                </select>
              </label>
            </div>
            {(editingCourseId || editingSubjectId) && (
              <div className="flex flex-col sm:flex-row gap-2">
                <input required className="input-field flex-1" aria-label="Updated name" value={editingCatalogName} onChange={(event) => setEditingCatalogName(event.target.value)} />
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => void saveCatalogName(editingCourseId ? 'question_courses' : 'question_subjects', editingCourseId ?? editingSubjectId!)}>Save name</button>
              </div>
            )}
          </section>

          <div className="card p-4 grid sm:grid-cols-3 gap-3">
            <label className="text-sm font-semibold text-slate-700">Search question
              <input className="input-field mt-1" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search question text" />
            </label>
            <label className="text-sm font-semibold text-slate-700">Type
              <select className="input-field mt-1" value={questionTypeFilter} onChange={(event) => setQuestionTypeFilter(event.target.value)}>
                <option value="">All types</option><option value="written">Written</option><option value="mcq">MCQ</option>
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">Difficulty
              <select className="input-field mt-1" value={difficultyFilter} onChange={(event) => setDifficultyFilter(event.target.value)}>
                <option value="">All difficulties</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="difficult">Difficult</option>
              </select>
            </label>
          </div>

          <form onSubmit={saveQuestion} className="card p-5 space-y-3">
            <h3 className="font-heading font-bold text-lg">{editingId ? 'Edit question' : 'Add question'}</h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="text-sm font-medium text-slate-700">Question number<input required min="1" type="number" className="input-field mt-1" value={form.questionNumber} onChange={(event) => setForm({ ...form, questionNumber: event.target.value })} /></label>
              <label className="text-sm font-medium text-slate-700">Question type<select className="input-field mt-1" value={form.questionType} onChange={(event) => setForm({ ...form, questionType: event.target.value as 'written' | 'mcq' })}><option value="written">Written</option><option value="mcq">Mock MCQ</option></select></label>
              <label className="text-sm font-medium text-slate-700">Difficulty<select className="input-field mt-1" value={form.difficulty} onChange={(event) => setForm({ ...form, difficulty: event.target.value as CourseQuestionDifficulty })}><option value="easy">Easy</option><option value="medium">Medium</option><option value="difficult">Difficult</option></select></label>
            </div>
            <textarea required rows={3} className="input-field" placeholder="Question text" value={form.questionText} onChange={(event) => setForm({ ...form, questionText: event.target.value })} />
            <input required className="input-field" placeholder="Topic" value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value })} />
            {form.questionType === 'written' ? (
              <textarea required rows={4} className="input-field" placeholder="Complete written model answer" value={form.writtenAnswer} onChange={(event) => setForm({ ...form, writtenAnswer: event.target.value })} />
            ) : (
              <>
                <textarea required rows={4} className="input-field" placeholder="Options A, B, C, D (one per line)" value={form.options} onChange={(event) => setForm({ ...form, options: event.target.value })} />
                <label className="text-sm font-medium text-slate-700">Correct option<select className="input-field mt-1" value={form.correctOption} onChange={(event) => setForm({ ...form, correctOption: event.target.value })}><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>
              </>
            )}
            <textarea required={form.questionType === 'mcq'} rows={3} className="input-field" placeholder={form.questionType === 'mcq' ? 'Mock answer explanation' : 'Answer explanation (optional)'} value={form.explanation} onChange={(event) => setForm({ ...form, explanation: event.target.value })} />
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="text-sm font-medium text-slate-700">Marks<input required min="0.5" step="0.5" type="number" className="input-field mt-1" value={form.marks} onChange={(event) => setForm({ ...form, marks: event.target.value })} /></label>
              <label className="text-sm font-medium text-slate-700">Language<input required className="input-field mt-1" value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value })} /></label>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={busy || !subjectId} className="btn-primary">{busy ? 'Saving…' : editingId ? 'Save Changes' : 'Add Question'}</button>
              {editingId && <button type="button" className="btn-secondary" onClick={() => { setEditingId(null); setForm(emptyForm); }}>Cancel</button>}
            </div>
          </form>

          <div className="space-y-3">
            <h3 className="font-heading font-bold text-lg">Existing questions ({questionCount ?? 0})</h3>
            {questions.map((question) => (
              <article key={question.id} className="card p-4 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-slate-500">#{question.question_number} · {question.question_type} · {question.difficulty} · {question.marks} marks</p>
                  <p className="mt-1 text-sm font-medium text-slate-900">{question.question_text}</p>
                  <details className="mt-3 text-sm text-slate-700">
                    <summary className="cursor-pointer font-semibold">View answer and explanation</summary>
                    {question.options && <ol className="mt-2 list-[upper-alpha] pl-5">{question.options.map((option, index) => (
                      <li key={`${question.id}-${index}`} className={index === question.correct_option ? 'font-semibold text-emerald-800' : ''}>
                        {option}{index === question.correct_option ? ' · Correct answer' : ''}
                      </li>
                    ))}</ol>}
                    {question.written_answer && <p className="mt-2 whitespace-pre-wrap"><span className="font-semibold">Model answer: </span>{question.written_answer}</p>}
                    {question.answer_explanation && <p className="mt-2 whitespace-pre-wrap"><span className="font-semibold">Explanation: </span>{question.answer_explanation}</p>}
                  </details>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" className="btn-secondary" onClick={() => editQuestion(question)}>Edit</button>
                  <button type="button" className="btn-secondary text-rose-700" disabled={busy} onClick={() => void deleteQuestion(question)}>Delete</button>
                </div>
              </article>
            ))}
            {questionCount !== null && questionCount > questions.length && <p className="text-sm text-slate-500">Showing the first 500 matching records for this subject.</p>}
          </div>
        </>
      )}
    </section>
  );
}
