import { parse as parseCsv } from 'npm:papaparse@5.5.3';
import { parse as parsePostgres } from 'npm:pgsql-ast-parser@12.0.1';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const MAX_CONTENT_LENGTH = 5 * 1024 * 1024;
const MAX_ROWS = 5000;

interface RawQuestion {
  [key: string]: unknown;
}

interface NormalizedQuestion {
  course_id: string;
  puc_year: 1 | 2 | null;
   practice_section: 'learn' | 'assignment' | 'mock_test';
  subject: string;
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

interface SqlExpression {
  type: string;
  value?: unknown;
  operand?: SqlExpression;
  to?: { name?: string };
  expressions?: SqlExpression[];
}

interface SqlInsertStatement {
  type: string;
  into?: { name?: string; schema?: string };
  columns?: Array<{ name: string }>;
  insert?: { type: string; values?: SqlExpression[][] };
  returning?: unknown;
  onConflict?: unknown;
}

function reply(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value === null || value === undefined ? '' : String(value).trim();
}

function normalized(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function firstValue(row: RawQuestion, ...keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined) return row[key];
  }
  return undefined;
}

function sqlLiteral(value: unknown): unknown {
  if (!value || typeof value !== 'object' || !('type' in value)) throw new Error('Unsupported SQL value.');
  const expression = value as SqlExpression;
  if (expression.type === 'string' || expression.type === 'integer' || expression.type === 'numeric' || expression.type === 'boolean') return expression.value;
  if (expression.type === 'null') return null;
  if (expression.type === 'cast' && expression.operand) {
    const inner = sqlLiteral(expression.operand);
    if (String(expression.to?.name ?? '').toLowerCase() === 'jsonb' && typeof inner === 'string') {
      return JSON.parse(inner);
    }
    return inner;
  }
  if ((expression.type === 'array' || expression.type === 'list') && expression.expressions) {
    return expression.expressions.map(sqlLiteral);
  }
  throw new Error('SQL imports may contain only literal VALUES; expressions and queries are not allowed.');
}

function parseSqlQuestions(sql: string): RawQuestion[] {
  const statements = parsePostgres(sql);
  if (statements.length === 0 || statements.length > 200) throw new Error('SQL import must contain 1 to 200 INSERT statements.');
  const imported: RawQuestion[] = [];
  const allowedColumns = new Set([
    'course_id', 'course','puc_year','subject', 'question_number', 'number', 'topic', 'question_text', 'question',
  'written_answer', 'answer', 'answer_explanation', 'explanation', 'options', 'correct_option',
'difficulty', 'marks', 'language', 'question_type', 'type','option_a', 'option_b', 'option_c', 'option_d',
  ]);

  for (const parsedStatement of statements) {
    const statement = parsedStatement as unknown as SqlInsertStatement;
    if (statement.type !== 'insert'
      || statement.into?.name !== 'question_bank_questions'
      || (statement.into?.schema && statement.into.schema !== 'public')
      || statement.insert?.type !== 'values'
      || statement.returning
      || statement.onConflict) {
      throw new Error('SQL upload accepts only plain INSERT INTO public.question_bank_questions (...) VALUES (...) statements.');
    }
    const columns = (statement.columns ?? []).map((column: { name: string }) => column.name.toLowerCase());
    if (new Set(columns).size !== columns.length) {
  throw new Error('SQL INSERT statements cannot contain duplicate column names.');
    }
    if (columns.length === 0 || columns.some((column: string) => !allowedColumns.has(column))) {
      throw new Error('SQL INSERT statements must name supported question columns explicitly.');
    }
    for (const values of statement.insert.values as unknown[][]) {
      if (values.length !== columns.length) throw new Error('SQL INSERT row value count does not match its columns.');
      const record: RawQuestion = {};
      values.forEach((value, index) => { record[columns[index]] = sqlLiteral(value); });
      imported.push(record);
      if (imported.length > MAX_ROWS) throw new Error(`SQL import cannot exceed ${MAX_ROWS} rows.`);
    }
  }
  return imported;
}

