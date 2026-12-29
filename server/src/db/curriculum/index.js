// The approved curriculum: "IT Project Manager Training Flow, 90 Days" (PDF). Phases, day ranges and topics follow it exactly.
// Where the PDF covers several days with one topic, the split into single days is ours.
import phase1 from './phase1.js';
import { phase2, phase3 } from './phase2-3.js';
import { phase4, phase5 } from './phase4-5.js';
import { phase6, phase7 } from './phase6-7.js';
import { phase8, phase9 } from './phase8-9.js';

export const PROGRAM = {
  title: 'IT Project Manager Training – 90 Days',
  description: 'Beginner to job ready in 90 days: English communication, meetings, IT basics, project management, documentation, tools, Agile and Scrum, real project handling and job preparation. First target role: Project Coordinator or Project Management Trainee.',
  durationDays: 90,
};
const CRITERIA = {
  speaking: [['Pronunciation', 20], ['Grammar', 20], ['Sentence Formation', 20], ['Confidence', 20], ['Fluency', 20]],
  writing: [['Clear purpose and structure', 30], ['Grammar and spelling', 25], ['Professional tone', 25], ['Spoken explanation', 20]],
  meeting: [['Structure of the meeting', 25], ['Clarity', 25], ['Handling people and problems', 25], ['Confidence and language', 25]],
  knowledge: [['Correct understanding', 30], ['Examples and reasons', 25], ['Completeness', 25], ['Clear spoken English', 20]],
  document: [['Completeness', 30], ['Structure and format', 20], ['Correct and realistic content', 30], ['Language', 20]],
  tool: [['Correct setup', 30], ['Accuracy of data', 25], ['Practical use', 25], ['Explanation', 20]],
  simulation: [['Correct process', 25], ['Decisions and reasons', 25], ['Documents', 25], ['Communication', 25]],
  job: [['Content and honesty', 30], ['Professional presentation', 25], ['Use of examples', 25], ['Language and confidence', 20]],
};
const list = (items) => items.map((i) => `• ${i}`).join('\n');
const MINUTES = 165; // 30 + 45 + 45 + 30 + 15, the daily training format of the PDF

const toTask = (phasePass) => (d) => ({
  dayNumber: d.n,
  title: d.title,
  task: {
    title: d.title,
    submissionType: d.type,
    learningObjectives: d.obj.join('\n'),
    explanation: `${d.en}\n\nहिंदी में: ${d.hi}`,
    examples: list(d.ex),
    instructions: [
      `1. English speaking (30 min): ${d.speak}`,
      '2. Today\'s topic (45 min): Read the explanation and the examples twice. Write five new words with their meaning and use each one in your own sentence.',
      '3. Practical training (45 min): Do the practical activity below.',
      '4. Assignment (30 min): Complete the assignment below and upload it.',
      '5. Revision and test (15 min): Close your notes. Say aloud the three most important points of today. Then check your work against the marking list.',
    ].join('\n'),
    activity: d.act,
    assignment: d.assign,
    videoInstructions: d.vid ?? null,
    expectedSubmission: d.out,
    expectedDurationMin: d.video ? d.video[0] * 60 : null,
    expectedDurationMax: d.video ? d.video[1] * 60 : null,
    maxMarks: 100,
    passingMarks: d.pass ?? phasePass,
    estimatedMinutes: MINUTES,
  },
  questions: d.q,
  criteria: CRITERIA[d.crit].map(([name, maxMarks]) => ({ name, maxMarks })),
});
const phase = (title, pass, days) => ({ title, days: days.map(toTask(pass)) });

export const PHASES = [
  phase('English Communication', 50, phase1),
  phase('Meeting Management', 55, phase2),
  phase('IT Industry Fundamentals', 55, phase3),
  phase('Project Management Fundamentals', 60, phase4),
  phase('Documentation', 60, phase5),
  phase('Project Management Tools', 60, phase6),
  phase('Agile and Scrum', 60, phase7),
  phase('Real Project Handling', 65, phase8),
  phase('Job Preparation', 65, phase9),
];
