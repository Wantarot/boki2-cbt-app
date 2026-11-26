import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const shogyo = require('../js/data/questions_shogyo.js');
const kogyo = require('../js/data/questions_kogyo.js');
const mockExams = require('../js/data/mock_exams.js');

let errors = 0;

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    errors++;
  }
}

function checkJournalItem(item, context) {
  const dSum = item.answer.debit.reduce((s, r) => s + r.amount, 0);
  const cSum = item.answer.credit.reduce((s, r) => s + r.amount, 0);
  assert(dSum === cSum && dSum > 0, `${context} (${item.id}): debit ${dSum} != credit ${cSum}`);
  const accountSet = new Set(item.accounts);
  for (const r of [...item.answer.debit, ...item.answer.credit]) {
    assert(accountSet.has(r.account), `${context} (${item.id}): account "${r.account}" not in dropdown options`);
  }
}

function checkFillItem(item, context) {
  assert(Array.isArray(item.fields) && item.fields.length > 0, `${context} (${item.id}): missing fields`);
  for (const f of item.fields) {
    assert(typeof f.answer === 'number' && Number.isFinite(f.answer), `${context} (${item.id}): field ${f.id} invalid answer`);
  }
}

for (const q of [...shogyo, ...kogyo]) {
  if (q.type === 'journal') checkJournalItem(q, 'Practice');
  else if (q.type === 'fill') checkFillItem(q, 'Practice');
  else assert(false, `Unknown type ${q.type} on ${q.id}`);
}

for (const exam of mockExams) {
  let examSum = 0;
  for (const sec of exam.sections) {
    let secSum = 0;
    for (const item of sec.items) {
      secSum += item.points;
      if (item.type === 'journal') {
        checkJournalItem(item, `Mock ${exam.id} Sec ${sec.sectionNo}`);
      } else if (item.type === 'fill') {
        checkFillItem(item, `Mock ${exam.id} Sec ${sec.sectionNo}`);
        const fieldPts = item.fields.reduce((s, f) => s + (f.points || 0), 0);
        assert(fieldPts === item.points, `Mock ${exam.id} ${item.id}: field points ${fieldPts} != item points ${item.points}`);
      }
    }
    assert(secSum === sec.points, `Mock ${exam.id} Sec ${sec.sectionNo}: items sum ${secSum} != section points ${sec.points}`);
    examSum += sec.points;
  }
  assert(examSum === 100, `Mock ${exam.id}: total points ${examSum} != 100`);
}

if (errors === 0) {
  console.log(`ALL CHECKS PASSED: ${shogyo.length} Shogyo, ${kogyo.length} Kogyo, ${mockExams.length} Mock Exams (100pts each).`);
} else {
  console.error(`FAILED with ${errors} error(s).`);
  process.exit(1);
}
