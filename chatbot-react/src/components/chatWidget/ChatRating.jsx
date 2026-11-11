// Rating card shown in the website chat after the team resolves it: 1–5 stars and an optional comment, sent once.
// Styled by ./chatWidget.css (.widget-rating). Rendered by components/chatWidget/ChatWidget.jsx.
import { useState } from 'react'
import { Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { rateWidgetChat } from 'store/thunks/homeThunk'
import { errorToast } from 'utils/toastMessage'

// The words shown for each score are `widget.rating.score1`-`score5` in locales/en.json (star labels and the caption).

/**
 * Rating card. With `rating` already saved it shows a thank-you line; while `canRate` it asks for stars.
 * Used in: components/chatWidget/ChatWidget.jsx (under a resolved conversation).
 */
export default function ChatRating({ canRate, rating }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const sending = useSelector((store) => store.home.widget.rating)
  const [score, setScore] = useState(0)
  const [hover, setHover] = useState(0)
  const [comment, setComment] = useState('')

  if (!canRate) {
    return rating ? (
      <div className="widget-rating is-done">
        {t('widget.rating.thanks', { score: rating.score })}
      </div>
    ) : null
  }

  const shown = hover || score
  const submit = async (event) => {
    event.preventDefault()
    if (!score || sending) return
    try {
      await dispatch(rateWidgetChat({ score, comment: comment.trim() })).unwrap()
    } catch (message) {
      errorToast(message)
    }
  }

  return (
    <form className="widget-rating" onSubmit={submit}>
      <strong>{t('widget.rating.title')}</strong>
      <div className="widget-rating-stars" role="radiogroup" aria-label={t('widget.rating.label')} onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={score === value}
            aria-label={`${value} – ${t(`widget.rating.score${value}`)}`}
            className={value <= shown ? 'is-on' : ''}
            onMouseEnter={() => setHover(value)}
            onClick={() => setScore(value)}
          >
            <Star size={22} />
          </button>
        ))}
      </div>
      <span className="widget-rating-caption">{shown ? t(`widget.rating.score${shown}`) : t('widget.rating.tap')}</span>
      {score > 0 && (
        <>
          <textarea
            className="input"
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder={t('widget.rating.commentPlaceholder')}
            aria-label={t('widget.rating.comment')}
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={sending}>
            {sending && <ButtonSpinner />}
            <span>{t('widget.rating.send')}</span>
          </button>
        </>
      )}
    </form>
  )
}
