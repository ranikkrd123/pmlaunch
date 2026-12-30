import { Component, Suspense, useCallback, useEffect, useState } from 'react';
import { Dropdown, Offcanvas } from 'react-bootstrap';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { relative } from '../lib/format.js';
import { install, useInstall } from '../lib/pwa.js';
import { useFetch } from '../lib/hooks.js';
import { Celebrations } from './play.jsx';
import { PushBanner, usePushEvents } from './push.jsx';
import { Avatar, ErrorState, Icon, Loading } from './ui.jsx';

const ADMIN = [
  [null, [['/admin/dashboard', 'grid-1x2', 'Dashboard'], ['/admin/submissions', 'camera-video', 'Submissions'], ['/admin/evaluations', 'clipboard-check', 'Evaluations']]],
  ['Training', [['/admin/programs', 'mortarboard', 'Programs'], ['/admin/phases', 'layers', 'Phases'], ['/admin/days', 'calendar3', 'Days'], ['/admin/tasks', 'list-task', 'Tasks'], ['/admin/questions', 'question-circle', 'Questions'], ['/admin/assignments', 'person-check', 'Assignments']]],
  ['Manage', [['/admin/users', 'people', 'Users'], ['/admin/reports', 'file-earmark-bar-graph', 'Reports'], ['/admin/weekly-reports', 'calendar-week', 'Weekly reports'], ['/admin/certificates', 'award', 'Certificates'], ['/admin/activity-logs', 'clock-history', 'Activity logs'], ['/admin/email', 'envelope', 'Email'], ['/admin/ai', 'stars', 'AI management'], ['/admin/settings', 'gear', 'Settings']]],
];
const STUDENT = [
  [null, [['/dashboard', 'grid-1x2', 'Dashboard'], ['/my-tasks', 'list-task', 'My tasks'], ['/my-programs', 'mortarboard', 'My programs']]],
  ['AI practice', [['/student/ai', 'stars', 'AI overview'], ['/student/ai-speaking-coach', 'mic', 'Speaking coach'], ['/student/ai/history', 'clock-history', 'AI history']]],
  ['My work', [['/my-submissions', 'camera-video', 'Submissions'], ['/my-results', 'award', 'Results'], ['/my-progress', 'graph-up', 'Progress'], ['/my-reports', 'calendar-week', 'Weekly reports'], ['/final-assessment', 'patch-check', 'Final assessment']]],
];
// The bar at the bottom of phones: the pages used most. The icon is filled on the open page.
const QUICK = {
  admin: [['/admin/dashboard', 'house-door', 'Home'], ['/admin/submissions', 'camera-video', 'Review'], ['/admin/users', 'people', 'Users'], ['/admin/programs', 'mortarboard', 'Programs']],
  student: [['/dashboard', 'house-door', 'Home'], ['/my-tasks', 'clipboard-check', 'Tasks'], ['/my-programs', 'mortarboard', 'Program'], ['/my-submissions', 'camera-video', 'Videos']],
};

class ErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <ErrorState error={{ message: 'This page could not be shown.' }} onRetry={() => window.location.reload()} /> : this.props.children; }
}

function Bell({ base, notices }) {
  const q = useFetch('/notifications', { pageSize: 6 });
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { reload } = q;
  useEffect(() => { reload(); }, [pathname, notices, reload]);
  useEffect(() => { const t = setInterval(() => document.visibilityState === 'visible' && reload(), 60_000); return () => clearInterval(t); }, [reload]);
  useEffect(() => { window.addEventListener('notices-read', reload); return () => window.removeEventListener('notices-read', reload); }, [reload]);
  const unread = q.data?.unread ?? 0;
  const open = async (n) => { if (!n.readAt) await api.post(`/notifications/${n.id}/read`).catch(() => {}); reload(); if (n.link) navigate(n.link); };
  return (
    <Dropdown align="end">
      <Dropdown.Toggle as="button" className="icon-btn no-caret" aria-label={`Notifications, ${unread} unread`}><Icon name="bell" />{unread > 0 && <span className="dot">{unread > 9 ? '9+' : unread}</span>}</Dropdown.Toggle>
      <Dropdown.Menu className="notif-menu">
        <div className="notif-head"><strong>Notifications</strong><Link to={`${base}/notifications`}>See all</Link></div>
        {q.data?.items.length ? q.data.items.map((n) => (
          <Dropdown.Item as="button" key={n.id} className={`notif ${n.readAt ? '' : 'unread'}`} onClick={() => open(n)}><span className="fw-semibold">{n.title}</span><span className="d-block text-secondary text-truncate">{n.body}</span><small className="text-secondary">{relative(n.createdAt)}</small></Dropdown.Item>
        )) : <div className="p-3 text-secondary">You are up to date.</div>}
      </Dropdown.Menu>
    </Dropdown>
  );
}

