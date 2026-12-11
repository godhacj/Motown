// Page components for src/App.jsx (routes are defined there).
// Every page except the shell and the home page is lazy-loaded, so each
// becomes its own chunk and a visitor downloads only the pages they open.
// Layout wraps <Outlet> in <Suspense>.

import { lazy } from 'react'
import Layout from '../layout/Layout'
import Home from '../pages/Home'

export const Library = lazy(() => import('../pages/Library'))
export const Management = lazy(() => import('../pages/Management'))
export const Settings = lazy(() => import('../pages/Settings'))
export const SignOut = lazy(() => import('../pages/SignOut'))
export const NotFound = lazy(() => import('../pages/NotFound'))
export const Academics = lazy(() => import('../pages/admin/Academics'))
export const Club = lazy(() => import('../pages/admin/Club'))
export const Domestic = lazy(() => import('../pages/admin/Domestic'))
export const House = lazy(() => import('../pages/admin/House'))
export const AggreyChapel = lazy(() => import('../pages/admin/Chapel/Aggrey-chapel'))
export const Catholic = lazy(() => import('../pages/admin/Chapel/Catholic'))
export const Infrastructure = lazy(() => import('../pages/admin/Data/Infrastructure'))
export const Records = lazy(() => import('../pages/admin/Data/Records'))
export const StaffData = lazy(() => import('../pages/admin/Data/Staff-data'))
export const StudentData = lazy(() => import('../pages/admin/Data/Student-data'))
export const AdminLibrary = lazy(() => import('../pages/admin/Library'))
export const Media = lazy(() => import('../pages/admin/Media'))
export const AdminPtaShop = lazy(() => import('../pages/admin/PtaShop'))
export const Accounts = lazy(() => import('../pages/admin/Accounts'))
export const Announcement = lazy(() => import('../pages/advanced/Announcement'))
export const Chat = lazy(() => import('../pages/advanced/Chat'))
export const Syllabus = lazy(() => import('../pages/advanced/Syllabus'))
export const About = lazy(() => import('../pages/core/About'))
export const Gallery = lazy(() => import('../pages/core/Gallery'))
export const Map = lazy(() => import('../pages/core/Map'))
export const Page = lazy(() => import('../pages/core/Page'))
export const PtaShop = lazy(() => import('../pages/core/PTA-shop'))
export const Checkout = lazy(() => import('../pages/core/Checkout'))
export const AdminLogin = lazy(() => import('../pages/Log-in-pages/AdminLogin'))
export const StudentLogin = lazy(() => import('../pages/Log-in-pages/StudentLogin'))
export const TeacherLogin = lazy(() => import('../pages/Log-in-pages/TeacherLogin'))
export const Student = lazy(() => import('../pages/Student/Student'))
export const ProspectStudent = lazy(() => import('../pages/Student/ProspectStudent'))
export const Teacher = lazy(() => import('../pages/teacher/teacher'))

export { Layout, Home }
