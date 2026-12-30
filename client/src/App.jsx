import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { Empty, ErrorState, Loading } from './components/ui.jsx';
import { Mascot } from './components/play.jsx';
import { useAuth } from './lib/auth.jsx';
import Login from './pages/Login.jsx';
import { ForgotPassword, ResetPassword } from './pages/Password.jsx';
import Verify from './pages/Verify.jsx';

const page = (load, name = 'default') => lazy(() => load().then((m) => ({ default: m[name] })));
const training = () => import('./pages/admin/Training.jsx');
const users = () => import('./pages/admin/Users.jsx');
const lists = () => import('./pages/admin/Lists.jsx');
const work = () => import('./pages/student/Work.jsx');
const AdminDashboard = page(() => import('./pages/admin/Dashboard.jsx'));
const [Programs, ProgramDetail, Phases, Days] = ['Programs', 'ProgramDetail', 'Phases', 'Days'].map((n) => page(training, n));
const [Users, UserCreate, UserDetail] = ['Users', 'UserCreate', 'UserDetail'].map((n) => page(users, n));
const [Tasks, Questions, Evaluations, ActivityLogs] = ['Tasks', 'Questions', 'Evaluations', 'ActivityLogs'].map((n) => page(lists, n));
const Submissions = page(() => import('./pages/admin/Submissions.jsx'));
const [Assessment, Completion, Certificates] = ['Assessment', 'Completion', 'Certificates'].map((n) => page(() => import('./pages/admin/Completion.jsx'), n));
const [WeeklyReports, WeeklyReport] = ['WeeklyReports', 'WeeklyReport'].map((n) => page(() => import('./pages/WeeklyReports.jsx'), n));
const FinalAssessment = page(() => import('./pages/student/FinalAssessment.jsx'));
const Assignments = page(() => import('./pages/admin/Assignments.jsx'));
const TaskForm = page(() => import('./pages/admin/TaskForm.jsx'));
const Review = page(() => import('./pages/admin/Review.jsx'));
const Email = page(() => import('./pages/admin/Email.jsx'));
const Reports = page(() => import('./pages/admin/Reports.jsx'));
const Schedule = page(() => import('./pages/admin/Schedule.jsx'));
const Settings = page(() => import('./pages/admin/Settings.jsx'));
const [AiHome, AiHistory, AiFeedback] = ['AiHome', 'AiHistory', 'AiFeedback'].map((n) => page(() => import('./pages/student/Ai.jsx'), n));
const [Coach, CoachReport] = ['Coach', 'CoachReport'].map((n) => page(() => import('./pages/student/Coach.jsx'), n));
const [AiAdmin, AiAdminFeedback, AiAdminSession] = ['AiAdmin', 'AiAdminFeedback', 'AiAdminSession'].map((n) => page(() => import('./pages/admin/Ai.jsx'), n));
const Notifications = page(() => import('./pages/Notifications.jsx'));
const Profile = page(() => import('./pages/Profile.jsx'));
const Dashboard = page(() => import('./pages/student/Dashboard.jsx'));
const TaskDetail = page(() => import('./pages/student/TaskDetail.jsx'));
const Progress = page(() => import('./pages/student/Progress.jsx'));
const [MyTasks, MyPrograms, MyProgram, MySubmissions, MySubmission, MyResults] = ['MyTasks', 'MyPrograms', 'MyProgram', 'MySubmissions', 'MySubmission', 'MyResults'].map((n) => page(work, n));

const NotFound = () => <Empty icon="compass" title="Page not found">Use the menu to continue.</Empty>;

