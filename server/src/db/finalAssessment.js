// The eight parts of the final assessment. A program gets a copy when an administrator adds it; every text can be edited afterwards.
const written = [['Correct understanding', 40], ['Examples and reasons', 30], ['Completeness', 20], ['Clear language', 10]];
const practical = [['Completeness', 30], ['Correct and realistic content', 30], ['Structure and format', 20], ['Language', 20]];
const spoken = [['Correct process and answers', 30], ['Handling people and problems', 25], ['Clarity and structure', 25], ['Confidence and language', 20]];

export const FINAL_ASSESSMENT = [
  { key: 'it_fundamentals', title: 'IT Fundamentals Assessment', type: 'written', minutes: 60, criteria: written,
    objective: 'Show that you understand how software is built and run.',
    instructions: 'Answer every question in your own words. Use a short example where you can.\nयह लिखित परीक्षा है। हर सवाल का जवाब अपने शब्दों में लिखें।',
    questions: ['Explain frontend, backend and database with one example application.', 'What is an API? Describe one situation in which two systems need it.', 'What is the difference between the development, testing and production environment?', 'What do developers, QA, DevOps and UI/UX designers each do in a project?', 'What is the difference between hosting, a domain and cloud?', 'A client says "the website is down". Which five questions do you ask first?'] },
  { key: 'pm_theory', title: 'Project Management Theory Assessment', type: 'written', minutes: 60, criteria: written,
    objective: 'Explain the main ideas of project management and when to use them.',
    instructions: 'Answer every question. Give reasons, not only definitions.',
    questions: ['Describe the five phases of a project and one result of each phase.', 'What are scope, time and cost, and what happens when one of them changes?', 'What is the difference between a risk and an issue? Give one example of each.', 'Who is a stakeholder? How do you decide whom to inform and how often?', 'What is scope creep and how do you control it?', 'When would you choose Waterfall, and when Agile?'] },
  { key: 'documentation', title: 'Documentation Practical', type: 'multiple_files', minutes: 120, criteria: practical,
    objective: 'Write the documents a project manager uses every week.',
    instructions: 'Case: a dental clinic wants online appointment booking in eight weeks.\n1. Write a one-page project charter.\n2. Write a requirement document with at least ten requirements.\n3. Write the minutes of a 30-minute kick-off meeting with decisions, actions, owners and dates.\n4. Write one weekly status report for week 3, in which one task is late.',
    expected: 'Four documents (DOCX or PDF).', questions: [] },
  { key: 'jira_excel', title: 'Jira and Excel Practical', type: 'multiple_files', minutes: 120, criteria: practical,
    objective: 'Set up and use a project board and a tracking sheet.',
    instructions: 'Use the dental clinic case.\n1. Jira (or a similar board): create one epic, at least eight stories or tasks, one sprint and one bug. Upload screenshots of the board and the sprint.\n2. Excel: make a project plan with task, owner, start, end, status and % complete, a risk register with at least five risks, and one summary with formulas.',
    expected: 'Screenshots (PNG, JPG or PDF) and one Excel file.', questions: [] },
  { key: 'agile_scrum', title: 'Agile and Scrum Questions', type: 'written', minutes: 45, criteria: written,
    objective: 'Explain Scrum and use it in practical situations.',
    instructions: 'Answer every question. Questions 4 to 6 describe real situations: say what you would do and why.',
    questions: ['Name the Scrum roles, events and artifacts, and the purpose of each.', 'What is the difference between the product backlog and the sprint backlog?', 'What are story points and velocity?', 'In the middle of a sprint the client asks for a new urgent feature. What do you do?', 'The daily stand-up takes 40 minutes every day. How do you fix it?', 'At the end of the sprint two of eight stories are not finished. What happens now?'] },
  { key: 'case_study', title: 'Real Project Case Study', type: 'multiple_files', minutes: 180, criteria: practical,
    objective: 'Plan and lead a complete project from the first request to the handover.',
    instructions: 'Case: a retail chain with 12 shops wants an app for stock and orders. Budget: 15 lakh rupees. Time: four months. Team: two developers, one QA, one designer.\nWrite a case study with: goal and scope, work breakdown, timeline with milestones, team plan, five risks with a plan for each, communication plan, UAT plan, and what you do when the project is three weeks late in month three.\nRecord a short video in which you present your plan.',
    expected: 'One document (DOCX or PDF) and one video of 5 to 8 minutes.', video: [5, 8], questions: [] },
  { key: 'client_meeting', title: 'Client Meeting Simulation', type: 'video', minutes: 60, criteria: spoken,
    objective: 'Lead a client meeting in which there is a problem.',
    instructions: 'Record a client meeting. A friend or your trainer can play the client.\nSituation: the release is one week late, and the client also asks for a new feature.\nOpen the meeting, explain the delay honestly, offer a solution, handle the new request as a change request, repeat the decisions and close the meeting.',
    expected: 'One video of 8 to 12 minutes.', video: [8, 12], questions: [] },
  { key: 'interview', title: 'Final Interview Simulation', type: 'video', minutes: 45, criteria: spoken,
    objective: 'Answer the questions of a real project manager interview.',
    instructions: 'Record one take without reading. Answer all questions below as in a real interview.',
    expected: 'One video of 8 to 12 minutes.', video: [8, 12],
    questions: ['Introduce yourself and say why you want to work as a project coordinator.', 'Tell me about a project from your training: situation, task, action, result.', 'How do you handle a team member who misses deadlines?', 'How do you tell a client that the project is late?', 'Which tools do you use, and for what?', 'Where do you want to be in two years?'] },
];
export const PASS_PERCENT = 60;
