// Renders shared UI components on their own, for the handbook screenshots.
// Open http://localhost:5173/docs/handbook/screens/showcase.html with the dev server running (?only=modal|confirm|gate|share for dialogs).
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ThemeProvider } from 'next-themes'
import '../../../src/styles/global.css'
import '../../../src/styles/App.css'
import '../../../src/styles/SettingsConfig.css'
import { AdminAuthProvider } from '../../../src/contexts/AdminAuthContext.jsx'
import { NotchProvider } from '../../../src/contexts/NotchContext.jsx'
import { SocketProvider } from '../../../src/contexts/SocketContext.jsx'
import { SettingsProvider } from '../../../src/contexts/SettingsContext.jsx'
import { FiUsers, FiKey, FiInbox, FiSend } from 'react-icons/fi'
import { Notice, Modal, ConfirmDialog, Button, Pill, Tabs, Toolbar, SearchInput, Stats, Loading, Empty, DataTable, Field, FormGrid, ImageUpload, Toggle, PlaceholderSection } from '../../../src/components/admin/AdminKit'
import StatusScreen from '../../../src/components/StatusScreen'
import ShareDialog from '../../../src/components/ShareDialog'
import SignInGateModal from '../../../src/components/SignInGateModal'
import ThemeToggle from '../../../src/components/ThemeToggle'
import Tooltip from '../../../src/components/Tooltip'
import '../../../src/styles/core/Gallery.css'
import { galleryImages } from '../../../src/routes/galleryImages'

const only = new URLSearchParams(location.search).get('only')
const Box = ({ id, w, children }) => (
  <section data-shot={id} style={{ padding: 18, background: 'var(--background-page)', width: w || 'fit-content', minWidth: 260 }}>{children}</section>
)
const rows = [
  { _id: 1, id: 'ACH-S-014', name: 'Abena Asante', form: 'SHS 2', status: 'Active' },
  { _id: 2, id: 'ACH-S-027', name: 'Kofi Mensah', form: 'SHS 1', status: 'Suspended' },
  { _id: 3, id: 'ACH-S-031', name: 'Esi Boateng', form: 'SHS 3', status: 'Graduated' },
]
const tone = { Active: 'success', Suspended: 'danger', Graduated: 'neutral' }