export default function App() {
  const { status, user, restore } = useAuth();
  const location = useLocation();
  // Certificates can be checked by anyone, with or without an account.
  if (/^\/verify(\/|$)/.test(location.pathname)) return <Routes><Route path="/verify/:number?" element={<Verify />} /></Routes>;
  if (status === 'loading') return <div className="splash"><Mascot /><Loading /></div>;
  if (status === 'offline') return <div className="splash"><Mascot mood="sleep" /><ErrorState error={{ message: 'No connection. Check your internet, then try again.' }} onRetry={restore} /></div>;
  if (location.pathname === '/forgot-password') return <ForgotPassword />; // links in e-mails work with or without a session
  if (location.pathname === '/reset-password') return <ResetPassword />;
  if (!user) return <Routes><Route path="/login" element={<Login />} /><Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname + location.search }} />} /></Routes>;

  // These checks only decide what to show. The API enforces roles on every request.
  const admin = user.role === 'super_admin';
  const home = admin ? '/admin/dashboard' : '/dashboard';
  const { from } = location.state ?? {};
  const target = from && from.startsWith('/admin') === admin && from !== '/' ? from : home;
  return (
    <Suspense fallback={<Loading />}><Routes>
      <Route path="/login" element={<Navigate to={target} replace />} />
      <Route path="/" element={<Navigate to={home} replace />} />
      {admin ? (
        <Route path="/admin" element={<Layout admin />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboard />} />
          <Route path="users" element={<Users />} /><Route path="users/create" element={<UserCreate />} /><Route path="users/:id" element={<UserDetail />} /><Route path="users/:id/programs/:programId" element={<Schedule />} /><Route path="users/:id/programs/:programId/completion" element={<Completion />} />
          <Route path="programs" element={<Programs />} /><Route path="programs/:id" element={<ProgramDetail />} /><Route path="programs/:id/assessment" element={<Assessment />} />
          <Route path="phases" element={<Phases />} /><Route path="days" element={<Days />} />
          <Route path="tasks" element={<Tasks />} /><Route path="tasks/create" element={<TaskForm key="new" />} /><Route path="tasks/:id" element={<TaskForm key="edit" />} />
          <Route path="questions" element={<Questions />} /><Route path="assignments" element={<Assignments />} />
          <Route path="submissions" element={<Submissions />} /><Route path="submissions/:id/review" element={<Review />} />
          <Route path="evaluations" element={<Evaluations />} /><Route path="reports" element={<Reports />} /><Route path="weekly-reports" element={<WeeklyReports admin />} /><Route path="weekly-reports/:id" element={<WeeklyReport admin />} /><Route path="certificates" element={<Certificates />} />
          <Route path="notifications" element={<Notifications />} /><Route path="settings" element={<Settings />} /><Route path="email" element={<Email />} />
          <Route path="ai" element={<AiAdmin />} /><Route path="ai/feedback/:id" element={<AiAdminFeedback />} /><Route path="ai/sessions/:id" element={<AiAdminSession />} />
          <Route path="activity-logs" element={<ActivityLogs />} /><Route path="profile" element={<Profile />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      ) : (
        <Route element={<Layout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/my-programs" element={<MyPrograms />} /><Route path="/my-programs/:id" element={<MyProgram />} />
          <Route path="/my-tasks" element={<MyTasks />} /><Route path="/my-tasks/:id" element={<TaskDetail />} />
          <Route path="/my-submissions" element={<MySubmissions />} /><Route path="/my-submissions/:id" element={<MySubmission />} />
          <Route path="/my-results" element={<MyResults />} /><Route path="/my-progress" element={<Progress />} />
          <Route path="/my-reports" element={<WeeklyReports />} /><Route path="/my-reports/:id" element={<WeeklyReport />} /><Route path="/final-assessment" element={<FinalAssessment />} />
          <Route path="/student/ai" element={<AiHome />} /><Route path="/student/ai/history" element={<AiHistory />} /><Route path="/student/ai/feedback/:id" element={<AiFeedback />} />
          <Route path="/student/ai-speaking-coach" element={<Coach />} /><Route path="/student/ai-speaking-coach/:id" element={<CoachReport />} />
          <Route path="/notifications" element={<Notifications />} /><Route path="/profile" element={<Profile />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      )}
      <Route path="*" element={<NotFound />} />
    </Routes></Suspense>
  );
}
