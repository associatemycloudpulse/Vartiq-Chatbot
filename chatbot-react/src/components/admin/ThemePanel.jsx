// ThemePanel: the dialog where an admin changes the look of the whole app (marketing site, sign-in pages and dashboard):
// light / dark / system, eight ready-made palettes, or their own colours. Every choice applies at once and is remembered in this browser.
// Text colours are worked out from the chosen colours so they stay readable (see helpers/themePalette.js); the panel shows the contrast.
// Styled by components/admin/themePanel.css. Opened from components/admin/ProfileMenu.jsx (admin only).
import { useSyncExternalStore } from 'react'
import { Check, Monitor, Moon, RotateCcw, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Modal from 'components/shared/Modal/Modal'
import { getTheme, getThemePreference, setTheme, subscribeTheme } from 'helpers/theme'
import {
  PALETTES,
  getPaletteSource,
  getPaletteState,
  previewTokens,
  readability,
  resetPalette,
  setCustom,
  setPalette,
  subscribePalette,
} from 'helpers/themePalette'
import './themePanel.css'

// Light / dark / system choices with their icons; wording is `theme.<id>` in locales/en.json. Used in: ThemePanel (mode buttons).
const MODES = [
  { id: 'light', Icon: Sun },
  { id: 'dark', Icon: Moon },
  { id: 'system', Icon: Monitor },
]

// The three colours of "Custom": the source field, and the wording key `theme.panel.<key>`. Used in: ThemePanel (colour rows).
const CUSTOM_FIELDS = [
  { field: 'brand', key: 'brandColour' },
  { field: 'light', key: 'lightBackground' },
  { field: 'dark', key: 'darkBackground' },
]

/** "AAA" from 7:1, "AA" from 4.5:1, otherwise "low" (the picker never produces it, but a stored value could). */
const grade = (ratio) => (ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'low')

/**
 * One palette button with a small preview of how a card, its text and a button look in the current mode.
 * Props: `palette` ({ id, brand, light, dark }), `mode` ('light' | 'dark'), `selected`, `label`, `onSelect`.
 * Used in: ThemePanel.
 */
function PaletteCard({ palette, mode, selected, label, onSelect }) {
  const tokens = previewTokens(mode, palette)
  const style = {
    '--pvBg': tokens['--bg'],
    '--pvCard': tokens['--white'],
    '--pvInk': tokens['--ink'],
    '--pvMuted': tokens['--muted'],
    '--pvLine': tokens['--line'],
    '--pvBrand': tokens['--brandStrong'],
    '--pvOnBrand': tokens['--onBrand'],
  }
  return (
    <button type="button" className={selected ? 'paletteCard isSelected' : 'paletteCard'} style={style} aria-pressed={selected} onClick={onSelect}>
      <span className="palettePreview" aria-hidden="true">
        <span className="palettePreviewCard">
          <span className="palettePreviewTitle">Aa</span>
          <span className="palettePreviewLine" />
          <span className="palettePreviewButton" />
        </span>
      </span>
      <span className="paletteName">{label}</span>
      {selected && (
        <span className="paletteCheck" aria-hidden="true">
          <Check size={14} />
        </span>
      )}
    </button>
  )
}

/**
 * The theme dialog. Props: `onClose` – closes it (Escape, backdrop, X or Done).
 * Used in: components/admin/ProfileMenu.jsx
 */
export default function ThemePanel({ onClose }) {
  const { t } = useTranslation()
  const preference = useSyncExternalStore(subscribeTheme, getThemePreference)
  const mode = useSyncExternalStore(subscribeTheme, getTheme)
  const state = useSyncExternalStore(subscribePalette, getPaletteState)
  const isCustom = state.id === 'custom'
  // The colours the custom pickers show: the admin's own, or those of the palette that is showing now.
  const shown = isCustom ? state.custom : getPaletteSource(state)
  const ratios = readability(mode, shown)
  const checks = [
    { id: 'text', ratio: ratios.text },
    { id: 'muted', ratio: ratios.muted },
    { id: 'button', ratio: ratios.button },
    { id: 'link', ratio: ratios.link },
  ]

  return (
    <Modal title={t('theme.panel.title')} onClose={onClose} wide>
      <div className="themePanel">
        <div className="themeCols">
        <div className="themeColLeft">
        <section className="themeSection" aria-labelledby="themeModeTitle">
          <h3 id="themeModeTitle">{t('theme.panel.appearance')}</h3>
          <p className="themeHint">{t('theme.panel.appearanceHint')}</p>
          <div className="themeModes" role="group" aria-labelledby="themeModeTitle">
            {MODES.map(({ id, Icon }) => (
              <button key={id} type="button" className={preference === id ? 'themeMode isSelected' : 'themeMode'} aria-pressed={preference === id} onClick={() => setTheme(id)}>
                <Icon size={18} aria-hidden="true" />
                {t(`theme.panel.mode.${id}`)}
              </button>
            ))}
          </div>
        </section>

        <section className="themeSection" aria-labelledby="themePaletteTitle">
          <h3 id="themePaletteTitle">{t('theme.panel.palettes')}</h3>
          <p className="themeHint">{t('theme.panel.palettesHint')}</p>
          <div className="paletteGrid">
            {PALETTES.map((palette) => (
              <PaletteCard
                key={palette.id}
                palette={palette}
                mode={mode}
                selected={state.id === palette.id}
                label={t(`theme.palettes.${palette.id}`)}
                onSelect={() => setPalette(palette.id)}
              />
            ))}
            <PaletteCard
              palette={state.custom}
              mode={mode}
              selected={isCustom}
              label={t('theme.palettes.custom')}
              onSelect={() => setCustom({})}
            />
          </div>
        </section>

        <section className="themeSection">
        <ul className="themeChecks" aria-label={t('theme.panel.readability')}>
          {checks.map(({ id, ratio }) => (
            <li key={id}>
              <span>{t(`theme.panel.check.${id}`)}</span>
              <span className={grade(ratio) === 'low' ? 'themeGrade isLow' : 'themeGrade'}>
                {ratio.toFixed(1)}:1 · {grade(ratio)}
              </span>
            </li>
          ))}
        </ul>
        </section>
        </div>
        <div className="themeColRight">
        <section className="themeSection" aria-labelledby="themeCustomTitle">
          <h3 id="themeCustomTitle">{t('theme.panel.custom')}</h3>
          <p className="themeHint">{t('theme.panel.customHint')}</p>
          <div className="themeColours">
            {CUSTOM_FIELDS.map(({ field, key }) => (
              <label key={field} className="themeColour">
                <input
                  type="color"
                  value={shown[field]}
                  onChange={(event) => setCustom({ [field]: event.target.value })}
                  aria-label={t(`theme.panel.${key}`)}
                />
                <span className="themeColourText">
                  <strong>{t(`theme.panel.${key}`)}</strong>
                  <span>{shown[field].toUpperCase()}</span>
                </span>
              </label>
            ))}
          </div>

          <div className="themePreview" aria-hidden="true">
            <div className="themeSample">
              <div className="themeSampleHead">
                <strong>{t('theme.panel.sampleTitle')}</strong>
                <span className="badge badgeBlue">{t('theme.panel.sampleButton')}</span>
              </div>
              <p>{t('theme.panel.sampleText')}</p>
              <span className="themeSampleMuted">{t('theme.panel.sampleMuted')}</span>
              <div className="themeSampleActions">
                <span className="btn btnPrimary themeSampleButton">{t('theme.panel.sampleButton')}</span>
                <span className="btn btnOutline themeSampleButton">{t('common.cancel')}</span>
              </div>
            </div>
          </div>
        </section>

        </div>
        </div>

        <div className="themeFooter">
          <button type="button" className="btn btnOutline" onClick={resetPalette} disabled={state.id === PALETTES[0].id}>
            <RotateCcw size={16} aria-hidden="true" />
            {t('theme.panel.reset')}
          </button>
          <button type="button" className="btn btnPrimary" onClick={onClose}>
            {t('theme.panel.done')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
