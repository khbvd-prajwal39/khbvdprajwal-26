import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PUC_COURSES = ['cet', 'neet', 'jee', 'puc-pcmb', 'puc-pcm'];
const MOCK_QUESTION_COUNT = 20;
const MOCK_SECONDS_PER_QUESTION = 20;
const MOCK_DURATION_SECONDS = MOCK_QUESTION_COUNT * MOCK_SECONDS_PER_QUESTION;

interface QuestionRow {
  id: string;
  puc_year?: number | null;
  question_number: number;
  topic: string;
  question_text: string;
  written_answer: string | null;
  answer_explanation: string | null;
  options: string[] | null;
  correct_option: number | null;
  difficulty: 'easy' | 'medium' | 'difficult';
  marks: number;
  language: string;
  question_type: 'written' | 'mcq';
}

interface RequestBody {
  action?: string;
  course_id?: string;
  subject?: string;
  puc_year?: 1 | 2;
  mode?: 'learn' | 'assignment';
  excluded_ids?: string[];
  question_ids?: string[];
  question_id?: string;
  attempt_id?: string;
  responses?: Record<string, number | string | null>;
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function sample<T>(items: T[], count: number): T[] {
  const shuffled = [...items];

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] =
      [shuffled[swapIndex], shuffled[index]];
  }

  return shuffled.slice(0, count);
}

function promptQuestion(
  row: QuestionRow,
  course: string,
  subject: string,
) {
  const common = {
    id: row.id,
    question_number: row.question_number,
    course,
    subject,
    topic: row.topic,
    question_text: row.question_text,
    difficulty: row.difficulty,
    marks: row.marks,
    language: row.language,
  };

  if (
    row.question_type === 'mcq' &&
    Array.isArray(row.options) &&
    row.options.length === 4
  ) {
    return {
      ...common,
      question_type: 'mcq' as const,
      options: row.options,
    };
  }

  return {
    ...common,
    question_type: 'written' as const,
  };
}

function getProgressIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === 'string');
}

function isPucCourse(courseId: string): boolean {
  return PUC_COURSES.includes(courseId);
}

async function courseAccessIssue(
  client: ReturnType<typeof createClient>,
  userId: string,
  courseId: string,
  pucYear?: 1 | 2,
): Promise<string | null> {
  const { data: profile, error } = await client
    .from('profiles')
    .select('user_type, exam_stream, degree_type, puc_year, puc_group')
    .eq('id', userId)
    .maybeSingle();

  if (error) return 'Your course enrollment could not be verified.';
  if (!profile) return 'Your student profile could not be found.';

  if (courseId === 'puc-pcmb' || courseId === 'puc-pcm') {
    const expectedGroup = courseId === 'puc-pcmb' ? 'pcmb' : 'pcm';

    if (
      profile.user_type !== 'puc' ||
      profile.puc_group !== expectedGroup ||
      profile.puc_year !== pucYear
    ) {
      return 'This course is not part of your current PUC enrollment.';
    }

    return null;
  }

  if (['cet', 'neet', 'jee'].includes(courseId)) {
    const allowedGroups = courseId === 'neet'
      ? ['pcmb']
      : ['pcmb', 'pcm'];

    if (
      profile.user_type !== 'puc' ||
      profile.exam_stream !== courseId ||
      !allowedGroups.includes(profile.puc_group) ||
      profile.puc_year !== pucYear
    ) {
      return 'This entrance course is not part of your current PUC enrollment.';
    }

    return null;
  }

  if (courseId.startsWith('degree-')) {
    return profile.user_type === 'degree' &&
        profile.degree_type === 'BE'
      ? null
      : 'This course is not part of your current degree enrollment.';
  }

  if (courseId.startsWith('business-')) {
    return profile.user_type === 'degree' &&
        profile.degree_type === 'MBA'
      ? null
      : 'This course is not part of your current degree enrollment.';
  }

  if (courseId === 'diploma' || courseId.startsWith('diploma-')) {
    return profile.user_type === 'degree' &&
        profile.degree_type === 'Diploma'
      ? null
      : 'This course is not part of your current degree enrollment.';
  }

  if (courseId === 'degree') {
    return profile.user_type === 'degree'
      ? null
      : 'This course is not part of your current degree enrollment.';
  }

  return 'This course is not available for your enrollment.';
}