export default function Layout({ admin }) {
  const { user, logout, platformName } = useAuth();
  const [open, setOpen] = useState(false);
  const { mode } = useInstall();
  const [notices, setNotices] = useState(0);
  usePushEvents(user.id, useCallback(() => setNotices((n) => n + 1), []));
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  const nav = (
    <nav className="side-nav" aria-label="Main">
      {(admin ? ADMIN : STUDENT).map(([heading, links]) => (
        <div key={heading ?? 'main'}>{heading && <div className="nav-heading">{heading}</div>}
          {links.map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/student/ai'} className="nav-item-link"><Icon name={icon} />{label}</NavLink>)}</div>
      ))}
    </nav>
  );
  const brand = <Link to={admin ? '/admin/dashboard' : '/dashboard'} className="brand"><img src="/favicon.svg" alt="" width="38" height="38" />{platformName}</Link>;
  return (
    <div className="app">
      <a className="visually-hidden-focusable skip" href="#main">Skip to content</a>
      <aside className="sidebar d-none d-lg-flex">{brand}{nav}</aside>
      <Offcanvas show={open} onHide={() => setOpen(false)} className="sidebar-drawer" aria-label="Menu"><Offcanvas.Header closeButton>{brand}</Offcanvas.Header><Offcanvas.Body>{nav}</Offcanvas.Body></Offcanvas>
      <div className="main-col">
        <div className="topbar">
          <button type="button" className="icon-btn d-lg-none" onClick={() => setOpen(true)} aria-label="Open menu"><Icon name="list" /></button>
          <img src="/favicon.svg" alt="" width="34" height="34" className="d-lg-none flex-shrink-0" /><span className="d-lg-none fw-semibold text-truncate">{platformName}</span>
          <div className="ms-auto d-flex align-items-center gap-2">
            <Bell base={admin ? '/admin' : ''} notices={notices} />
            <Dropdown align="end">
              <Dropdown.Toggle as="button" className="user-btn no-caret" aria-label="Account menu"><Avatar user={user} /><span className="d-none d-sm-inline">{user.fullName}</span><Icon name="chevron-down" className="small" /></Dropdown.Toggle>
              <Dropdown.Menu><Dropdown.Item as={Link} to={admin ? '/admin/profile' : '/profile'}>Profile and password</Dropdown.Item>{mode === 'prompt' && <Dropdown.Item as="button" onClick={install}>Install the app</Dropdown.Item>}<Dropdown.Divider /><Dropdown.Item as="button" onClick={logout}>Sign out</Dropdown.Item></Dropdown.Menu>
            </Dropdown>
          </div>
        </div>
        <main id="main" className="content">{pathname.endsWith('/dashboard') && <PushBanner admin={admin} />}<ErrorBoundary key={pathname}><Suspense fallback={<Loading />}><Outlet /></Suspense></ErrorBoundary></main>
      </div>
      {!admin && <Celebrations />}
      <nav className="bottom-nav d-lg-none" aria-label="Quick links">{QUICK[admin ? 'admin' : 'student'].map(([to, icon, label]) => <NavLink key={to} to={to}><span className="pill"><Icon name={icon} /><Icon name={`${icon}-fill`} /></span>{label}</NavLink>)}</nav>
    </div>
  );
}