function All() {
  const [tab, setTab] = useState('students'); const [q, setQ] = useState(''); const [on, setOn] = useState(true)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, padding: 20, background: 'var(--background-page)' }}>
      <Box id="buttons"><div style={{ display: 'flex', gap: 8 }}><Button>Primary</Button><Button variant="ghost">Ghost</Button><Button variant="success">Success</Button><Button variant="danger">Danger</Button><Button size="sm">Small</Button><Button disabled>Disabled</Button></div></Box>
      <Box id="pills"><div style={{ display: 'flex', gap: 8 }}><Pill>Neutral</Pill><Pill tone="accent">Accent</Pill><Pill tone="success">Success</Pill><Pill tone="warning">Warning</Pill><Pill tone="danger">Danger</Pill></div></Box>
      <Box id="notice" w={560}><div style={{ display: 'grid', gap: 8 }}>
        <Notice notice={{ type: 'success', text: 'Saved. The student record is up to date.' }} onClose={() => {}} />
        <Notice notice={{ type: 'error', text: 'Could not save: the server is unreachable.' }} onClose={() => {}} />
        <Notice notice={{ type: 'info', text: 'Tokens are sent in demo mode until an SMS provider is set.' }} onClose={() => {}} /></div></Box>
      <Box id="tabs" w={620}><Tabs value={tab} onChange={setTab} tabs={[{ id: 'students', label: 'Students', icon: FiUsers, count: 315 }, { id: 'tokens', label: 'Tokens', icon: FiKey, count: 42 }, { id: 'outbox', label: 'Outbox', icon: FiInbox }]} /></Box>
      <Box id="toolbar" w={620}><Toolbar><SearchInput value={q} onChange={setQ} placeholder="Search students…" /><select className="ak-input" defaultValue=""><option value="">All forms</option></select><Button><FiSend /> Send tokens</Button></Toolbar></Box>
      <Box id="stats" w={620}><Stats items={[{ label: 'Students', value: 315 }, { label: 'Tokens issued', value: 42, tone: 'success' }, { label: 'Pending', value: 7, tone: 'warning' }, { label: 'Revenue', value: 'GH₵ 4,820.00' }]} /></Box>
      <Box id="datatable" w={620}><DataTable rows={rows} onRowClick={() => {}} columns={[{ key: 'id', label: 'Student ID' }, { key: 'name', label: 'Name' }, { key: 'form', label: 'Form' }, { key: 'status', label: 'Status', render: (r) => <Pill tone={tone[r.status]}>{r.status}</Pill> }]} /></Box>
      <Box id="loading" w={620}><Loading count={3} /></Box>
      <Box id="loadingcards" w={620}><Loading variant="cards" count={3} /></Box>
      <Box id="empty" w={620}><Empty text="No orders yet" action={<Button variant="ghost">Refresh</Button>} /></Box>
      <Box id="form" w={620}><FormGrid>
        <Field label="First name"><input className="ak-input" defaultValue="Abena" /></Field>
        <Field label="Form" hint="Current year group"><select className="ak-input" defaultValue="SHS 2"><option>SHS 2</option></select></Field>
        <Field label="Notes" wide><textarea className="ak-input" rows={2} defaultValue="Day student, Aggrey house." /></Field>
      </FormGrid><div style={{ marginTop: 12 }}><Toggle checked={on} onChange={setOn} label="Published on the site" /></div></Box>
      <Box id="imageupload" w={420}><ImageUpload value={galleryImages[0].src} onChange={() => {}} folder="gallery" label="Cover image" /></Box>
      <Box id="placeholder" w={760}><PlaceholderSection live items={galleryImages.slice(0, 3).map((g) => ({ key: g.id, image: g.src, title: g.title, subtitle: g.category }))} onAdopt={() => {}} /></Box>
      <Box id="status" w={620}><StatusScreen kind="network" title="Can't reach the server" message="Check your connection, then try again." actions={[{ label: 'Try again', onClick: () => {} }]} /></Box>
      <Box id="status-forbidden" w={620}><StatusScreen kind="forbidden" title="This page is for another office" message="Signed in as Library. Sign in with the right account to continue." /></Box>
      <Box id="themetoggle"><ThemeToggle forceExpanded /></Box>
      <Box id="tooltip"><div style={{ padding: '40px 40px 0' }}><Tooltip text="Mark as received"><Button variant="ghost">Hover me</Button></Tooltip></div></Box>
    </div>
  )
}

function Only() {
  if (only === 'modal') return <Modal title="Edit student" subtitle="ACH-S-014 · Abena Asante" onClose={() => {}} footer={<><Button variant="ghost">Cancel</Button><Button>Save changes</Button></>}><FormGrid><Field label="First name"><input className="ak-input" defaultValue="Abena" /></Field><Field label="Last name"><input className="ak-input" defaultValue="Asante" /></Field><Field label="Form"><input className="ak-input" defaultValue="SHS 2" /></Field><Field label="House"><input className="ak-input" defaultValue="Aggrey" /></Field></FormGrid></Modal>
  if (only === 'confirm') return <ConfirmDialog title="Cancel this order?" message="Stock is returned to the shop and the buyer is told. This cannot be undone." confirmLabel="Cancel order" danger onConfirm={() => {}} onCancel={() => {}} />
  if (only === 'gate') return <SignInGateModal action="like" onClose={() => {}} />
  if (only === 'share') return <ShareDialog image={galleryImages[0]} onClose={() => {}} />
  return null
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter><AdminAuthProvider><SocketProvider><NotchProvider><ThemeProvider attribute="data-theme" defaultTheme="light" themes={['light', 'dark', 'ocean', 'forest', 'sunset']}><SettingsProvider>
    {only ? <div style={{ minHeight: '100vh', background: 'var(--background-page)' }}><Only /></div> : <All />}
  </SettingsProvider></ThemeProvider></NotchProvider></SocketProvider></AdminAuthProvider></BrowserRouter>
)
