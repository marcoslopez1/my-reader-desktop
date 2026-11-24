import type { AuthState } from '../../../shared/api'

export type MainTab = 'biblioteca' | 'subrayados' | 'explorar'

export const TABS: { id: MainTab; label: string; shortcut: string }[] = [
  { id: 'biblioteca', label: 'Biblioteca', shortcut: 'Ctrl+1' },
  { id: 'subrayados', label: 'Subrayados', shortcut: 'Ctrl+2' },
  { id: 'explorar', label: 'Explorar Dropbox', shortcut: 'Ctrl+3' },
]

interface Props {
  tab: MainTab
  onTab(tab: MainTab): void
  auth: AuthState | null
  onOpenLocal(): void
  onSignIn(): void
  onSignOut(): void
}

/** Cabecera común de las vistas principales: marca, pestañas y acciones globales. */
export function AppHeader({ tab, onTab, auth, onOpenLocal, onSignIn, onSignOut }: Props) {
  return (
    <header className="app-header">
      <span className="app-header__brand" aria-hidden>
        My Reader
      </span>
      <nav className="tabs" role="tablist" aria-label="Secciones">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className={`tabs__tab${tab === t.id ? ' is-active' : ''}`}
            onClick={() => onTab(t.id)}
            title={`${t.label} (${t.shortcut})`}
            data-testid={`tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <div className="app-header__actions">
        {auth?.status === 'signed-out' && (
          <button className="btn" onClick={onSignIn} data-testid="btn-dropbox">
            Conectar con Dropbox
          </button>
        )}
        {auth?.status === 'signed-in' && (
          <span className="account" title={`Cuenta de Dropbox: ${auth.accountName}`}>
            <span className="account__dot" aria-hidden />
            {auth.accountName}
            <button className="link-btn" onClick={onSignOut}>
              Cerrar sesión
            </button>
          </span>
        )}
        <button className="btn btn--primary" onClick={onOpenLocal} data-testid="btn-open-local" title="Ctrl+O">
          Abrir fichero local…
        </button>
      </div>
    </header>
  )
}