async function getSubject(
  client: ReturnType<typeof createClient>,
  courseId: string,
  subjectName: string,
) {
  return await client
    .from('question_subjects')
    .select('id, name')
    .eq('course_id', courseId)
    .eq('name', subjectName)
    .maybeSingle();
}

async function validateCourseRequest(
  client: ReturnType<typeof createClient>,
  userId: string,
  courseId: string,
  pucYear?: 1 | 2,
): Promise<string | null> {
  if (isPucCourse(courseId)) {
    if (pucYear !== 1 && pucYear !== 2) {
      return 'PUC year 1 or 2 is required.';
    }
  } else if (pucYear !== undefined) {
    return 'PUC year is only allowed for PUC courses.';
  }

  return await courseAccessIssue(client, userId, courseId, pucYear);
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return response({ error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const publishableKey =
    Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ??
    Deno.env.get('SUPABASE_ANON_KEY');

  const secretKey =
    Deno.env.get('SUPABASE_SECRET_KEY') ??
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  const authorization = request.headers.get('Authorization');

  if (
    !supabaseUrl ||
    !publishableKey ||
    !secretKey ||
    !authorization?.startsWith('Bearer ')
  ) {
    return response({
      error: 'Question service is not configured or the session is missing.',
    }, 503);
  }

  const authClient = createClient(supabaseUrl, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const token = authorization.slice('Bearer '.length);
  const { data: userResult, error: authError } =
    await authClient.auth.getUser(token);

  if (authError || !userResult.user) {
    return response({ error: 'Authentication required.' }, 401);
  }

  const serviceClient = createClient(supabaseUrl, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  let body: RequestBody;

  try {
    body = await request.json() as RequestBody;
  } catch {
    return response({ error: 'A JSON request body is required.' }, 400);
  }

  const userId = userResult.user.id;

  // LEARN AND ASSIGNMENT: deliver five unseen written questions.
  if (body.action === 'written-set') {
    if (
      !body.course_id ||
      !body.subject ||
      !['learn', 'assignment'].includes(body.mode ?? '')
    ) {
      return response({
        error: 'Course, subject, and written-question mode are required.',
      }, 400);
    }

    const accessIssue = await validateCourseRequest(
      serviceClient,
      userId,
      body.course_id,
      body.puc_year,
    );

    if (accessIssue) return response({ error: accessIssue }, 403);

    const isPuc = isPucCourse(body.course_id);
    const progressYear = isPuc ? body.puc_year! : 0;

    const { data: subject, error: subjectError } = await getSubject(
      serviceClient,
      body.course_id,
      body.subject,
    );

    if (subjectError || !subject) {
      return response({ error: 'The course and subject were not found.' }, 404);
    }

    let questionQuery = serviceClient
      .from('question_bank_questions')
      .select(
        'id, question_number, puc_year, topic, question_text, written_answer, answer_explanation, options, correct_option, difficulty, marks, language, question_type',
      )
      .eq('subject_id', subject.id)
      .eq('question_type', 'written');

    questionQuery = isPuc
      ? questionQuery.eq('puc_year', progressYear)
      : questionQuery.is('puc_year', null);

    const { data: rows, error: questionError } =
      await questionQuery.limit(2000);

    if (questionError) {
      return response({ error: 'Written questions could not be loaded.' }, 500);
    }

    const allQuestions = (rows ?? []) as QuestionRow[];

    const { data: progress, error: progressError } = await serviceClient
      .from('question_bank_progress')
      .select(
        'seen_learn_ids, seen_assignment_ids, assignment_responses, completed_learn_sets, completed_assignment_sets',
      )
      .eq('user_id', userId)
      .eq('subject_id', subject.id)
      .eq('puc_year', progressYear)
      .maybeSingle();

    if (progressError) {
      return response({ error: 'Question progress could not be loaded.' }, 500);
    }

    const learnIds = new Set(getProgressIds(progress?.seen_learn_ids));
    const assignmentIds = new Set(
      getProgressIds(progress?.seen_assignment_ids),
    );

    const excluded = new Set<string>([
      ...learnIds,
      ...assignmentIds,
      ...(Array.isArray(body.excluded_ids)
        ? body.excluded_ids.filter((id) => typeof id === 'string')
        : []),
    ]);

    const available = allQuestions.filter((row) => !excluded.has(row.id));

    let chosen: QuestionRow[];

    if (body.mode === 'assignment') {
      const difficult = sample(
        available.filter((row) => row.difficulty === 'difficult'),
        3,
      );

      const selected = new Set(difficult.map((row) => row.id));

      const easy = sample(
        available.filter(
          (row) => row.difficulty === 'easy' && !selected.has(row.id),
        ),
        2,
      );

      easy.forEach((row) => selected.add(row.id));

      const remaining = sample(
        available.filter((row) => !selected.has(row.id)),
        5 - difficult.length - easy.length,
      );

      chosen = [...difficult, ...easy, ...remaining];
    } else {
      chosen = sample(available, 5);
    }

    if (chosen.length !== 5) {
      return response({
        error: 'Not enough unseen written questions are available. Add more questions to this subject.',
      }, 409);
    }

    // Reserve the daily assignment slot only after a valid set is available.
    if (body.mode === 'assignment') {
      const { data: assignmentCount, error: assignmentLimitError } =
        await serviceClient.rpc(
          'reserve_question_bank_daily_assignment',
          { p_user_id: userId },
        );

      if (assignmentLimitError) {
        return response({
          error: 'The daily assignment limit could not be checked. Apply the reviewed migration first.',
        }, 500);
      }

      if (assignmentCount === 0) {
        return response({
          error: 'You have reached the limit of five assignments today.',
        }, 429);
      }
    }

    const deliveredIds = body.mode === 'assignment'
      ? assignmentIds
      : learnIds;

    chosen.forEach((row) => deliveredIds.add(row.id));

    const { error: saveProgressError } = await serviceClient
      .from('question_bank_progress')
      .upsert({
        user_id: userId,
        course_id: body.course_id,
        subject_id: subject.id,
        puc_year: progressYear,
        seen_learn_ids: [...learnIds],
        seen_assignment_ids: [...assignmentIds],
        assignment_responses: progress?.assignment_responses ?? {},
        completed_learn_sets: progress?.completed_learn_sets ?? 0,
        completed_assignment_sets:
          progress?.completed_assignment_sets ?? 0,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: 'user_id,subject_id,puc_year',
      });

    if (saveProgressError) {
      return response({ error: 'Question progress could not be saved.' }, 500);
    }

    return response({
      questions: chosen.map((row) =>
        promptQuestion(row, body.course_id!, body.subject!)
      ),
    });
  }
     if (body.action === 'written-complete') {
    if (
      !body.course_id ||
      !body.subject ||
      !['learn', 'assignment'].includes(body.mode ?? '') ||
      !Array.isArray(body.question_ids) ||
      body.question_ids.length !== 5 ||
      !body.question_ids.every(
        (id) => typeof id === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      )
    ) {
      return response({
        error: 'Invalid written-question completion request.',
      }, 400);
    }

    const accessIssue = await validateCourseRequest(
      serviceClient,
      userId,
      body.course_id,
      body.puc_year,
    );

    if (accessIssue) {
      return response({ error: accessIssue }, 403);
    }

    const { data: subject, error: subjectError } = await getSubject(
      serviceClient,
      body.course_id,
      body.subject,
    );

    if (subjectError || !subject) {
      return response({
        error: 'The course and subject were not found.',
      }, 404);
    }

    const progressYear = isPucCourse(body.course_id)
      ? body.puc_year!
      : 0;

    const { data: completion, error: completionError } =
      await serviceClient.rpc(
        'complete_question_bank_written_set',
        {
          p_user_id: userId,
          p_subject_id: subject.id,
          p_puc_year: progressYear,
          p_mode: body.mode,
          p_question_ids: body.question_ids,
        },
      );

    if (completionError) {
      return response({
        error: 'Your question completion could not be saved.',
      }, 500);
    }

    if (!completion?.success) {
      return response({
        error: completion?.error ?? 'Question completion failed.',
      }, 400);
    }

    return response({
      success: true,
      duplicate: completion.duplicate,
      completed_sets: completion.completed_sets,
    });
    }

  // REVEAL THE ANSWER AND EXPLANATION FOR A WRITTEN QUESTION.
     if (body.action === 'reveal-answer') {
    if (!body.course_id || !body.subject || !body.question_id) {
      return response({
        error: 'Course, subject, and question are required.',
      }, 400);
    }

    const accessIssue = await validateCourseRequest(
      serviceClient,
      userId,
      body.course_id,
      body.puc_year,
    );

    if (accessIssue) {
      return response({ error: accessIssue }, 403);
    }

    const { data: subject, error: subjectError } = await getSubject(
      serviceClient,
      body.course_id,
      body.subject,
    );

    if (subjectError || !subject) {
      return response({
        error: 'The course and subject were not found.',
      }, 404);
    }

    const progressYear = isPucCourse(body.course_id)
      ? body.puc_year!
      : 0;

    // Verify that this student actually received this question.
    const { data: progress, error: progressError } =
      await serviceClient
        .from('question_bank_progress')
        .select('seen_learn_ids, seen_assignment_ids')
        .eq('user_id', userId)
        .eq('subject_id', subject.id)
        .eq('puc_year', progressYear)
        .maybeSingle();

    if (progressError) {
      return response({
        error: 'Question delivery could not be verified.',
      }, 500);
    }

    const deliveredIds = new Set([
      ...getProgressIds(progress?.seen_learn_ids),
      ...getProgressIds(progress?.seen_assignment_ids),
    ]);

    if (!deliveredIds.has(body.question_id)) {
      return response({
        error: 'You cannot reveal an answer to a question that was not delivered to you.',
      }, 403);
    }

    let answerQuery = serviceClient
      .from('question_bank_questions')
      .select('id, written_answer, answer_explanation')
      .eq('id', body.question_id)
      .eq('subject_id', subject.id)
      .eq('question_type', 'written');

    answerQuery = isPucCourse(body.course_id)
      ? answerQuery.eq('puc_year', body.puc_year!)
      : answerQuery.is('puc_year', null);

    const { data: question, error: answerError } =
      await answerQuery.maybeSingle();

    if (answerError || !question) {
      return response({
        error: 'The requested question was not found.',
      }, 404);
    }

    return response({
      question_id: question.id,
      answer: question.written_answer,
      explanation: question.answer_explanation,
    });
    }
  // START A NEW 20-QUESTION MOCK TEST.
  if (body.action === 'mock-start') {
    if (!body.course_id || !body.subject) {
      return response({ error: 'Course and subject are required.' }, 400);
    }

    const accessIssue = await validateCourseRequest(
      serviceClient,
      userId,
      body.course_id,
      body.puc_year,
    );

    if (accessIssue) return response({ error: accessIssue }, 403);

    const isPuc = isPucCourse(body.course_id);
    const progressYear = isPuc ? body.puc_year! : 0;

    const { data: subject, error: subjectError } = await getSubject(
      serviceClient,
      body.course_id,
      body.subject,
    );

    if (subjectError || !subject) {
      return response({ error: 'The course and subject were not found.' }, 404);
    }

    const { data: previousAttempts, error: attemptsError } =
      await serviceClient
        .from('question_bank_attempts')
        .select('question_snapshot')
        .eq('user_id', userId)
        .eq('course_id', body.course_id)
        .eq('subject_id', subject.id)
        .eq('puc_year', progressYear);

    if (attemptsError) {
      return response({ error: 'Previous mock tests could not be checked.' }, 500);
    }

    const previouslyUsedIds = new Set<string>();

    for (const attempt of previousAttempts ?? []) {
      if (Array.isArray(attempt.question_snapshot)) {
        for (const question of attempt.question_snapshot) {
          if (question && typeof question.id === 'string') {
            previouslyUsedIds.add(question.id);
          }
        }
      }
    }

    let questionQuery = serviceClient
      .from('question_bank_questions')
      .select(
        'id, question_number, puc_year, topic, question_text, written_answer, answer_explanation, options, correct_option, difficulty, marks, language, question_type',
      )
      .eq('subject_id', subject.id)
      .eq('question_type', 'mcq');

    questionQuery = isPuc
      ? questionQuery.eq('puc_year', progressYear)
      : questionQuery.is('puc_year', null);

    const { data: rows, error: questionError } =
      await questionQuery.limit(2000);

    if (questionError) {
      return response({ error: 'Mock questions could not be loaded.' }, 500);
    }

    const available = ((rows ?? []) as QuestionRow[]).filter((row) =>
      !previouslyUsedIds.has(row.id) &&
      Array.isArray(row.options) &&
      row.options.length === 4 &&
      typeof row.correct_option === 'number' &&
      row.correct_option >= 0 &&
      row.correct_option <= 3
    );

    const difficult = sample(
      available.filter((row) => row.difficulty === 'difficult'),
      10,
    );

    const selectedIds = new Set(difficult.map((row) => row.id));

    const medium = sample(
      available.filter(
        (row) => row.difficulty === 'medium' && !selectedIds.has(row.id),
      ),
      5,
    );

    medium.forEach((row) => selectedIds.add(row.id));

    const easy = sample(
      available.filter(
        (row) => row.difficulty === 'easy' && !selectedIds.has(row.id),
      ),
      5,
    );

    if (
      difficult.length !== 10 ||
      medium.length !== 5 ||
      easy.length !== 5
    ) {
      return response({
        error: 'Not enough unseen MCQ questions are available. The mock test requires 10 difficult, 5 medium, and 5 easy questions.',
      }, 409);
    }

    const selectedQuestions = sample(
      [...difficult, ...medium, ...easy],
      MOCK_QUESTION_COUNT,
    );

    const questionSnapshot = selectedQuestions.map((row) =>
      promptQuestion(row, body.course_id!, body.subject!)
    );

      const { data: attempt, error: insertError } = await serviceClient
  .from('question_bank_attempts')
  .insert({
    user_id: userId,
    course_id: body.course_id,
    subject_id: subject.id,
    puc_year: progressYear,
    question_snapshot: questionSnapshot,
    responses: {},
  })
  .select('id, started_at')
  .single();

if (insertError || !attempt) {
  return response({
    error: 'The mock test could not be started.',
  }, 500);
}

const deadlineAt = new Date(
  new Date(attempt.started_at).getTime() +
    MOCK_DURATION_SECONDS * 1000,
   ).toISOString();

  return response({
  attempt_id: attempt.id,
  started_at: attempt.started_at,
  deadline_at: deadlineAt,
  duration_seconds: MOCK_DURATION_SECONDS,
  seconds_per_question: MOCK_SECONDS_PER_QUESTION,
  total_questions: MOCK_QUESTION_COUNT,
  questions: questionSnapshot,
  });
  }

  // SAVE MOCK TEST ANSWERS.
      if (body.action === 'mock-save') {
    if (
      !body.attempt_id ||
      !body.responses ||
      typeof body.responses !== 'object' ||
      Array.isArray(body.responses)
    ) {
      return response({
        error: 'A valid attempt and answers are required.',
      }, 400);
    }

    const { data: attempt, error: attemptError } =
      await serviceClient
        .from('question_bank_attempts')
        .select('id, question_snapshot, submitted_at, started_at')
        .eq('id', body.attempt_id)
        .eq('user_id', userId)
        .maybeSingle();

    if (attemptError || !attempt) {
      return response({
        error: 'Mock test attempt was not found.',
      }, 404);
    }

    if (attempt.submitted_at) {
      return response({
        error: 'This mock test has already been submitted.',
      }, 409);
    }

    const startedAt = new Date(attempt.started_at).getTime();

    if (
      !Number.isFinite(startedAt) ||
      Date.now() >= startedAt + MOCK_DURATION_SECONDS * 1000
    ) {
      return response({
        error: 'Mock test time has expired. Submit your test to see the result.',
      }, 409);
    }

    const questionIds = new Set(
      Array.isArray(attempt.question_snapshot)
        ? attempt.question_snapshot.map(
            (question: { id: string }) => question.id,
          )
        : [],
    );

    const safeResponses: Record<string, number> = {};

    for (const [questionId, selectedOption] of Object.entries(body.responses)) {
      if (!questionIds.has(questionId)) {
        return response({
          error: 'An answer belongs to an invalid question.',
        }, 400);
      }

      if (
        typeof selectedOption !== 'number' ||
        !Number.isInteger(selectedOption) ||
        selectedOption < 0 ||
        selectedOption > 3
      ) {
        return response({
          error: 'Invalid MCQ option selected.',
        }, 400);
      }

      safeResponses[questionId] = selectedOption;
    }

    const deadlineCutoff = new Date(
      Date.now() - MOCK_DURATION_SECONDS * 1000,
    ).toISOString();

    const { data: savedAttempt, error: saveError } =
      await serviceClient
        .from('question_bank_attempts')
        .update({ responses: safeResponses })
        .eq('id', body.attempt_id)
        .eq('user_id', userId)
        .is('submitted_at', null)
        .gt('started_at', deadlineCutoff)
        .select('id')
        .maybeSingle();

    if (saveError) {
      return response({
        error: 'Your mock test answers could not be saved.',
      }, 500);
    }

    if (!savedAttempt) {
      return response({
        error: 'The mock test has expired or has already been submitted.',
      }, 409);
    }

     return response({ saved: true });
    }

  // SUBMIT MOCK TEST AND CALCULATE THE RESULT.
       if (body.action === 'mock-submit') {
    if (!body.attempt_id) {
      return response({
        error: 'Mock test attempt ID is required.',
      }, 400);
    }

    const { data: attempt, error: attemptError } =
      await serviceClient
        .from('question_bank_attempts')
        .select(
          'id, course_id, subject_id, puc_year, question_snapshot, responses, submitted_at',
        )
        .eq('id', body.attempt_id)
        .eq('user_id', userId)
        .maybeSingle();

    if (attemptError || !attempt) {
      return response({
        error: 'Mock test attempt was not found.',
      }, 404);
    }

    if (attempt.submitted_at) {
      return response({
        error: 'This mock test has already been submitted.',
      }, 409);
    }

    const snapshot = Array.isArray(attempt.question_snapshot)
      ? attempt.question_snapshot
      : [];

    if (
      snapshot.length !== MOCK_QUESTION_COUNT ||
      snapshot.some(
        (question: { id?: unknown; options?: unknown }) =>
          typeof question.id !== 'string' ||
          !Array.isArray(question.options) ||
          question.options.length !== 4
      ) ||
      new Set(snapshot.map((question: { id: string }) => question.id)).size !==
        MOCK_QUESTION_COUNT
    ) {
      return response({
        error: 'This mock test has invalid question data.',
      }, 400);
    }

    const questionIds = snapshot.map(
      (question: { id: string }) => question.id,
      );

       let answerQuery = serviceClient
      .from('question_bank_questions')
      .select('id, correct_option, answer_explanation, written_answer')
      .in('id', questionIds)
      .eq('question_type', 'mcq')
      .eq('subject_id', attempt.subject_id);

       answerQuery = attempt.puc_year === 0
        ? answerQuery.is('puc_year', null)
        : answerQuery.eq('puc_year', attempt.puc_year);

    const { data: answerRows, error: answerError } =
     await answerQuery;

    if (answerError || !answerRows || answerRows.length !== MOCK_QUESTION_COUNT) {
      return response({
        error: 'All correct answers could not be verified.',
      }, 500);
    }

    const answerMap = new Map(
      answerRows.map((row) => [row.id, row]),
    );

    if (
      answerRows.some(
        (row) =>
          !Number.isInteger(row.correct_option) ||
          row.correct_option < 0 ||
          row.correct_option > 3
      )
    ) {
      return response({
        error: 'The mock test contains invalid answer data.',
      }, 500);
    }

    const savedResponses = (
      attempt.responses && typeof attempt.responses === 'object' &&
        !Array.isArray(attempt.responses)
        ? attempt.responses
        : {}
    ) as Record<string, unknown>;

    if (
      Object.entries(savedResponses).some(
        ([id, value]) =>
          !questionIds.includes(id) ||
          typeof value !== 'number' ||
          !Number.isInteger(value) ||
          value < 0 ||
          value > 3
      )
    ) {
      return response({
        error: 'The saved mock-test answers are invalid.',
      }, 400);
    }

    let correct = 0;
    let incorrect = 0;
    let unanswered = 0;

    const review = snapshot.map((question: {
      id: string;
      question_number: number;
      question_text: string;
      options: string[];
      topic: string;
    }) => {
      const answer = answerMap.get(question.id);
      const selectedOption = savedResponses[question.id];
      const hasAnswer = typeof selectedOption === 'number';
      const isCorrect = hasAnswer &&
        answer?.correct_option === selectedOption;

      if (!hasAnswer) {
        unanswered += 1;
      } else if (isCorrect) {
        correct += 1;
      } else {
        incorrect += 1;
      }

      return {
        question_id: question.id,
        question_number: question.question_number,
        question_text: question.question_text,
        topic: question.topic,
        options: question.options,
        selected_option: hasAnswer ? selectedOption : null,
        correct_option: answer?.correct_option ?? null,
        is_correct: isCorrect,
        explanation: answer?.answer_explanation ?? null,
        answer: answer?.written_answer ?? null,
      };
    });

    const total = snapshot.length;

    const resultSnapshot = {
      total_questions: total,
      correct,
      incorrect,
      unanswered,
      score: correct,
      percentage: Math.round((correct / total) * 100),
      review,
    };

    // Only one concurrent submission can successfully update this attempt.
    const { data: submittedAttempt, error: submitError } =
      await serviceClient
        .from('question_bank_attempts')
        .update({
          result_snapshot: resultSnapshot,
          submitted_at: new Date().toISOString(),
        })
        .eq('id', body.attempt_id)
        .eq('user_id', userId)
        .is('submitted_at', null)
        .select('id')
        .maybeSingle();

    if (submitError) {
      return response({
        error: 'The mock test result could not be saved.',
      }, 500);
    }

    if (!submittedAttempt) {
      return response({
        error: 'This mock test was already submitted. Please refresh your results.',
      }, 409);
    }

    return response({
      success: true,
      result: resultSnapshot,
    });
  }
  return response({ error: 'Unknown question-bank action.' }, 400);
});