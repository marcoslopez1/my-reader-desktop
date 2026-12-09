import type { AuthState } from '../../../shared/api'
import { useI18n } from '../i18n/i18n'

export type MainTab = 'biblioteca' | 'subrayados' | 'explorar'

export const TABS: { id: MainTab; shortcut: string }[] = [
  { id: 'biblioteca', shortcut: 'Ctrl+1' },
  { id: 'subrayados', shortcut: 'Ctrl+2' },
  { id: 'explorar', shortcut: 'Ctrl+3' },
]

/**
 * Icono de cada pestaña, relleno y en `currentColor` para seguir el color del texto.
 * El de Dropbox es su glifo oficial (las cinco "cajas" en rombo).
 */
function TabIcon({ id }: { id: MainTab }) {
  return (
    <svg className="tabs__icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="currentColor">
      {id === 'biblioteca' && (
        <>
          <rect x="3" y="4" width="4" height="15.5" rx="1" />
          <rect x="8.5" y="7" width="4" height="12.5" rx="1" />
          <rect x="14" y="4" width="4" height="15.5" rx="1" transform="rotate(15 14 19.5)" />
          <rect x="2" y="20.5" width="20" height="1.6" rx="0.8" />
        </>
      )}
      {id === 'subrayados' && <path d="M12 2l2.81 6.63L22 9.24l-5.46 4.73L18.18 21 12 17.27 5.82 21l1.64-7.03L2 9.24l7.19-.61z" />}
      {id === 'explorar' && (
        <path d="M6 1.807L0 5.629l6 3.822 6.001-3.822L6 1.807zM18 1.807l-6 3.822 6 3.822 6-3.822-6-3.822zM0 13.274l6 3.822 6.001-3.822L6 9.452l-6 3.822zM18 9.452l-6 3.822 6 3.822 6-3.822-6-3.822zM6 18.371l6.001 3.822 6-3.822-6-3.822L6 18.371z" />
      )}
    </svg>
  )
}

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
            <TabIcon id={tb.id} />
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
