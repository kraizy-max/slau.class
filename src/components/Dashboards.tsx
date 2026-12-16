import { BookOpen, Database, CalendarDays, CalendarRange, ClipboardList, CreditCard, FolderOpen, GraduationCap, LayoutDashboard, MessageSquare, Settings, UserCheck, Users } from 'lucide-react';
import { useState } from 'react';
import { CalendarPanel } from './calendar/CalendarPanel';
import { DocumentRepository, StaffDocuments } from './documents/Documents';
import { MessagesPanel, type ComposeIntent } from './messages/MessagesPanel';
import { DemoDataPanel } from './admin/DemoDataPanel';
import { MissingSessions } from './admin/MissingSessions';
import { PaymentsPanel } from './admin/PaymentsPanel';
import { SemestersPanel } from './admin/SemestersPanel';
import { SettingsPanel } from './admin/SettingsPanel';
import { UsersPanel } from './admin/UsersPanel';
import { PortalShell, type NavItem } from './PortalShell';
import { AssessmentsPanel } from './staff/AssessmentsPanel';
import { AttendancePanel } from './staff/AttendancePanel';
import { StudentAssessments, StudentAttendance, StudentGrades } from './student/StudentAcademics';
import { StudentPayments } from './student/StudentPayments';
import { StudentModules, StudentOverview } from './student/StudentScreens';
import { CourseUnitsPanel } from './units/CourseUnitsPanel';

const STUDENT_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'modules', label: 'Modules', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'assessments', label: 'Assessments', icon: <ClipboardList className="w-4 h-4" /> },
  { id: 'grades', label: 'Grades', icon: <GraduationCap className="w-4 h-4" /> },
  { id: 'payments', label: 'Payments', icon: <CreditCard className="w-4 h-4" /> },
  { id: 'documents', label: 'Documents', icon: <FolderOpen className="w-4 h-4" /> },
  { id: 'calendar', label: 'Calendar', icon: <CalendarDays className="w-4 h-4" /> },
  { id: 'messages', label: 'Messages', icon: <MessageSquare className="w-4 h-4" /> },
];

export function StudentHome() {
  const [tab, setTab] = useState('overview');
  const [compose, setCompose] = useState<ComposeIntent | null>(null);
  return (
    <PortalShell navItems={STUDENT_NAV} activeTab={tab} onTabChange={setTab}>
      {tab === 'overview' && (
        <div className="space-y-6">
          <StudentOverview onOpenModules={() => setTab('modules')} onOpenDocuments={() => setTab('documents')} />
          <StudentAttendance />
        </div>
      )}
      {tab === 'modules' && (
        <StudentModules
          onRequestChange={(draft) => {
            setCompose({ to: 'admin', draft });
            setTab('messages');
          }}
        />
      )}
      {tab === 'documents' && <DocumentRepository />}
      {tab === 'assessments' && <StudentAssessments />}
      {tab === 'grades' && <StudentGrades />}
      {tab === 'payments' && <StudentPayments />}
      {tab === 'calendar' && <CalendarPanel />}
      {tab === 'messages' && <MessagesPanel intent={compose} onIntentUsed={() => setCompose(null)} />}
    </PortalShell>
  );
}

const LECTURER_NAV: NavItem[] = [
  { id: 'units', label: 'Course Units', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'attendance', label: 'Attendance', icon: <UserCheck className="w-4 h-4" /> },
  { id: 'assessments', label: 'Assessments', icon: <GraduationCap className="w-4 h-4" /> },
  { id: 'messages', label: 'Messages', icon: <MessageSquare className="w-4 h-4" /> },
  { id: 'documents', label: 'Documents', icon: <FolderOpen className="w-4 h-4" /> },
  { id: 'calendar', label: 'Calendar', icon: <CalendarDays className="w-4 h-4" /> },
];

export function LecturerHome() {
  const [tab, setTab] = useState('units');
  return (
    <PortalShell navItems={LECTURER_NAV} activeTab={tab} onTabChange={setTab}>
      {tab === 'units' && <CourseUnitsPanel />}
      {tab === 'attendance' && <AttendancePanel />}
      {tab === 'assessments' && <AssessmentsPanel />}
      {tab === 'messages' && <MessagesPanel />}
      {tab === 'documents' && <StaffDocuments />}
      {tab === 'calendar' && <CalendarPanel />}
    </PortalShell>
  );
}

const ADMIN_NAV: NavItem[] = [
  { id: 'people', label: 'People', icon: <Users className="w-4 h-4" /> },
  { id: 'payments', label: 'Payments', icon: <CreditCard className="w-4 h-4" /> },
  { id: 'attendance', label: 'Attendance', icon: <UserCheck className="w-4 h-4" /> },
  { id: 'assessments', label: 'Assessments', icon: <GraduationCap className="w-4 h-4" /> },
  { id: 'units', label: 'Course Units', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'messages', label: 'Messages', icon: <MessageSquare className="w-4 h-4" /> },
  { id: 'documents', label: 'Documents', icon: <FolderOpen className="w-4 h-4" /> },
  { id: 'calendar', label: 'Calendar', icon: <CalendarDays className="w-4 h-4" /> },
  { id: 'semesters', label: 'Semesters', icon: <CalendarRange className="w-4 h-4" /> },
  { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  { id: 'demo', label: 'Demo data', icon: <Database className="w-4 h-4" /> },
];

export function AdminHome() {
  const [tab, setTab] = useState('people');
  return (
    <PortalShell navItems={ADMIN_NAV} activeTab={tab} onTabChange={setTab}>
      {tab === 'people' && <UsersPanel />}
      {tab === 'payments' && <PaymentsPanel />}
      {tab === 'attendance' && (
        <div className="space-y-6">
          <MissingSessions />
          <AttendancePanel />
        </div>
      )}
      {tab === 'assessments' && <AssessmentsPanel />}
      {tab === 'units' && <CourseUnitsPanel />}
      {tab === 'semesters' && <SemestersPanel />}
      {tab === 'messages' && <MessagesPanel />}
      {tab === 'documents' && <StaffDocuments />}
      {tab === 'calendar' && <CalendarPanel />}
      {tab === 'settings' && <SettingsPanel />}
      {tab === 'demo' && <DemoDataPanel />}
    </PortalShell>
  );
}
