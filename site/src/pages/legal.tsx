import { createElement } from 'react'

export function Datenschutz() {
  return createElement('article', { className: 'legal' },
    createElement('h1', null, 'Datenschutzerklärung'),
    createElement('h2', null, 'Hosting'),
    createElement('p', null, 'Diese Website wird vollständig statisch über GitHub Pages ausgeliefert. Es gibt keine serverseitige Laufzeit, keine Cookies und keine Nutzerkonten.'),
    createElement('h2', null, 'Server-Logs'),
    createElement('p', null, 'GitHub (GitHub Pages) erhebt bei Abrufen standardmäßig technische Zugriffsdaten in Server-Logs (u. a. IP-Adresse, Zeitpunkt, abgerufene URL). Details: https://docs.github.com/en/pages.'),
    createElement('h2', null, 'Externe Inhalte'),
    createElement('p', null, 'Meldungen verlinken auf externe Quellen. Beim Klick auf einen Link gelten die Datenschutzbestimmungen der jeweiligen Anbieter.'),
    createElement('p', null, 'KI-generierte Zusammenfassungen · keine Anlageberatung')
  )
}
