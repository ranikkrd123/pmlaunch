// Conversation topics of the speaking coach. They follow the days of the training and never use a day that is still locked.
import { AssignmentUser } from '../../models/index.js';
import { taskTree, visibleTo } from '../assignments.js';

const t = (key, from, to, title, about) => ({ key, from, to, title, about });
export const TOPICS = [
  t('basics', 1, 5, 'Introducing yourself', 'Self introduction, daily sentences, basic grammar, questions and answers'),
  t('daily_office', 6, 20, 'Daily and office conversation', 'Daily life, office conversation, email and phone, talking to clients'),
  t('meetings', 21, 30, 'Meetings', 'Meetings, daily standup, client meetings, sprint planning, minutes of a meeting'),
  t('software', 31, 40, 'Talking about software', 'Software development, frontend and backend, databases and APIs, developers and QA'),
  t('planning', 41, 50, 'Project planning', 'Planning, scope, risks, giving out tasks, resources'),
  t('documents', 51, 60, 'Project documents', 'BRD, PRD, SRS, proposals, reviewing documentation'),
  t('tools', 61, 70, 'Reports and tools', 'Excel and reporting, Jira, Kanban, ClickUp'),
  t('agile', 71, 78, 'Agile and Scrum', 'Agile, Scrum roles, sprint planning, review, retrospective'),
  t('delivery', 79, 86, 'Running a project', 'Collecting requirements, estimates, giving out work, progress, QA and UAT, client approval'),
  t('interview', 87, 90, 'Job interviews', 'Interview questions, resume, project experience, HR and project manager mock interviews'),
];
export const topicTitle = (key) => TOPICS.find((x) => x.key === key)?.title ?? key;

/** The program a student is working on now, its open days, and the topics that belong to them. */
export async function openTopics(userId) {
  const rows = await AssignmentUser.findAll({ where: visibleTo(userId), include: taskTree(), order: [['availableAt', 'DESC'], ['id', 'DESC']] });
  const usable = rows.filter((r) => r.task.day.program.aiEnabled && !r.task.day.program.deletedAt);
  if (!usable.length) return { program: null, currentDay: null, topics: [], switchedOff: rows.length > 0 };
  const { program } = usable[0].task.day;
  const days = usable.filter((r) => r.task.day.programId === program.id)
    .map((r) => ({ taskId: r.taskId, dayNumber: r.task.day.dayNumber, title: r.task.title, manual: r.isManual, task: r.task })).sort((a, b) => a.dayNumber - b.dayNumber || a.taskId - b.taskId);
  // A task that a trainer opened early does not move the student forward.
  const currentDay = (days.filter((d) => !d.manual).at(-1) ?? days.at(-1)).dayNumber;
  const topics = TOPICS.map((x) => ({ ...x, days: days.filter((d) => d.dayNumber >= x.from && d.dayNumber <= x.to) }));
  return { program, currentDay, topics };
}