function parseContent(content: string, format: string): RawQuestion[] {
  if (format === 'csv') {
    const result = parseCsv<RawQuestion>(content, { header: true, skipEmptyLines: 'greedy', transformHeader: (header) => header.trim().toLowerCase() });
    if (result.data.length > MAX_ROWS) {
  throw new Error(`CSV import cannot exceed ${MAX_ROWS} rows.`);
}
 if (result.errors.length > 0) throw new Error(`CSV parsing failed: ${result.errors[0].message}`);
    if (result.meta.renamedHeaders && Object.keys(result.meta.renamedHeaders).length > 0) throw new Error('CSV column names must be unique.');
    return result.data;
  }
  if (format === 'json') {
    const parsed: unknown = JSON.parse(content);
    const rows = Array.isArray(parsed) ? parsed : (parsed as { questions?: unknown })?.questions;
    if (!Array.isArray(rows)) throw new Error('JSON must be a question array or an object containing a questions array.');
    if (rows.length > MAX_ROWS) throw new Error(`JSON import cannot exceed ${MAX_ROWS} rows.`);
    if (!rows.every(
  (row) => row !== null && typeof row === 'object' && !Array.isArray(row)
)) {
  throw new Error('Every JSON question must be an object.');
}

return rows as RawQuestion[];
  }
  if (format === 'sql') return parseSqlQuestions(content);
  throw new Error('Supported upload formats are CSV, JSON, and SQL.');
}

  function normalizeQuestion(
  row: RawQuestion,
  courseByKey: Map<string, { id: string; name: string }>,
  subjectSet: Set<string>
  ): NormalizedQuestion {
  const courseRaw = text(firstValue(row, 'course_id', 'course'));
  const course = courseByKey.get(normalized(courseRaw));

  if (!course) {
  throw new Error(`Unknown course: ${courseRaw || '(empty)'}`);
  }

  const isPuc = ['cet', 'neet', 'jee', 'puc-pcmb', 'puc-pcm'].includes(course.id);

const pucYearRaw = firstValue(row, 'puc_year');
let pucYear: 1 | 2 | null = null;

 if (isPuc) {
  if (String(pucYearRaw) !== '1' && String(pucYearRaw) !== '2') {
    throw new Error('PUC questions require puc_year 1 or 2.');
  }
  pucYear = Number(pucYearRaw) as 1 | 2;
 } else if (pucYearRaw !== undefined && pucYearRaw !== null && pucYearRaw !== '') {
  throw new Error('puc_year is only allowed for PUC courses.');
 }
  const subject = text(firstValue(row, 'subject'));
  if (!subjectSet.has(`${course.id}\u0000${normalized(subject)}`)) throw new Error(`Unknown subject for ${course.name}: ${subject || '(empty)'}`);

  const questionNumber = Number(firstValue(row, 'question_number', 'number'));
  if (!Number.isInteger(questionNumber) || questionNumber < 1) throw new Error('Question number must be a positive integer.');
  const topic = text(firstValue(row, 'topic'));
  const questionText = text(firstValue(row, 'question_text', 'question'));
  const questionType = text(firstValue(row, 'question_type', 'type')).toLowerCase();
  const practiceSection = text(
  firstValue(row, 'practice_section', 'activity_type')
  ).toLowerCase();

 if (!['learn', 'assignment', 'mock_test'].includes(practiceSection)) {
  throw new Error('Practice section must be learn, assignment, or mock_test.');
 }

 if (
  (practiceSection === 'mock_test' && questionType !== 'mcq') ||
  (['learn', 'assignment'].includes(practiceSection) && questionType !== 'written')
 ) {
  throw new Error(
    'Learn and Assignment require written questions; Mock Test requires MCQs.'
  );
 }
  const difficulty = text(firstValue(row, 'difficulty')).toLowerCase();
  const marks = Number(firstValue(row, 'marks'));
  const language = text(firstValue(row, 'language'));
  const writtenAnswer = text(firstValue(row, 'written_answer', 'answer'));
  const explanation = text(firstValue(row, 'answer_explanation', 'explanation'));
  if (!topic || !questionText) throw new Error('Topic and question text are required.');
  if (!['written', 'mcq'].includes(questionType)) throw new Error('Question type must be written or mcq.');
  if (!['easy', 'medium', 'difficult'].includes(difficulty)) throw new Error('Difficulty must be easy, medium, or difficult.');
  if (!Number.isFinite(marks) || marks <= 0) throw new Error('Marks must be a positive number.');
  if (!language) throw new Error('Language is required.');

  if (questionType === 'written') {
    if (!writtenAnswer) throw new Error('Written questions require a written answer.');
    if (row.options !== undefined && row.options !== null && row.options !== '') throw new Error('Written questions cannot include MCQ options.');
  return {
  course_id: course.id,
  puc_year:pucYear,
  practice_section:practiceSection,
  subject,
  question_number: questionNumber,
  topic,
  question_text: questionText,
  written_answer: writtenAnswer,
  answer_explanation: explanation || null,
  options: null,
  correct_option: null,
  difficulty: difficulty as NormalizedQuestion['difficulty'],
  marks,
  language,
  question_type: 'written',
  };
  }
  let optionsValue = firstValue(row, 'options');
  if (typeof optionsValue === 'string') {
    try { optionsValue = JSON.parse(optionsValue); } catch { optionsValue = optionsValue.split('|').map((option) => option.trim()); }
  }
  if (!Array.isArray(optionsValue) && ['option_a', 'option_b', 'option_c', 'option_d'].every((key) => key in row)) {
    optionsValue = [row.option_a, row.option_b, row.option_c, row.option_d];
  }
  if (!Array.isArray(optionsValue) || optionsValue.length !== 4 || optionsValue.some((option) => typeof option !== 'string' || !option.trim())) {
    throw new Error('MCQ questions require exactly four non-empty options.');
  }
  if (!explanation) throw new Error('MCQ questions require an answer explanation.');
  const correctRaw = text(firstValue(row, 'correct_option')).toUpperCase();
  const correctOption = /^[A-D]$/.test(correctRaw) ? correctRaw.charCodeAt(0) - 65 : Number(correctRaw);
  if (!Number.isInteger(correctOption) || correctOption < 0 || correctOption > 3) throw new Error('Correct option must be A-D or 0-3.');
  if (writtenAnswer) throw new Error('MCQ questions cannot include a written answer.');
 return {
  course_id: course.id,
  puc_year: pucYear,
  practice_section:practiceSection,
  subject,
  question_number: questionNumber,
  topic,
  question_text: questionText,
  written_answer: null,
  answer_explanation: explanation,
  options: optionsValue.map((option) => option.trim()),
  correct_option: correctOption,
  difficulty: difficulty as NormalizedQuestion['difficulty'],
  marks,
  language,
  question_type: 'mcq',
};
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return reply({ error: 'Authentication required.' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const publishableKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !publishableKey) return reply({ error: 'Upload service is not configured.' }, 503);
  const accessToken = authorization.slice('Bearer '.length);
  const client = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: authError } = await client.auth.getUser(accessToken);
  if (authError || !userData.user) return reply({ error: 'Authentication required.' }, 401);
   const { data: isAdmin, error: adminCheckError } = await client.rpc('is_platform_admin');

  if (adminCheckError || isAdmin !== true) {
    return reply({ error: 'Administrator access required.' }, 403);
  }

  let body: { content?: string; format?: string; action?: string };
  try { body = await request.json(); } catch { return reply({ error: 'A JSON request body is required.' }, 400); }
  if (typeof body.content !== 'string') {
  return reply({ error: 'Upload content must be text.' }, 400);
}

const contentBytes = new TextEncoder().encode(body.content).byteLength;

if (contentBytes === 0 || contentBytes > MAX_CONTENT_LENGTH) {
  return reply({
    error: `Upload content must be between 1 byte and ${MAX_CONTENT_LENGTH} bytes.`,
  }, 413);
}
  if (!['validate', 'insert'].includes(body.action ?? '')) return reply({ error: 'Action must be validate or insert.' }, 400);

  let rawRows: RawQuestion[];
  try { rawRows = parseContent(body.content, body.format ?? ''); } catch (caught) {
    return reply({ error: caught instanceof Error ? caught.message : 'The upload could not be parsed.' }, 400);
  }
  if (rawRows.length === 0) return reply({ inserted: 0, valid: 0, duplicates: 0, failed: 0, results: [] });

  const [{ data: courses, error: coursesError }, { data: subjects, error: subjectsError }] = await Promise.all([
    client.from('question_courses').select('id, name').limit(200),
    client.from('question_subjects').select('course_id, name').limit(1000),
  ]);
  if (coursesError || subjectsError) return reply({ error: 'The course catalogue could not be loaded.' }, 500);
  const courseByKey = new Map<string, { id: string; name: string }>();
  for (const course of courses ?? []) {
    courseByKey.set(normalized(course.id), course);
    courseByKey.set(normalized(course.name), course);
  }
  const subjectSet = new Set((subjects ?? []).map((subject) => `${subject.course_id}\u0000${normalized(subject.name)}`));

  const validRows: NormalizedQuestion[] = [];
  const validSourceRows: number[] = [];
  const results: Array<{ row: number; status: string; message?: string }> = [];
  const seenInUpload = new Set<string>();
  for (const [index, rawRow] of rawRows.entries()) {
    try {
      const question = normalizeQuestion(rawRow, courseByKey, subjectSet);
      const key = `${question.course_id}\u0000${normalized(question.subject)}\u0000${question.puc_year ?? 0}\u0000${normalized(question.question_text)}`;
      if (seenInUpload.has(key)) {
        results.push({ row: index + 1, status: 'duplicate', message: 'Duplicate question text in this upload.' });
      } else {
        seenInUpload.add(key);
        validRows.push(question);
        validSourceRows.push(index + 1);
      }
    } catch (caught) {
      results.push({ row: index + 1, status: 'failed', message: caught instanceof Error ? caught.message : 'Invalid question.' });
    }
  }

  const dryRun = body.action === 'validate';
  const importResult = validRows.length > 0
    ? await client.rpc('admin_import_question_batch', { p_rows: validRows, p_dry_run: dryRun })
    : { data: { inserted: 0, valid: 0, duplicates: 0, failed: 0, results: [] }, error: null };
  if (importResult.error) return reply({ error: `Database import failed: ${importResult.error.message}` }, 500);
  const dbResults = importResult.data?.results ?? [];
  results.push(...dbResults.map((item: { row: number; status: string; message?: string }) => ({
    ...item,
    row: validSourceRows[item.row - 1] ?? item.row,
  })));
  const inserted = Number(importResult.data?.inserted ?? 0);
  const duplicates = results.filter((item) => item.status === 'duplicate').length;
  const failed = results.filter((item) => item.status === 'failed').length;
  return reply({
    action: body.action,
    inserted,
    valid: dryRun ? Number(importResult.data?.valid ?? 0) : inserted,
    duplicates,
    failed,
    results: results.sort((left, right) => left.row - right.row),
  });
});
