import type { AuthState } from '../../../shared/api'
import { useI18n } from '../i18n/i18n'

export type MainTab = 'biblioteca' | 'subrayados' | 'explorar'

export const TABS: { id: MainTab; shortcut: string }[] = [
  { id: 'biblioteca', shortcut: 'Ctrl+1' },
  { id: 'subrayados', shortcut: 'Ctrl+2' },
  { id: 'explorar', shortcut: 'Ctrl+3' },
]

interface Props {
  tab: MainTab
  onTab(tab: MainTab): void
  auth: AuthState | null
  settingsOpen?: boolean
  onOpenLocal(): void
  onSignIn(): void
  onSignOut(): void
  onSettings(): void
}

/** Cabecera común de las vistas principales: pestañas y acciones globales. */
export function AppHeader({ tab, onTab, auth, settingsOpen, onOpenLocal, onSignIn, onSignOut, onSettings }: Props) {
  const { t } = useI18n()
  return (
    <header className="app-header">
      <nav className="tabs" role="tablist" aria-label={t.header.sections}>
        {TABS.map((tb) => (
          <button
            key={tb.id}
            role="tab"
            id={`tab-${tb.id}`}
            aria-selected={tab === tb.id}
            aria-controls={`panel-${tb.id}`}
            className={`tabs__tab${tab === tb.id ? ' is-active' : ''}`}
            onClick={() => onTab(tb.id)}
            title={`${t.header.tabs[tb.id]} (${tb.shortcut})`}
            data-testid={`tab-${tb.id}`}
          >
            {t.header.tabs[tb.id]}
          </button>
        ))}
      </nav>
      <div className="app-header__actions">
        {auth?.status === 'signed-out' && (
          <button className="btn" onClick={onSignIn} data-testid="btn-dropbox">
            {t.common.connectDropbox}
          </button>
        )}
        {auth?.status === 'signed-in' && (
          <span className="account" title={t.header.account(auth.accountName)}>
            <span className="account__dot" aria-hidden />
            {auth.accountName}
            <button className="link-btn" onClick={onSignOut}>
              {t.header.signOut}
            </button>
          </span>
        )}
        <button className="btn btn--primary" onClick={onOpenLocal} data-testid="btn-open-local" title="Ctrl+O">
          {t.common.openLocal}
        </button>
        <button
          className={`icon-btn app-header__settings${settingsOpen ? ' is-active' : ''}`}
          onClick={onSettings}
          aria-label={t.header.settings}
          aria-pressed={settingsOpen}
          title={`${t.header.settings} (Ctrl+,)`}
          data-testid="btn-app-settings"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </div>
    </header>
  )
}
